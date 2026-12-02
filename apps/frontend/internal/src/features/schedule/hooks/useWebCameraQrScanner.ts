import { useState, useRef, useCallback, useEffect } from 'react';
import { Platform } from 'react-native';
import {
  createNativeQrDetector,
  decodeQrFromVideoFrame,
  NativeQrDetector,
  QrCornerQuad,
} from '../utils/qrDecoder';

export interface CameraDeviceOption {
  deviceId: string;
  label: string;
}

export interface UseWebCameraQrScannerOptions {
  hostElementId: string;
  onQrDetected: (normalizedCode: string) => void;
}

const FRAME_SCAN_INTERVAL_MS = 100;
const DETECTION_FLASH_MS = 240;

function extractMediaErrorMessage(err: unknown): string {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return 'Camera access requires a secure HTTPS connection (or localhost). Use "Scan QR Image" or manual code input below.';
  }
  if (err instanceof Error) {
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      return 'Camera permission was denied. Please allow camera access in your browser address bar and try again.';
    }
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return 'No camera was detected on this device. You can upload a QR image or use a USB scanner / manual code below.';
    }
    if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
      return 'Your camera is currently in use by another application. Close other camera apps and try again.';
    }
  }
  return 'Unable to access camera. Check browser permissions, or use "Scan QR Image" / manual code input below.';
}

function drawDetectedQuad(
  overlayCanvas: HTMLCanvasElement,
  videoEl: HTMLVideoElement,
  corners: QrCornerQuad
): void {
  const ctx = overlayCanvas.getContext('2d');
  if (ctx === null) return;

  const displayW = videoEl.clientWidth;
  const displayH = videoEl.clientHeight;
  const videoW = videoEl.videoWidth;
  const videoH = videoEl.videoHeight;
  if (displayW <= 0 || displayH <= 0 || videoW <= 0 || videoH <= 0) {
    return;
  }

  overlayCanvas.width = displayW;
  overlayCanvas.height = displayH;
  ctx.clearRect(0, 0, displayW, displayH);

  // Account for object-fit: cover scaling & centering
  const scale = Math.max(displayW / videoW, displayH / videoH);
  const renderedW = videoW * scale;
  const renderedH = videoH * scale;
  const offsetX = (displayW - renderedW) / 2;
  const offsetY = (displayH - renderedH) / 2;

  const mapPt = (pt: { x: number; y: number }) => ({
    x: pt.x * scale + offsetX,
    y: pt.y * scale + offsetY,
  });

  const p0 = mapPt(corners[0]);
  const p1 = mapPt(corners[1]);
  const p2 = mapPt(corners[2]);
  const p3 = mapPt(corners[3]);

  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.closePath();

  ctx.fillStyle = 'rgba(34, 197, 94, 0.22)';
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = '#22C55E';
  ctx.stroke();
}

