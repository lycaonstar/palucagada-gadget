import { useCallback } from 'react';
import { RefreshCw } from 'lucide-react';

export default function RefreshButton({ onRefresh, className = '', 'aria-label': ariaLabel = 'Refresh halaman' }) {
  const handleClick = useCallback(() => {
    if (onRefresh) onRefresh();
    else window.location.reload();
  }, [onRefresh]);

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`p-2 rounded-xl lux-btn-secondary ${className}`}
      aria-label={ariaLabel}
    >
      <RefreshCw className="w-5 h-5 text-gold-light" />
    </button>
  );
}
