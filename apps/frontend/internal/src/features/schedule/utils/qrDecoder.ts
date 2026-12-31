import jsQR from 'jsqr';

export interface QrCornerPoint {
  x: number;
  y: number;
}

export type QrCornerQuad = [
  QrCornerPoint,
  QrCornerPoint,
  QrCornerPoint,
  QrCornerPoint,
];

export interface DecodedQrResult {
  rawValue: string;
  normalizedCode: string;
  corners: QrCornerQuad | null;
  engine: 'native' | 'jsqr';
}

export interface NativeQrDetector {
  detect: (source: CanvasImageSource) => Promise<DecodedQrResult | null>;
}

const NTC_VERIFY_PATTERN = /\b(NTC-VERIFY-[A-Z0-9-]+)\b/i;

function isObjectRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null;
}

function isCornerPoint(val: unknown): val is QrCornerPoint {
  return (
    isObjectRecord(val) &&
    typeof val.x === 'number' &&
    Number.isFinite(val.x) &&
    typeof val.y === 'number' &&
    Number.isFinite(val.y)
  );
}

function parseCornerQuad(rawPoints: unknown): QrCornerQuad | null {
  if (!Array.isArray(rawPoints) || rawPoints.length < 4) {
    return null;
  }
  const p0 = rawPoints[0];
  const p1 = rawPoints[1];
  const p2 = rawPoints[2];
  const p3 = rawPoints[3];
  if (isCornerPoint(p0) && isCornerPoint(p1) && isCornerPoint(p2) && isCornerPoint(p3)) {
    return [
      { x: p0.x, y: p0.y },
      { x: p1.x, y: p1.y },
      { x: p2.x, y: p2.y },
      { x: p3.x, y: p3.y },
    ];
  }
  return null;
}

/**
 * Normalizes raw QR payloads into a clean Admission Verification Code.
 * Handles direct codes (NTC-VERIFY-...), verification URLs (?code=...),
 * JSON snippets, and multi-line strings.
 */
export function normalizeScannedAdmissionCode(rawValue: string): string {
  const cleaned = rawValue.replace(/[\r\n]+/g, ' ').trim();
  if (cleaned.length === 0) {
    return '';
  }

  // 1. Check URL query parameters if payload is a URL
  if (/^https?:\/\//i.test(cleaned) || cleaned.includes('?')) {
    try {
      const parsedUrl = new URL(
        /^https?:\/\//i.test(cleaned) ? cleaned : `https://verify.local/${cleaned.replace(/^\/+/, '')}`
      );
      const paramKeys = ['code', 'qr', 'qrCode', 'verificationCode', 'verify', 'token', 'ref'];
      for (const key of paramKeys) {
        const candidate = parsedUrl.searchParams.get(key);
        if (candidate !== null && candidate.trim().length > 0) {
          const innerMatch = candidate.trim().match(NTC_VERIFY_PATTERN);
          if (innerMatch !== null && innerMatch[1] !== undefined) {
            return innerMatch[1].toUpperCase();
          }
          return candidate.trim();
        }
      }

      // Also support path-based verification URLs: /verify/{code}
      const pathSegments = parsedUrl.pathname.split('/').filter((s) => s.length > 0);
      if (
        pathSegments.length >= 2 &&
        pathSegments[pathSegments.length - 2].toLowerCase() === 'verify'
      ) {
        const pathCode = decodeURIComponent(pathSegments[pathSegments.length - 1]).trim();
        if (pathCode.length > 0) {
          const innerMatch = pathCode.match(NTC_VERIFY_PATTERN);
          if (innerMatch !== null && innerMatch[1] !== undefined) {
            return innerMatch[1].toUpperCase();
          }
          return pathCode;
        }
      }
    } catch {
      // Fall through to pattern matching
    }
  }

  // 2. Check JSON payload if string starts with '{'
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    try {
      const parsed: unknown = JSON.parse(cleaned);
      if (isObjectRecord(parsed)) {
        const jsonKeys = ['qrVerificationCode', 'code', 'verificationCode', 'licenseNumber', 'permitNumber', 'formNumber', 'referenceNumber'];
        for (const key of jsonKeys) {
          const candidate = parsed[key];
          if (typeof candidate === 'string' && candidate.trim().length > 0) {
            return candidate.trim();
          }
        }
      }
    } catch {
      // Fall through
    }
  }

  // 3. Extract embedded NTC-VERIFY-* code if present inside longer text
  const embeddedMatch = cleaned.match(NTC_VERIFY_PATTERN);
  if (embeddedMatch !== null && embeddedMatch[1] !== undefined) {
    return embeddedMatch[1].toUpperCase();
  }

  return cleaned;
}