export function useWebCameraQrScanner({
  hostElementId,
  onQrDetected,
}: UseWebCameraQrScannerOptions) {
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [isQrDetectedFlash, setIsQrDetectedFlash] = useState(false);
  const [cameraStatusMessage, setCameraStatusMessage] = useState<string | null>(null);
  const [availableCameras, setAvailableCameras] = useState<CameraDeviceOption[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [streamVersion, setStreamVersion] = useState(0);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const mountRafIdRef = useRef<number | null>(null);
  const detectionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDecodingFrameRef = useRef(false);
  const hasDetectedRef = useRef(false);
  const lastFrameTimeRef = useRef(0);
  const onQrDetectedRef = useRef(onQrDetected);

  useEffect(() => {
    onQrDetectedRef.current = onQrDetected;
  }, [onQrDetected]);

  const stopCamera = useCallback(() => {
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (mountRafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(mountRafIdRef.current);
      mountRafIdRef.current = null;
    }
    if (detectionTimeoutRef.current !== null) {
      clearTimeout(detectionTimeoutRef.current);
      detectionTimeoutRef.current = null;
    }

    isDecodingFrameRef.current = false;
    hasDetectedRef.current = false;

    if (mediaStreamRef.current !== null) {
      const tracks = mediaStreamRef.current.getTracks();
      for (const track of tracks) {
        try {
          track.stop();
        } catch {
          // ignore track cleanup errors
        }
      }
      mediaStreamRef.current = null;
    }

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const host = document.getElementById(hostElementId);
      if (host !== null) {
        host.innerHTML = '';
      }
    }

    setIsCameraActive(false);
    setIsStartingCamera(false);
    setIsQrDetectedFlash(false);
  }, [hostElementId]);

  const refreshVideoDevices = useCallback(async (currentStream: MediaStream) => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') {
      return;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs: CameraDeviceOption[] = [];
      let index = 1;
      for (const dev of devices) {
        if (dev.kind === 'videoinput' && dev.deviceId.trim().length > 0) {
          videoInputs.push({
            deviceId: dev.deviceId,
            label: dev.label.trim().length > 0 ? dev.label.trim() : `Camera ${index}`,
          });
          index++;
        }
      }
      setAvailableCameras(videoInputs);

      const activeTrack = currentStream.getVideoTracks()[0];
      const trackSettings = activeTrack !== undefined ? activeTrack.getSettings() : undefined;
      if (trackSettings !== undefined && typeof trackSettings.deviceId === 'string' && trackSettings.deviceId.length > 0) {
        setActiveDeviceId(trackSettings.deviceId);
      } else if (videoInputs.length > 0) {
        setActiveDeviceId(videoInputs[0].deviceId);
      }
    } catch {
      // ignore enumeration errors
    }
  }, []);

  const acquireCameraStream = useCallback(async (preferredDeviceId?: string): Promise<MediaStream> => {
    const mediaDevices = navigator.mediaDevices;

    if (typeof preferredDeviceId === 'string' && preferredDeviceId.trim().length > 0) {
      try {
        return await mediaDevices.getUserMedia({
          video: {
            deviceId: { exact: preferredDeviceId.trim() },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        // Fallback below if selected device constraints fail
      }
    }

    try {
      return await mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
    } catch {
      // Final fallback for webcams that reject facingMode or HD constraints
      return await mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
    }
  }, []);

  const startCamera = useCallback(
    async (preferredDeviceId?: string) => {
      if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.mediaDevices) {
        setCameraStatusMessage(
          'Live camera streaming is unavailable in this environment. Use "Scan QR Image" or manual code input below.'
        );
        return;
      }

      stopCamera();
      setIsStartingCamera(true);
      setCameraStatusMessage('Requesting camera access...');

      try {
        const stream = await acquireCameraStream(preferredDeviceId);
        mediaStreamRef.current = stream;
        hasDetectedRef.current = false;
        isDecodingFrameRef.current = false;
        setIsQrDetectedFlash(false);
        setCameraStatusMessage(null);
        setIsStartingCamera(false);
        setIsCameraActive(true);
        setStreamVersion((v) => v + 1);
        void refreshVideoDevices(stream);
      } catch (err: unknown) {
        setIsStartingCamera(false);
        setIsCameraActive(false);
        setCameraStatusMessage(extractMediaErrorMessage(err));
      }
    },
    [acquireCameraStream, refreshVideoDevices, stopCamera]
  );

  const switchCamera = useCallback(() => {
    if (availableCameras.length < 2) {
      return;
    }
    const currentIndex = availableCameras.findIndex((c) => c.deviceId === activeDeviceId);
    const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % availableCameras.length : 0;
    const nextCam = availableCameras[nextIndex];
    if (nextCam !== undefined) {
      void startCamera(nextCam.deviceId);
    }
  }, [activeDeviceId, availableCameras, startCamera]);

  // Mount <video>, overlay <canvas>, and start non-overlapping rAF QR scan loop once camera is active
  useEffect(() => {
    if (Platform.OS !== 'web' || !isCameraActive || mediaStreamRef.current === null) {
      return;
    }

    let cancelled = false;
    const stream = mediaStreamRef.current;

    const attachAndStartLoop = () => {
      if (cancelled || typeof document === 'undefined') return;
      const host = document.getElementById(hostElementId);
      if (host === null) {
        mountRafIdRef.current = requestAnimationFrame(attachAndStartLoop);
        return;
      }

      host.innerHTML = '';
      host.style.position = 'relative';

      const videoEl = document.createElement('video');
      videoEl.setAttribute('playsinline', 'true');
      videoEl.setAttribute('autoplay', 'true');
      videoEl.playsInline = true;
      videoEl.autoplay = true;
      videoEl.muted = true;
      videoEl.srcObject = stream;
      videoEl.style.width = '100%';
      videoEl.style.height = '100%';
      videoEl.style.objectFit = 'cover';
      videoEl.style.borderRadius = '12px';
      videoEl.style.display = 'block';
      host.appendChild(videoEl);

      const overlayCanvas = document.createElement('canvas');
      overlayCanvas.style.position = 'absolute';
      overlayCanvas.style.top = '0';
      overlayCanvas.style.left = '0';
      overlayCanvas.style.width = '100%';
      overlayCanvas.style.height = '100%';
      overlayCanvas.style.pointerEvents = 'none';
      overlayCanvas.style.borderRadius = '12px';
      host.appendChild(overlayCanvas);

      void videoEl.play().catch(() => {
        // Autoplay promise may reject silently if interrupted on unmount
      });

      const workCanvas = document.createElement('canvas');
      const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
      if (workCtx === null) {
        setCameraStatusMessage('Unable to initialize browser canvas for QR decoding.');
        return;
      }

      let nativeDetector: NativeQrDetector | null = null;
      void createNativeQrDetector().then((det) => {
        if (!cancelled) {
          nativeDetector = det;
        }
      });

      lastFrameTimeRef.current = 0;

      const scanFrame = (timestamp: number) => {
        if (cancelled || hasDetectedRef.current) {
          return;
        }

        if (
          !isDecodingFrameRef.current &&
          timestamp - lastFrameTimeRef.current >= FRAME_SCAN_INTERVAL_MS &&
          videoEl.readyState >= 2 &&
          videoEl.videoWidth > 0 &&
          videoEl.videoHeight > 0
        ) {
          lastFrameTimeRef.current = timestamp;
          isDecodingFrameRef.current = true;

          void decodeQrFromVideoFrame(videoEl, workCanvas, workCtx, nativeDetector)
            .then((result) => {
              isDecodingFrameRef.current = false;
              if (cancelled || hasDetectedRef.current) {
                return;
              }
              if (result !== null) {
                hasDetectedRef.current = true;
                setIsQrDetectedFlash(true);
                if (result.corners !== null) {
                  drawDetectedQuad(overlayCanvas, videoEl, result.corners);
                }

                const detectedCode = result.normalizedCode;
                detectionTimeoutRef.current = setTimeout(() => {
                  if (cancelled) return;
                  stopCamera();
                  onQrDetectedRef.current(detectedCode);
                }, DETECTION_FLASH_MS);
              }
            })
            .catch(() => {
              isDecodingFrameRef.current = false;
            });
        }

        if (!cancelled && !hasDetectedRef.current) {
          rafIdRef.current = requestAnimationFrame(scanFrame);
        }
      };

      rafIdRef.current = requestAnimationFrame(scanFrame);
    };

    mountRafIdRef.current = requestAnimationFrame(attachAndStartLoop);

    return () => {
      cancelled = true;
      if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (mountRafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(mountRafIdRef.current);
        mountRafIdRef.current = null;
      }
      if (detectionTimeoutRef.current !== null) {
        clearTimeout(detectionTimeoutRef.current);
        detectionTimeoutRef.current = null;
      }
    };
  }, [hostElementId, isCameraActive, stopCamera, streamVersion]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  return {
    isCameraActive,
    isStartingCamera,
    isQrDetectedFlash,
    cameraStatusMessage,
    setCameraStatusMessage,
    availableCameras,
    activeDeviceId,
    startCamera,
    stopCamera,
    switchCamera,
  };
}
