import {
  cleanupCompressionInput,
  compressToTarget,
  formatInputDimensions,
  loadCompressionInput,
} from './pdf-compressor.js';
import './styles.css';

const state = {
  file: null,
  input: null,
  previewUrl: null,
  resultUrl: null,
  result: null,
  jobId: 0,
};

const els = {
  dropZone: document.querySelector('#dropZone'),
  fileInput: document.querySelector('#fileInput'),
  previewShell: document.querySelector('#previewShell'),
  previewImage: document.querySelector('#previewImage'),
  emptyPreview: document.querySelector('#emptyPreview'),
  originalSize: document.querySelector('#originalSize'),
  originalDimensions: document.querySelector('#originalDimensions'),
  outputSize: document.querySelector('#outputSize'),
  targetSize: document.querySelector('#targetSize'),
  targetBadge: document.querySelector('#targetBadge'),
  quality: document.querySelector('#quality'),
  qualityValue: document.querySelector('#qualityValue'),
  maxSide: document.querySelector('#maxSide'),
  maxSideValue: document.querySelector('#maxSideValue'),
  pageMargin: document.querySelector('#pageMargin'),
  marginValue: document.querySelector('#marginValue'),
  autoFit: document.querySelector('#autoFit'),
  squareCrop: document.querySelector('#squareCrop'),
  grayscale: document.querySelector('#grayscale'),
  clearAfterDownload: document.querySelector('#clearAfterDownload'),
  compressButton: document.querySelector('#compressButton'),
  downloadButton: document.querySelector('#downloadButton'),
  clearButton: document.querySelector('#clearButton'),
  resultBadge: document.querySelector('#resultBadge'),
  meterLeft: document.querySelector('#meterLeft'),
  meterRight: document.querySelector('#meterRight'),
  sizeMeter: document.querySelector('#sizeMeter'),
  finalQuality: document.querySelector('#finalQuality'),
  finalDimensions: document.querySelector('#finalDimensions'),
  finalPage: document.querySelector('#finalPage'),
  statusLine: document.querySelector('#statusLine'),
};

