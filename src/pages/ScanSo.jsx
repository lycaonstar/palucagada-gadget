import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Play,
  Flag,
  Loader2,
  ShieldCheck,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import Header from '../components/Header';
import QrScannerBox from '../components/QrScannerBox';
import { parseQrPayload } from '../lib/luhn';
import { playSuccessBeep, playErrorBeep } from '../lib/sound';
import { apiRequest, notifyDataChanged } from '../lib/api';
import { getCache, setCache } from '../lib/cache';
import { registerBackHandler } from '../lib/backHandler';
import {
  normalizeKode,
  formatBh,
  getTodayDateWIB,
  getCurrentTimeWIB,
} from '../lib/scanUtils';
import { useRealtimeSync } from '../hooks/useRealtimeSync';

const SO_DRAFT_KEY = 'cees_so_draft_v1';

const formatTodayShortWIB = () =>
  new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(new Date());

export default function ScanSo({ user, onBack }) {
  const isSupervisor = (user?.app_metadata?.role || 'karyawan') === 'supervisor';
  const draftKey = `${SO_DRAFT_KEY}_${user?.id || 'anon'}`;
  const cacheKey = `so_init:${isSupervisor ? 'spv' : 'staf'}`;
  const cachedInit = getCache(cacheKey);

  const [activeUnits, setActiveUnits] = useState(() => cachedInit?.remainingUnits || []);
  const [printedPendingCount, setPrintedPendingCount] = useState(() => cachedInit?.printedCount || 0);
  const [alreadySoCount, setAlreadySoCount] = useState(() => cachedInit?.alreadySoCount || 0);
  const [loadingUnits, setLoadingUnits] = useState(() => !cachedInit);
  const [loadError, setLoadError] = useState('');
  const [sessionStarted, setSessionStarted] = useState(false);
  const [foundUnits, setFoundUnits] = useState([]);
  const [hydratedKey, setHydratedKey] = useState(null);
  const [restoredCount, setRestoredCount] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmFinishModal, setConfirmFinishModal] = useState(false);
  const [duplicateScans, setDuplicateScans] = useState([]);
  const [unknownScans, setUnknownScans] = useState([]);
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const [reportDone, setReportDone] = useState(null);
  const [listTab, setListTab] = useState('missing'); // 'missing' | 'scanned'
  const [modelFilter, setModelFilter] = useState('ALL');

  const foundUnitsRef = useRef([]);
  const isScanningRef = useRef(false);
  const restoredForKeyRef = useRef(null);
  const activeDraftKeyRef = useRef(draftKey);
  const finishLockRef = useRef(false);
  const savingRef = useRef(false);
  const reportDoneRef = useRef(null);
  const mountedRef = useRef(true);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    foundUnitsRef.current = foundUnits;
  }, [foundUnits]);
  useEffect(() => {
    activeDraftKeyRef.current = draftKey;
  }, [draftKey]);
  useEffect(() => {
    savingRef.current = saving;
  }, [saving]);
  useEffect(() => {
    reportDoneRef.current = reportDone;
  }, [reportDone]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!confirmFinishModal) return undefined;
    return registerBackHandler(() => {
      if (!savingRef.current) setConfirmFinishModal(false);
      return true;
    });
  }, [confirmFinishModal]);

  const fetchLatestRemainingUnits = useCallback(async () => {
    const { data, error } = await apiRequest('/api/units', { query: { scope: 'so' } });
    if (error) return { error };

    const remainingUnits = Array.isArray(data?.remainingUnits) ? data.remainingUnits : [];
    const printedCount = Number(data?.printedCount || 0);
    const alreadySoCount = Number(data?.alreadySoCount || 0);
    setCache(cacheKey, { remainingUnits, printedCount, alreadySoCount });

    return { remainingUnits, printedCount, alreadySoCount, error: null };
  }, [cacheKey]);

  const fetchActiveUnits = useCallback(
    async (silent = false, { skipPreReset = false } = {}) => {
      const currentKey = draftKey;
      const seq = ++fetchSeqRef.current;

      if (!silent && !skipPreReset && !getCache(cacheKey)) {
        setLoadingUnits(true);
        setLoadError('');
      }

      const result = await fetchLatestRemainingUnits();
      if (!mountedRef.current || activeDraftKeyRef.current !== currentKey || seq !== fetchSeqRef.current) {
        return;
      }

      if (result.error) {
        if (!silent) {
          setLoadError(result.error.message || 'Gagal memuat data stok. Periksa koneksi internet.');
          setLoadingUnits(false);
        }
        return;
      }

      const { remainingUnits, printedCount, alreadySoCount: doneCount } = result;
      setLoadError('');
      setAlreadySoCount(doneCount);
      setActiveUnits(remainingUnits);
      setPrintedPendingCount(printedCount);

      const remainingIdSet = new Set(remainingUnits.map((u) => String(u?.id)).filter(Boolean));

      if (restoredForKeyRef.current !== currentKey) {
        restoredForKeyRef.current = currentKey;
        try {
          const rawDraft = localStorage.getItem(currentKey);
          if (rawDraft) {
            const parsed = JSON.parse(rawDraft);
            if (parsed?.tanggal === getTodayDateWIB() && Array.isArray(parsed?.foundUnits)) {
              const seen = new Set();
              const validDraft = parsed.foundUnits.filter((u) => {
                const uid = String(u?.id || '');
                if (!uid || seen.has(uid) || !remainingIdSet.has(uid)) return false;
                seen.add(uid);
                return true;
              });
              if (validDraft.length > 0) {
                foundUnitsRef.current = validDraft;
                setFoundUnits(validDraft);
                setRestoredCount(validDraft.length);
                setDuplicateScans(Array.isArray(parsed?.duplicateScans) ? parsed.duplicateScans.slice(0, 50) : []);
                setUnknownScans(Array.isArray(parsed?.unknownScans) ? parsed.unknownScans.slice(0, 50) : []);
                setSessionStarted(true);
              } else {
                localStorage.removeItem(currentKey);
              }
            } else {
              localStorage.removeItem(currentKey);
            }
          }
        } catch {
          try {
            localStorage.removeItem(currentKey);
          } catch {
            // Abaikan error storage
          }
        }
        setHydratedKey(currentKey);
      } else {
        const prevUnits = foundUnitsRef.current;
        const removedUnits = prevUnits.filter((u) => !remainingIdSet.has(String(u?.id)));
        if (removedUnits.length > 0) {
          const next = prevUnits.filter((u) => remainingIdSet.has(String(u?.id)));
          foundUnitsRef.current = next;
          setFoundUnits(next);
          if (removedUnits.length >= prevUnits.length) setConfirmReset(false);
          if (silent && !reportDoneRef.current) {
            setFeedback({
              type: 'error',
              text: `${removedUnits.length} unit dikeluarkan dari progres SO karena terjual atau sudah selesai SO di perangkat lain.`,
            });
          }
        }
      }
      setLoadingUnits(false);
    },
    [draftKey, cacheKey, fetchLatestRemainingUnits]
  );

  useEffect(() => {
    try {
      localStorage.removeItem(SO_DRAFT_KEY);
    } catch {
      // Abaikan error storage
    }
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchActiveUnits(false, { skipPreReset: true });
    });
    return () => {
      active = false;
    };
  }, [fetchActiveUnits]);

  useEffect(() => {
    if (hydratedKey !== draftKey || !sessionStarted || reportDone) return;
    try {
      if (foundUnits.length > 0 || duplicateScans.length > 0 || unknownScans.length > 0) {
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            tanggal: getTodayDateWIB(),
            foundUnits,
            duplicateScans,
            unknownScans,
            updatedAt: new Date().toISOString(),
          })
        );
      } else {
        localStorage.removeItem(draftKey);
      }
    } catch {
      // Abaikan jika storage penuh
    }
  }, [sessionStarted, reportDone, foundUnits, duplicateScans, unknownScans, hydratedKey, draftKey]);

  useEffect(() => {
    if (!confirmReset) return;
    const timer = setTimeout(() => setConfirmReset(false), 3500);
    return () => clearTimeout(timer);
  }, [confirmReset]);

  useRealtimeSync(['units', 'so_sessions'], () => {
    if (!reportDoneRef.current && !savingRef.current && !finishLockRef.current) {
      fetchActiveUnits(true);
    }
  });

  const handleResetDraft = () => {
    if (foundUnits.length === 0 || savingRef.current || finishLockRef.current) return;
    if (!confirmReset) return setConfirmReset(true);
    try {
      localStorage.removeItem(draftKey);
    } catch {
      // Abaikan error storage
    }
    foundUnitsRef.current = [];
    setFoundUnits([]);
    setDuplicateScans([]);
    setUnknownScans([]);
    setRestoredCount(0);
    setConfirmReset(false);
    setConfirmFinishModal(false);
    setModelFilter('ALL');
    setFeedback({ type: 'success', text: 'Progres scan sesi ini di-reset ke 0.' });
  };

  const handleRemoveFound = (unitIdOrKode) => {
    if (savingRef.current || finishLockRef.current || loadingUnits || hydratedKey !== draftKey) return;
    const target = String(unitIdOrKode || '');
    const next = foundUnitsRef.current.filter(
      (u) => String(u.id) !== target && normalizeKode(u.kode) !== normalizeKode(target)
    );
    if (next.length === foundUnitsRef.current.length) return;
    foundUnitsRef.current = next;
    setFoundUnits(next);
    setRestoredCount((c) => Math.max(0, c - 1));
    setConfirmReset(false);
    setFeedback({ type: 'success', text: 'Unit dibatalkan dari hitungan SO.' });
  };

  const handleScan = async (rawText, meta = {}) => {
    if (
      savingRef.current ||
      finishLockRef.current ||
      loadingUnits ||
      hydratedKey !== draftKey ||
      isScanningRef.current
    ) {
      return;
    }

    const isManual = !!meta.isManual;
    let rawValue = '';
    let inputLabel = '';
    setConfirmReset(false);

    if (isManual) {
      const cleanDigits = String(rawText || '').replace(/\D/g, '');
      if (cleanDigits.length < 6) {
        playErrorBeep();
        return setFeedback({ type: 'error', text: 'Masukkan minimal 6 digit terakhir IMEI.' });
      }
      rawValue = cleanDigits;
      inputLabel = `IMEI ...${cleanDigits.slice(-6)}`;
    } else {
      const kode = normalizeKode(parseQrPayload(rawText)?.kode);
      if (!kode) return;
      rawValue = kode;
      inputLabel = kode;
    }

    isScanningRef.current = true;
    try {
      const { data, error } = await apiRequest('/api/so', {
        method: 'POST',
        body: { action: 'verify_scan', isManual, rawValue },
      });
      if (!mountedRef.current) return;

      if (error) {
        playErrorBeep();
        return setFeedback({ type: 'error', text: error.message || 'Gagal memverifikasi scan.' });
      }

      if (data?.status === 'already_done') {
        playErrorBeep();
        return setFeedback({
          type: 'error',
          text: `Ditolak: ${data.kode || inputLabel} sudah selesai SO hari ini.`,
        });
      }

      if (data?.status !== 'ok' || !data?.unit) {
        playErrorBeep();
        setUnknownScans((prev) => [{ label: inputLabel, time: getCurrentTimeWIB() }, ...prev].slice(0, 50));
        return setFeedback({ type: 'error', text: `Tidak dikenal / bukan stok aktif: ${inputLabel}` });
      }

      const match = data.unit;
      if (foundUnitsRef.current.some((u) => String(u.id) === String(match.id))) {
        playErrorBeep();
        setDuplicateScans((prev) =>
          [{ kode: match.kode, type: match.type, time: getCurrentTimeWIB() }, ...prev].slice(0, 50)
        );
        return setFeedback({
          type: 'error',
          text: `Dobel scan: ${match.kode} (${match.type}) sudah terhitung di sesi ini.`,
        });
      }

      playSuccessBeep();
      const nextFound = [match, ...foundUnitsRef.current];
      foundUnitsRef.current = nextFound;
      setFoundUnits(nextFound);
      setListTab('scanned');
      setFeedback({ type: 'success', text: `Cocok${isManual ? ' (Manual IMEI)' : ''}: ${match.kode} · ${match.type}` });
    } finally {
      isScanningRef.current = false;
    }
  };

  const handleFinishSession = async () => {
    if (finishLockRef.current || savingRef.current || foundUnitsRef.current.length === 0) return;
    finishLockRef.current = true;
    savingRef.current = true;
    setSaving(true);

    try {
      const payload = {
        action: 'finish',
        foundUnitIds: foundUnitsRef.current.map((u) => u.id),
        dobel_scans: duplicateScans,
        tidak_dikenal_scans: unknownScans,
      };

      const { data, error } = await apiRequest('/api/so', { method: 'POST', body: payload });
      if (error) {
        if (error.status === 409) {
          localStorage.removeItem(draftKey);
          foundUnitsRef.current = [];
          if (mountedRef.current) {
            setFoundUnits([]);
            setRestoredCount(0);
            await fetchActiveUnits(false);
          }
        }
        throw error;
      }

      notifyDataChanged(['so_sessions']);
      try {
        localStorage.removeItem(draftKey);
      } catch {
        // Abaikan error storage
      }

      foundUnitsRef.current = [];
      if (!mountedRef.current) return;

      const savedSession = data?.session || {};
      const summary = {
        ...savedSession,
        tidak_ditemukan_units: Array.isArray(savedSession.tidak_ditemukan_units)
          ? savedSession.tidak_ditemukan_units
          : [],
        duplicateScans,
        unknownScans,
      };
      reportDoneRef.current = summary;
      setReportDone(summary);
      setSessionStarted(false);
      setConfirmFinishModal(false);
      setFoundUnits([]);
      setDuplicateScans([]);
      setUnknownScans([]);
      setRestoredCount(0);
      setConfirmReset(false);
      setModelFilter('ALL');
      setListTab('missing');
      setFeedback(null);
      await fetchActiveUnits(false);
    } catch (err) {
      if (mountedRef.current) {
        playErrorBeep();
        setFeedback({ type: 'error', text: err.message || 'Gagal menyimpan laporan SO.' });
      }
    } finally {
      finishLockRef.current = false;
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  const foundIdSet = useMemo(
    () => new Set(foundUnits.map((u) => String(u?.id))),
    [foundUnits]
  );
  const missingUnits = useMemo(
    () => activeUnits.filter((u) => !foundIdSet.has(String(u?.id))),
    [activeUnits, foundIdSet]
  );
  const modelSummary = useMemo(() => {
    const counts = new Map();
    missingUnits.forEach((u) => {
      const label = String(u?.type || '-').trim() || '-';
      counts.set(label, (counts.get(label) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type, 'id'));
  }, [missingUnits]);

  const effectiveModelFilter = modelSummary.some((m) => m.type === modelFilter) ? modelFilter : 'ALL';
  const filteredMissingUnits = useMemo(
    () =>
      effectiveModelFilter === 'ALL'
        ? missingUnits
        : missingUnits.filter((u) => (String(u?.type || '-').trim() || '-') === effectiveModelFilter),
    [missingUnits, effectiveModelFilter]
  );
  const progressPct =
    activeUnits.length > 0 ? Math.min(100, Number(((foundUnits.length / activeUnits.length) * 100).toFixed(1))) : 0;
  const canFinish = foundUnits.length > 0 && !saving;
  const displayRestored = Math.min(restoredCount, foundUnits.length);

  const requestFinishSession = () => {
    if (!canFinish) return;
    if (missingUnits.length > 0) return setConfirmFinishModal(true);
    handleFinishSession();
  };

  const finishButtonContent = saving ? (
    <>
      <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin" />
      <span>Menyimpan Laporan...</span>
    </>
  ) : (
    <>
      <Flag className="w-4 h-4 sm:w-5 sm:h-5" />
      <span>
        {foundUnits.length === 0
          ? 'Scan minimal 1 unit untuk selesai'
          : `Selesai Sesi & Simpan (${foundUnits.length}/${activeUnits.length})`}
      </span>
    </>
  );

  return (
    <div className={`min-h-[100dvh] bg-transparent flex flex-col ${sessionStarted && !reportDone ? 'pb-28 lg:pb-0' : 'pb-8'}`}>
      <Header title="Scan SO / Stock Opname" subtitle="PALUCAGADA GADGET · Audit Fisik Harian" onBack={onBack} />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 lg:px-12 py-4 sm:py-8">
        {reportDone ? (
          <div className="lux-card rounded-[26px] sm:rounded-3xl p-5 sm:p-8 max-w-4xl mx-auto">
            <div className="flex items-center gap-2 text-emerald-300 text-[12px] font-bold mb-1">
              <CheckCircle2 className="w-4 h-4" />
              <span>LAPORAN TERSIMPAN</span>
            </div>
            <h2 className="font-display text-[20px] sm:text-[26px] font-bold text-ink">Laporan Stock Opname Selesai</h2>
            <p className="text-[13px] sm:text-[15px] text-secondary mt-0.5">
              Tanggal: {reportDone.tanggal} · Petugas: <b className="text-ink">{reportDone.petugas}</b>
            </p>

            <div className="grid grid-cols-3 gap-2.5 sm:gap-4 my-4 sm:my-6">
              <div className="p-3 sm:p-5 rounded-2xl bg-obsidian/65 border border-border text-center sm:text-left">
                <div className="text-[11px] sm:text-[14px] text-secondary">Target Audit</div>
                <div className="text-[20px] sm:text-[30px] font-bold text-ink mt-0.5">{reportDone.total_aktif}</div>
              </div>
              <div className="p-3 sm:p-5 rounded-2xl bg-emerald-500/12 border border-emerald-400/30 text-center sm:text-left">
                <div className="text-[11px] sm:text-[14px] text-emerald-300">Cocok</div>
                <div className="text-[20px] sm:text-[30px] font-bold text-emerald-200 mt-0.5">{reportDone.ditemukan_count}</div>
              </div>
              <div className="p-3 sm:p-5 rounded-2xl bg-danger-bg border border-danger/35 text-center sm:text-left">
                <div className="text-[11px] sm:text-[14px] text-danger">Selisih</div>
                <div className="text-[20px] sm:text-[30px] font-bold text-danger mt-0.5">{reportDone.tidak_ditemukan_count}</div>
              </div>
            </div>

            {reportDone.tidak_ditemukan_units.length > 0 && (
              <div className="mb-5">
                <h3 className="text-[13.5px] sm:text-[16px] font-bold sm:font-semibold text-danger mb-2.5">
                  Daftar unit belum ditemukan ({reportDone.tidak_ditemukan_units.length}):
                </h3>
                <div className="max-h-56 overflow-y-auto border border-danger/35 rounded-2xl divide-y divide-border/80 bg-obsidian/65">
                  {reportDone.tidak_ditemukan_units.map((u) => (
                    <div key={String(u.id ?? u.kode)} className="px-3.5 sm:px-5 py-2.5 sm:py-3 flex flex-col sm:flex-row sm:justify-between gap-0.5 text-[12.5px] sm:text-[14px]">
                      <span>
                        {isSupervisor && <b className="text-gold-light">{u.kode} · </b>}
                        {u.type || '-'} ({u.warna || '-'})
                      </span>
                      <span className="text-secondary text-[11.5px] sm:text-[13.5px]">
                        {isSupervisor ? `IMEI: ${u.imei || '-'}` : `${u.ex || '-'} · BH ${formatBh(u.bh)} · ${u.garansi || '-'}`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(reportDone.duplicateScans?.length > 0 || reportDone.unknownScans?.length > 0) && (
              <div className="mb-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {reportDone.duplicateScans?.length > 0 && (
                  <div className="p-3 rounded-2xl bg-amber-400/12 border border-amber-300/30 text-[12px] sm:text-[13px]">
                    <div className="font-bold text-amber-200 mb-1">
                      Catatan Dobel Scan Sesi Ini ({reportDone.duplicateScans.length}x)
                    </div>
                    <div className="max-h-24 overflow-y-auto space-y-0.5 text-amber-100/85">
                      {reportDone.duplicateScans.map((item, idx) => (
                        <div key={`${item.kode}-${idx}`}>
                          {item.time} WIB · {isSupervisor ? `${item.kode} · ` : ''}{item.type || '-'}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {reportDone.unknownScans?.length > 0 && (
                  <div className="p-3 rounded-2xl bg-danger-bg border border-danger/35 text-[12px] sm:text-[13px]">
                    <div className="font-bold text-danger mb-1">
                      Catatan Scan Tidak Dikenal ({reportDone.unknownScans.length}x)
                    </div>
                    <div className="max-h-24 overflow-y-auto space-y-0.5 text-danger/90">
                      {reportDone.unknownScans.map((item, idx) => (
                        <div key={`${item.label}-${idx}`}>{item.time} WIB · {item.label}</div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={async () => {
                reportDoneRef.current = null;
                setReportDone(null);
                foundUnitsRef.current = [];
                setFoundUnits([]);
                setDuplicateScans([]);
                setUnknownScans([]);
                setRestoredCount(0);
                setModelFilter('ALL');
                setListTab('missing');
                setFeedback(null);
                await fetchActiveUnits(false);
              }}
              className="w-full sm:w-auto h-12 sm:h-13 px-7 rounded-xl sm:rounded-2xl lux-btn-gold"
            >
              Kembali ke Menu SO
            </button>
          </div>
        ) : !sessionStarted ? (
          <div className="lux-card rounded-[26px] sm:rounded-3xl p-6 sm:p-10 max-w-xl mx-auto text-center my-2 sm:my-8">
            <span className="inline-block px-3.5 py-1 rounded-full bg-gold/12 border border-gold/30 text-[11px] font-semibold text-gold-light mb-3 tracking-wide">
              Sesi: SO Harian · {formatTodayShortWIB()}
            </span>
            <h2 className="font-display text-[21px] sm:text-[26px] font-bold text-ink">Mulai sesi Stock Opname</h2>
            <p className="text-[13px] sm:text-[16px] text-secondary mt-1.5">
              Unit berstatus <b className="text-gold-light">AKTIF</b> yang belum di-SO hari ini:
            </p>
            <div className="text-[44px] sm:text-[52px] font-extrabold lux-gold-text my-4 sm:my-5 tracking-tight tabular-nums">
              {loadingUnits ? '...' : loadError ? '-' : `${activeUnits.length} Unit`}
            </div>

            {loadError && (
              <div className="text-left bg-danger-bg border border-danger/35 text-danger rounded-2xl p-3.5 mb-4 text-[12.5px] sm:text-[14px]">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold">Gagal memuat data stok</div>
                    <p className="mt-0.5">{loadError}</p>
                    <button type="button" onClick={() => fetchActiveUnits(false)} className="mt-2 px-3 py-1 rounded-lg bg-red-600 text-white text-[11.5px] font-bold">
                      Coba Lagi
                    </button>
                  </div>
                </div>
              </div>
            )}

            {!loadingUnits && !loadError && printedPendingCount > 0 && (
              <div className="text-left bg-amber-400/12 border border-amber-300/35 text-amber-100 rounded-2xl p-3.5 mb-4 text-[12.5px] sm:text-[13.5px]">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-amber-200">{printedPendingCount} unit masih berstatus DICETAK</div>
                    <p className="text-amber-100/85 mt-0.5">
                      Unit ini belum di-<b>Scan Barang Masuk</b> sehingga belum masuk hitungan SO.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {!loadingUnits && !loadError && alreadySoCount > 0 && (
              <div className="flex items-center justify-center gap-2 text-[12.5px] sm:text-[14px] text-emerald-300 bg-emerald-500/12 border border-emerald-400/30 rounded-2xl py-3 px-4 mb-5">
                <ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                <span>{alreadySoCount} unit sudah selesai SO hari ini (otomatis dikunci).</span>
              </div>
            )}

            <button
              type="button"
              disabled={loadingUnits || !!loadError || activeUnits.length === 0}
              onClick={() => {
                foundUnitsRef.current = [];
                setFoundUnits([]);
                setDuplicateScans([]);
                setUnknownScans([]);
                setRestoredCount(0);
                setConfirmReset(false);
                setModelFilter('ALL');
                setListTab('missing');
                setFeedback(null);
                setSessionStarted(true);
              }}
              className="w-full h-12 sm:h-14 rounded-xl sm:rounded-2xl lux-btn-gold text-[15px] sm:text-[16px] flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Play className="w-4 h-4 sm:w-5 sm:h-5" />
              <span>
                {loadError
                  ? 'Gagal Memuat Stok'
                  : !loadingUnits && activeUnits.length === 0
                  ? 'Semua stok hari ini sudah di-SO'
                  : 'Mulai sesi SO'}
              </span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-7">
            <section className="lg:col-span-5 lux-card rounded-[24px] lg:rounded-3xl p-4 sm:p-7">
              <h2 className="hidden lg:block text-[20px] font-semibold text-ink mb-4">Scan QR unit fisik</h2>
              <QrScannerBox onScan={handleScan} disabled={saving} allowManual />
              {feedback && (
                <div
                  className={`flex items-center gap-2.5 p-3 sm:p-4 mt-3.5 sm:mt-5 rounded-xl sm:rounded-2xl border text-[12.5px] sm:text-[13.5px] font-medium ${
                    feedback.type === 'error'
                      ? 'bg-danger-bg border-danger/35 text-danger'
                      : 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300'
                  }`}
                >
                  {feedback.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}
            </section>

            <section className="lg:col-span-7 lux-card rounded-[24px] lg:rounded-3xl p-4 sm:p-7 flex flex-col justify-between">
              <div>
                <div className="p-3.5 sm:p-5 rounded-2xl bg-obsidian/65 border border-gold/22 mb-4 sm:mb-5">
                  <div className="flex items-center justify-between text-[13px] sm:text-[15px] font-bold sm:font-semibold text-ink mb-2">
                    <span>Progres SO: {foundUnits.length} / {activeUnits.length} unit</span>
                    <span className="text-gold-light">{progressPct}%</span>
                  </div>
                  <div className="w-full h-2.5 sm:h-3 rounded-full bg-surface overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-gold-deep via-gold to-gold-light transition-all duration-300" style={{ width: `${progressPct}%` }} />
                  </div>

                  {(duplicateScans.length > 0 || unknownScans.length > 0) && (
                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      {duplicateScans.length > 0 && (
                        <span className="px-2 py-0.5 rounded-lg bg-amber-400/12 border border-amber-300/30 text-amber-200 text-[11px] font-semibold">
                          Dobel: {duplicateScans.length}
                        </span>
                      )}
                      {unknownScans.length > 0 && (
                        <span className="px-2 py-0.5 rounded-lg bg-danger-bg border border-danger/35 text-danger text-[11px] font-semibold">
                          Tidak dikenal: {unknownScans.length}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 mt-2.5 text-[11px] sm:text-[12px] text-secondary">
                    <span>
                      {displayRestored > 0
                        ? `Progres ${displayRestored} unit dipulihkan otomatis`
                        : `Auto-save aktif · ${formatTodayShortWIB()}`}
                    </span>
                    {foundUnits.length > 0 && (
                      <button
                        type="button"
                        onClick={handleResetDraft}
                        disabled={saving}
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold transition disabled:opacity-40 ${
                          confirmReset ? 'bg-red-600 text-white' : 'bg-surface border border-border text-secondary hover:text-gold-light hover:border-gold/40'
                        }`}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{confirmReset ? 'Yakin?' : 'Reset Draft'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 p-1 rounded-xl bg-obsidian/80 border border-border mb-3">
                  <button
                    type="button"
                    onClick={() => setListTab('missing')}
                    className={`flex-1 h-8.5 sm:h-9 rounded-lg text-[12px] sm:text-[13px] font-semibold transition ${
                      listTab === 'missing' ? 'bg-gold text-gold-ink shadow-2xs' : 'text-secondary hover:text-ink'
                    }`}
                  >
                    Belum ditemukan ({missingUnits.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setListTab('scanned')}
                    className={`flex-1 h-8.5 sm:h-9 rounded-lg text-[12px] sm:text-[13px] font-semibold transition ${
                      listTab === 'scanned' ? 'bg-gold text-gold-ink shadow-2xs' : 'text-secondary hover:text-ink'
                    }`}
                  >
                    Terakhir discan ({foundUnits.length})
                  </button>
                </div>

                {listTab === 'missing' ? (
                  <>
                    <div className="flex items-center justify-between text-[11.5px] sm:text-[12px] text-secondary mb-2">
                      <span>Daftar unit belum audit</span>
                      <span>Kode &amp; IMEI disembunyikan</span>
                    </div>

                    {missingUnits.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pb-2.5 mb-1">
                        <button
                          type="button"
                          onClick={() => setModelFilter('ALL')}
                          className={`px-2.5 py-1 rounded-full border text-[11px] sm:text-[12px] font-semibold transition ${
                            effectiveModelFilter === 'ALL' ? 'bg-gold text-gold-ink border-gold' : 'bg-surface/80 text-secondary border-border hover:text-ink hover:border-gold/40'
                          }`}
                        >
                          Semua ({missingUnits.length})
                        </button>
                        {modelSummary.map((item) => (
                          <button
                            key={item.type}
                            type="button"
                            onClick={() => setModelFilter(item.type)}
                            className={`px-2.5 py-1 rounded-full border text-[11px] sm:text-[12px] font-semibold transition ${
                              effectiveModelFilter === item.type ? 'bg-gold text-gold-ink border-gold' : 'bg-surface/80 text-secondary border-border hover:text-ink hover:border-gold/40'
                            }`}
                          >
                            {item.type} ({item.count})
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="max-h-60 lg:h-[260px] overflow-y-auto border border-border rounded-2xl divide-y divide-border/80 bg-obsidian/60">
                      {missingUnits.length === 0 ? (
                        <div className="py-10 lg:h-full flex items-center justify-center text-[13px] sm:text-[15px] font-medium text-emerald-300 px-4 text-center">
                          Semua unit aktif sudah cocok ter-scan!
                        </div>
                      ) : (
                        filteredMissingUnits.map((u) => (
                          <div key={String(u.id ?? u.kode)} className="px-3.5 sm:px-5 py-3 flex items-center justify-between gap-2 hover:bg-surface/50 transition-colors">
                            <div className="min-w-0">
                              <div className="font-bold text-[13.5px] sm:text-[15px] text-ink truncate">{u.type || '-'}</div>
                              <div className="text-[11.5px] sm:text-[13px] text-secondary">
                                {u.warna || '-'} · {u.ex || '-'} · BH {formatBh(u.bh)}
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-lg bg-surface border border-border text-[10.5px] sm:text-[12px] font-medium text-secondary shrink-0">
                              Belum audit
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                ) : (
                  <div className="max-h-64 lg:h-[285px] overflow-y-auto border border-border rounded-2xl divide-y divide-border/80 bg-obsidian/60">
                    {foundUnits.length === 0 ? (
                      <div className="py-10 lg:h-full flex items-center justify-center text-[13px] text-secondary px-4 text-center">
                        Belum ada unit yang ter-scan di sesi ini.
                      </div>
                    ) : (
                      foundUnits.map((u) => (
                        <div key={String(u.id ?? u.kode)} className="px-3.5 sm:px-5 py-3 flex items-center justify-between gap-2 hover:bg-surface/50 transition-colors">
                          <div className="min-w-0 pr-2">
                            <div className="font-bold text-[13.5px] sm:text-[15px] text-ink truncate">
                              {u.type || '-'} · {u.warna || '-'}
                            </div>
                            <div className="text-[11.5px] sm:text-[12.5px] text-secondary truncate">
                              KODE: <span className="text-gold-light">{u.kode}</span> · IMEI: {u.imei || '-'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[11px] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              OK
                            </span>
                            <button
                              type="button"
                              disabled={saving || loadingUnits || hydratedKey !== draftKey}
                              onClick={() => handleRemoveFound(u.id)}
                              aria-label={`Batalkan ${u.kode} dari hitungan SO`}
                              className="p-1.5 sm:p-2 text-secondary hover:text-danger rounded-xl hover:bg-danger-bg transition disabled:opacity-40"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={!canFinish}
                onClick={requestFinishSession}
                className="hidden lg:flex w-full h-14 mt-6 rounded-2xl lux-btn-gold text-[16px] items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {finishButtonContent}
              </button>
            </section>
          </div>
        )}
      </main>

      {sessionStarted && !reportDone && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 lux-header border-t border-gold/18 border-b-0 px-4 pt-2.5 pb-[calc(0.65rem+env(safe-area-inset-bottom))] z-30">
          <button
            type="button"
            disabled={!canFinish}
            onClick={requestFinishSession}
            className="w-full h-12 rounded-xl lux-btn-gold text-[14.5px] flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {finishButtonContent}
          </button>
          <p className="text-center text-[10.5px] text-secondary mt-1.5">
            Progres ter-backup otomatis · Simpan final ke PostgreSQL WIB
          </p>
        </div>
      )}

      {confirmFinishModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="lux-card rounded-3xl w-full max-w-md p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-400/12 border border-amber-300/30 text-amber-200 text-[11px] font-bold uppercase">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Sesi SO Belum 100%
                </span>
                <h3 className="text-[18px] font-bold text-ink mt-2">Simpan laporan SO sekarang?</h3>
                <p className="text-[13px] text-secondary mt-1 leading-relaxed">
                  Ter-scan <b className="text-ink">{foundUnits.length} / {activeUnits.length} unit</b>. Masih ada{' '}
                  <b className="text-danger">{missingUnits.length} unit belum ditemukan</b> dan akan tercatat sebagai selisih.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmFinishModal(false)}
                className="w-9 h-9 rounded-xl lux-btn-secondary flex items-center justify-center text-secondary hover:text-ink shrink-0"
                aria-label="Tutup konfirmasi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmFinishModal(false)}
                className="h-11 px-4 rounded-xl lux-btn-secondary text-[13.5px] font-semibold"
              >
                Lanjut Scan
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setConfirmFinishModal(false);
                  handleFinishSession();
                }}
                className="h-11 px-5 rounded-xl lux-btn-gold text-[13.5px] font-semibold flex items-center gap-2 disabled:opacity-50"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Ya, Simpan Laporan</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
