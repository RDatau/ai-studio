export interface ImageDimensions {
  width: number;
  height: number;
}

export interface FitPadBlurResult {
  changed: boolean;
  dataUrl: string;
  origWidth: number;
  origHeight: number;
  targetWidth: number;
  targetHeight: number;
}

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image for aspect ratio canvas processing.'));
    img.src = src;
  });

export async function getImageDimensions(src: string): Promise<ImageDimensions | null> {
  if (!src) return null;
  try {
    const img = await loadImage(src);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) return null;
    return { width, height };
  } catch {
    return null;
  }
}

/**
 * Fits the original image completely inside a new canvas with the requested
 * aspect ratio, anchored to the longest side of the original image.
 * Empty padded regions are filled with a softly blurred cover copy of the
 * original image (Fit/Pad Blur) for seamless outpainting.
 */
export async function applyFitPadBlurAspectRatio(
  imageDataUrl: string,
  ratioWidth: number,
  ratioHeight: number
): Promise<FitPadBlurResult> {
  if (
    !imageDataUrl ||
    !Number.isFinite(ratioWidth) ||
    !Number.isFinite(ratioHeight) ||
    ratioWidth <= 0 ||
    ratioHeight <= 0
  ) {
    return {
      changed: false,
      dataUrl: imageDataUrl,
      origWidth: 0,
      origHeight: 0,
      targetWidth: 0,
      targetHeight: 0,
    };
  }

  const img = await loadImage(imageDataUrl);
  const origWidth = img.naturalWidth || img.width;
  const origHeight = img.naturalHeight || img.height;

  if (!origWidth || !origHeight) {
    return {
      changed: false,
      dataUrl: imageDataUrl,
      origWidth: 0,
      origHeight: 0,
      targetWidth: 0,
      targetHeight: 0,
    };
  }

  // Clamp extreme aspect ratios safely within [1:6, 6:1]
  const rawRatio = ratioWidth / ratioHeight;
  const safeRatio = Math.min(6, Math.max(1 / 6, rawRatio));

  // Anchor to the longest side of the original image
  const longestSide = Math.max(origWidth, origHeight);
  let targetWidth: number;
  let targetHeight: number;
  if (safeRatio >= 1) {
    targetWidth = longestSide;
    targetHeight = Math.max(1, Math.round(longestSide / safeRatio));
  } else {
    targetHeight = longestSide;
    targetWidth = Math.max(1, Math.round(longestSide * safeRatio));
  }

  // Skip processing if the image already closely matches the target aspect ratio (< 1.5% diff)
  const origRatio = origWidth / origHeight;
  const targetRatio = targetWidth / targetHeight;
  const ratioDiff = Math.abs(origRatio - targetRatio) / Math.max(origRatio, targetRatio);
  if (ratioDiff < 0.015) {
    return {
      changed: false,
      dataUrl: imageDataUrl,
      origWidth,
      origHeight,
      targetWidth: origWidth,
      targetHeight: origHeight,
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      changed: false,
      dataUrl: imageDataUrl,
      origWidth,
      origHeight,
      targetWidth: origWidth,
      targetHeight: origHeight,
    };
  }

  // Fill padded areas with solid black
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  // Draw the sharp original image centered and completely visible (Fit / Contain)
  const fitScale = Math.min(targetWidth / origWidth, targetHeight / origHeight);
  const fgW = origWidth * fitScale;
  const fgH = origHeight * fitScale;
  const fgX = (targetWidth - fgW) / 2;
  const fgY = (targetHeight - fgH) / 2;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, fgX, fgY, fgW, fgH);

  return {
    changed: true,
    dataUrl: canvas.toDataURL('image/png'),
    origWidth,
    origHeight,
    targetWidth,
    targetHeight,
  };
}
