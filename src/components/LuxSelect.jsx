import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { registerBackHandler } from '../lib/backHandler';

function normalizeOptions(options) {
  return (options || []).map((opt) =>
    typeof opt === 'string'
      ? { value: opt, label: opt }
      : {
          value: String(opt?.value ?? ''),
          label: String(opt?.label ?? opt?.value ?? ''),
          desc: opt?.desc || '',
        }
  );
}

export default function LuxSelect({
  value = '',
  onChange,
  options = [],
  placeholder = 'Pilih opsi',
  title = 'Pilih Opsi',
  disabled = false,
  searchable = false,
  searchPlaceholder = 'Cari...',
  className = '',
  ariaLabel,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const normalized = useMemo(() => normalizeOptions(options), [options]);
  const selectedOption = useMemo(
    () => normalized.find((o) => o.value === String(value ?? '')) || null,
    [normalized, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return normalized;
    return normalized.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.desc && o.desc.toLowerCase().includes(q))
    );
  }, [normalized, query]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
    };
    window.addEventListener('keydown', onKey);
    const unregisterBack = registerBackHandler(() => {
      setOpen(false);
      setQuery('');
      return true;
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      unregisterBack();
    };
  }, [open]);

  const handleOpen = (e) => {
    e?.stopPropagation?.();
    if (disabled) return;
    setQuery('');
    setOpen(true);
  };

  const handleClose = (e) => {
    e?.stopPropagation?.();
    setOpen(false);
    setQuery('');
  };

  const handleSelect = (optValue, e) => {
    e?.stopPropagation?.();
    setOpen(false);
    setQuery('');
    if (optValue !== String(value ?? '')) {
      onChange?.(optValue);
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || title}
        onClick={handleOpen}
        className={`flex items-center justify-between gap-2 text-left cursor-pointer disabled:cursor-not-allowed ${className}`}
      >
        <span className={`truncate ${selectedOption ? 'text-ink' : 'text-secondary/80'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown className="w-4 h-4 text-gold-light/85 shrink-0" />
      </button>

      {open &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={handleClose}
            className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-5"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] lux-card border-gold/30 shadow-2xl flex flex-col max-h-[82dvh] overflow-hidden pb-[env(safe-area-inset-bottom)] sm:pb-0"
            >
              {/* Handle pill khusus mobile */}
              <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
                <div className="w-10 h-1 rounded-full bg-border" />
              </div>

              {/* Header */}
              <div className="px-5 py-3.5 sm:py-4 border-b border-border/80 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <h3 className="text-[16px] sm:text-[17px] font-bold text-ink truncate">
                    {title}
                  </h3>
                  <p className="text-[11.5px] text-secondary">
                    {normalized.length} pilihan tersedia
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Tutup pilihan"
                  className="w-9 h-9 rounded-xl lux-btn-secondary flex items-center justify-center text-secondary hover:text-ink shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Pencarian cepat (misal daftar 40+ tipe iPhone) */}
              {searchable && (
                <div className="px-4 pt-3 pb-1 shrink-0">
                  <div className="relative">
                    <Search className="w-4 h-4 text-gold/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={searchPlaceholder}
                      className="w-full h-11 pl-10 pr-9 rounded-xl lux-input text-[14px]"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label="Hapus pencarian"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-secondary hover:text-ink"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Daftar Opsi */}
              <div role="listbox" className="flex-1 overflow-y-auto p-3 space-y-1.5">
                {filtered.length === 0 ? (
                  <div className="py-10 text-center text-[13px] text-secondary">
                    Pilihan &quot;{query}&quot; tidak ditemukan.
                  </div>
                ) : (
                  filtered.map((opt) => {
                    const isSelected = opt.value === String(value ?? '');
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={(e) => handleSelect(opt.value, e)}
                        className={`w-full min-h-[48px] px-4 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition ${
                          isSelected
                            ? 'bg-gold/16 border-gold/55 text-gold-light shadow-[inset_0_1px_0_rgba(255,244,210,0.14)]'
                            : 'bg-obsidian/60 border-border/75 text-ink hover:bg-surface/75 hover:border-gold/30'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-semibold leading-snug truncate">
                            {opt.label}
                          </div>
                          {opt.desc && (
                            <div className="text-[11.5px] text-secondary mt-0.5 leading-snug">
                              {opt.desc}
                            </div>
                          )}
                        </div>
                        <span
                          className={`w-5.5 h-5.5 rounded-full border flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-gold border-gold text-gold-ink'
                              : 'border-border/90 bg-obsidian/80'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
