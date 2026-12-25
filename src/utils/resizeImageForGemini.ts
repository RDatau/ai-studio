const MAX_GEMINI_DIMENSION = 3072;
const MAX_GEMINI_DATA_URL_LENGTH = 3_000_000;

interface ResizeAttempt {
  maxDimension: number;
  quality: number;
}

const RESIZE_ATTEMPTS: ResizeAttempt[] = [
  { maxDimension: 3072, quality: 0.86 },
  { maxDimension: 3072, quality: 0.74 },
  { maxDimension: 2048, quality: 0.85 },
  { maxDimension: 2048, quality: 0.72 },
  { maxDimension: 1536, quality: 0.75 },
  { maxDimension: 1024, quality: 0.7 },
];

const loadImageElement = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image for Gemini resize.'));
    img.src = src;
  });

/**
 * Produces a resized JPEG copy strictly for Gemini AI Enhance requests so large
 * images never hit HTTP payload / inline size limits ("too large").
 * Never mutates the original image sent to Hugging Face.
 */
export async function resizeImageForGemini(
  dataUrl: string | null | undefined
): Promise<string | null> {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  if (!trimmed.startsWith('data:image/')) return trimmed;

  try {
    const img = await loadImageElement(trimmed);
    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;
    if (!srcWidth || !srcHeight) return trimmed;

    const longestSide = Math.max(srcWidth, srcHeight);
    if (
      longestSide <= MAX_GEMINI_DIMENSION &&
      trimmed.length <= MAX_GEMINI_DATA_URL_LENGTH
    ) {
      return trimmed;
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return trimmed;

    let lastOutput = trimmed;
    for (const attempt of RESIZE_ATTEMPTS) {
      const scale = Math.min(1, attempt.maxDimension / longestSide);
      const targetWidth = Math.max(1, Math.round(srcWidth * scale));
      const targetHeight = Math.max(1, Math.round(srcHeight * scale));

      canvas.width = targetWidth;
      canvas.height = targetHeight;

      // Fill white so transparent RGBA PNG regions don't turn solid black in JPEG.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      lastOutput = canvas.toDataURL('image/jpeg', attempt.quality);
      if (lastOutput.length <= MAX_GEMINI_DATA_URL_LENGTH) {
        return lastOutput;
      }
    }

    return lastOutput;
  } catch {
    return trimmed;
  }
}
