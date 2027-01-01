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

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Background cover calculation (slightly overscaled to prevent dark/transparent blur edges)
  const coverScale = Math.max(targetWidth / origWidth, targetHeight / origHeight);
  const bgOverscale = 1.14;
  const bgW = origWidth * coverScale * bgOverscale;
  const bgH = origHeight * coverScale * bgOverscale;
  const bgX = (targetWidth - bgW) / 2;
  const bgY = (targetHeight - bgH) / 2;

  // Base unblurred cover underneath ensures 100% opaque canvas edges even with large CSS blurs
  ctx.drawImage(img, bgX, bgY, bgW, bgH);

  const blurPx = Math.max(18, Math.round(longestSide * 0.035));
  const supportsCanvasFilter = typeof ctx.filter === 'string';

  if (supportsCanvasFilter) {
    ctx.save();
    ctx.filter = `blur(${blurPx}px)`;
    ctx.drawImage(img, bgX, bgY, bgW, bgH);
    ctx.restore();
  } else {
    drawDownscaledBlur(ctx, img, targetWidth, targetHeight, origWidth, origHeight);
  }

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

function drawDownscaledBlur(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  targetWidth: number,
  targetHeight: number,
  origWidth: number,
  origHeight: number
) {
  const miniCanvas = document.createElement('canvas');
  const miniScale = 0.04;
  miniCanvas.width = Math.max(12, Math.round(targetWidth * miniScale));
  miniCanvas.height = Math.max(12, Math.round(targetHeight * miniScale));
  const miniCtx = miniCanvas.getContext('2d');
  if (!miniCtx) return;

  const coverScale = Math.max(miniCanvas.width / origWidth, miniCanvas.height / origHeight);
  const mw = origWidth * coverScale;
  const mh = origHeight * coverScale;
  miniCtx.imageSmoothingEnabled = true;
  miniCtx.imageSmoothingQuality = 'high';
  miniCtx.drawImage(img, (miniCanvas.width - mw) / 2, (miniCanvas.height - mh) / 2, mw, mh);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(miniCanvas, 0, 0, targetWidth, targetHeight);
}
