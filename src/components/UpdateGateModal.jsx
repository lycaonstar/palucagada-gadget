import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Loader2, RefreshCw, ShieldAlert, Sparkles, X, ExternalLink } from 'lucide-react';
import { apiRequest } from '../lib/api';

const CURRENT_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.2';
const CHECK_THROTTLE_MS = 60000;

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export default function UpdateGateModal() {
  const [updateInfo, setUpdateInfo] = useState(null);
  const [checking, setChecking] = useState(false);
  const [dismissedOptional, setDismissedOptional] = useState(false);
  const [dlState, setDlState] = useState({ state: 'idle', percent: 0, message: '' });
  const lastCheckedRef = useRef(0);

  const checkVersion = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - lastCheckedRef.current < CHECK_THROTTLE_MS) return;
    lastCheckedRef.current = now;

    if (force) setChecking(true);
    const { data } = await apiRequest('/api/health', { suppressUnauthorizedEvent: true });
    if (force) setChecking(false);

    const info = data?.version;
    if (!info || !info.latest) return;

    const mustUpdate = compareSemver(CURRENT_VERSION, info.min || '1.0.0') < 0;
    const hasOptionalUpdate = !mustUpdate && compareSemver(CURRENT_VERSION, info.latest) < 0;

    if (mustUpdate || hasOptionalUpdate) {
      setUpdateInfo({
        mandatory: mustUpdate,
        latest: info.latest,
        min: info.min || info.latest,
        downloadUrl: info.downloadUrl || '',
        notes: info.notes || '',
      });
    } else {
      setUpdateInfo(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) checkVersion(false);
    });

    const onResume = () => {
      if (document.visibilityState === 'visible') {
        checkVersion(false);
      }
    };

    const onProgress = (e) => {
      const detail = e?.detail || {};
      setDlState({
        state: detail.state || 'idle',
        percent: Number(detail.percent || 0),
        message: detail.message || '',
      });
    };

    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('android:update-progress', onProgress);
    return () => {
      active = false;
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('android:update-progress', onProgress);
    };
  }, [checkVersion]);

  if (!updateInfo) return null;

  const isDownloading = dlState.state === 'downloading';

  const handleDownload = () => {
    if (!updateInfo.downloadUrl) {
      window.location.reload();
      return;
    }
    if (typeof window.PalucagadaAndroid?.downloadAndInstallApk === 'function') {
      setDlState({ state: 'downloading', percent: 2, message: 'Menyiapkan unduhan update...' });
      window.PalucagadaAndroid.downloadAndInstallApk(updateInfo.downloadUrl);
      return;
    }
    if (typeof window.PalucagadaAndroid?.openExternalUrl === 'function') {
      window.PalucagadaAndroid.openExternalUrl(updateInfo.downloadUrl);
    } else {
      window.open(updateInfo.downloadUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleOpenBrowserFallback = () => {
    if (!updateInfo.downloadUrl) return;
    if (typeof window.PalucagadaAndroid?.openExternalUrl === 'function') {
      window.PalucagadaAndroid.openExternalUrl(updateInfo.downloadUrl);
    } else {
      window.open(updateInfo.downloadUrl, '_blank', 'noopener,noreferrer');
    }
  };

  // Mode 1: WAJIB UPDATE (kunci penuh layar sampai pengguna memperbarui aplikasi)
  if (updateInfo.mandatory) {
    return (
      <div className="fixed inset-0 z-[100] bg-obsidian/95 backdrop-blur-md flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-[28px] lux-card p-6 sm:p-8 text-center shadow-2xl border-gold/45">
          <div className="mx-auto w-20 h-20 rounded-2xl p-1 bg-gradient-to-br from-gold/45 via-gold/15 to-white/10 shadow-[0_14px_36px_rgba(0,0,0,0.55)] mb-4">
            <img
              src="/logo-palucagada-icon.png"
              alt="PALUCAGADA GADGET"
              className="w-full h-full rounded-xl object-cover"
            />
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-300/40 text-[10.5px] font-bold tracking-[0.14em] uppercase text-amber-200">
            <ShieldAlert className="w-3.5 h-3.5" />
            Pembaruan Wajib
          </span>

          <h2 className="font-display text-[22px] sm:text-[26px] font-bold text-ink mt-3 leading-tight">
            Update Aplikasi Tersedia
          </h2>

          <p className="text-[13px] sm:text-[14px] text-secondary mt-2 leading-relaxed">
            Versi aplikasi di perangkat ini (<b className="text-ink font-mono">v{CURRENT_VERSION}</b>) perlu diperbarui ke{' '}
            <b className="text-gold-light font-mono">v{updateInfo.latest}</b>. Langsung tekan Update tanpa perlu uninstall.
          </p>

          {updateInfo.notes && (
            <div className="mt-4 p-3.5 rounded-2xl bg-obsidian/70 border border-border text-left text-[12.5px] text-ink/90">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-gold-light mb-1">
                Perbaikan di v{updateInfo.latest}
              </div>
              <p className="leading-snug text-secondary">{updateInfo.notes}</p>
            </div>
          )}

          {/* Progress Bar Unduhan Langsung In-App */}
          {dlState.state !== 'idle' && (
            <div className="mt-4 p-3 rounded-2xl bg-obsidian/80 border border-gold/30 text-left space-y-2">
              <div className="flex items-center justify-between text-[11.5px]">
                <span
                  className={
                    dlState.state === 'error'
                      ? 'text-danger font-medium'
                      : 'text-gold-light font-semibold'
                  }
                >
                  {dlState.message}
                </span>
                {isDownloading && (
                  <span className="font-mono font-bold text-ink">{dlState.percent}%</span>
                )}
              </div>
              {isDownloading && (
                <div className="w-full h-2 rounded-full bg-surface overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-gold-deep via-gold to-gold-light transition-all duration-200"
                    style={{ width: `${Math.max(4, dlState.percent)}%` }}
                  />
                </div>
              )}
            </div>
          )}

          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              disabled={isDownloading}
              onClick={handleDownload}
              className="w-full h-12.5 rounded-2xl lux-btn-gold text-[14.5px] flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {isDownloading ? (
                <>
                  <Loader2 className="w-4.5 h-4.5 animate-spin" />
                  <span>Mengunduh Update ({dlState.percent}%)...</span>
                </>
              ) : (
                <>
                  <Download className="w-4.5 h-4.5" />
                  <span>
                    {updateInfo.downloadUrl ? 'Update Sekarang' : 'Perbarui Aplikasi Sekarang'}
                  </span>
                </>
              )}
            </button>

            {dlState.state === 'error' && updateInfo.downloadUrl && (
              <button
                type="button"
                onClick={handleOpenBrowserFallback}
                className="w-full h-11 rounded-2xl lux-btn-secondary text-[13px] font-semibold flex items-center justify-center gap-2"
              >
                <ExternalLink className="w-4 h-4 text-gold-light" />
                <span>Download Lewat Browser</span>
              </button>
            )}

            <button
              type="button"
              disabled={checking || isDownloading}
              onClick={() => checkVersion(true)}
              className="w-full h-11 rounded-2xl lux-btn-secondary text-[13px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 text-gold-light ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Memeriksa...' : 'Cek Ulang Versi'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Mode 2: Update Opsional (banner elegan di bawah layar)
  if (dismissedOptional) return null;

  return (
    <div className="fixed bottom-4 inset-x-4 sm:left-auto sm:right-6 sm:max-w-sm z-40">
      <div className="lux-card rounded-2xl p-3.5 border-gold/40 shadow-2xl flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/35 text-gold-light flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[12.5px] font-bold text-ink truncate">
              Update v{updateInfo.latest} Tersedia
            </div>
            <div className="text-[11px] text-secondary truncate">
              {isDownloading
                ? `Mengunduh (${dlState.percent}%)...`
                : updateInfo.notes || 'Perbaikan bug & peningkatan performa'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isDownloading}
            onClick={handleDownload}
            className="h-8.5 px-3 rounded-xl lux-btn-gold text-[11.5px] flex items-center gap-1 disabled:opacity-60"
          >
            {isDownloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{isDownloading ? `${dlState.percent}%` : 'Update'}</span>
          </button>
          <button
            type="button"
            onClick={() => setDismissedOptional(true)}
            aria-label="Tutup info update"
            className="w-8 h-8 rounded-xl lux-btn-secondary flex items-center justify-center text-secondary hover:text-ink"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
