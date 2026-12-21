import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Trash2,
  Loader2,
  ScanLine,
  RotateCcw,
} from 'lucide-react';
import Header from './Header';
import QrScannerBox from './QrScannerBox';
import { playSuccessBeep, playErrorBeep } from '../lib/sound';
import { apiRequest, notifyDataChanged } from '../lib/api';
import {
  normalizeKode,
  formatBh,
  getTodayDateWIB,
  getCurrentTimeWIB,
  sanitizeDraftItems,
  lookupUnitByManualImei,
  lookupUnitByQr,
  partitionQueueByServerStatus,
} from '../lib/scanUtils';
import { useRealtimeSync } from '../hooks/useRealtimeSync';

export default function ScanQueuePage({ user, onBack, config }) {
  const {
    storageKey,
    itemsField,
    dateField,
    apiAction,
    expectedStatus,
    statusLabel,
    syncTables,
    notifyTables,
    title,
    subtitle,
    scanHeading,
    scanDesc,
    cameraBadgeText,
    cameraBadgeClass,
    queueTitle,
    queueHint,
    emptyText,
    itemBadgeText,
    itemBadgeClass,
    confirmLabel,
    savingLabel,
    resetSuccessText,
    lastCardTitle,
    lastStatusLabel,
    lastDotClass,
    lastTextClass,
    lastActionText,
    lastDeltaLabel,
    lastDeltaSign,
    icon: ActionIcon,
    lookupNotFoundManual,
    lookupNotFoundQr,
    duplicateInQueueText,
    wrongStatusText,
    scanSuccessText,
    confirmSuccessText,
    confirmFailText,
    restoreRemovedText,
    restoreAllRemovedText,
    realtimeRemovedText,
  } = config;

  const draftKey = `${storageKey}_${user?.id || 'anon'}`;
  const nama = user?.user_metadata?.nama || user?.email?.split('@')[0] || 'Staf Toko';

  const [queue, setQueue] = useState([]);
  const [hydratedKey, setHydratedKey] = useState(null);
  const [restoredCount, setRestoredCount] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const [lastBatch, setLastBatch] = useState(null);

  const isScanningRef = useRef(false);
  const confirmLockRef = useRef(false);
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  const queueRef = useRef(queue);

  const isHydrating = hydratedKey !== draftKey;
  const isHydratingRef = useRef(isHydrating);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);
  useEffect(() => {
    savingRef.current = saving;
  }, [saving]);
  useEffect(() => {
    isHydratingRef.current = isHydrating;
  }, [isHydrating]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const readDraftList = (parsed) => parsed?.[itemsField] || [];

  // Pulihkan antrean per akun & per tanggal WIB, lalu validasi ulang ke server
  useEffect(() => {
    let active = true;
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Abaikan error storage
    }

    const restore = async () => {
      try {
        const raw = localStorage.getItem(draftKey);
        if (!raw) {
          if (active) setQueue([]);
          return;
        }
        const parsed = JSON.parse(raw);
        const cleanItems = sanitizeDraftItems(readDraftList(parsed));

        if (parsed?.[dateField] !== getTodayDateWIB() || cleanItems.length === 0) {
          localStorage.removeItem(draftKey);
          if (active) setQueue([]);
          return;
        }

        if (active) {
          queueRef.current = cleanItems;
          setQueue(cleanItems);
        }

        const ids = cleanItems.map((u) => u.id);
        const { data: lookupData, error } = await apiRequest('/api/units', {
          query: { ids: ids.join(',') },
        });
        if (!active) return;

        if (error) {
          setRestoredCount(cleanItems.length);
          setFeedback({
            type: 'error',
            text: `Antrean lokal (${cleanItems.length} unit) dipulihkan, tapi gagal validasi ke server. Cek koneksi internet.`,
          });
          return;
        }

        const freshRows = lookupData?.rows || [];
        const validatedIds = new Set(ids.map(String));
        const freshMap = new Map(freshRows.map((row) => [String(row.id), row]));
        const validOrdered = cleanItems
          .map((u) => {
            const fresh = freshMap.get(String(u.id));
            if (!fresh || fresh.status !== expectedStatus) return null;
            return { ...u, ...fresh };
          })
          .filter(Boolean);
        const removedCount = cleanItems.length - validOrdered.length;

        setQueue((prev) => {
          const newlyScanned = prev.filter((u) => !validatedIds.has(String(u?.id)));
          const merged = sanitizeDraftItems([...newlyScanned, ...validOrdered]);
          queueRef.current = merged;
          return merged;
        });

        setRestoredCount(validOrdered.length);
        if (validOrdered.length === 0) {
          localStorage.removeItem(draftKey);
        }
        if (removedCount > 0) {
          setFeedback({
            type: 'error',
            text:
              validOrdered.length > 0
                ? restoreRemovedText(validOrdered.length, removedCount)
                : restoreAllRemovedText(removedCount),
          });
        }
      } catch {
        try {
          localStorage.removeItem(draftKey);
        } catch {
          // Abaikan error storage
        }
        if (active) setQueue([]);
      } finally {
        if (active) setHydratedKey(draftKey);
      }
    };

    restore();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  // Auto-save perubahan antrean setelah proses hydrate selesai
  useEffect(() => {
    if (hydratedKey !== draftKey) return;
    try {
      if (queue.length > 0) {
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            [dateField]: getTodayDateWIB(),
            [itemsField]: queue,
            updatedAt: new Date().toISOString(),
          })
        );
      } else {
        localStorage.removeItem(draftKey);
      }
    } catch {
      // Abaikan jika storage penuh
    }
  }, [queue, hydratedKey, draftKey, dateField, itemsField]);

  // Auto-batal konfirmasi reset setelah 3.5 detik
  useEffect(() => {
    if (!confirmReset) return;
    const timer = setTimeout(() => setConfirmReset(false), 3500);
    return () => clearTimeout(timer);
  }, [confirmReset]);

  const syncQueueWithServer = useCallback(async () => {
    if (savingRef.current || confirmLockRef.current || isHydratingRef.current) return;
    const unitIds = queueRef.current
      .map((u) => u?.id)
      .filter((id) => id !== null && id !== undefined);
    if (unitIds.length === 0) return;

    try {
      const { data, error } = await apiRequest('/api/units', {
        query: { ids: unitIds.join(',') },
      });
      if (
        !mountedRef.current ||
        savingRef.current ||
        confirmLockRef.current ||
        isHydratingRef.current ||
        error
      ) {
        return;
      }

      const { removedUnits } = partitionQueueByServerStatus(
        queueRef.current,
        data?.rows || [],
        expectedStatus,
        new Set(unitIds.map(String))
      );
      if (removedUnits.length === 0) return;

      const removedIds = new Set(removedUnits.map((u) => String(u?.id)));
      const nextQueue = queueRef.current.filter((u) => !removedIds.has(String(u?.id)));
      queueRef.current = nextQueue;
      setQueue(nextQueue);
      setRestoredCount((c) => (nextQueue.length === 0 ? 0 : Math.min(c, nextQueue.length)));
      setConfirmReset(false);
      setFeedback({
        type: 'error',
        text: realtimeRemovedText(
          removedUnits.length,
          removedUnits.map((u) => u?.kode).filter(Boolean).join(', ')
        ),
      });
    } catch {
      // Abaikan error jaringan sesaat
    }
  }, [expectedStatus, realtimeRemovedText]);

  useRealtimeSync(syncTables, syncQueueWithServer);

  const handleScan = async (rawText, meta = {}) => {
    if (
      savingRef.current ||
      confirmLockRef.current ||
      isScanningRef.current ||
      isHydratingRef.current
    ) {
      return;
    }
    isScanningRef.current = true;

    try {
      const isManual = !!meta.isManual;
      setConfirmReset(false);

      const lookupResult = isManual
        ? await lookupUnitByManualImei(rawText, {
            preferredStatus: expectedStatus,
            statusLabel,
            notFoundMessage: lookupNotFoundManual,
          })
        : await lookupUnitByQr(rawText, {
            notFoundMessage: lookupNotFoundQr,
          });

      if (
        !mountedRef.current ||
        savingRef.current ||
        confirmLockRef.current ||
        isHydratingRef.current ||
        lookupResult.empty
      ) {
        return;
      }

      if (lookupResult.errorText) {
        playErrorBeep();
        setFeedback({ type: 'error', text: lookupResult.errorText });
        return;
      }

      const { unit, labelInput } = lookupResult;
      if (!unit || unit.id === null || unit.id === undefined) {
        playErrorBeep();
        setFeedback({ type: 'error', text: 'Data unit tidak lengkap. Hubungi Supervisor.' });
        return;
      }

      const kodeUnik = normalizeKode(unit.kode);
      if (queueRef.current.some((u) => normalizeKode(u?.kode) === kodeUnik)) {
        playErrorBeep();
        setFeedback({ type: 'error', text: duplicateInQueueText(unit, labelInput) });
        return;
      }

      if (unit.status !== expectedStatus) {
        playErrorBeep();
        setFeedback({ type: 'error', text: wrongStatusText(unit) });
        return;
      }

      playSuccessBeep();
      const next = [unit, ...queueRef.current];
      queueRef.current = next;
      setQueue(next);
      setFeedback({ type: 'success', text: scanSuccessText(unit, isManual) });
    } catch {
      if (mountedRef.current) {
        playErrorBeep();
        setFeedback({
          type: 'error',
          text: 'Gagal memproses scan. Periksa koneksi internet lalu coba lagi.',
        });
      }
    } finally {
      isScanningRef.current = false;
    }
  };

  const handleRemove = (kode) => {
    if (savingRef.current || confirmLockRef.current || isHydrating) return;
    const target = normalizeKode(kode);
    setConfirmReset(false);
    if (queueRef.current.some((u) => normalizeKode(u?.kode) === target)) {
      const next = queueRef.current.filter((u) => normalizeKode(u?.kode) !== target);
      queueRef.current = next;
      setQueue(next);
      setRestoredCount((c) => Math.max(0, c - 1));
    }
  };

  const handleReset = () => {
    if (queue.length === 0 || savingRef.current || confirmLockRef.current || isHydrating) return;
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    try {
      localStorage.removeItem(draftKey);
    } catch {
      // Abaikan error storage
    }
    queueRef.current = [];
    setQueue([]);
    setRestoredCount(0);
    setConfirmReset(false);
    setFeedback({ type: 'success', text: resetSuccessText });
  };

  const handleConfirm = async () => {
    const targetUnits = queueRef.current;
    if (targetUnits.length === 0 || savingRef.current || confirmLockRef.current || isHydrating) {
      return;
    }

    const unitIds = targetUnits
      .map((u) => u?.id)
      .filter((id) => id !== null && id !== undefined);
    if (unitIds.length !== targetUnits.length) {
      playErrorBeep();
      setFeedback({
        type: 'error',
        text: 'Ada data unit yang tidak valid di antrean. Hapus lalu scan ulang.',
      });
      return;
    }

    confirmLockRef.current = true;
    savingRef.current = true;
    setSaving(true);
    setFeedback(null);
    setConfirmReset(false);

    const batchCount = targetUnits.length;
    const latestUnit = targetUnits[0];

    try {
      const { error } = await apiRequest('/api/units', {
        method: 'POST',
        body: {
          action: apiAction,
          unitIds,
          petugas: nama,
          tanggal: getTodayDateWIB(),
        },
      });
      if (error) throw error;

      notifyDataChanged(notifyTables);
      try {
        localStorage.removeItem(draftKey);
      } catch {
        // Abaikan error storage
      }
      if (!mountedRef.current) return;

      playSuccessBeep();
      setLastBatch({ unit: latestUnit, count: batchCount, time: getCurrentTimeWIB() });
      setFeedback({ type: 'success', text: confirmSuccessText(batchCount) });
      queueRef.current = [];
      setQueue([]);
      setRestoredCount(0);
    } catch (err) {
      if (!mountedRef.current) return;
      playErrorBeep();

      try {
        const { data: checkData, error: checkErr } = await apiRequest('/api/units', {
          query: { ids: unitIds.join(',') },
        });
        if (mountedRef.current && !checkErr && Array.isArray(checkData?.rows)) {
          const { validUnits, removedUnits } = partitionQueueByServerStatus(
            queueRef.current,
            checkData.rows,
            expectedStatus,
            new Set(unitIds.map(String))
          );
          if (removedUnits.length > 0) {
            queueRef.current = validUnits;
            setQueue(validUnits);
            setRestoredCount((c) => (validUnits.length === 0 ? 0 : Math.min(c, validUnits.length)));
            setConfirmReset(false);
            setFeedback({
              type: 'error',
              text: confirmFailText(
                removedUnits.length,
                removedUnits.map((u) => u?.kode).filter(Boolean).join(', ')
              ),
            });
            return;
          }
        }
      } catch {
        // Fallback ke pesan error utama
      }

      if (mountedRef.current) {
        setFeedback({ type: 'error', text: err.message || 'Gagal memproses antrean.' });
      }
    } finally {
      confirmLockRef.current = false;
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  const displayRestored = Math.min(restoredCount, queue.length);
  const canConfirm = queue.length > 0 && !saving && !isHydrating;

  const confirmButtonContent = saving ? (
    <>
      <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin" />
      <span>{savingLabel}</span>
    </>
  ) : (
    <>
      <ActionIcon className="w-4 h-4 sm:w-5 sm:h-5" />
      <span>
        {confirmLabel} ({queue.length} Unit)
      </span>
    </>
  );

  return (
    <div className="min-h-[100dvh] bg-transparent flex flex-col pb-28 lg:pb-0">
      <Header
        title={title}
        subtitle={subtitle}
        onBack={onBack}
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 lg:px-12 py-4 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-7">
        {/* KIRI: Scanner & Input Manual */}
        <section className="lg:col-span-5 lux-card rounded-[26px] lg:rounded-3xl p-4 sm:p-7">
          <div className="lg:hidden flex items-center justify-center mb-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-obsidian/80 border border-gold/25 text-[11.5px] font-semibold text-ink">
              <ScanLine className={`w-3.5 h-3.5 ${cameraBadgeClass}`} />
              <span>{cameraBadgeText}</span>
            </span>
          </div>

          <div className="hidden lg:block mb-4">
            <h2 className="text-[20px] font-semibold text-ink mb-1">{scanHeading}</h2>
            <p className="text-[13.5px] text-secondary">{scanDesc}</p>
          </div>

          <QrScannerBox onScan={handleScan} disabled={saving || isHydrating} allowManual />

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

        {/* KANAN: Antrean & Tombol Konfirmasi */}
        <section className="lg:col-span-7 lux-card rounded-[26px] lg:rounded-3xl p-4 sm:p-7 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-2 mb-3 sm:mb-4">
              <div className="min-w-0">
                <h2 className="text-[15.5px] sm:text-[20px] font-bold sm:font-semibold text-ink tracking-tight">
                  {queueTitle} ({queue.length})
                </h2>
                <p className="text-[11.5px] sm:text-[13px] text-secondary truncate">
                  {displayRestored > 0
                    ? `Antrean ${displayRestored} unit dipulihkan otomatis`
                    : queueHint}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {queue.length > 0 && (
                  <button
                    type="button"
                    onClick={handleReset}
                    disabled={saving || isHydrating}
                    className={`inline-flex items-center gap-1 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full sm:rounded-xl text-[11px] sm:text-[12px] font-semibold border transition disabled:opacity-40 ${
                      confirmReset
                        ? 'bg-red-600 text-white border-red-500'
                        : 'bg-surface/80 text-secondary border-border hover:text-gold-light hover:border-gold/40'
                    }`}
                  >
                    <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    <span>{confirmReset ? 'Yakin?' : 'Reset'}</span>
                  </button>
                )}
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                    queue.length > 0
                      ? 'bg-gold/18 text-gold-light border-gold/40'
                      : 'bg-surface/80 text-secondary border-border'
                  }`}
                >
                  {queue.length} Unit
                </span>
              </div>
            </div>

            {queue.length === 0 ? (
              <div className="py-8 lg:h-[340px] px-4 rounded-2xl bg-obsidian/55 border border-dashed border-border flex items-center justify-center text-center text-[12.5px] sm:text-[14px] text-secondary">
                {emptyText}
              </div>
            ) : (
              <div className="max-h-64 lg:max-h-[340px] overflow-y-auto divide-y divide-border/80 border border-border rounded-2xl bg-obsidian/65">
                {queue.map((u) => (
                  <div
                    key={u.kode}
                    className="flex items-center justify-between px-3.5 sm:px-4 py-3 hover:bg-surface/60 transition-colors"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[14px] font-bold text-gold-light">{u.kode}</span>
                        {itemBadgeText ? (
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${itemBadgeClass}`}
                          >
                            {itemBadgeText}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded-md bg-surface border border-border text-[10.5px] font-semibold text-ink">
                            {u.ex || '-'}
                          </span>
                        )}
                        <span className="text-[11px] text-secondary">BH {formatBh(u.bh)}</span>
                      </div>
                      <div className="text-[12.5px] font-medium text-ink mt-0.5 truncate">
                        {u.type || '-'} · {u.warna || '-'}
                      </div>
                      <div className="text-[11px] text-secondary font-mono truncate">
                        IMEI: {u.imei || '-'}{u.garansi ? ` · ${u.garansi}` : ''}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={saving || isHydrating}
                      onClick={() => handleRemove(u.kode)}
                      className="p-2 text-secondary hover:text-danger active:text-danger rounded-xl hover:bg-danger-bg shrink-0 disabled:opacity-40 transition"
                      aria-label="Hapus unit"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {lastBatch && (
              <div className="mt-4 rounded-2xl bg-obsidian/65 border border-gold/25 p-3.5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[13.5px] font-bold text-ink">{lastCardTitle}</span>
                  <span className={`inline-flex items-center gap-1.5 text-[11.5px] font-semibold ${lastTextClass}`}>
                    <span className={`w-2 h-2 rounded-full ${lastDotClass}`} />
                    {lastStatusLabel}
                  </span>
                </div>
                <div className="text-[13px] font-bold text-ink">
                  {lastBatch.unit.type || '-'} · {lastBatch.unit.warna || '-'}
                </div>
                <div className="text-[11.5px] text-secondary font-mono mt-0.5">
                  {lastBatch.unit.kode} · IMEI {lastBatch.unit.imei || '-'}
                </div>
                <div className="flex items-center justify-between text-[11.5px] text-secondary mt-1.5">
                  <span>
                    {lastActionText} · {lastBatch.time} WIB
                  </span>
                  <span className={`font-bold ${lastTextClass}`}>
                    {lastDeltaLabel} {lastDeltaSign}
                    {lastBatch.count} unit
                  </span>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirm}
            className="hidden lg:flex w-full h-14 mt-6 rounded-2xl lux-btn-gold text-[16px] items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {confirmButtonContent}
          </button>
        </section>
      </main>

      {/* Sticky Bottom CTA Khusus Mobile/Tablet */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 lux-header border-t border-gold/18 border-b-0 px-4 py-3 z-30 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <button
          type="button"
          disabled={!canConfirm}
          onClick={handleConfirm}
          className="w-full h-12 rounded-xl lux-btn-gold text-[14.5px] flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {confirmButtonContent}
        </button>
      </div>
    </div>
  );
}
