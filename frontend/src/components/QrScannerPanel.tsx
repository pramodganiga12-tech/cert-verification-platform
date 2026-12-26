import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, CameraDevice } from 'html5-qrcode';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  RefreshCw,
  Image as ImageIcon,
  FileText,
  Keyboard,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { VerificationReport } from '../types/verification';
import { VerificationApiService } from '../services/api';

type ScannerMode = 'camera' | 'image' | 'pdf' | 'manual';

export interface QrScannerPanelProps {
  onVerificationStart: () => void;
  onVerificationComplete: (report: VerificationReport, rawPayload?: string) => void;
  onError: (message: string) => void;
  isLoading: boolean;
  initialMode?: ScannerMode;
  compact?: boolean;
}

// Track active scanner element ID globally to prevent simultaneous camera instances across remounts
let activeGlobalScanner: Html5Qrcode | null = null;

function mapCameraError(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('notallowederror') || lower.includes('permission')) {
    return 'Camera permission was denied. Allow camera access in your browser site settings, then click Retry.';
  }
  if (lower.includes('notfounderror') || lower.includes('no camera') || lower.includes('requested device not found')) {
    return 'No camera device was found on this system. Use QR Image Upload, PDF QR Extraction, or Manual Lookup instead.';
  }
  if (lower.includes('notreadableerror') || lower.includes('track start')) {
    return 'Camera is currently in use by another application or tab. Close the other camera app and try again.';
  }
  if (lower.includes('overconstrainederror')) {
    return 'Selected camera lens is not available on this device. Switch between Rear/Front camera and retry.';
  }
  if (lower.includes('securityerror') || lower.includes('secure context')) {
    return 'Camera access requires a secure HTTPS connection (or http://localhost during local development).';
  }
  return `Unable to start camera scanner: ${raw}`;
}

function checkCameraSupport(): { supported: boolean; reason: string | null } {
  if (typeof window === 'undefined') {
    return { supported: false, reason: 'Camera API is unavailable outside a browser context.' };
  }
  const isLocalhost =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === '[::1]';
  if (!window.isSecureContext && !isLocalhost) {
    return {
      supported: false,
      reason: 'Live camera scanning requires HTTPS (or localhost). Use QR Image Upload or PDF Extraction over HTTP.',
    };
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return {
      supported: false,
      reason: 'This browser does not support camera access (getUserMedia). Use QR Image Upload or Manual Lookup.',
    };
  }
  return { supported: true, reason: null };
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_EXT = /\.(png|jpe?g|webp)$/i;

function isSupportedImageFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/webp') {
    return true;
  }
  return ALLOWED_IMAGE_EXT.test(file.name || '');
}

