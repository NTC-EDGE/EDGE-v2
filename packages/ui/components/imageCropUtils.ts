export interface CropPercent {
  left: number;   // 0 to 100
  top: number;    // 0 to 100
  right: number;  // 0 to 100
  bottom: number; // 0 to 100
}

export type AspectRatioPreset = 'free' | 'doc' | 'card' | '1:1' | 'orig';

export type DragHandleType = 'box' | 'tl' | 'tr' | 'bl' | 'br' | 't' | 'b' | 'l' | 'r';

export interface CropLockOptions {
  lockedAspectRatio?: number;
  imageWidth?: number;
  imageHeight?: number;
}

export const DEFAULT_CROP: CropPercent = {
  left: 4,
  top: 4,
  right: 96,
  bottom: 96,
};

export const FULL_CROP: CropPercent = {
  left: 0,
  top: 0,
  right: 100,
  bottom: 100,
};

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(val, max));
}

function roundTenth(val: number): number {
  return Math.round(val * 10) / 10;
}

function getPercentWidthToHeightRatio(options?: CropLockOptions): number | null {
  if (
    options === undefined ||
    options.lockedAspectRatio === undefined ||
    options.lockedAspectRatio <= 0
  ) {
    return null;
  }
  const imgW = options.imageWidth !== undefined && options.imageWidth > 0 ? options.imageWidth : 1;
  const imgH = options.imageHeight !== undefined && options.imageHeight > 0 ? options.imageHeight : 1;
  // pctW / pctH = lockedAspectRatio * (imgH / imgW)
  return options.lockedAspectRatio * (imgH / imgW);
}

function calculateLockedCrop(
  handle: DragHandleType,
  startCrop: CropPercent,
  deltaXPercent: number,
  deltaYPercent: number,
  minSize: number,
  k: number,
  imgW: number,
  imgH: number
): CropPercent {
  const maxGlobalH = Math.min(100, 100 / k);
  const minH = Math.min(maxGlobalH, Math.max(minSize, minSize / k));

  const startW = startCrop.right - startCrop.left;
  const startH = startCrop.bottom - startCrop.top;

  // Corner handles: keep opposite corner anchored
  if (handle === 'tl' || handle === 'tr' || handle === 'bl' || handle === 'br') {
    const anchorX = handle === 'tl' || handle === 'bl' ? startCrop.right : startCrop.left;
    const anchorY = handle === 'tl' || handle === 'tr' ? startCrop.bottom : startCrop.top;

    const availW = handle === 'tl' || handle === 'bl' ? anchorX : 100 - anchorX;
    const availH = handle === 'tl' || handle === 'tr' ? anchorY : 100 - anchorY;
    const maxH = Math.max(minH, Math.min(availH, availW / k));

    const dxSign = handle === 'tl' || handle === 'bl' ? -1 : 1;
    const dySign = handle === 'tl' || handle === 'tr' ? -1 : 1;

    const candW = startW + dxSign * deltaXPercent;
    const candH = startH + dySign * deltaYPercent;

    const useHorizontal = Math.abs(deltaXPercent * imgW) >= Math.abs(deltaYPercent * imgH);
    const desiredH = useHorizontal ? candW / k : candH;
    const nextH = clamp(desiredH, minH, maxH);
    const nextW = nextH * k;

    const nextLeft = handle === 'tl' || handle === 'bl' ? anchorX - nextW : anchorX;
    const nextRight = handle === 'tl' || handle === 'bl' ? anchorX : anchorX + nextW;
    const nextTop = handle === 'tl' || handle === 'tr' ? anchorY - nextH : anchorY;
    const nextBottom = handle === 'tl' || handle === 'tr' ? anchorY : anchorY + nextH;

    return {
      left: roundTenth(clamp(nextLeft, 0, 100)),
      top: roundTenth(clamp(nextTop, 0, 100)),
      right: roundTenth(clamp(nextRight, 0, 100)),
      bottom: roundTenth(clamp(nextBottom, 0, 100)),
    };
  }

  // Vertical edge handles: keep opposite edge anchored and expand/shrink symmetrically on X
  if (handle === 't' || handle === 'b') {
    const centerX = (startCrop.left + startCrop.right) / 2;
    const anchorY = handle === 't' ? startCrop.bottom : startCrop.top;
    const availH = handle === 't' ? anchorY : 100 - anchorY;
    const maxH = Math.max(minH, Math.min(availH, maxGlobalH));

    const dySign = handle === 't' ? -1 : 1;
    const nextH = clamp(startH + dySign * deltaYPercent, minH, maxH);
    const nextW = nextH * k;

    const nextLeft = clamp(centerX - nextW / 2, 0, 100 - nextW);
    const nextRight = nextLeft + nextW;
    const nextTop = handle === 't' ? anchorY - nextH : anchorY;
    const nextBottom = handle === 't' ? anchorY : anchorY + nextH;

    return {
      left: roundTenth(nextLeft),
      top: roundTenth(clamp(nextTop, 0, 100)),
      right: roundTenth(nextRight),
      bottom: roundTenth(clamp(nextBottom, 0, 100)),
    };
  }

  // Horizontal edge handles: keep opposite edge anchored and expand/shrink symmetrically on Y
  const centerY = (startCrop.top + startCrop.bottom) / 2;
  const anchorX = handle === 'l' ? startCrop.right : startCrop.left;
  const availW = handle === 'l' ? anchorX : 100 - anchorX;
  const maxW = Math.max(minH * k, Math.min(availW, maxGlobalH * k));

  const dxSign = handle === 'l' ? -1 : 1;
  const nextW = clamp(startW + dxSign * deltaXPercent, minH * k, maxW);
  const nextH = nextW / k;

  const nextTop = clamp(centerY - nextH / 2, 0, 100 - nextH);
  const nextBottom = nextTop + nextH;
  const nextLeft = handle === 'l' ? anchorX - nextW : anchorX;
  const nextRight = handle === 'l' ? anchorX : anchorX + nextW;

  return {
    left: roundTenth(clamp(nextLeft, 0, 100)),
    top: roundTenth(nextTop),
    right: roundTenth(clamp(nextRight, 0, 100)),
    bottom: roundTenth(nextBottom),
  };
}

