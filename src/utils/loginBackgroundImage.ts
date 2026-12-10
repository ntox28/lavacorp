import {
  LOGIN_BACKGROUND_MAX_GIF_FINAL_BYTES,
  LOGIN_BACKGROUND_MAX_STATIC_FINAL_BYTES,
  LOGIN_BACKGROUND_MAX_STATIC_RAW_BYTES,
  LOGIN_BACKGROUND_MAX_WIDTH_PX,
} from '../../shared/loginBackgroundConfig';

export interface ProcessedLoginBackgroundFile {
  base64: string;
  mimeType: 'image/webp' | 'image/jpeg' | 'image/gif';
  sizeBytes: number;
  originalSizeBytes: number;
  width?: number;
  height?: number;
  originalWidth?: number;
  originalHeight?: number;
  formatLabel: string;
  suggestedLabel: string;
}

const STATIC_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

export function formatFileSizeShort(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function deriveLabelFromFileName(name: string): string {
  const withoutExt = name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return withoutExt.slice(0, 60) || 'Latar Login';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  return arrayBufferToBase64(buffer);
}

function isGifHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 6) return false;
  return (
    bytes[0] === 0x47 && // G
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x38 && // 8
    (bytes[4] === 0x37 || bytes[4] === 0x39) && // 7 or 9
    bytes[5] === 0x61 // a
  );
}

async function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('File gambar tidak dapat dibaca atau rusak.'));
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function renderResizedCanvas(
  img: HTMLImageElement,
  targetWidth: number,
  fillWhiteBackground: boolean
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const naturalWidth = img.naturalWidth || img.width || 1;
  const naturalHeight = img.naturalHeight || img.height || 1;
  const scale = naturalWidth > targetWidth ? targetWidth / naturalWidth : 1;
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pemrosesan gambar otomatis.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (fillWhiteBackground) {
    ctx.fillStyle = '#f3f4f6';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);
  return { canvas, width, height };
}

/**
 * Memproses file latar belakang login di browser sebelum diunggah:
 * - GIF: divalidasi ketat <= 1,5 MB tanpa merusak animasi.
 * - JPEG/PNG/WEBP: batas mentah <= 8 MB, di-resize maks lebar 1600 px (rasio aspek terjaga),
 *   dan dikompresi adaptif (WEBP atau fallback JPEG ~80%) hingga <= 450 KB.
 */
export async function processLoginBackgroundFile(
  file: File
): Promise<ProcessedLoginBackgroundFile> {
  const lowerType = (file.type || '').trim().toLowerCase();
  const lowerName = (file.name || '').trim().toLowerCase();
  const isGif = lowerType === 'image/gif' || lowerName.endsWith('.gif');

  if (isGif) {
    if (file.size > LOGIN_BACKGROUND_MAX_GIF_FINAL_BYTES) {
      throw new Error(
        `Ukuran file animasi GIF (${formatFileSizeShort(file.size)}) melebihi batas maksimal 1,5 MB. Silakan gunakan GIF yang lebih ringan.`
      );
    }
    const buffer = await file.arrayBuffer();
    const header = new Uint8Array(buffer.slice(0, 6));
    if (!isGifHeader(header)) {
      throw new Error('File yang dipilih bukan animasi GIF yang valid.');
    }
    return {
      base64: arrayBufferToBase64(buffer),
      mimeType: 'image/gif',
      sizeBytes: file.size,
      originalSizeBytes: file.size,
      formatLabel: 'GIF Animasi',
      suggestedLabel: deriveLabelFromFileName(file.name),
    };
  }

  const isStaticImage =
    STATIC_MIME_TYPES.has(lowerType) || /\.(jpe?g|png|webp)$/i.test(lowerName);

  if (!isStaticImage) {
    throw new Error(
      'Format file tidak didukung. Gunakan gambar JPEG, PNG, WEBP, atau animasi GIF.'
    );
  }

  if (file.size > LOGIN_BACKGROUND_MAX_STATIC_RAW_BYTES) {
    throw new Error(
      `Ukuran file mentah (${formatFileSizeShort(file.size)}) melebihi batas maksimal 8 MB.`
    );
  }

  const img = await loadImageFromFile(file);
  const originalWidth = img.naturalWidth || img.width || 1;
  const originalHeight = img.naturalHeight || img.height || 1;

  // Deteksi dukungan WebP pada canvas browser; jika tidak didukung, gunakan JPEG
  const probe = renderResizedCanvas(img, Math.min(originalWidth, 64), false);
  const webpProbe = await canvasToBlob(probe.canvas, 'image/webp', 0.8);
  const targetMime: 'image/webp' | 'image/jpeg' =
    webpProbe && webpProbe.type === 'image/webp' ? 'image/webp' : 'image/jpeg';

  const widthSteps = [
    Math.min(originalWidth, LOGIN_BACKGROUND_MAX_WIDTH_PX),
    Math.min(originalWidth, 1400),
    Math.min(originalWidth, 1200),
    Math.min(originalWidth, 1024),
    Math.min(originalWidth, 880),
  ].filter((w, idx, arr) => w > 0 && arr.indexOf(w) === idx);

  const qualityStepsPrimary = [0.8, 0.74, 0.68, 0.62, 0.55, 0.48];
  const qualityStepsFallback = [0.74, 0.65, 0.56, 0.48, 0.42];

  let chosenBlob: Blob | null = null;
  let chosenWidth = widthSteps[0];
  let chosenHeight = originalHeight;

  for (let wIdx = 0; wIdx < widthSteps.length; wIdx += 1) {
    const targetW = widthSteps[wIdx];
    const { canvas, width, height } = renderResizedCanvas(
      img,
      targetW,
      targetMime === 'image/jpeg'
    );
    const qualities = wIdx === 0 ? qualityStepsPrimary : qualityStepsFallback;

    for (const q of qualities) {
      const candidate = await canvasToBlob(canvas, targetMime, q);
      if (!candidate) continue;
      if (candidate.size <= LOGIN_BACKGROUND_MAX_STATIC_FINAL_BYTES) {
        chosenBlob = candidate;
        chosenWidth = width;
        chosenHeight = height;
        break;
      }
    }
    if (chosenBlob) break;
  }

  if (!chosenBlob || chosenBlob.size > LOGIN_BACKGROUND_MAX_STATIC_FINAL_BYTES) {
    throw new Error(
      'Gambar terlalu padat untuk dikompresi ke bawah 450 KB. Silakan pilih gambar lain yang lebih sederhana.'
    );
  }

  const base64 = await blobToBase64(chosenBlob);
  return {
    base64,
    mimeType: targetMime,
    sizeBytes: chosenBlob.size,
    originalSizeBytes: file.size,
    width: chosenWidth,
    height: chosenHeight,
    originalWidth,
    originalHeight,
    formatLabel: targetMime === 'image/webp' ? 'WEBP' : 'JPEG',
    suggestedLabel: deriveLabelFromFileName(file.name),
  };
}
