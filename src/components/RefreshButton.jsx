import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { notifyDataChanged } from '../lib/api';
import { clearCache } from '../lib/cache';

const ALL_TABLES = ['units', 'inbound_logs', 'so_sessions', 'supervisor_audit_logs', 'users'];

export default function RefreshButton({
  onRefresh,
  className = '',
  'aria-label': ariaLabel = 'Segarkan data',
}) {
  const [spinning, setSpinning] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = useCallback(() => {
    if (spinning) return;
    setSpinning(true);
    clearCache();
    notifyDataChanged(ALL_TABLES);
    if (typeof onRefresh === 'function') {
      onRefresh();
    }
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setSpinning(false), 650);
  }, [onRefresh, spinning]);

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`h-8 w-8 sm:h-10.5 sm:w-10.5 rounded-xl lux-btn-secondary flex items-center justify-center shrink-0 ${className}`}
      aria-label={ariaLabel}
      title="Segarkan data terbaru"
    >
      <RefreshCw
        className={`w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 text-gold-light transition-transform ${
          spinning ? 'animate-spin' : ''
        }`}
      />
    </button>
  );
}