export function calculateNewCrop(
  handle: DragHandleType,
  startCrop: CropPercent,
  deltaXPercent: number,
  deltaYPercent: number,
  minSize = 6,
  options?: CropLockOptions
): CropPercent {
  if (handle === 'box') {
    const boxW = startCrop.right - startCrop.left;
    const boxH = startCrop.bottom - startCrop.top;
    const newLeft = clamp(startCrop.left + deltaXPercent, 0, 100 - boxW);
    const newTop = clamp(startCrop.top + deltaYPercent, 0, 100 - boxH);
    return {
      left: roundTenth(newLeft),
      top: roundTenth(newTop),
      right: roundTenth(newLeft + boxW),
      bottom: roundTenth(newTop + boxH),
    };
  }

  const k = getPercentWidthToHeightRatio(options);
  if (k !== null) {
    const imgW = options?.imageWidth !== undefined && options.imageWidth > 0 ? options.imageWidth : 1;
    const imgH = options?.imageHeight !== undefined && options.imageHeight > 0 ? options.imageHeight : 1;
    return calculateLockedCrop(handle, startCrop, deltaXPercent, deltaYPercent, minSize, k, imgW, imgH);
  }

  let nextLeft = startCrop.left;
  let nextTop = startCrop.top;
  let nextRight = startCrop.right;
  let nextBottom = startCrop.bottom;

  if (handle === 'tl' || handle === 'l' || handle === 'bl') {
    nextLeft = clamp(startCrop.left + deltaXPercent, 0, nextRight - minSize);
  }
  if (handle === 'tr' || handle === 'r' || handle === 'br') {
    nextRight = clamp(startCrop.right + deltaXPercent, nextLeft + minSize, 100);
  }
  if (handle === 'tl' || handle === 't' || handle === 'tr') {
    nextTop = clamp(startCrop.top + deltaYPercent, 0, nextBottom - minSize);
  }
  if (handle === 'bl' || handle === 'b' || handle === 'br') {
    nextBottom = clamp(startCrop.bottom + deltaYPercent, nextTop + minSize, 100);
  }

  return {
    left: roundTenth(nextLeft),
    top: roundTenth(nextTop),
    right: roundTenth(nextRight),
    bottom: roundTenth(nextBottom),
  };
}

export function computeCropForPreset(
  rotW: number,
  rotH: number,
  preset: AspectRatioPreset
): CropPercent {
  let targetRatio = 0; // width / height

  if (preset === 'doc') {
    targetRatio = 1 / 1.414; // A4 portrait standard
  } else if (preset === 'card') {
    targetRatio = 1.586; // Standard CR80 ID Card
  } else if (preset === '1:1') {
    targetRatio = 1.0;
  } else if (preset === 'orig') {
    targetRatio = rotW / rotH;
  } else {
    return DEFAULT_CROP;
  }

  const currentRotRatio = rotW / rotH;
  let newCropW = 90;
  let newCropH = 90;

  if (targetRatio > currentRotRatio) {
    newCropW = 90;
    newCropH = Math.min(90, (90 * currentRotRatio) / targetRatio);
  } else {
    newCropH = 90;
    newCropW = Math.min(90, (90 * targetRatio) / currentRotRatio);
  }

  const halfW = newCropW / 2;
  const halfH = newCropH / 2;
  return {
    left: roundTenth(50 - halfW),
    top: roundTenth(50 - halfH),
    right: roundTenth(50 + halfW),
    bottom: roundTenth(50 + halfH),
  };
}

