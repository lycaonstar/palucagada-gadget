import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Plus,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Printer,
  Loader2,
  QrCode,
} from 'lucide-react';
import Header from '../components/Header';
import PrintModal from '../components/PrintModal';
import LuxSelect from '../components/LuxSelect';
import { IPHONE_MODELS, buildQrPayload, getColorsForModel, isValidIMEI } from '../lib/luhn';
import { apiRequest, notifyDataChanged } from '../lib/api';
import { getTodayDateWIB } from '../lib/scanUtils';

const CETAK_QR_QUEUE_KEY = 'cees_cetak_qr_queue_v1';
const INITIAL_FORM = { type: '', garansi: '', warna: '', ex: '', bh: '', imei: '', kode: '' };

const hasAnyFormValue = (f) =>
  Boolean(f?.type || f?.garansi?.trim() || f?.warna?.trim() || f?.ex || f?.bh || f?.imei?.trim() || f?.kode?.trim());
const formatSentenceCap = (text) =>
  text.replace(/(^[^a-zA-Z]*[a-zA-Z])|([.!?]\s+[^a-zA-Z]*[a-zA-Z])/g, (m) => m.toUpperCase());

export default function CetakQr({ user, onBack }) {
  const draftKey = user?.id ? `${CETAK_QR_QUEUE_KEY}_${user.id}` : CETAK_QR_QUEUE_KEY;

  const [form, setForm] = useState(INITIAL_FORM);
  const [queue, setQueue] = useState([]);
  const [hydratedKey, setHydratedKey] = useState(null);
  const [error, setError] = useState('');
  const [imeiError, setImeiError] = useState('');
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [printUnits, setPrintUnits] = useState(null);

  const addLockRef = useRef(false);
  const saveLockRef = useRef(false);
  const restoredForKeyRef = useRef(null);
  const activeDraftKeyRef = useRef(draftKey);

  useEffect(() => {
    activeDraftKeyRef.current = draftKey;
  }, [draftKey]);

  const availableColors = getColorsForModel(form.type);

  const restoreDraft = useCallback(async (currentKey) => {
    if (restoredForKeyRef.current === currentKey) return;
    restoredForKeyRef.current = currentKey;

    try {
      const raw = localStorage.getItem(currentKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);

      if (parsed?.tanggal !== getTodayDateWIB()) {
        localStorage.removeItem(currentKey);
        return;
      }

      if (parsed?.form && typeof parsed.form === 'object') {
        const sanitized = {
          type: String(parsed.form.type || ''),
          garansi: String(parsed.form.garansi || ''),
          warna: String(parsed.form.warna || ''),
          ex: String(parsed.form.ex || ''),
          bh: String(parsed.form.bh || ''),
          imei: String(parsed.form.imei || '').replace(/\D/g, '').slice(0, 15),
          kode: String(parsed.form.kode || ''),
        };
        if (hasAnyFormValue(sanitized)) {
          setForm((prev) => (hasAnyFormValue(prev) ? prev : sanitized));
        }
      }

      const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
      const seenKodes = new Set();
      const seenImeis = new Set();
      const normalized = rawItems
        .map((u) => {
          const parsedBh = parseInt(u?.bh, 10);
          return {
            type: String(u?.type || ''),
            garansi: String(u?.garansi || ''),
            warna: String(u?.warna || ''),
            ex: String(u?.ex || ''),
            bh: !Number.isNaN(parsedBh) && parsedBh >= 1 && parsedBh <= 100 ? parsedBh : 100,
            imei: String(u?.imei || '').replace(/\D/g, ''),
            kode: String(u?.kode || '').trim().toUpperCase(),
          };
        })
        .filter((u) => {
          if (!u.kode || !u.imei || seenKodes.has(u.kode) || seenImeis.has(u.imei)) return false;
          seenKodes.add(u.kode);
          seenImeis.add(u.imei);
          return true;
        });

      if (normalized.length === 0) return;

      const { data: lookupData, error: dbErr } = await apiRequest('/api/units', {
        query: { kodes: normalized.map((u) => u.kode).join(',') },
      });
      if (activeDraftKeyRef.current !== currentKey) return;

      const takenSet = new Set(
        !dbErr && Array.isArray(lookupData?.rows)
          ? lookupData.rows.map((u) => String(u.kode || '').trim().toUpperCase())
          : []
      );
      const validItems = normalized.filter((u) => !takenSet.has(u.kode));
      if (validItems.length > 0) {
        setQueue((prev) => {
          const prevKodes = new Set(prev.map((p) => p.kode));
          const prevImeis = new Set(prev.map((p) => p.imei));
          const extras = validItems.filter((i) => !prevKodes.has(i.kode) && !prevImeis.has(i.imei));
          return extras.length > 0 ? [...prev, ...extras] : prev;
        });
      }
    } catch {
      try {
        localStorage.removeItem(currentKey);
      } catch {
        // Abaikan error storage
      }
    } finally {
      if (activeDraftKeyRef.current === currentKey) setHydratedKey(currentKey);
    }
  }, []);

  useEffect(() => {
    activeDraftKeyRef.current = draftKey;
    restoredForKeyRef.current = null;
    setHydratedKey(null);
    setForm(INITIAL_FORM);
    setQueue([]);
    setError('');
    setImeiError('');
    setSuccessMsg('');
    setPrintUnits(null);
    restoreDraft(draftKey);
  }, [draftKey, restoreDraft]);

  useEffect(() => {
    if (hydratedKey !== draftKey) return;
    try {
      if (queue.length > 0 || hasAnyFormValue(form)) {
        localStorage.setItem(
          draftKey,
          JSON.stringify({ tanggal: getTodayDateWIB(), items: queue, form, updatedAt: new Date().toISOString() })
        );
      } else {
        localStorage.removeItem(draftKey);
      }
    } catch {
      // Abaikan jika storage penuh
    }
  }, [queue, form, hydratedKey, draftKey]);

  const handleChange = (field, value) => {
    setForm((prev) => {
      if (field === 'type') return { ...prev, type: value, warna: '' };
      if (field === 'garansi') return { ...prev, garansi: formatSentenceCap(value) };
      return { ...prev, [field]: value };
    });
    if (error) setError('');
    if (field === 'imei' && imeiError) setImeiError('');
    if (successMsg) setSuccessMsg('');
  };

  const handleImeiInputChange = (rawValue) => {
    const digits = String(rawValue || '').replace(/\D/g, '').slice(0, 15);
    handleChange('imei', digits);
    if (digits.length === 15 && !isValidIMEI(digits)) {
      setImeiError('IMEI 15 digit tidak valid (gagal cek Luhn). Silahkan cek kembali.');
    } else if (imeiError) {
      setImeiError('');
    }
  };

  const handleResetForm = () => {
    if (adding || saving) return;
    setForm(INITIAL_FORM);
    setError('');
    setImeiError('');
    setSuccessMsg('');
  };

  const checkDbDuplicates = async (targetList) => {
    const { data, error: dupErr } = await apiRequest('/api/units', {
      method: 'POST',
      body: {
        action: 'check_duplicates',
        imeis: targetList.map((u) => u.imei),
        kodes: targetList.map((u) => u.kode),
      },
    });
    if (dupErr) {
      return { error: dupErr.message || 'Gagal memverifikasi data ke database. Periksa koneksi internet.' };
    }
    if (data?.duplicateImei) {
      return {
        error: `IMEI ${data.duplicateImei.imei} sudah terdaftar di stok aktif/dicetak (${data.duplicateImei.kode}).`,
      };
    }
    if (data?.duplicateKode) {
      return { error: `KODE UNIK ${data.duplicateKode.kode} sudah dipakai unit lain.` };
    }
    return { error: null };
  };

  const validateFormUnit = () => {
    if (!form.type || !form.garansi.trim() || !form.warna.trim() || !form.ex || !form.bh || !form.imei.trim() || !form.kode.trim()) {
      return { error: 'Lengkapi semua 7 data unit terlebih dahulu.' };
    }
    const bhNum = parseInt(form.bh, 10);
    if (Number.isNaN(bhNum) || bhNum < 1 || bhNum > 100) {
      return { error: 'Battery Health (BH) harus angka antara 1 - 100%.' };
    }
    const cleanImei = form.imei.replace(/\D/g, '');
    if (cleanImei.length !== 15) {
      return { imeiError: `IMEI wajib tepat 15 digit angka (saat ini ${cleanImei.length} digit).` };
    }
    if (!isValidIMEI(cleanImei)) {
      return { imeiError: 'IMEI 15 digit tidak valid (gagal cek Luhn). Silahkan cek kembali.' };
    }
    return {
      unit: {
        type: form.type,
        garansi: formatSentenceCap(form.garansi.trim()),
        warna: form.warna.trim(),
        ex: form.ex,
        bh: bhNum,
        imei: cleanImei,
        kode: form.kode.trim().toUpperCase(),
      },
    };
  };

  const handleAddQueue = async () => {
    if (addLockRef.current || saveLockRef.current || adding || saving) return;
    setError('');
    setImeiError('');

    const validated = validateFormUnit();
    if (validated.imeiError) return setImeiError(validated.imeiError);
    if (validated.error) return setError(validated.error);

    const newUnit = validated.unit;
    if (queue.some((i) => i.imei === newUnit.imei)) return setError(`IMEI ${newUnit.imei} sudah ada di antrean cetak.`);
    if (queue.some((i) => i.kode === newUnit.kode)) return setError(`KODE UNIK ${newUnit.kode} sudah ada di antrean cetak.`);

    addLockRef.current = true;
    setAdding(true);
    try {
      const dupCheck = await checkDbDuplicates([newUnit]);
      if (dupCheck.error) return setError(dupCheck.error);
      setQueue((prev) =>
        prev.some((i) => i.kode === newUnit.kode || i.imei === newUnit.imei) ? prev : [newUnit, ...prev]
      );
      setForm(INITIAL_FORM);
    } catch {
      setError('Gagal memverifikasi data ke database. Periksa koneksi internet.');
    } finally {
      addLockRef.current = false;
      setAdding(false);
    }
  };

  const handleRemoveQueue = (kode) => {
    if (saving || adding) return;
    setQueue((prev) => prev.filter((item) => item.kode !== kode));
  };

  const handleSaveAndPrintAll = async () => {
    if (saveLockRef.current || addLockRef.current || saving || adding) return;
    setError('');
    setImeiError('');

    let targetList = [...queue];
    const formHasData = hasAnyFormValue(form);
    const usedFormDirectly = targetList.length === 0 && formHasData;

    if (usedFormDirectly) {
      const validated = validateFormUnit();
      if (validated.imeiError) return setImeiError(validated.imeiError);
      if (validated.error) return setError(validated.error);
      targetList = [validated.unit];
    }
    if (targetList.length === 0) return setError('Tambahkan minimal 1 unit ke antrean cetak.');

    saveLockRef.current = true;
    setSaving(true);
    try {
      const dupCheck = await checkDbDuplicates(targetList);
      if (dupCheck.error) return setError(dupCheck.error);

      const { data: createData, error: insertError } = await apiRequest('/api/units', {
        method: 'POST',
        body: { action: 'create', units: targetList },
      });
      if (insertError) throw new Error(insertError.message || 'Gagal menyimpan data ke database.');

      notifyDataChanged(['units']);
      setPrintUnits(Array.isArray(createData?.units) ? createData.units : targetList);

      if (usedFormDirectly) {
        setForm(INITIAL_FORM);
        setSuccessMsg(`${targetList.length} unit tersimpan & siap dicetak.`);
        localStorage.removeItem(draftKey);
      } else {
        setQueue([]);
        setSuccessMsg(
          formHasData
            ? `${targetList.length} unit antrean tersimpan & siap dicetak. (Data di form belum ikut dicetak)`
            : `${targetList.length} unit tersimpan & siap dicetak.`
        );
        if (!formHasData) localStorage.removeItem(draftKey);
      }
    } catch (err) {
      setError(err.message || 'Gagal menyimpan data ke database.');
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  };

  const trimmedKode = form.kode.trim();
  const previewUnit = {
    type: form.type || '-',
    garansi: form.garansi || '-',
    warna: form.warna || '-',
    ex: form.ex || '-',
    bh: form.bh || '-',
    imei: form.imei || '-',
    kode: trimmedKode ? trimmedKode.toUpperCase() : '-',
  };
  const parsedBh = parseInt(form.bh, 10);
  const isFormComplete =
    Boolean(form.type && form.garansi.trim() && form.warna.trim() && form.ex && trimmedKode) &&
    !Number.isNaN(parsedBh) &&
    parsedBh >= 1 &&
    parsedBh <= 100 &&
    isValidIMEI(form.imei.replace(/\D/g, ''));
  const totalStickers = queue.length > 0 ? queue.length : isFormComplete ? 1 : 0;

  const inputCls =
    'w-full h-11.5 sm:h-13 px-3.5 sm:px-4 rounded-xl sm:rounded-2xl lux-input text-[15px] disabled:opacity-60';

  return (
    <div className="min-h-[100dvh] bg-transparent flex flex-col pb-8">
      <Header title="Cetak QR code" subtitle="Input 7 Data Unit" onBack={onBack} />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 lg:px-12 py-4 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-7">
        {/* KIRI: Form 7 Data Unit */}
        <section className="lg:col-span-7 lux-card rounded-[26px] lg:rounded-3xl p-4 sm:p-7 flex flex-col justify-between">
          <div>
            <h2 className="text-[18px] sm:text-[20px] font-bold sm:font-semibold text-ink mb-0.5 sm:mb-4">
              Data unit
            </h2>
            <p className="text-[12.5px] text-secondary mb-3.5 sm:hidden">
              Lengkapi detail unit untuk cetak stiker QR
            </p>

            {error && (
              <div className="flex items-center gap-2.5 p-3 sm:p-4 mb-4 rounded-xl sm:rounded-2xl bg-danger-bg border border-danger/35 text-danger text-[12.5px] sm:text-[14px] font-medium">
                <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {successMsg && (
              <div className="flex items-center gap-2.5 p-3 sm:p-4 mb-4 rounded-xl sm:rounded-2xl bg-emerald-500/12 border border-emerald-400/30 text-emerald-300 text-[12.5px] sm:text-[14px] font-medium">
                <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
              <div>
                <label className="block text-[13px] sm:text-[14px] font-semibold sm:font-medium text-ink mb-1">TYPE</label>
                <LuxSelect
                  value={form.type}
                  onChange={(val) => handleChange('type', val)}
                  options={IPHONE_MODELS}
                  placeholder="Pilih tipe iPhone"
                  title="Pilih Tipe iPhone"
                  searchable
                  searchPlaceholder="Cari tipe (contoh: 15 Pro, 16)..."
                  className={inputCls}
                />
              </div>

              <div>
                <label className="block text-[13px] sm:text-[14px] font-semibold sm:font-medium text-ink mb-1">GARANSI</label>
                <input
                  type="text"
                  autoCapitalize="sentences"
                  value={form.garansi}
                  onChange={(e) => handleChange('garansi', e.target.value)}
                  placeholder="Contoh: 7 Hari / Resmi s/d 12/2027"
                  className={inputCls}
                />
              </div>

              <div>
                <label className="block text-[13px] sm:text-[14px] font-semibold sm:font-medium text-ink mb-1">WARNA</label>
                <LuxSelect
                  value={form.warna}
                  disabled={!form.type}
                  onChange={(val) => handleChange('warna', val)}
                  options={availableColors}
                  placeholder={form.type ? 'Pilih warna unit' : 'Pilih tipe iPhone dulu'}
                  title="Pilih Warna Unit"
                  className={inputCls}
                />
              </div>

              <div>
                <label className="block text-[13px] sm:text-[14px] font-semibold sm:font-medium text-ink mb-1">EX</label>
                <LuxSelect
                  value={form.ex}
                  onChange={(val) => handleChange('ex', val)}
                  options={[
                    { value: 'IBOX', label: 'IBOX', desc: 'Unit resmi eks iBox Indonesia' },
                    { value: 'Beacukai', label: 'Beacukai', desc: 'Unit terdaftar IMEI Bea Cukai' },
                    { value: 'ALL', label: 'ALL', desc: 'Semua kategori EX' },
                  ]}
                  placeholder="Pilih EX"
                  title="Pilih Kategori EX"
                  className={inputCls}
                />
              </div>

              <div>
                <label className="block text-[13px] sm:text-[14px] font-semibold sm:font-medium text-ink mb-1">BH</label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={3}
                    value={form.bh}
                    onChange={(e) => {
                      const nums = e.target.value.replace(/\D/g, '');
                      if (nums === '' || (parseInt(nums, 10) >= 1 && parseInt(nums, 10) <= 100)) {
                        handleChange('bh', nums);
                      }
                    }}
                    placeholder="100"
                    className={`${inputCls} pr-10`}
                  />
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-secondary font-semibold text-sm">%</span>
                </div>
              </div>

              <div>
                <label className="block text-[13px] sm:text-[14px] font-semibold sm:font-medium text-ink mb-1">KODE UNIK</label>
                <input
                  type="text"
                  value={form.kode}
                  onChange={(e) => handleChange('kode', e.target.value)}
                  placeholder="Contoh: NERX / AS-000124"
                  className={`${inputCls} uppercase font-medium`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[13px] sm:text-[14px] font-semibold sm:font-medium text-ink mb-1">
                  IMEI (15 Digit)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={15}
                    value={form.imei}
                    onChange={(e) => handleImeiInputChange(e.target.value)}
                    placeholder="Masukkan 15 digit IMEI (Contoh: 359900000000018)"
                    className={`${inputCls} pr-10 ${imeiError ? 'border-danger focus:border-danger' : ''}`}
                  />
                  <QrCode className="w-4 h-4 text-secondary absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
                {imeiError && <p className="text-danger text-[12px] sm:text-[13px] mt-1 font-medium">{imeiError}</p>}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 mt-5 sm:mt-6">
            <button
              type="button"
              disabled={adding || saving}
              onClick={handleAddQueue}
              className="h-11.5 sm:h-13 rounded-xl sm:rounded-2xl lux-btn-gold text-[13.5px] sm:text-[15px] flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {adding ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Mengecek...</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>Tambah QR</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={adding || saving}
              onClick={handleResetForm}
              className="h-11.5 sm:h-13 rounded-xl sm:rounded-2xl lux-btn-secondary font-semibold text-[13.5px] sm:text-[15px] disabled:opacity-50"
            >
              Reset Form
            </button>
          </div>
        </section>

        {/* KANAN: Preview Label + Antrean + Tombol Cetak */}
        <section className="lg:col-span-5 lux-card rounded-[26px] lg:rounded-3xl p-4 sm:p-7 flex flex-col justify-between">
          <div>
            <h2 className="text-[16px] sm:text-[20px] font-bold sm:font-semibold text-ink mb-3 sm:mb-4">
              Preview label
            </h2>

            {/* Pratinjau fisik stiker (hitam di atas putih agar akurat dengan hasil print) */}
            <div className="p-2.5 rounded-2xl bg-obsidian/80 border border-gold/25">
              <div className="bg-white border-2 border-black rounded-xl p-3.5 sm:p-4 flex items-center justify-between gap-3 sm:gap-4 shadow-md">
                <div className="text-[11.5px] sm:text-[12px] leading-[16.5px] text-black space-y-0.5 flex-1 min-w-0">
                  <div className="truncate"><span className="text-[#333333]">TYPE:</span> <b>{previewUnit.type}</b></div>
                  <div className="truncate"><span className="text-[#333333]">GARANSI:</span> {previewUnit.garansi}</div>
                  <div className="truncate"><span className="text-[#333333]">WARNA:</span> {previewUnit.warna}</div>
                  <div className="truncate"><span className="text-[#333333]">EX:</span> {previewUnit.ex}</div>
                  <div className="truncate"><span className="text-[#333333]">BH:</span> {previewUnit.bh}{previewUnit.bh !== '-' ? '%' : ''}</div>
                  <div className="truncate"><span className="text-[#333333]">IMEI:</span> {previewUnit.imei}</div>
                  <div className="truncate"><span className="text-[#333333]">KODE:</span> <b>{previewUnit.kode}</b></div>
                </div>
                <div className="flex flex-col items-center shrink-0 gap-1.5 bg-white p-1.5 rounded-lg">
                  <QRCodeSVG value={trimmedKode ? buildQrPayload(previewUnit) : 'PALUCAGADA-GADGET'} size={76} level="M" />
                  <img src="/logo-palucagada-icon.png" alt="Logo" className="h-4.5 w-4.5 rounded-[3px] object-cover" />
                </div>
              </div>
            </div>

            <div className="mt-5">
              <div className="flex items-center justify-between mb-2.5">
                <h3 className="text-[14px] sm:text-[15px] font-bold sm:font-semibold text-ink">
                  Antrean cetak ({queue.length})
                </h3>
                {(queue.length > 0 || hasAnyFormValue(form)) && (
                  <span className="text-[11.5px] text-gold-light/85">Auto-save aktif</span>
                )}
              </div>

              <div className="max-h-48 lg:h-[210px] overflow-y-auto border border-border rounded-2xl divide-y divide-border/80 bg-obsidian/60">
                {queue.length === 0 ? (
                  <div className="py-8 lg:h-full flex items-center justify-center text-[13px] text-secondary px-4 text-center">
                    Belum ada antrean. Isi form lalu klik &quot;Tambah QR&quot;.
                  </div>
                ) : (
                  queue.map((item) => (
                    <div key={item.kode} className="flex items-center justify-between px-3.5 sm:px-4 py-2.5 sm:py-3 hover:bg-surface/60 transition-colors">
                      <div className="min-w-0 pr-2">
                        <div className="text-[13.5px] sm:text-[14px] font-bold text-gold-light">{item.kode}</div>
                        <div className="text-[12px] text-secondary truncate">
                          {item.type} · {item.warna} · {item.ex} · {item.imei}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={saving || adding}
                        onClick={() => handleRemoveQueue(item.kode)}
                        className="p-2 text-secondary hover:text-danger rounded-xl hover:bg-danger-bg transition disabled:opacity-40"
                        aria-label={`Hapus ${item.kode}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="mt-4 sm:mt-6">
            <div className="flex items-center justify-between text-[12px] sm:text-[12.5px] mb-2.5 px-0.5">
              <div className="flex items-center gap-1.5 font-medium text-secondary">
                <span>Status:</span>
                <span className={`w-2 h-2 rounded-full ${totalStickers > 0 ? 'bg-emerald-400' : 'bg-gold'}`} />
                <span className="font-semibold text-ink">
                  {totalStickers > 0 ? 'Siap Cetak' : 'Menunggu Data'}
                </span>
              </div>
              <span className="font-bold text-gold-light">{totalStickers} Stiker Label</span>
            </div>

            <button
              type="button"
              disabled={saving || adding}
              onClick={handleSaveAndPrintAll}
              className="w-full h-12 sm:h-14 rounded-xl sm:rounded-2xl lux-btn-gold text-[14.5px] sm:text-[16px] flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <>
                  <Printer className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span>
                    {queue.length > 0 ? `Simpan & Cetak Semua (${queue.length})` : 'Simpan dan cetak semua QR'}
                  </span>
                </>
              )}
            </button>
          </div>
        </section>
      </main>

      <PrintModal units={printUnits} onClose={() => setPrintUnits(null)} />
    </div>
  );
}