const controls = [
  els.targetSize,
  els.quality,
  els.maxSide,
  els.pageMargin,
  els.autoFit,
  els.squareCrop,
  els.grayscale,
  ...document.querySelectorAll('input[name="pageMode"]'),
  ...document.querySelectorAll('input[name="fitMode"]'),
];

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function clampNumber(value, min, max, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function getCheckedValue(name) {
  return document.querySelector(`input[name="${name}"]:checked`).value;
}

function getTargetBytes() {
  return Math.round(getOptions().targetMb * 1024 * 1024);
}

function getOptions() {
  return {
    targetMb: clampNumber(els.targetSize.value, 0.05, 10, 0.95),
    quality: clampNumber(els.quality.value, 35, 95, 84) / 100,
    maxSide: clampNumber(els.maxSide.value, 500, 3000, 1600),
    pageMode: getCheckedValue('pageMode'),
    fitMode: getCheckedValue('fitMode'),
    margin: clampNumber(els.pageMargin.value, 0, 72, 18),
    autoFit: els.autoFit.checked,
    squareCrop: els.squareCrop.checked,
    grayscale: els.grayscale.checked,
  };
}

function updateControlLabels() {
  const options = getOptions();
  els.targetSize.value = options.targetMb.toString();
  els.qualityValue.value = `${Math.round(options.quality * 100)}%`;
  els.maxSideValue.value = `${options.maxSide} px`;
  els.marginValue.value = `${options.margin} pt`;
  els.targetBadge.textContent = `Target ${options.targetMb.toFixed(2)} MB`;
  els.meterRight.textContent = formatBytes(getTargetBytes());
}

function setStatus(message, tone = 'neutral') {
  els.statusLine.textContent = message;
  els.statusLine.dataset.tone = tone;
}

function setBusy(isBusy) {
  els.compressButton.disabled = isBusy || !state.input;
  els.compressButton.textContent = isBusy ? 'Compressing...' : 'Compress PDF';
  els.clearButton.disabled = isBusy && !state.file;
  els.sizeMeter.classList.toggle('is-busy', isBusy);
  if (isBusy) {
    els.resultBadge.textContent = 'Working';
  }
}

function resetResult(message = '') {
  if (state.resultUrl) {
    URL.revokeObjectURL(state.resultUrl);
  }

  state.resultUrl = null;
  state.result = null;
  els.downloadButton.disabled = true;
  els.outputSize.textContent = '-';
  els.finalQuality.textContent = '-';
  els.finalDimensions.textContent = '-';
  els.finalPage.textContent = '-';
  els.resultBadge.textContent = 'Waiting';
  els.meterLeft.textContent = '0 MB';
  els.sizeMeter.value = 0;

  if (message) {
    setStatus(message);
  }
}

async function handleFile(file) {
  if (!file) return;
  if (!isSupportedFile(file)) {
    setStatus('Choose a PDF, JPG, PNG, or WebP file.', 'error');
    return;
  }

  clearCurrentFile(false);
  state.file = file;
  setBusy(true);
  setStatus('Opening file locally...');

  try {
    state.input = await loadCompressionInput(file);
    state.previewUrl = state.input.previewUrl;
    els.previewImage.src = state.previewUrl;
    els.previewShell.classList.add('has-preview');
    els.emptyPreview.hidden = true;
    els.originalSize.textContent = formatBytes(file.size);
    els.originalDimensions.textContent = formatInputDimensions(state.input);
    els.compressButton.disabled = false;
    setStatus(state.input.kind === 'pdf' ? 'PDF ready.' : 'Image ready.');
  } catch (error) {
    setStatus(error.message, 'error');
    clearCurrentFile(false);
  } finally {
    setBusy(false);
  }
}

function isSupportedFile(file) {
  return (
    file.type === 'application/pdf' ||
    /\.pdf$/i.test(file.name) ||
    /^image\/(jpeg|png|webp)$/.test(file.type)
  );
}

function clearCurrentFile(showMessage = true) {
  state.jobId += 1;
  resetResult();

  if (state.previewUrl && state.input?.revokePreviewUrl) {
    URL.revokeObjectURL(state.previewUrl);
  }
  cleanupCompressionInput(state.input);

  state.file = null;
  state.input = null;
  state.previewUrl = null;
  els.fileInput.value = '';
  els.previewImage.removeAttribute('src');
  els.previewShell.classList.remove('has-preview');
  els.emptyPreview.hidden = false;
  els.originalSize.textContent = '-';
  els.originalDimensions.textContent = '-';
  els.compressButton.disabled = true;

  if (showMessage) {
    setStatus('Choose a photo to begin.');
  }
}

function updateResult(candidate) {
  const targetBytes = getTargetBytes();
  const ratio = Math.min(1, candidate.size / targetBytes);

  if (state.resultUrl) {
    URL.revokeObjectURL(state.resultUrl);
  }

  state.result = candidate;
  state.resultUrl = URL.createObjectURL(
    new Blob([candidate.bytes], { type: 'application/pdf' }),
  );

  els.downloadButton.disabled = false;
  els.outputSize.textContent = formatBytes(candidate.size);
  els.meterLeft.textContent = formatBytes(candidate.size);
  els.sizeMeter.value = ratio;
  els.finalQuality.textContent = `${Math.round(candidate.quality * 100)}%`;
  els.finalDimensions.textContent = `${candidate.imageWidth} x ${candidate.imageHeight} px`;
  els.finalPage.textContent =
    candidate.pageCount === 1
      ? candidate.pageLabel
      : `${candidate.pageLabel}, ${candidate.pageCount} pages`;

  if (candidate.targetMet) {
    els.resultBadge.textContent = 'Under target';
    setStatus(`Ready: ${formatBytes(candidate.size)} PDF.`, 'success');
  } else {
    els.resultBadge.textContent = 'Over target';
    setStatus(
      `Closest result is ${formatBytes(candidate.size)}. Lower the target controls and compress again.`,
      'warn',
    );
  }
}

async function handleCompress() {
  if (!state.input) {
    setStatus('Choose a PDF first.', 'error');
    return;
  }

  const jobId = state.jobId + 1;
  state.jobId = jobId;
  resetResult();
  setBusy(true);
  setStatus('Compressing locally...');

  try {
    const candidate = await compressToTarget(state.input, getOptions(), (attempt) => {
      if (state.jobId === jobId) {
        els.outputSize.textContent = formatBytes(attempt.size);
        els.meterLeft.textContent = formatBytes(attempt.size);
        els.sizeMeter.value = Math.min(1, attempt.size / getTargetBytes());
      }
    });

    if (state.jobId !== jobId) return;
    updateResult(candidate);
  } catch (error) {
    setStatus(error.message || 'Compression failed.', 'error');
  } finally {
    if (state.jobId === jobId) {
      setBusy(false);
    }
  }
}

function safeDownloadName() {
  const baseName = state.file?.name
    ? state.file.name.replace(/\.[^.]+$/, '')
    : 'document';

  return `${baseName.replace(/[^a-z0-9-_]+/gi, '-').replace(/-+/g, '-')}-compressed.pdf`;
}

function handleDownload() {
  if (!state.resultUrl) return;

  const link = document.createElement('a');
  link.href = state.resultUrl;
  link.download = safeDownloadName();
  document.body.append(link);
  link.click();
  link.remove();

  if (els.clearAfterDownload.checked) {
    window.setTimeout(() => clearCurrentFile(), 250);
  }
}

function handleDrop(event) {
  event.preventDefault();
  els.dropZone.classList.remove('is-dragging');
  handleFile(event.dataTransfer.files[0]);
}

els.fileInput.addEventListener('change', (event) => {
  handleFile(event.target.files[0]);
});

els.dropZone.addEventListener('dragover', (event) => {
  event.preventDefault();
  els.dropZone.classList.add('is-dragging');
});

els.dropZone.addEventListener('dragleave', () => {
  els.dropZone.classList.remove('is-dragging');
});

els.dropZone.addEventListener('drop', handleDrop);
els.compressButton.addEventListener('click', handleCompress);
els.downloadButton.addEventListener('click', handleDownload);
els.clearButton.addEventListener('click', () => clearCurrentFile());

controls.forEach((control) => {
  control.addEventListener('input', () => {
    updateControlLabels();
    if (state.result) {
      resetResult('Settings changed. Compress again.');
    }
  });
});

updateControlLabels();
clearCurrentFile(false);