export function computeInitialIdPhotoCrop(rotW: number, rotH: number): CropPercent {
  const safeW = rotW > 0 ? rotW : 800;
  const safeH = rotH > 0 ? rotH : 800;
  const k = safeH / safeW; // 1:1 square => pctW = pctH * k

  // Use 82% of the limiting dimension for comfortable framing
  const maxH = Math.min(100, 100 / k);
  const cropH = Math.min(maxH, maxH * 0.82);
  const cropW = cropH * k;

  const left = clamp(50 - cropW / 2, 0, 100 - cropW);
  // For tall full-body / half-body portrait shots, bias vertically toward the upper head-and-shoulders area
  const isTallPortrait = safeH > safeW * 1.15;
  const desiredTop = isTallPortrait
    ? Math.max(4, (100 - cropH) * 0.18)
    : 50 - cropH / 2;
  const top = clamp(desiredTop, 0, 100 - cropH);

  return {
    left: roundTenth(left),
    top: roundTenth(top),
    right: roundTenth(left + cropW),
    bottom: roundTenth(top + cropH),
  };
}

export function centerCropAtPoint(
  current: CropPercent,
  centerXPercent: number,
  centerYPercent: number
): CropPercent {
  const boxW = current.right - current.left;
  const boxH = current.bottom - current.top;
  const nextLeft = clamp(centerXPercent - boxW / 2, 0, 100 - boxW);
  const nextTop = clamp(centerYPercent - boxH / 2, 0, 100 - boxH);
  return {
    left: roundTenth(nextLeft),
    top: roundTenth(nextTop),
    right: roundTenth(nextLeft + boxW),
    bottom: roundTenth(nextTop + boxH),
  };
}

export function nudgeCropInset(
  current: CropPercent,
  step = 4,
  minGap = 10,
  options?: CropLockOptions
): CropPercent {
  const k = getPercentWidthToHeightRatio(options);
  if (k !== null) {
    const cx = (current.left + current.right) / 2;
    const cy = (current.top + current.bottom) / 2;
    const maxGlobalH = Math.min(100, 100 / k);
    const minH = Math.min(maxGlobalH, Math.max(minGap, minGap / k));
    const currentH = current.bottom - current.top;
    const nextH = clamp(currentH - step * 2, minH, maxGlobalH);
    const nextW = nextH * k;
    const nextLeft = clamp(cx - nextW / 2, 0, 100 - nextW);
    const nextTop = clamp(cy - nextH / 2, 0, 100 - nextH);
    return {
      left: roundTenth(nextLeft),
      top: roundTenth(nextTop),
      right: roundTenth(nextLeft + nextW),
      bottom: roundTenth(nextTop + nextH),
    };
  }

  const nextLeft = clamp(current.left + step, 0, 50 - minGap / 2);
  const nextRight = clamp(current.right - step, 50 + minGap / 2, 100);
  const nextTop = clamp(current.top + step, 0, 50 - minGap / 2);
  const nextBottom = clamp(current.bottom - step, 50 + minGap / 2, 100);
  return {
    left: Math.round(nextLeft),
    top: Math.round(nextTop),
    right: Math.round(nextRight),
    bottom: Math.round(nextBottom),
  };
}

export function nudgeCropExpand(
  current: CropPercent,
  step = 4,
  minGap = 6,
  options?: CropLockOptions
): CropPercent {
  const k = getPercentWidthToHeightRatio(options);
  if (k !== null) {
    const cx = (current.left + current.right) / 2;
    const cy = (current.top + current.bottom) / 2;
    const maxGlobalH = Math.min(100, 100 / k);
    const minH = Math.min(maxGlobalH, Math.max(minGap, minGap / k));
    const currentH = current.bottom - current.top;
    const nextH = clamp(currentH + step * 2, minH, maxGlobalH);
    const nextW = nextH * k;
    const nextLeft = clamp(cx - nextW / 2, 0, 100 - nextW);
    const nextTop = clamp(cy - nextH / 2, 0, 100 - nextH);
    return {
      left: roundTenth(nextLeft),
      top: roundTenth(nextTop),
      right: roundTenth(nextLeft + nextW),
      bottom: roundTenth(nextTop + nextH),
    };
  }

  const nextLeft = clamp(current.left - step, 0, current.right - minGap);
  const nextRight = clamp(current.right + step, current.left + minGap, 100);
  const nextTop = clamp(current.top - step, 0, current.bottom - minGap);
  const nextBottom = clamp(current.bottom + step, current.top + minGap, 100);
  return {
    left: Math.round(nextLeft),
    top: Math.round(nextTop),
    right: Math.round(nextRight),
    bottom: Math.round(nextBottom),
  };
}
