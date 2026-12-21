import { useEffect, useId, useRef, useState } from 'react';
import { Camera, CameraOff, Keyboard, Loader2 } from 'lucide-react';
import { unlockAudio } from '../lib/sound';

export default function QrScannerBox({
  onScan,
  disabled = false,
  allowManual = true,
}) {
  const rawId = useId();
  const readerId = `cees-qr-reader-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const [cameraActive, setCameraActive] = useState(false);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [camError, setCamError] = useState('');
  const [manualInput, setManualInput] = useState('');

  const scannerRef = useRef(null);
  const lifecycleRef = useRef(Promise.resolve());
  const onScanRef = useRef(onScan);
  const disabledRef = useRef(disabled);
  const lastScanRef = useRef({ text: '', time: 0 });

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  useEffect(() => {
    if (!cameraActive || disabled) return;

    let cancelled = false;
    let started = false;
    let html5QrCode = null;
    let stopPromise = null;

    const stopAndClear = (instance) => {
      if (!instance) return Promise.resolve();
      if (!stopPromise) {
        const clearSafe = () => {
          try {
            instance.clear();
          } catch {
            // Abaikan jika elemen DOM sudah dilepas
          }
        };
        stopPromise = instance.isScanning
          ? instance.stop().catch(() => {}).finally(clearSafe)
          : Promise.resolve().then(clearSafe);
      }
      return stopPromise;
    };

    const currentRun = lifecycleRef.current.then(async () => {
      if (cancelled || !document.getElementById(readerId)) {
        if (!cancelled) {
          setIsStartingCamera(false);
        }
        return;
      }

      setIsStartingCamera(true);

      let Html5Qrcode;
      try {
        ({ Html5Qrcode } = await import('html5-qrcode'));
      } catch {
        if (!cancelled) {
          setCamError(
            'Gagal memuat modul scanner. Periksa koneksi internet atau muat ulang halaman.'
          );
          setIsStartingCamera(false);
          setCameraActive(false);
        }
        return;
      }

      if (cancelled || !document.getElementById(readerId)) {
        if (!cancelled) {
          setIsStartingCamera(false);
        }
        return;
      }

      try {
        html5QrCode = new Html5Qrcode(readerId);
        scannerRef.current = html5QrCode;

        await html5QrCode.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: (viewfinderWidth, viewfinderHeight) => {
              const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
              const size = Math.max(50, Math.min(230, Math.floor(minEdge * 0.72)));
              return { width: size, height: size };
            },
          },
          (decodedText) => {
            if (cancelled || disabledRef.current) return;
            const cleanText = String(decodedText || '').trim();
            if (!cleanText) return;

            const now = Date.now();
            if (
              (cleanText === lastScanRef.current.text &&
                now - lastScanRef.current.time < 2500) ||
              now - lastScanRef.current.time < 400
            ) {
              return;
            }

            lastScanRef.current = { text: cleanText, time: now };
            onScanRef.current?.(cleanText);
          },
          () => {}
        );
        started = true;
        if (!cancelled) {
          setIsStartingCamera(false);
        }
      } catch {
        if (!cancelled) {
          setCamError(
            window.isSecureContext
              ? 'Kamera tidak tersedia atau izin ditolak browser.'
              : 'Kamera butuh koneksi HTTPS atau izin browser.'
          );
          setIsStartingCamera(false);
          setCameraActive(false);
        }
        try {
          html5QrCode?.clear();
        } catch {
          // Abaikan jika elemen DOM sudah dilepas
        }
        return;
      }

      if (cancelled) {
        await stopAndClear(html5QrCode);
      }
    });

    lifecycleRef.current = currentRun.catch(() => {});

    return () => {
      cancelled = true;
      if (html5QrCode && (started || html5QrCode.isScanning)) {
        const stopTask = stopAndClear(html5QrCode);
        lifecycleRef.current = lifecycleRef.current.then(() => stopTask);
      }
      if (scannerRef.current === html5QrCode) {
        scannerRef.current = null;
      }
    };
  }, [cameraActive, disabled, readerId]);

  const handleToggleCamera = () => {
    unlockAudio();
    setCamError('');
    if (cameraActive) {
      lastScanRef.current = { text: '', time: 0 };
      setIsStartingCamera(false);
      setCameraActive(false);
    } else {
      setIsStartingCamera(true);
      setCameraActive(true);
    }
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    const cleanDigits = manualInput.replace(/\D/g, '').slice(0, 15);
    if (!allowManual || disabled || cleanDigits.length < 6) return;
    unlockAudio();
    onScanRef.current?.(cleanDigits, { isManual: true });
    setManualInput('');
  };

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* Area Kamera */}
      <div className="relative w-full aspect-square sm:aspect-[4/3] max-h-[320px] sm:max-h-[300px] rounded-2xl border border-gold/25 bg-obsidian/90 overflow-hidden flex flex-col items-center justify-center shadow-[inset_0_2px_18px_rgba(0,0,0,0.6)]">
        {cameraActive && !disabled ? (
          <>
            <div
              id={readerId}
              className="w-full h-full [&_video]:w-full! [&_video]:h-full! [&_video]:object-cover"
            />
            {isStartingCamera && (
              <div className="absolute inset-0 bg-obsidian/90 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 p-5 text-center pointer-events-none">
                <Loader2 className="w-7 h-7 sm:w-8 sm:h-8 text-gold-light animate-spin" />
                <p className="text-[13px] sm:text-[14px] font-medium text-secondary">
                  Menyiapkan kamera...
                </p>
              </div>
            )}
          </>
        ) : (
          <div className="text-center p-5 sm:p-6">
            <CameraOff className="w-9 h-9 sm:w-10 sm:h-10 text-gold/60 mx-auto mb-2" />
            <p className="text-[13px] sm:text-[14px] text-secondary">
              {camError || 'Kamera belum aktif. Tekan tombol di bawah untuk mulai scan.'}
            </p>
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={handleToggleCamera}
        className={`w-full h-12 rounded-2xl font-semibold text-[14px] sm:text-[15px] flex items-center justify-center gap-2 disabled:opacity-50 ${
          cameraActive ? 'lux-btn-secondary border-gold/45 text-gold-light' : 'lux-btn-gold'
        }`}
      >
        <Camera className="w-5 h-5" />
        <span>{cameraActive ? 'Matikan Kamera' : 'Nyalakan Kamera Scanner'}</span>
      </button>

      {/* Input Manual Khusus 6 Digit Terakhir IMEI */}
      {allowManual && (
        <form onSubmit={handleManualSubmit} className="pt-2.5 border-t border-border/80">
          <label className="flex items-center gap-1.5 text-[12px] sm:text-[13px] font-medium text-secondary mb-1.5">
            <Keyboard className="w-4 h-4 shrink-0 text-gold/80" />
            <span>QR rusak? Input manual 6 digit terakhir IMEI</span>
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              disabled={disabled}
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value.replace(/\D/g, '').slice(0, 15))}
              placeholder="6 digit IMEI"
              className="flex-1 min-w-0 h-12 px-3.5 sm:px-4 rounded-xl lux-input text-[15px] font-mono"
            />
            <button
              type="submit"
              disabled={disabled || manualInput.length < 6}
              className="h-12 px-5 shrink-0 rounded-xl lux-btn-gold text-[14px] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Scan
            </button>
          </div>
        </form>
      )}
    </div>
  );
}