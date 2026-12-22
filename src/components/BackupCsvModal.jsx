import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  X,
  FileSpreadsheet,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { registerBackHandler } from '../lib/backHandler';

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];
const DAY_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const DAY_HEADERS = ['M', 'S', 'S', 'R', 'K', 'J', 'S'];

function parseIsoDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

function toIsoDate(y, m, d) {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function formatDisplayDate(iso) {
  const p = parseIsoDate(iso);
  if (!p) return iso || 'Pilih tanggal';
  return `${String(p.d).padStart(2, '0')} / ${String(p.m).padStart(2, '0')} / ${p.y}`;
}

function formatPickerHeader(iso) {
  const p = parseIsoDate(iso);
  if (!p) return 'Pilih tanggal';
  const dt = new Date(p.y, p.m - 1, p.d);
  return `${DAY_SHORT[dt.getDay()]}, ${p.d} ${MONTH_SHORT[p.m - 1]}`;
}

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

  // Custom calendar picker state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftDate, setDraftDate] = useState(todayWIB);
  const initialParsed = parseIsoDate(todayWIB) || { y: new Date().getFullYear(), m: new Date().getMonth() + 1, d: new Date().getDate() };
  const [viewYear, setViewYear] = useState(initialParsed.y);
  const [viewMonth, setViewMonth] = useState(initialParsed.m);

  const dateCountMap = useMemo(() => {
    const map = new Map();
    for (const item of dates) {
      map.set(item.tanggal, Number(item.total || 0));
    }
    return map;
  }, [dates]);

  // 1. Inisialisasi & ambil daftar tanggal hanya saat modal dibuka
  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setSelectedDate(todayWIB);
    setPickerOpen(false);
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
    return () => {
      active = false;
    };
  }, [open, todayWIB]);

  // 2. Listener Escape & tombol Back Android (tanpa reset state / re-fetch)
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !exporting) {
        if (pickerOpen) setPickerOpen(false);
        else onClose?.();
      }
    };
    window.addEventListener('keydown', onKey);
    const unregisterBack = registerBackHandler(() => {
      if (pickerOpen) {
        setPickerOpen(false);
        return true;
      }
      if (!exporting) onClose?.();
      return true;
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      unregisterBack();
    };
  }, [open, exporting, pickerOpen, onClose]);

  const openPicker = () => {
    if (exporting) return;
    const base = parseIsoDate(selectedDate || todayWIB) || initialParsed;
    setDraftDate(selectedDate || todayWIB);
    setViewYear(base.y);
    setViewMonth(base.m);
    setPickerOpen(true);
  };

  const shiftMonth = (delta) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    setViewYear(y);
    setViewMonth(m);
  };

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth - 1, 1).getDay(); // 0=Min
    const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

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
              <button
                type="button"
                disabled={exporting}
                onClick={openPicker}
                className="flex-1 min-w-0 h-11 px-3.5 rounded-xl lux-input text-[14px] font-mono flex items-center justify-between gap-2 text-left disabled:opacity-50"
              >
                <span className="truncate">{formatDisplayDate(selectedDate)}</span>
                <Calendar className="w-4 h-4 text-gold-light shrink-0" />
              </button>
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
            {dateCountMap.has(selectedDate) && (
              <div className="text-[11px] text-gold-light flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-gold-light inline-block" />
                <span>
                  {dateCountMap.get(selectedDate)} unit tercatat / diperbarui pada tanggal ini.
                </span>
              </div>
            )}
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

      {/* Custom Calendar Picker Overlay */}
      {pickerOpen && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setPickerOpen(false);
          }}
          className="fixed inset-0 z-60 bg-black/75 backdrop-blur-sm flex items-center justify-center p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[336px] rounded-[24px] bg-surface border border-gold/35 shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 py-4 bg-obsidian/80 border-b border-border/80">
              <div className="text-[12px] font-semibold text-secondary">
                {parseIsoDate(draftDate)?.y || viewYear}
              </div>
              <div className="text-[24px] font-bold text-ink mt-0.5">
                {formatPickerHeader(draftDate)}
              </div>
            </div>

            {/* Month Nav */}
            <div className="px-4 pt-3.5 pb-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Bulan sebelumnya"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-secondary hover:text-ink hover:bg-obsidian/60 transition"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-[14px] font-bold text-ink">
                {MONTH_NAMES[viewMonth - 1]} {viewYear}
              </div>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Bulan berikutnya"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-secondary hover:text-ink hover:bg-obsidian/60 transition"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Day Headers */}
            <div className="grid grid-cols-7 gap-1 px-3 pb-1 text-center">
              {DAY_HEADERS.map((h, i) => (
                <div key={i} className="text-[11px] font-semibold text-secondary py-1">
                  {h}
                </div>
              ))}
            </div>

            {/* Calendar Grid */}
            <div className="grid grid-cols-7 gap-1 px-3 pb-3 text-center">
              {calendarCells.map((day, idx) => {
                if (!day) return <div key={`empty-${idx}`} />;
                const iso = toIsoDate(viewYear, viewMonth, day);
                const isFuture = todayWIB && iso > todayWIB;
                const isSelected = iso === draftDate;
                const count = dateCountMap.get(iso) || 0;
                const hasData = count > 0;
                return (
                  <button
                    key={iso}
                    type="button"
                    disabled={isFuture}
                    onClick={() => setDraftDate(iso)}
                    title={hasData ? `${count} unit tercatat` : undefined}
                    className={`relative h-9 rounded-full text-[13px] font-medium flex flex-col items-center justify-center transition ${
                      isSelected
                        ? 'bg-gold text-obsidian font-bold shadow'
                        : hasData
                          ? 'bg-gold/15 text-gold-light border border-gold/40 hover:bg-gold/25'
                          : isFuture
                            ? 'text-secondary/35 cursor-not-allowed'
                            : 'text-ink hover:bg-obsidian/70'
                    }`}
                  >
                    <span>{day}</span>
                    {hasData && !isSelected && (
                      <span className="absolute bottom-1 w-1 h-1 rounded-full bg-gold-light" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Legend */}
            <div className="px-4 pb-2.5 flex items-center gap-2 text-[11px] text-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-gold-light inline-block" />
                <span>Ada data / aktivitas</span>
              </span>
            </div>

            {/* Actions */}
            <div className="px-4 py-3 border-t border-border/80 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="px-3.5 py-2 rounded-lg text-[12.5px] font-bold uppercase tracking-wide text-secondary hover:text-ink transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(draftDate);
                  setPickerOpen(false);
                }}
                className="px-4 py-2 rounded-lg text-[12.5px] font-bold uppercase tracking-wide text-gold-light hover:bg-gold/15 transition"
              >
                Setel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
