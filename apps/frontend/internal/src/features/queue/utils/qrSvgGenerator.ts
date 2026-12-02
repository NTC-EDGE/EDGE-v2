import qrcode from 'qrcode-generator';

export interface QrMatrixData {
  moduleCount: number;
  isDark: (row: number, col: number) => boolean;
}

/**
 * Generates an ISO/IEC 18004 QR code matrix for the provided payload string.
 */
export function createQrMatrix(value: string): QrMatrixData {
  const payload = value.trim().length > 0 ? value.trim() : 'NTC-VERIFY';
  const qr = qrcode(0, 'M');
  qr.addData(payload);
  qr.make();
  const moduleCount = qr.getModuleCount();
  return {
    moduleCount,
    isDark: (row: number, col: number) => qr.isDark(row, col),
  };
}

/**
 * Generates a real, scannable, crisp vector SVG QR code with a 4-module white quiet zone.
 */
export function generateScannableQrSvg(value: string, quietZoneModules = 4): string {
  const { moduleCount, isDark } = createQrMatrix(value);
  const margin = Math.max(2, quietZoneModules);
  const totalSize = moduleCount + margin * 2;
  const pathParts: string[] = [];

  for (let row = 0; row < moduleCount; row++) {
    for (let col = 0; col < moduleCount; col++) {
      if (isDark(row, col)) {
        const x = col + margin;
        const y = row + margin;
        pathParts.push(`M${x},${y}h1v1h-1z`);
      }
    }
  }

  return `<svg width="100%" height="100%" viewBox="0 0 ${totalSize} ${totalSize}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" style="display: block;"><rect width="${totalSize}" height="${totalSize}" fill="#ffffff" /><path d="${pathParts.join('')}" fill="#000000" /></svg>`;
}
