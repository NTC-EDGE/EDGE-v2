export {
  createNativeQrDetector,
  decodeQrFromImageBlob,
  decodeQrFromVideoFrame,
  normalizeScannedAdmissionCode,
  normalizeScannedAdmissionCode as normalizeScannedVerificationCode,
} from '../../features/schedule/utils/qrDecoder';

export type {
  DecodedQrResult,
  NativeQrDetector,
  QrCornerPoint,
  QrCornerQuad,
} from '../../features/schedule/utils/qrDecoder';

export { useWebCameraQrScanner } from '../../features/schedule/hooks/useWebCameraQrScanner';
export type {
  CameraDeviceOption,
  UseWebCameraQrScannerOptions,
} from '../../features/schedule/hooks/useWebCameraQrScanner';