/**
 * Safely creates a browser-native BarcodeDetector for QR codes if supported.
 * Returns null on browsers where BarcodeDetector is missing or does not support 'qr_code'
 * (e.g., Chrome/Edge on Windows, Firefox, Safari).
 */
export async function createNativeQrDetector(): Promise<NativeQrDetector | null> {
  if (typeof window === 'undefined' || !Reflect.has(window, 'BarcodeDetector')) {
    return null;
  }

  const BarcodeDetectorCtor = Reflect.get(window, 'BarcodeDetector');
  if (typeof BarcodeDetectorCtor !== 'function') {
    return null;
  }

  try {
    if (Reflect.has(BarcodeDetectorCtor, 'getSupportedFormats')) {
      const getFormats = Reflect.get(BarcodeDetectorCtor, 'getSupportedFormats');
      if (typeof getFormats === 'function') {
        const formats: unknown = await getFormats.call(BarcodeDetectorCtor);
        if (Array.isArray(formats) && !formats.includes('qr_code')) {
          return null;
        }
      }
    }

    const detector: unknown = Reflect.construct(BarcodeDetectorCtor, [{ formats: ['qr_code'] }]);
    if (!isObjectRecord(detector) || typeof detector.detect !== 'function') {
      return null;
    }

    const detectBound = detector.detect.bind(detector);
    return {
      detect: async (source: CanvasImageSource): Promise<DecodedQrResult | null> => {
        try {
          const barcodes: unknown = await detectBound(source);
          if (!Array.isArray(barcodes) || barcodes.length === 0) {
            return null;
          }
          const first = barcodes[0];
          if (!isObjectRecord(first) || typeof first.rawValue !== 'string') {
            return null;
          }
          const rawValue = first.rawValue.trim();
          if (rawValue.length === 0) {
            return null;
          }
          const normalizedCode = normalizeScannedAdmissionCode(rawValue);
          if (normalizedCode.length === 0) {
            return null;
          }
          return {
            rawValue,
            normalizedCode,
            corners: parseCornerQuad(first.cornerPoints),
            engine: 'native',
          };
        } catch {
          return null;
        }
      },
    };
  } catch {
    return null;
  }
}

/**
 * Decodes a QR code from an RGBA ImageData buffer using jsQR.
 * Supports inverted QR codes (dark-mode screens / glare) via attemptBoth.
 */
export function decodeQrFromImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  offsetX = 0,
  offsetY = 0,
  scaleX = 1,
  scaleY = 1
): DecodedQrResult | null {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) {
    return null;
  }

  const decoded = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  if (decoded === null || typeof decoded.data !== 'string') {
    return null;
  }

  const rawValue = decoded.data.trim();
  if (rawValue.length === 0) {
    return null;
  }

  const normalizedCode = normalizeScannedAdmissionCode(rawValue);
  if (normalizedCode.length === 0) {
    return null;
  }

  const loc = decoded.location;
  const corners: QrCornerQuad = [
    { x: loc.topLeftCorner.x * scaleX + offsetX, y: loc.topLeftCorner.y * scaleY + offsetY },
    { x: loc.topRightCorner.x * scaleX + offsetX, y: loc.topRightCorner.y * scaleY + offsetY },
    { x: loc.bottomRightCorner.x * scaleX + offsetX, y: loc.bottomRightCorner.y * scaleY + offsetY },
    { x: loc.bottomLeftCorner.x * scaleX + offsetX, y: loc.bottomLeftCorner.y * scaleY + offsetY },
  ];

  return {
    rawValue,
    normalizedCode,
    corners,
    engine: 'jsqr',
  };
}

function decodeCanvasPass(
  source: CanvasImageSource,
  srcX: number,
  srcY: number,
  srcW: number,
  srcH: number,
  maxDim: number,
  workCanvas: HTMLCanvasElement,
  workCtx: CanvasRenderingContext2D
): DecodedQrResult | null {
  if (srcW <= 0 || srcH <= 0) {
    return null;
  }

  const ratio = Math.min(1, maxDim / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * ratio));
  const targetH = Math.max(1, Math.round(srcH * ratio));

  if (workCanvas.width !== targetW || workCanvas.height !== targetH) {
    workCanvas.width = targetW;
    workCanvas.height = targetH;
  }

  workCtx.drawImage(source, srcX, srcY, srcW, srcH, 0, 0, targetW, targetH);
  const imageData = workCtx.getImageData(0, 0, targetW, targetH);
  return decodeQrFromImageData(
    imageData.data,
    imageData.width,
    imageData.height,
    srcX,
    srcY,
    srcW / targetW,
    srcH / targetH
  );
}

