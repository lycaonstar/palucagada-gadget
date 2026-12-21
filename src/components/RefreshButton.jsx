import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { clearCache } from '../lib/cache';

export default function RefreshButton({
  onRefresh,
  className = '',
  'aria-label': ariaLabel = 'Segarkan halaman',
}) {
  const [reloading, setReloading] = useState(false);

  const handleClick = useCallback(() => {
    if (reloading) return;
    setReloading(true);
    clearCache();
    if (typeof onRefresh === 'function') {
      try {
        onRefresh();
      } catch {
        // Lanjutkan reload halaman
      }
    }
    setTimeout(() => {
      window.location.reload();
    }, 140);
  }, [onRefresh, reloading]);

  return (
    <>
      <button
        type="button"
        disabled={reloading}
        onClick={handleClick}
        className={`h-8 w-8 sm:h-10.5 sm:w-10.5 rounded-xl lux-btn-secondary flex items-center justify-center shrink-0 disabled:opacity-70 ${className}`}
        aria-label={ariaLabel}
        title="Muat ulang halaman"
      >
        <RefreshCw
          className={`w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 text-gold-light transition-transform ${
            reloading ? 'animate-spin' : ''
          }`}
        />
      </button>

      {reloading &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[120] bg-obsidian/70 backdrop-blur-[3px] flex items-center justify-center p-4">
            <div className="px-5 py-3.5 rounded-2xl lux-card border-gold/40 flex items-center gap-3 shadow-2xl">
              <RefreshCw className="w-4.5 h-4.5 text-gold-light animate-spin" />
              <span className="text-[13px] font-semibold text-ink">Memuat ulang...</span>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
