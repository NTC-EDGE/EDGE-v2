import {
  decodeQrFromImageData,
  normalizeScannedAdmissionCode,
} from './qrDecoder';
import {
  createQrMatrix,
  generateScannableQrSvg,
} from '../../queue/utils/qrSvgGenerator';

function rasterizeQrToRgba(
  payload: string,
  options: {
    modulePixels?: number;
    marginModules?: number;
    inverted?: boolean;
    padLeftPx?: number;
    padTopPx?: number;
    padRightPx?: number;
    padBottomPx?: number;
  } = {}
): { data: Uint8ClampedArray; width: number; height: number } {
  const modulePixels = options.modulePixels ?? 8;
  const marginModules = options.marginModules ?? 4;
  const inverted = options.inverted ?? false;
  const padLeftPx = options.padLeftPx ?? 0;
  const padTopPx = options.padTopPx ?? 0;
  const padRightPx = options.padRightPx ?? 0;
  const padBottomPx = options.padBottomPx ?? 0;

  const { moduleCount, isDark } = createQrMatrix(payload);
  const qrSizePx = (moduleCount + marginModules * 2) * modulePixels;
  const width = qrSizePx + padLeftPx + padRightPx;
  const height = qrSizePx + padTopPx + padBottomPx;
  const data = new Uint8ClampedArray(width * height * 4);

  const bgVal = inverted ? 16 : 255;
  const fgVal = inverted ? 245 : 0;

  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    data[idx] = bgVal;
    data[idx + 1] = bgVal;
    data[idx + 2] = bgVal;
    data[idx + 3] = 255;
  }

  for (let row = 0; row < moduleCount; row++) {
    for (let col = 0; col < moduleCount; col++) {
      if (!isDark(row, col)) continue;
      const startX = padLeftPx + (col + marginModules) * modulePixels;
      const startY = padTopPx + (row + marginModules) * modulePixels;
      for (let dy = 0; dy < modulePixels; dy++) {
        for (let dx = 0; dx < modulePixels; dx++) {
          const px = startX + dx;
          const py = startY + dy;
          const idx = (py * width + px) * 4;
          data[idx] = fgVal;
          data[idx + 1] = fgVal;
          data[idx + 2] = fgVal;
          data[idx + 3] = 255;
        }
      }
    }
  }

  return { data, width, height };
}

describe('normalizeScannedAdmissionCode', () => {
  it('returns trimmed NTC-VERIFY code directly', () => {
    expect(normalizeScannedAdmissionCode('  NTC-VERIFY-A1B2C3D4E5F6 \n')).toBe(
      'NTC-VERIFY-A1B2C3D4E5F6'
    );
  });

  it('extracts code parameter from verification URLs', () => {
    expect(
      normalizeScannedAdmissionCode(
        'https://edge.ntc.gov.ph/verify?code=NTC-VERIFY-998877665544&src=slip'
      )
    ).toBe('NTC-VERIFY-998877665544');
  });

  it('extracts code from JSON QR payloads', () => {
    expect(
      normalizeScannedAdmissionCode('{"qrVerificationCode":"NTC-VERIFY-112233445566"}')
    ).toBe('NTC-VERIFY-112233445566');
  });

  it('extracts embedded NTC-VERIFY code from multiline text', () => {
    expect(
      normalizeScannedAdmissionCode('NTC ADMISSION SLIP\nCode: ntc-verify-deadbeef1234\nVenue: R07')
    ).toBe('NTC-VERIFY-DEADBEEF1234');
  });

  it('preserves form/control numbers when no NTC-VERIFY prefix is present', () => {
    expect(normalizeScannedAdmissionCode('ADM-2026-0042')).toBe('ADM-2026-0042');
  });
});

describe('generateScannableQrSvg', () => {
  it('generates distinct scannable vector SVGs per code', () => {
    const svgA = generateScannableQrSvg('NTC-VERIFY-AAAA1111BBBB');
    const svgB = generateScannableQrSvg('NTC-VERIFY-CCCC2222DDDD');

    expect(svgA).toContain('<svg');
    expect(svgA).toContain('fill="#ffffff"');
    expect(svgA).toContain('fill="#000000"');
    expect(svgA).not.toEqual(svgB);
  });
});

describe('decodeQrFromImageData (jsQR end-to-end)', () => {
  it('decodes a standard black-on-white Admission Slip QR code with corner coordinates', () => {
    const expectedCode = 'NTC-VERIFY-A1B2C3D4E5F6';
    const frame = rasterizeQrToRgba(expectedCode, { modulePixels: 6, marginModules: 4 });

    const result = decodeQrFromImageData(frame.data, frame.width, frame.height);
    expect(result).not.toBeNull();
    expect(result?.normalizedCode).toBe(expectedCode);
    expect(result?.engine).toBe('jsqr');
    expect(result?.corners).not.toBeNull();
  });

  it('decodes an inverted dark-mode QR code displayed on a mobile screen', () => {
    const expectedCode = 'NTC-VERIFY-DARKMODE2026';
    const frame = rasterizeQrToRgba(expectedCode, {
      modulePixels: 6,
      marginModules: 4,
      inverted: true,
    });

    const result = decodeQrFromImageData(frame.data, frame.width, frame.height);
    expect(result).not.toBeNull();
    expect(result?.normalizedCode).toBe(expectedCode);
  });

  it('decodes a URL-encoded QR code embedded inside a wider camera frame and maps corners', () => {
    const expectedCode = 'NTC-VERIFY-CAMERAFRAME99';
    const frame = rasterizeQrToRgba(`https://edge.ntc.gov.ph/verify?code=${expectedCode}`, {
      modulePixels: 5,
      marginModules: 4,
      padLeftPx: 100,
      padTopPx: 80,
      padRightPx: 100,
      padBottomPx: 80,
    });

    const result = decodeQrFromImageData(frame.data, frame.width, frame.height, 20, 10, 2, 2);
    expect(result).not.toBeNull();
    expect(result?.normalizedCode).toBe(expectedCode);
    expect(result?.corners).not.toBeNull();
    if (result?.corners !== null && result?.corners !== undefined) {
      expect(result.corners[0].x).toBeGreaterThan(200);
      expect(result.corners[0].y).toBeGreaterThan(160);
    }
  });
});