/**
 * Decodes a QR code from a live HTMLVideoElement frame.
 * Tries native BarcodeDetector first when supported, then runs a 2-pass jsQR decode:
 *   Pass 1: Full frame scaled <= 800px (catches large / close QR codes quickly)
 *   Pass 2: Center 65% viewfinder ROI at native resolution (catches smaller QR codes on printed sheets)
 */
export async function decodeQrFromVideoFrame(
  videoEl: HTMLVideoElement,
  workCanvas: HTMLCanvasElement,
  workCtx: CanvasRenderingContext2D,
  nativeDetector: NativeQrDetector | null
): Promise<DecodedQrResult | null> {
  if (videoEl.readyState < 2 || videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) {
    return null;
  }

  if (nativeDetector !== null) {
    const nativeHit = await nativeDetector.detect(videoEl);
    if (nativeHit !== null) {
      return nativeHit;
    }
  }

  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;

  // Pass 1: Full frame
  const fullFrameHit = decodeCanvasPass(videoEl, 0, 0, vw, vh, 800, workCanvas, workCtx);
  if (fullFrameHit !== null) {
    return fullFrameHit;
  }

  // Pass 2: Center viewfinder crop (65% of frame) at higher pixel density
  const cropW = Math.round(vw * 0.65);
  const cropH = Math.round(vh * 0.65);
  const cropX = Math.round((vw - cropW) / 2);
  const cropY = Math.round((vh - cropH) / 2);

  return decodeCanvasPass(videoEl, cropX, cropY, cropW, cropH, 720, workCanvas, workCtx);
}

function loadImageElementFromBlob(blob: Blob): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof URL === 'undefined' || typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const objUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve(null);
    };
    img.src = objUrl;
  });
}

/**
 * Decodes a QR code from an uploaded image Blob across all browsers.
 */
export async function decodeQrFromImageBlob(blob: Blob): Promise<DecodedQrResult | null> {
  if (typeof document === 'undefined') {
    return null;
  }

  const nativeDetector = await createNativeQrDetector();

  let source: CanvasImageSource | null = null;
  let naturalW = 0;
  let naturalH = 0;
  let bitmapToClose: ImageBitmap | null = null;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      bitmapToClose = bitmap;
      source = bitmap;
      naturalW = bitmap.width;
      naturalH = bitmap.height;
    } catch {
      bitmapToClose = null;
    }
  }

  if (source === null) {
    const img = await loadImageElementFromBlob(blob);
    if (img !== null && img.naturalWidth > 0 && img.naturalHeight > 0) {
      source = img;
      naturalW = img.naturalWidth;
      naturalH = img.naturalHeight;
    }
  }

  if (source === null || naturalW <= 0 || naturalH <= 0) {
    return null;
  }

  try {
    if (nativeDetector !== null) {
      const nativeHit = await nativeDetector.detect(source);
      if (nativeHit !== null) {
        return nativeHit;
      }
    }

    const workCanvas = document.createElement('canvas');
    const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
    if (workCtx === null) {
      return null;
    }

    // Pass 1: Scaled full image (<= 1200px)
    const scaledHit = decodeCanvasPass(source, 0, 0, naturalW, naturalH, 1200, workCanvas, workCtx);
    if (scaledHit !== null) {
      return scaledHit;
    }

    // Pass 2: Full native resolution (if image was larger than 1200px, up to 2000px)
    if (Math.max(naturalW, naturalH) > 1200) {
      const hiResHit = decodeCanvasPass(source, 0, 0, naturalW, naturalH, 2000, workCanvas, workCtx);
      if (hiResHit !== null) {
        return hiResHit;
      }
    }

    // Pass 3: Center 70% crop for full-page photos
    const cropW = Math.round(naturalW * 0.7);
    const cropH = Math.round(naturalH * 0.7);
    const cropX = Math.round((naturalW - cropW) / 2);
    const cropY = Math.round((naturalH - cropH) / 2);
    return decodeCanvasPass(source, cropX, cropY, cropW, cropH, 1200, workCanvas, workCtx);
  } finally {
    if (bitmapToClose !== null) {
      try {
        bitmapToClose.close();
      } catch {
        // ignore
      }
    }
  }
}
