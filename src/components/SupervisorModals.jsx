import { useEffect } from 'react';
import { Ban, Loader2, Pencil, ShieldCheck, X } from 'lucide-react';
import { registerBackHandler } from '../lib/backHandler';

const VOID_REASON_PRESETS = [
  'Stiker QR rusak / cetak ulang',
  'Salah input spesifikasi / IMEI',
  'Unit retur / batal masuk stok',
];

const STATUS_CHANGE_PRESETS = [
  'Koreksi status operasional',
  'Unit retur / masuk ulang etalase',
  'Verifikasi fisik ulang Supervisor',
];

const EDIT_UNIT_PRESETS = [
  'Koreksi salah ketik spesifikasi',
  'Update Battery Health (BH)',
  'Koreksi 6 digit IMEI fisik',
];

export function StatusReasonModal({
  modal,
  reason,
  onReasonChange,
  saving,
  error,
  onClose,
  onSubmit,
}) {
  useEffect(() => {
    if (!modal) return undefined;
    return registerBackHandler(() => {
      if (!saving) onClose?.();
      return true;
    });
  }, [modal, saving, onClose]);

  if (!modal) return null;
  const isVoid = modal.newStatus === 'void';
  const presets = isVoid ? VOID_REASON_PRESETS : STATUS_CHANGE_PRESETS;

  return (
    <div className="fixed inset-0 z-50 bg-black/72 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={onSubmit}
        className="lux-card rounded-3xl w-full max-w-md p-5 sm:p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold uppercase ${
                isVoid ? 'bg-danger-bg border-danger/35 text-danger' : 'bg-gold/12 border-gold/30 text-gold-light'
              }`}
            >
              {isVoid ? <Ban className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              {isVoid ? 'Konfirmasi Void Unit' : 'Konfirmasi Ubah Status'}
            </span>
            <h3 className="text-[18px] font-bold text-ink mt-2">
              {modal.unit.kode} · {modal.unit.type}
            </h3>
            <p className="text-[12.5px] text-secondary mt-0.5">
              Perubahan status: <b className="text-ink uppercase">{modal.unit.status}</b> →{' '}
              <b className="text-ink uppercase">{modal.newStatus}</b>. Aksi ini wajib tercatat di Log Supervisor.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="w-9 h-9 rounded-xl lux-btn-secondary flex items-center justify-center text-secondary hover:text-ink shrink-0"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onReasonChange(preset)}
              className={`px-2.5 py-1.5 rounded-xl text-[11.5px] font-medium border transition ${
                reason === preset
                  ? 'bg-gold text-gold-ink border-gold font-semibold'
                  : 'bg-surface/80 border-border text-ink hover:border-gold/45'
              }`}
            >
              {preset}
            </button>
          ))}
        </div>

        <div>
          <label className="block text-[12.5px] font-semibold text-ink mb-1.5">
            {isVoid ? 'Alasan Void *' : 'Catatan / Alasan Perubahan (Opsional)'}
          </label>
          <input
            type="text"
            required={isVoid}
            autoFocus
            value={reason}
            onChange={(e) => onReasonChange(e.target.value)}
            placeholder={
              isVoid
                ? 'Contoh: Stiker QR sobek, cetak ulang kode baru...'
                : 'Contoh: Koreksi status stok oleh Supervisor...'
            }
            className="w-full h-11 px-3.5 rounded-xl lux-input text-[13.5px]"
          />
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-danger-bg border border-danger/30 text-danger text-[12px] font-medium">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="h-11 px-4 rounded-xl lux-btn-secondary text-[13.5px] font-semibold"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving || (isVoid && !reason.trim())}
            className={`h-11 px-5 rounded-xl text-[13.5px] font-semibold flex items-center gap-2 disabled:opacity-50 ${
              isVoid ? 'bg-red-600 text-white hover:bg-red-500 transition' : 'lux-btn-gold'
            }`}
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isVoid ? 'Simpan Status Void' : 'Simpan Perubahan'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

export function EditUnitModal({
  unit,
  form,
  onFormChange,
  saving,
  error,
  onClose,
  onSubmit,
}) {
  useEffect(() => {
    if (!unit) return undefined;
    return registerBackHandler(() => {
      if (!saving) onClose?.();
      return true;
    });
  }, [unit, saving, onClose]);

  if (!unit) return null;

  const fieldCls =
    'w-full h-10.5 px-3 rounded-xl lux-input text-[13.5px]';

  return (
    <div className="fixed inset-0 z-50 bg-black/72 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <form
        onSubmit={onSubmit}
        className="lux-card rounded-3xl w-full max-w-lg p-5 sm:p-6 shadow-2xl space-y-4 my-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-400/12 border border-amber-300/30 text-amber-200 text-[11px] font-bold uppercase">
              <Pencil className="w-3.5 h-3.5" />
              Edit Data Unit · {unit.kode}
            </span>
            <h3 className="text-[18px] font-bold text-ink mt-2">Koreksi Spesifikasi Unit</h3>
            <p className="text-[12.5px] text-secondary mt-0.5">
              Setiap perubahan data unit otomatis dicatat (sebelum → sesudah) di Log Supervisor.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="w-9 h-9 rounded-xl lux-btn-secondary flex items-center justify-center text-secondary hover:text-ink shrink-0"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-semibold text-ink mb-1">Type HP *</label>
            <input type="text" required value={form.type} onChange={(e) => onFormChange((f) => ({ ...f, type: e.target.value }))} className={fieldCls} />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-ink mb-1">Warna *</label>
            <input type="text" required value={form.warna} onChange={(e) => onFormChange((f) => ({ ...f, warna: e.target.value }))} className={fieldCls} />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-ink mb-1">Garansi</label>
            <input type="text" value={form.garansi} onChange={(e) => onFormChange((f) => ({ ...f, garansi: e.target.value }))} className={fieldCls} />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-ink mb-1">EX</label>
            <input type="text" value={form.ex} onChange={(e) => onFormChange((f) => ({ ...f, ex: e.target.value }))} className={fieldCls} />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-ink mb-1">BH (%) *</label>
            <input type="number" min={1} max={100} required value={form.bh} onChange={(e) => onFormChange((f) => ({ ...f, bh: e.target.value }))} className={fieldCls} />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-ink mb-1">IMEI *</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={15}
              required
              value={form.imei}
              onChange={(e) => onFormChange((f) => ({ ...f, imei: e.target.value.replace(/\D/g, '') }))}
              className={`${fieldCls} font-mono`}
            />
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap gap-1.5">
            {EDIT_UNIT_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onFormChange((f) => ({ ...f, catatan: preset }))}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-medium border transition ${
                  form.catatan === preset
                    ? 'bg-gold text-gold-ink border-gold font-semibold'
                    : 'bg-surface/80 border-border text-ink hover:border-gold/45'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
          <div>
            <label className="block text-[12.5px] font-semibold text-ink mb-1">Alasan Edit Unit *</label>
            <input
              type="text"
              required
              value={form.catatan}
              onChange={(e) => onFormChange((f) => ({ ...f, catatan: e.target.value }))}
              placeholder="Wajib isi alasan koreksi data unit..."
              className={fieldCls}
            />
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-danger-bg border border-danger/30 text-danger text-[12px] font-medium">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="h-11 px-4 rounded-xl lux-btn-secondary text-[13.5px] font-semibold"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving || !form.catatan.trim()}
            className="h-11 px-5 rounded-xl lux-btn-gold text-[13.5px] font-semibold flex items-center gap-2 disabled:opacity-50"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Simpan Perubahan</span>
          </button>
        </div>
      </form>
    </div>
  );
}