async function decodeQrClientSideCanvas(file: File): Promise<string | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid or corrupted image file'));
      el.src = objectUrl;
    });

    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const imageData = ctx.getImageData(0, 0, width, height);
    const direct = jsQR(imageData.data, width, height, { inversionAttempts: 'attemptBoth' });
    if (direct?.data) return direct.data;

    // Contrast-stretched binarized grayscale pass for noisy/low-contrast images
    const enhanced = new Uint8ClampedArray(imageData.data.length);
    let minLum = 255;
    let maxLum = 0;
    for (let i = 0; i < imageData.data.length; i += 4) {
      const lum = 0.299 * imageData.data[i] + 0.587 * imageData.data[i + 1] + 0.114 * imageData.data[i + 2];
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
    }
    const threshold = minLum + Math.max(1, maxLum - minLum) * 0.52;
    for (let i = 0; i < imageData.data.length; i += 4) {
      const lum = 0.299 * imageData.data[i] + 0.587 * imageData.data[i + 1] + 0.114 * imageData.data[i + 2];
      const v = lum < threshold ? 0 : 255;
      enhanced[i] = v;
      enhanced[i + 1] = v;
      enhanced[i + 2] = v;
      enhanced[i + 3] = 255;
    }

    const binarized = jsQR(enhanced, width, height, { inversionAttempts: 'attemptBoth' });
    if (binarized?.data) return binarized.data;

    // Bottom-right crop pass for full certificate screenshots
    if (width >= 240 && height >= 240) {
      const sx = Math.floor(width * 0.6);
      const sy = Math.floor(height * 0.55);
      const cw = width - sx;
      const ch = height - sy;
      const crop = ctx.getImageData(sx, sy, cw, ch);
      const croppedHit = jsQR(crop.data, cw, ch, { inversionAttempts: 'attemptBoth' });
      if (croppedHit?.data) return croppedHit.data;
    }

    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const QrScannerPanel: React.FC<QrScannerPanelProps> = ({
  onVerificationStart,
  onVerificationComplete,
  onError,
  isLoading,
  initialMode = 'camera',
  compact = false,
}) => {
  const rawId = useId();
  const scannerElementId = `certtrust-qr-reader-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const fileDecodeElementId = `certtrust-qr-file-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const [mode, setMode] = useState<ScannerMode>(initialMode);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const [isStarting, setIsStarting] = useState<boolean>(false);
  const [localStatus, setLocalStatus] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [lastDecoded, setLastDecoded] = useState<string | null>(null);
  const [manualPayload, setManualPayload] = useState<string>('');
  const [isDecodingFile, setIsDecodingFile] = useState<boolean>(false);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const mountedRef = useRef<boolean>(true);
  const busyRef = useRef<boolean>(false);
  const lastScanRef = useRef<{ text: string; time: number }>({ text: '', time: 0 });

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;

    if (instance) {
      if (activeGlobalScanner === instance) {
        activeGlobalScanner = null;
      }
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
      } catch {
        // Stream may already be ended by browser permission revoke or tab switch
      }
      try {
        instance.clear();
      } catch {
        // Ignore DOM clear error during unmount
      }
    }

    if (mountedRef.current) {
      setIsCameraActive(false);
      setIsStarting(false);
    }
  }, []);

  const verifyDecodedPayload = useCallback(
    async (payload: string) => {
      const clean = payload.trim();
      if (!clean) {
        setLocalError('Scanned QR payload is empty.');
        return;
      }

      setLocalError(null);
      setLastDecoded(clean);
      setLocalStatus('QR detected — verifying against central verification engine...');
      onVerificationStart();

      try {
        const report = await VerificationApiService.verifyByQR(clean);
        if (mountedRef.current) {
          setLocalStatus('Verification complete.');
        }
        onVerificationComplete(report, clean);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Verification request failed.';
        if (mountedRef.current) {
          setLocalStatus(null);
          setLocalError(message);
        }
        onError(message);
      }
    },
    [onError, onVerificationComplete, onVerificationStart]
  );

  const startCamera = useCallback(
    async (overrideFacing?: 'environment' | 'user', overrideCameraId?: string) => {
      if (busyRef.current) return;
      const support = checkCameraSupport();
      if (!support.supported) {
        setLocalError(support.reason);
        onError(support.reason || 'Camera unavailable');
        return;
      }

      busyRef.current = true;
      setLocalError(null);
      setLocalStatus('Requesting camera access...');
      setIsStarting(true);

      try {
        // Stop any existing local or global camera instance before starting a new one
        await stopCamera();
        if (activeGlobalScanner) {
          try {
            if (activeGlobalScanner.isScanning) {
              await activeGlobalScanner.stop();
            }
            activeGlobalScanner.clear();
          } catch {
            // Best-effort cleanup of stale instance
          }
          activeGlobalScanner = null;
        }

        if (!mountedRef.current) return;

        const containerEl = document.getElementById(scannerElementId);
        if (!containerEl) {
          throw new Error('Scanner viewport element is not ready. Please try again.');
        }

        const targetFacing = overrideFacing ?? facingMode;
        const targetCameraId = overrideCameraId !== undefined ? overrideCameraId : selectedCameraId;

        const html5Qr = new Html5Qrcode(scannerElementId, { verbose: false });
        scannerRef.current = html5Qr;
        activeGlobalScanner = html5Qr;

        const cameraConstraint: string | MediaTrackConstraints = targetCameraId
          ? targetCameraId
          : { facingMode: targetFacing };

        const qrConfig = {
          fps: 10,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
            const size = Math.max(160, Math.min(280, Math.floor(minEdge * 0.72)));
            return { width: size, height: size };
          },
          aspectRatio: 1.0,
        };

        await html5Qr.start(
          cameraConstraint,
          qrConfig,
          async (decodedText: string) => {
            const now = Date.now();
            if (
              decodedText === lastScanRef.current.text &&
              now - lastScanRef.current.time < 2500
            ) {
              return;
            }
            lastScanRef.current = { text: decodedText, time: now };
            await stopCamera();
            await verifyDecodedPayload(decodedText);
          },
          () => {
            // Per-frame scan miss is normal while aligning the QR code
          }
        );

        // Enumerate devices after permission grant so labels are populated
        try {
          const devices = await Html5Qrcode.getCameras();
          if (mountedRef.current && Array.isArray(devices)) {
            setCameras(devices);
          }
        } catch {
          // Camera enumeration optional
        }

        if (mountedRef.current) {
          setIsCameraActive(true);
          setIsStarting(false);
          setLocalStatus('Camera active — align certificate QR code inside the frame.');
        }
      } catch (err: unknown) {
        await stopCamera();
        const message = mapCameraError(err);
        if (mountedRef.current) {
          setLocalStatus(null);
          setLocalError(message);
        }
        onError(message);
      } finally {
        busyRef.current = false;
      }
    },
    [facingMode, onError, scannerElementId, selectedCameraId, stopCamera, verifyDecodedPayload]
  );

  // Stop active camera stream when switching away from camera mode or unmounting
  useEffect(() => {
    if (mode !== 'camera') {
      void stopCamera();
    }
  }, [mode, stopCamera]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void stopCamera();
    };
  }, [stopCamera]);

  const handleToggleFacing = async () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    setSelectedCameraId('');
    if (isCameraActive) {
      await startCamera(nextFacing, '');
    }
  };

  const handleCameraSelect = async (cameraId: string) => {
    setSelectedCameraId(cameraId);
    if (isCameraActive) {
      await startCamera(facingMode, cameraId);
    }
  };

  const handleQrImageUpload = async (file: File) => {
    if (!file || file.size === 0) {
      const msg = 'Uploaded QR image file is empty. Please select a valid PNG, JPG, or WebP image.';
      setLocalError(msg);
      onError(msg);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      const msg = 'Image file exceeds the 10 MB upload limit. Please upload a smaller QR image.';
      setLocalError(msg);
      onError(msg);
      return;
    }
    if (!isSupportedImageFile(file)) {
      const msg = 'Unsupported file format. Please upload a PNG, JPG, JPEG, or WebP image containing a QR code.';
      setLocalError(msg);
      onError(msg);
      return;
    }

    setLocalError(null);
    setLocalStatus('Decoding QR code from uploaded image...');
    setIsDecodingFile(true);

    try {
      // Pass 1: Client-side offscreen canvas multi-pass jsQR (supports PNG, JPG, JPEG, WebP)
      let decoded: string | null = null;
      let imageCorrupted = false;
      try {
        decoded = await decodeQrClientSideCanvas(file);
      } catch {
        imageCorrupted = true;
      }

      // Pass 2: Client-side html5-qrcode file decoder fallback
      if (!decoded && !imageCorrupted) {
        const tempScanner = new Html5Qrcode(fileDecodeElementId, { verbose: false });
        try {
          decoded = await tempScanner.scanFile(file, false);
        } catch {
          decoded = null;
        } finally {
          try {
            tempScanner.clear();
          } catch {
            // Ignore DOM cleanup issue
          }
        }
      }

      if (decoded) {
        await verifyDecodedPayload(decoded);
        return;
      }

      // Pass 3: Server-side multi-pass fallback for PNG and JPG/JPEG images
      const lowerName = (file.name || '').toLowerCase();
      const mime = (file.type || '').toLowerCase();
      const canUseServerFallback =
        mime === 'image/png' ||
        mime === 'image/jpeg' ||
        mime === 'image/jpg' ||
        lowerName.endsWith('.png') ||
        lowerName.endsWith('.jpg') ||
        lowerName.endsWith('.jpeg');

      if (canUseServerFallback) {
        setLocalStatus('Running enhanced multi-pass server QR decoder...');
        onVerificationStart();
        const report = await VerificationApiService.verifyByQRImage(file);
        if (mountedRef.current) {
          setLocalStatus('QR image verified via enhanced decoder.');
        }
        onVerificationComplete(report, file.name);
        return;
      }

      throw new Error(
        imageCorrupted
          ? 'Uploaded image appears corrupted or unreadable.'
          : 'No readable QR code was found in the uploaded WebP image. Try a clearer crop or PNG/JPG export.'
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to decode QR code from image.';
      if (mountedRef.current) {
        setLocalStatus(null);
        setLocalError(message);
      }
      onError(message);
    } finally {
      if (mountedRef.current) {
        setIsDecodingFile(false);
      }
    }
  };

  const handlePdfUpload = async (file: File) => {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      const msg = 'Please upload a valid PDF certificate document (.pdf).';
      setLocalError(msg);
      onError(msg);
      return;
    }

    setLocalError(null);
    setLocalStatus(`Extracting QR code & checking byte-level integrity for ${file.name}...`);
    setIsDecodingFile(true);
    onVerificationStart();

    try {
      const report = await VerificationApiService.verifyByPDF(file);
      if (mountedRef.current) {
        setLocalStatus('PDF QR extraction and byte-level verification complete.');
      }
      onVerificationComplete(report, file.name);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'PDF QR extraction failed.';
      if (mountedRef.current) {
        setLocalStatus(null);
        setLocalError(message);
      }
      onError(message);
    } finally {
      if (mountedRef.current) {
        setIsDecodingFile(false);
      }
    }
  };

  const handleManualSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!manualPayload.trim()) {
      const msg = 'Enter a verification URL, QR token, certificate number, or SHA-256 hash.';
      setLocalError(msg);
      onError(msg);
      return;
    }
    await verifyDecodedPayload(manualPayload);
  };

  const modes: { id: ScannerMode; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'camera', label: 'Live Camera', icon: Camera },
    { id: 'image', label: 'QR Image', icon: ImageIcon },
    { id: 'pdf', label: 'PDF QR Extract', icon: FileText },
    { id: 'manual', label: 'Manual Lookup', icon: Keyboard },
  ];

  return (
    <div className="space-y-4 font-sans">
      {/* Off-screen scratch node (not display:none) required by Html5Qrcode.scanFile */}
      <div
        id={fileDecodeElementId}
        className="sr-only pointer-events-none"
        aria-hidden="true"
      />

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1 bg-glass-input border border-glass rounded-2xl">
        {modes.map((item) => {
          const Icon = item.icon;
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setMode(item.id);
                setLocalError(null);
              }}
              className={`flex items-center justify-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                active
                  ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
                  : 'border border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Inline Status / Error Banner */}
      {localError && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl flex items-start space-x-2.5 text-rose-300 text-xs">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{localError}</span>
        </div>
      )}

      {localStatus && !localError && (
        <div className="p-3 bg-cyan-500/10 border border-cyan-500/30 rounded-xl flex items-center space-x-2.5 text-cyan-300 text-xs font-mono">
          {isLoading || isStarting || isDecodingFile ? (
            <Loader2 className="w-4 h-4 animate-spin shrink-0 text-cyan-400" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          )}
          <span className="truncate">{localStatus}</span>
        </div>
      )}

      {/* Mode 1: Live Camera Scanner */}
      {mode === 'camera' && (
        <div className="space-y-4">
          <div
            className={`relative mx-auto w-full ${
              compact ? 'max-w-sm' : 'max-w-md'
            } min-h-[260px] rounded-2xl border-2 border-dashed border-emerald-500/40 bg-slate-950/90 overflow-hidden flex flex-col items-center justify-center`}
          >
            <div id={scannerElementId} className="w-full" />

            {!isCameraActive && !isStarting && (
              <div className="p-6 text-center space-y-2 pointer-events-none">
                <Camera className="w-12 h-12 text-emerald-400/50 mx-auto" />
                <p className="text-xs text-slate-200 font-semibold">Camera Scanner Ready</p>
                <p className="text-[11px] text-slate-400 font-mono">
                  Click &quot;Start Camera&quot; to scan a physical degree or screen QR code.
                </p>
              </div>
            )}

            {isStarting && (
              <div className="p-6 text-center space-y-2">
                <Loader2 className="w-8 h-8 text-emerald-400 animate-spin mx-auto" />
                <p className="text-xs text-slate-300 font-mono">Initializing camera stream...</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {!isCameraActive ? (
              <button
                type="button"
                onClick={() => void startCamera()}
                disabled={isStarting || isLoading}
                className="px-5 py-2.5 bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-600 text-black font-bold text-xs rounded-xl flex items-center space-x-2 disabled:opacity-50"
              >
                <Camera className="w-4 h-4" />
                <span>Start Camera</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void stopCamera()}
                className="px-5 py-2.5 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 font-semibold text-xs rounded-xl flex items-center space-x-2"
              >
                <CameraOff className="w-4 h-4" />
                <span>Stop Camera</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleToggleFacing()}
              disabled={isStarting}
              className="px-4 py-2.5 btn-glass text-slate-200 text-xs font-semibold rounded-xl flex items-center space-x-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{facingMode === 'environment' ? 'Use Front Camera' : 'Use Rear Camera'}</span>
            </button>

            {cameras.length > 1 && (
              <select
                value={selectedCameraId}
                onChange={(e) => void handleCameraSelect(e.target.value)}
                className="bg-glass-input border border-glass rounded-xl px-3 py-2 text-xs text-slate-200"
              >
                <option value="">Auto ({facingMode})</option>
                {cameras.map((cam) => (
                  <option key={cam.id} value={cam.id}>
                    {cam.label || `Camera ${cam.id.slice(0, 6)}`}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}

      {/* Mode 2: QR Image Upload */}
      {mode === 'image' && (
        <label className="block border-2 border-dashed border-glass hover:border-emerald-400/50 bg-glass-input rounded-2xl p-8 text-center cursor-pointer transition-all">
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleQrImageUpload(file);
              e.target.value = '';
            }}
          />
          <ImageIcon className="w-10 h-10 text-emerald-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-200">
            {isDecodingFile ? 'Decoding QR image...' : 'Upload QR Code Image (PNG / JPG / WebP)'}
          </p>
          <p className="text-xs text-slate-400 mt-1 font-mono">
            Supports PNG, JPG, JPEG, and WebP with client-side multi-pass decoding and server fallback for PNG/JPEG.
          </p>
        </label>
      )}

      {/* Mode 3: PDF QR Extraction + Byte Integrity Check */}
      {mode === 'pdf' && (
        <label className="block border-2 border-dashed border-glass hover:border-cyan-400/50 bg-glass-input rounded-2xl p-8 text-center cursor-pointer transition-all">
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handlePdfUpload(file);
              e.target.value = '';
            }}
          />
          <FileText className="w-10 h-10 text-cyan-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-200">
            {isDecodingFile ? 'Extracting QR & checking PDF integrity...' : 'Upload Certificate PDF to Extract QR'}
          </p>
          <p className="text-xs text-slate-400 mt-1 font-mono">
            Automatically extracts embedded QR token AND verifies exact PDF byte-level SHA-256 integrity.
          </p>
        </label>
      )}

      {/* Mode 4: Manual Certificate ID / Token / QR URL */}
      {mode === 'manual' && (
        <div className="space-y-3">
          <textarea
            rows={4}
            value={manualPayload}
            onChange={(e) => setManualPayload(e.target.value)}
            placeholder="Paste verification URL (https://.../verify?token=...), opaque token, certificate number, or SHA-256 hash..."
            className="w-full bg-glass-input border border-glass focus:border-emerald-500 rounded-xl p-3.5 text-xs text-slate-100 placeholder-slate-500 font-mono"
          />
          <button
            type="button"
            onClick={() => void handleManualSubmit()}
            disabled={isLoading || !manualPayload.trim()}
            className="w-full py-3 bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-600 text-black font-bold text-xs rounded-xl flex items-center justify-center space-x-2 disabled:opacity-50"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifying Credential...</span>
              </>
            ) : (
              <>
                <span>Verify Certificate Payload</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      )}

      {/* Last Decoded Readout & Zero-Trust Note */}
      {lastDecoded && (
        <div className="p-2.5 bg-slate-950/70 border border-slate-800 rounded-xl text-[10px] font-mono text-slate-400 truncate">
          Last scanned: <span className="text-cyan-300">{lastDecoded}</span>
        </div>
      )}

      <div className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-500/20 flex items-start space-x-2 text-[11px] text-slate-400">
        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
        <span>
          A readable QR code only identifies the certificate record; uploaded PDFs must also pass byte-level SHA-256 integrity checks.
        </span>
      </div>
    </div>
  );
};
