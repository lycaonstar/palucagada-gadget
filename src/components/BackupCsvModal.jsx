import { useEffect, useState } from 'react';
import { Calendar, Download, Loader2, X, FileSpreadsheet } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { registerBackHandler } from '../lib/backHandler';

export default function BackupCsvModal({
  open,
  todayWIB,
  exporting,
  onClose,
  onExportDate,
}) {
  const [selectedDate, setSelectedDate] = useState(todayWIB);
  const [dates, setDates] = useState([]);
  const [loadingDates, setLoadingDates] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setSelectedDate(todayWIB);
    setLoadingDates(true);
    apiRequest('/api/supervisor', { query: { scope: 'export_csv_dates' } }).then(
      ({ data, error }) => {
        if (!active) return;
        if (!error && Array.isArray(data?.dates)) {
          setDates(data.dates);
        }
        setLoadingDates(false);
      }
    );

    const onKey = (e) => {
      if (e.key === 'Escape' && !exporting) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    const unregisterBack = registerBackHandler(() => {
      if (!exporting) onClose?.();
      return true;
    });
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
      unregisterBack();
    };
  }, [open, todayWIB, exporting, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Backup CSV per Tanggal"
      onClick={() => !exporting && onClose?.()}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] lux-card border-gold/35 shadow-2xl flex flex-col max-h-[86dvh] overflow-hidden pb-[env(safe-area-inset-bottom)] sm:pb-0"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-border" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 border-b border-border/80 flex items-start justify-between gap-3 shrink-0">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-gold/12 border border-gold/30 text-[10px] font-bold tracking-[0.14em] uppercase text-gold-light">
              <FileSpreadsheet className="w-3 h-3" />
              Backup CSV Harian
            </span>
            <h3 className="text-[17px] sm:text-[18px] font-bold text-ink mt-1">
              Unduh Data per Tanggal
            </h3>
            <p className="text-[12px] text-secondary mt-0.5">
              Simpan rekap unit yang diinput, diubah, atau terjual pada tanggal pilihan (WIB).
            </p>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            aria-label="Tutup backup CSV"
            className="w-9 h-9 rounded-xl lux-btn-secondary flex items-center justify-center text-secondary hover:text-ink shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Pilih Tanggal Manual */}
          <div className="space-y-2">
            <label className="block text-[12px] font-semibold text-ink/95">
              Pilih Tanggal Backup (WIB)
            </label>
            <div className="flex gap-2">
              <input
                type="date"
                value={selectedDate}
                max={todayWIB}
                disabled={exporting}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="flex-1 min-w-0 h-11 px-3.5 rounded-xl lux-input text-[14px] font-mono"
              />
              <button
                type="button"
                disabled={exporting || !selectedDate}
                onClick={() => onExportDate(selectedDate)}
                className="h-11 px-4 rounded-xl lux-btn-gold text-[13px] flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                {exporting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>Unduh</span>
              </button>
            </div>
          </div>

          {/* Daftar Tanggal yang Memiliki Data */}
          <div className="space-y-2">
            <div className="text-[11.5px] font-semibold text-secondary uppercase tracking-wider">
              Tanggal Tersedia di Database
            </div>
            {loadingDates ? (
              <div className="py-6 text-center text-[12.5px] text-secondary flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-gold-light" />
                <span>Memuat daftar tanggal...</span>
              </div>
            ) : dates.length === 0 ? (
              <div className="py-5 rounded-xl border border-dashed border-border text-center text-[12.5px] text-secondary">
                Belum ada tanggal transaksi tercatat.
              </div>
            ) : (
              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-0.5">
                {dates.map((d) => {
                  const isToday = d.tanggal === todayWIB;
                  return (
                    <button
                      key={d.tanggal}
                      type="button"
                      disabled={exporting}
                      onClick={() => onExportDate(d.tanggal)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-obsidian/65 border border-border/80 hover:border-gold/45 hover:bg-surface/65 flex items-center justify-between gap-2 text-left transition disabled:opacity-50"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Calendar className="w-4 h-4 text-gold-light shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[13.5px] font-bold font-mono text-ink">
                              {d.tanggal}
                            </span>
                            {isToday && (
                              <span className="px-1.5 py-0.5 rounded bg-gold/18 border border-gold/35 text-[9.5px] font-bold text-gold-light uppercase">
                                Hari Ini
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-secondary">
                            {d.total} unit tercatat / diperbarui
                          </div>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-gold/12 border border-gold/30 text-[11px] font-semibold text-gold-light flex items-center gap-1 shrink-0">
                        <Download className="w-3 h-3" />
                        <span>CSV</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Opsi Backup Semua Tanggal */}
          <div className="pt-2 border-t border-border/80">
            <button
              type="button"
              disabled={exporting}
              onClick={() => onExportDate('')}
              className="w-full h-11 rounded-xl lux-btn-secondary text-[13px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-gold-light" />
              <span>Unduh Semua Tanggal (Full Backup)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
