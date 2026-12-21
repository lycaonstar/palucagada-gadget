import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Printer,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Lock,
  ShieldCheck,
  ChevronDown,
  Calendar,
  ShoppingBag,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  Ban,
  Pencil,
  History,
  Download,
  Trash2,
  Loader2,
} from 'lucide-react';
import Header from '../components/Header';
import PrintModal from '../components/PrintModal';
import LuxSelect from '../components/LuxSelect';
import BackupCsvModal from '../components/BackupCsvModal';
import { EditUnitModal, StatusReasonModal } from '../components/SupervisorModals';
import { apiRequest, notifyDataChanged } from '../lib/api';
import { getCache, setCache } from '../lib/cache';
import { useRealtimeSync } from '../hooks/useRealtimeSync';

const PREVIEW_LIMIT = 3;
const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const DAY_LABELS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function formatTanggalWIB(isoString) {
  if (!isoString) return '-';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(new Date(isoString));
  } catch {
    return String(isoString).slice(0, 10);
  }
}

function formatWaktuWIB(isoString) {
  if (!isoString) return '';
  try {
    const jam = new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    }).format(new Date(isoString));
    return ` · Pukul ${jam.replace('.', ':')} WIB`;
  } catch {
    return '';
  }
}

export default function Aktivitas({ user, onBack }) {
  const isSupervisor = (user?.app_metadata?.role || 'karyawan') === 'supervisor';
  const petugasName = user?.user_metadata?.nama || user?.nama || user?.email?.split('@')[0] || 'Supervisor';

  const cacheKey = `aktivitas:${isSupervisor ? 'spv' : 'staf'}`;
  const cachedInit = getCache(cacheKey);

  const [todayWIB, setTodayWIB] = useState(() => formatTanggalWIB(new Date().toISOString()));
  const [tab, setTab] = useState('stok');
  const [statusFilter, setStatusFilter] = useState('semua');
  const [auditFilter, setAuditFilter] = useState('semua');
  const [imeiQuery, setImeiQuery] = useState('');
  const [units, setUnits] = useState(() => cachedInit?.units || []);
  const [inboundLogs, setInboundLogs] = useState(() => cachedInit?.inboundLogs || []);
  const [soSessions, setSoSessions] = useState(() => cachedInit?.soSessions || []);
  const [auditLogs, setAuditLogs] = useState(() => cachedInit?.auditLogs || []);
  const [statusCounts, setStatusCounts] = useState(() => cachedInit?.statusCounts || null);
  const [hasMoreUnits, setHasMoreUnits] = useState(() => Boolean(cachedInit?.hasMoreUnits));
  const [hasMoreSessions, setHasMoreSessions] = useState(() => Boolean(cachedInit?.hasMoreSessions));
  const [hasMoreAudit, setHasMoreAudit] = useState(() => Boolean(cachedInit?.hasMoreAudit));
  const [loadingMore, setLoadingMore] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [confirmPrune, setConfirmPrune] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [actionSuccess, setActionSuccess] = useState('');
  const [loading, setLoading] = useState(() => !cachedInit);
  const [fetchError, setFetchError] = useState('');
  const [actionError, setActionError] = useState('');
  const [updatingUnitId, setUpdatingUnitId] = useState(null);
  const [reprintUnits, setReprintUnits] = useState(null);
  const [expandedDates, setExpandedDates] = useState({});
  const [expandedLogs, setExpandedLogs] = useState({});
  const [expandedAuditDates, setExpandedAuditDates] = useState({});
  const [statusModal, setStatusModal] = useState(null);
  const [statusReason, setStatusReason] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  const [editModalUnit, setEditModalUnit] = useState(null);
  const [editForm, setEditForm] = useState({ type: '', garansi: '', warna: '', ex: '', bh: '', imei: '', catatan: '' });
  const [savingEdit, setSavingEdit] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => formatTanggalWIB(new Date().toISOString()).slice(0, 7));
  const [selectedSoDate, setSelectedSoDate] = useState(() => formatTanggalWIB(new Date().toISOString()));

  const maskAuditDetail = useCallback(
    (text, kode) => {
      if (isSupervisor) return text;
      let masked = String(text || '').replace(/IMEI:[^·]*?(?=\s*·|$)/gi, 'IMEI: [Disembunyikan]');
      if (kode) masked = masked.split(` (${kode})`).join('').split(`(${kode})`).join('');
      return masked;
    },
    [isSupervisor]
  );

  // Sinkron otomatis saat pergantian hari WIB
  useEffect(() => {
    const syncToday = () => {
      const latest = formatTanggalWIB(new Date().toISOString());
      setTodayWIB((prev) => {
        if (prev !== latest) {
          setSelectedSoDate((sel) => (sel === prev ? latest : sel));
          setCalendarMonth((m) => (m === prev.slice(0, 7) ? latest.slice(0, 7) : m));
          return latest;
        }
        return prev;
      });
    };
    const timer = setInterval(syncToday, 30000);
    window.addEventListener('focus', syncToday);
    document.addEventListener('visibilitychange', syncToday);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', syncToday);
      document.removeEventListener('visibilitychange', syncToday);
    };
  }, []);

  const loadAll = useCallback(
    async (silent = false, imeiFilter = '', statusParam = 'semua') => {
      if (!silent) setLoading(true);
      setFetchError('');
      const serverStatus = statusParam && statusParam !== 'semua' ? statusParam : '';
      const [uRes, soRes, auditRes] = await Promise.all([
        apiRequest('/api/units', {
          query: {
            scope: 'aktivitas',
            limit: 300,
            offset: 0,
            ...(imeiFilter ? { imei: imeiFilter } : {}),
            ...(serverStatus ? { status: serverStatus } : {}),
          },
        }),
        apiRequest('/api/so', {
          query: { limit: 60, offset: 0, ...(imeiFilter ? { imei: imeiFilter } : {}) },
        }),
        isSupervisor
          ? apiRequest('/api/supervisor', { query: { limit: 150, offset: 0 } })
          : Promise.resolve({ data: { auditLogs: [], hasMoreAudit: false }, error: null }),
      ]);
      const firstErr = uRes.error || soRes.error || (isSupervisor && auditRes.error);
      if (firstErr) setFetchError(firstErr.message);
      const nextUnits = !uRes.error ? uRes.data?.units || [] : null;
      const nextInbound = !uRes.error ? uRes.data?.inboundLogs || [] : null;
      const nextCounts = !uRes.error ? uRes.data?.statusCounts || null : null;
      const nextHasMoreUnits = !uRes.error ? Boolean(uRes.data?.hasMoreUnits) : false;
      const nextSo = !soRes.error ? soRes.data?.sessions || [] : null;
      const nextHasMoreSo = !soRes.error ? Boolean(soRes.data?.hasMoreSessions) : false;
      const nextAudit = isSupervisor && !auditRes.error ? auditRes.data?.auditLogs || [] : null;
      const nextHasMoreAudit = isSupervisor && !auditRes.error ? Boolean(auditRes.data?.hasMoreAudit) : false;
      if (nextUnits !== null) {
        setUnits(nextUnits);
        setInboundLogs(nextInbound);
        setHasMoreUnits(nextHasMoreUnits);
        if (nextCounts) setStatusCounts(nextCounts);
      }
      if (nextSo !== null) {
        setSoSessions(nextSo);
        setHasMoreSessions(nextHasMoreSo);
      }
      if (nextAudit !== null) {
        setAuditLogs(nextAudit);
        setHasMoreAudit(nextHasMoreAudit);
      }
      if (!imeiFilter && !serverStatus && nextUnits !== null && nextSo !== null) {
        setCache(cacheKey, {
          units: nextUnits,
          inboundLogs: nextInbound || [],
          statusCounts: nextCounts,
          hasMoreUnits: nextHasMoreUnits,
          soSessions: nextSo,
          hasMoreSessions: nextHasMoreSo,
          auditLogs: nextAudit || [],
          hasMoreAudit: nextHasMoreAudit,
        });
      }
      if (!silent) setLoading(false);
    },
    [isSupervisor, cacheKey]
  );

  const cleanImeiQuery = imeiQuery.trim();
  const minServerDigits = isSupervisor ? 1 : 6;
  const activeServerImeiFilter = cleanImeiQuery.length >= minServerDigits ? cleanImeiQuery : '';

  useEffect(() => {
    const hasWarmCache = Boolean(
      !activeServerImeiFilter && statusFilter === 'semua' && getCache(cacheKey)
    );
    const timer = setTimeout(
      () => loadAll(hasWarmCache, activeServerImeiFilter, statusFilter),
      activeServerImeiFilter ? 250 : 0
    );
    return () => clearTimeout(timer);
  }, [loadAll, activeServerImeiFilter, statusFilter, cacheKey]);

  useRealtimeSync(
    isSupervisor ? ['units', 'inbound_logs', 'so_sessions', 'supervisor_audit_logs'] : ['units', 'inbound_logs', 'so_sessions'],
    () => loadAll(true, activeServerImeiFilter, statusFilter)
  );

  useEffect(() => {
    if (!confirmPrune) return;
    const t = setTimeout(() => setConfirmPrune(false), 4500);
    return () => clearTimeout(t);
  }, [confirmPrune]);

  const handleLoadMoreUnits = async () => {
    if (loadingMore || !hasMoreUnits) return;
    setLoadingMore(true);
    const serverStatus = statusFilter !== 'semua' ? statusFilter : '';
    const { data, error } = await apiRequest('/api/units', {
      query: {
        scope: 'aktivitas',
        limit: 300,
        offset: units.length,
        ...(activeServerImeiFilter ? { imei: activeServerImeiFilter } : {}),
        ...(serverStatus ? { status: serverStatus } : {}),
      },
    });
    if (!error && Array.isArray(data?.units)) {
      setUnits((prev) => {
        const seen = new Set(prev.map((u) => String(u.id)));
        const appended = data.units.filter((u) => !seen.has(String(u.id)));
        return [...prev, ...appended];
      });
      setHasMoreUnits(Boolean(data?.hasMoreUnits));
    }
    setLoadingMore(false);
  };

  const handleLoadMoreSessions = async () => {
    if (loadingMore || !hasMoreSessions) return;
    setLoadingMore(true);
    const { data, error } = await apiRequest('/api/so', {
      query: { limit: 60, offset: soSessions.length },
    });
    if (!error && Array.isArray(data?.sessions)) {
      setSoSessions((prev) => {
        const seen = new Set(prev.map((s) => String(s.id)));
        const appended = data.sessions.filter((s) => !seen.has(String(s.id)));
        return [...prev, ...appended];
      });
      setHasMoreSessions(Boolean(data?.hasMoreSessions));
    }
    setLoadingMore(false);
  };

  const handleLoadMoreAudit = async () => {
    if (loadingMore || !hasMoreAudit || !isSupervisor) return;
    setLoadingMore(true);
    const { data, error } = await apiRequest('/api/supervisor', {
      query: { limit: 150, offset: auditLogs.length },
    });
    if (!error && Array.isArray(data?.auditLogs)) {
      setAuditLogs((prev) => {
        const seen = new Set(prev.map((l) => String(l.id)));
        const appended = data.auditLogs.filter((l) => !seen.has(String(l.id)));
        return [...prev, ...appended];
      });
      setHasMoreAudit(Boolean(data?.hasMoreAudit));
    }
    setLoadingMore(false);
  };

  const handleExportCsv = async (targetDate = '') => {
    if (!isSupervisor || exportingCsv) return;
    setExportingCsv(true);
    setActionError('');
    setActionSuccess('');
    const cleanDate = String(targetDate || '').trim();
    const { data, error } = await apiRequest('/api/supervisor', {
      query: {
        scope: 'export_csv',
        ...(cleanDate ? { date: cleanDate } : {}),
      },
    });
    setExportingCsv(false);
    if (error) {
      return setActionError(error.message || 'Gagal menyiapkan file backup CSV.');
    }
    const rows = Array.isArray(data?.rows) ? data.rows : [];
    if (cleanDate && rows.length === 0) {
      setCsvModalOpen(false);
      return setActionError(`Tidak ada data unit atau pembaruan pada tanggal ${cleanDate}.`);
    }
    const escapeCsv = (val) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const header = [
      'KODE UNIK',
      'TYPE',
      'WARNA',
      'GARANSI',
      'EX',
      'BH (%)',
      'IMEI',
      'STATUS',
      'DICETAK OLEH',
      'MASUK OLEH',
      'TERJUAL OLEH',
      'TANGGAL TERJUAL',
      'TANGGAL INPUT',
      'TANGGAL UPDATE',
      'CATATAN',
    ].join(',');
    const lines = rows.map((r) =>
      [
        r.kode,
        r.type,
        r.warna,
        r.garansi,
        r.ex,
        r.bh,
        r.imei ? `'${r.imei}` : '',
        String(r.status || '').toUpperCase(),
        r.created_by,
        r.masuk_by,
        r.terjual_by,
        r.terjual_at ? formatTanggalWIB(r.terjual_at) : '',
        r.created_at ? formatTanggalWIB(r.created_at) : '',
        r.updated_at ? formatTanggalWIB(r.updated_at) : '',
        r.catatan,
      ]
        .map(escapeCsv)
        .join(',')
    );
    const csvContent = `\uFEFF${[header, ...lines].join('\r\n')}`;
    const filename = cleanDate
      ? `palucagada-stok-${cleanDate}.csv`
      : `palucagada-stok-semua-${todayWIB}.csv`;
    const dateLabel = cleanDate ? ` tanggal ${cleanDate}` : ' (semua tanggal)';
    setCsvModalOpen(false);
    if (typeof window.PalucagadaAndroid?.saveCsvFile === 'function') {
      const result = String(window.PalucagadaAndroid.saveCsvFile(filename, csvContent) || '');
      if (result.startsWith('OK:')) {
        setActionSuccess(`Backup CSV${dateLabel} (${rows.length} unit) tersimpan di ${result.slice(3)}.`);
      } else {
        setActionError(result.replace(/^ERR:/, '') || 'Gagal menyimpan CSV ke folder Downloads.');
      }
      return;
    }
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setActionSuccess(`Backup CSV${dateLabel} berhasil diunduh (${rows.length} unit).`);
  };

  const handlePruneHistory = async () => {
    if (!isSupervisor || pruning) return;
    if (!confirmPrune) return setConfirmPrune(true);
    setConfirmPrune(false);
    setPruning(true);
    setActionError('');
    setActionSuccess('');
    const { data, error } = await apiRequest('/api/supervisor', {
      method: 'POST',
      body: { action: 'prune_history', retentionDays: 365 },
    });
    setPruning(false);
    if (error) {
      return setActionError(error.message || 'Gagal membersihkan log lama.');
    }
    notifyDataChanged(['inbound_logs', 'so_sessions', 'supervisor_audit_logs']);
    setActionSuccess(
      `Log lebih dari 1 tahun berhasil dibersihkan (${Number(data?.deletedTotal || 0)} baris dihapus).`
    );
    await loadAll(true, activeServerImeiFilter, statusFilter);
  };

  const handleStatusChange = (id, newStatus) => {
    if (!isSupervisor || !['dicetak', 'aktif', 'terjual', 'void'].includes(newStatus)) return;
    const target = units.find((u) => u.id === id);
    if (!target || target.status === newStatus) return;
    setActionError('');
    setStatusReason('');
    setStatusModal({ unit: target, newStatus });
  };

  const handleConfirmStatusChange = async (e) => {
    e.preventDefault();
    if (!statusModal || savingStatus) return;
    const isVoid = statusModal.newStatus === 'void';
    const cleanReason = statusReason.trim();
    if (isVoid && !cleanReason) return;

    setSavingStatus(true);
    setActionError('');
    setUpdatingUnitId(statusModal.unit.id);
    const { error } = await apiRequest('/api/supervisor', {
      method: 'POST',
      body: {
        action: 'ubah_status',
        unitId: String(statusModal.unit.id),
        newStatus: statusModal.newStatus,
        catatan: cleanReason || null,
        petugas: petugasName,
      },
    });
    setUpdatingUnitId(null);
    setSavingStatus(false);
    if (error) return setActionError(error.message || 'Gagal mengubah status unit.');

    notifyDataChanged(['units', 'supervisor_audit_logs']);
    setStatusModal(null);
    setStatusReason('');
    await loadAll(true, activeServerImeiFilter);
  };

  const openEditUnitModal = (unit) => {
    if (!isSupervisor || !unit) return;
    setActionError('');
    setEditModalUnit(unit);
    setEditForm({
      type: unit.type || '',
      garansi: unit.garansi || '',
      warna: unit.warna || '',
      ex: unit.ex || '',
      bh: unit.bh != null ? String(unit.bh) : '',
      imei: unit.imei || '',
      catatan: '',
    });
  };

  const handleConfirmEditUnit = async (e) => {
    e.preventDefault();
    if (!editModalUnit || savingEdit) return;
    const cleanReason = editForm.catatan.trim();
    const cleanImei = String(editForm.imei || '').replace(/\D/g, '');
    const numericBh = Number(editForm.bh);
    if (!cleanReason) return setActionError('Alasan edit unit wajib diisi untuk jejak audit.');
    if (!editForm.type.trim() || !editForm.warna.trim()) return setActionError('Type dan Warna unit wajib diisi.');
    if (cleanImei.length < 6) return setActionError('IMEI minimal 6 digit.');
    if (Number.isNaN(numericBh) || numericBh < 1 || numericBh > 100) {
      return setActionError('Battery Health (BH) harus antara 1 - 100%.');
    }

    setSavingEdit(true);
    setActionError('');
    setUpdatingUnitId(editModalUnit.id);
    const { error } = await apiRequest('/api/supervisor', {
      method: 'POST',
      body: {
        action: 'edit_unit',
        unitId: String(editModalUnit.id),
        type: editForm.type.trim(),
        garansi: editForm.garansi.trim(),
        warna: editForm.warna.trim(),
        ex: editForm.ex.trim(),
        bh: numericBh,
        imei: cleanImei,
        catatan: cleanReason,
        petugas: petugasName,
      },
    });
    setUpdatingUnitId(null);
    setSavingEdit(false);
    if (error) return setActionError(error.message || 'Gagal menyimpan perubahan unit.');

    notifyDataChanged(['units', 'supervisor_audit_logs']);
    setEditModalUnit(null);
    await loadAll(true, activeServerImeiFilter);
  };

  const handleSupervisorReprint = (unit) => {
    if (!isSupervisor || !unit || unit.status === 'void') return;
    setActionError('');
    setReprintUnits([unit]);
  };

  const handleConfirmReprint = async (printedUnits) => {
    if (!isSupervisor || !Array.isArray(printedUnits) || printedUnits.length === 0) return;
    setActionError('');
    const results = await Promise.all(
      printedUnits.filter((u) => u?.id != null).map((u) =>
        apiRequest('/api/supervisor', {
          method: 'POST',
          body: { action: 'log_reprint', unitId: String(u.id), petugas: petugasName },
        })
      )
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) setActionError(failed.error.message || 'Gagal mencatat log cetak ulang.');
    else {
      notifyDataChanged(['supervisor_audit_logs']);
      loadAll(true, activeServerImeiFilter);
    }
  };

  const auditByUnitMap = useMemo(() => {
    const byId = {};
    const byKode = {};
    auditLogs.forEach((log) => {
      if (log.unit_id) (byId[log.unit_id] ||= []).push(log);
      if (log.kode) (byKode[log.kode] ||= []).push(log);
    });
    return { byId, byKode };
  }, [auditLogs]);

  const getUnitAudits = useCallback(
    (unit) => (unit?.id && auditByUnitMap.byId[String(unit.id)]) || (unit?.kode && auditByUnitMap.byKode[unit.kode]) || [],
    [auditByUnitMap]
  );

  const unitLookup = useMemo(() => {
    const byId = {}, byKode = {}, byImei = {};
    units.forEach((u) => {
      if (u.id) byId[u.id] = u;
      if (u.kode) byKode[u.kode] = u;
      if (u.imei) byImei[u.imei] = u;
    });
    return { byId, byKode, byImei };
  }, [units]);

  const enrichedSoSessions = useMemo(
    () =>
      soSessions.map((so) => {
        const merge = (u) => {
          const live =
            (u.id && unitLookup.byId[u.id]) ||
            (u.kode && unitLookup.byKode[u.kode]) ||
            (u.imei && unitLookup.byImei[u.imei]) ||
            null;
          return live ? { ...live, ...u, kode: u.kode || live.kode, status: live.status, catatan: live.catatan || u.catatan } : u;
        };
        const rawMissing = Array.isArray(so.tidak_ditemukan_units) ? so.tidak_ditemukan_units : [];
        const rawFound = Array.isArray(so.ditemukan_units) ? so.ditemukan_units : [];
        const unresolved = [], sold = [], voidMiss = [], foundValid = [], voidFound = [];

        rawMissing.forEach((raw) => {
          const m = merge(raw);
          if (m.status === 'terjual') sold.push({ ...m, _soStatus: 'sold_missing' });
          else if (m.status === 'void') voidMiss.push({ ...m, _soStatus: 'void' });
          else unresolved.push({ ...m, _soStatus: 'missing' });
        });
        rawFound.forEach((raw) => {
          const m = merge(raw);
          if (m.status === 'void') voidFound.push({ ...m, _soStatus: 'void' });
          else foundValid.push({ ...m, _soStatus: 'found' });
        });

        return {
          ...so,
          cocokCount: rawFound.length > 0 ? foundValid.length : Math.max(0, (so.ditemukan_count || 0) - voidFound.length),
          terjualCount: sold.length,
          selisihCount: rawMissing.length > 0 ? unresolved.length : Math.max(0, (so.tidak_ditemukan_count || 0) - sold.length - voidMiss.length),
          voidCount: voidFound.length + voidMiss.length,
          allUnits: [...unresolved, ...sold, ...voidMiss, ...voidFound, ...foundValid],
        };
      }),
    [soSessions, unitLookup]
  );

  const minDigitsRequired = isSupervisor ? 1 : 6;
  const isImeiSearchActive = cleanImeiQuery.length >= minDigitsRequired;
  const isWaitingMoreDigits = !isSupervisor && cleanImeiQuery.length > 0 && cleanImeiQuery.length < 6;
  const matchesImei = useCallback((v) => !isImeiSearchActive || String(v || '').includes(cleanImeiQuery), [isImeiSearchActive, cleanImeiQuery]);

  const countAktif = statusCounts ? statusCounts.aktif : units.filter((u) => u.status === 'aktif').length;
  const countTerjual = statusCounts ? statusCounts.terjual : units.filter((u) => u.status === 'terjual').length;
  const countDicetak = statusCounts ? statusCounts.dicetak : units.filter((u) => u.status === 'dicetak').length;
  const countVoid = statusCounts ? statusCounts.void : units.filter((u) => u.status === 'void').length;
  const countTotalUnits = statusCounts ? statusCounts.total : units.length;

  const statusFilteredUnits = statusFilter === 'semua' ? units : units.filter((u) => u.status === statusFilter);
  const filteredUnits = useMemo(
    () => (isWaitingMoreDigits ? [] : !isImeiSearchActive || !isSupervisor ? statusFilteredUnits : statusFilteredUnits.filter((u) => matchesImei(u.imei))),
    [statusFilteredUnits, isImeiSearchActive, isWaitingMoreDigits, isSupervisor, matchesImei]
  );
  const allStatusMatchCount = useMemo(
    () => (!isImeiSearchActive ? 0 : !isSupervisor ? units.length : units.filter((u) => matchesImei(u.imei)).length),
    [units, isImeiSearchActive, isSupervisor, matchesImei]
  );

  const groupedUnitsByDate = Object.values(
    filteredUnits.reduce((acc, u) => {
      const dateKey = formatTanggalWIB(u.created_at);
      if (!acc[dateKey]) {
        const log = inboundLogs.find((l) => (l.tanggal || formatTanggalWIB(l.created_at)) === dateKey);
        acc[dateKey] = { dateKey, latestCreatedAt: log?.created_at || u.created_at, petugas: log?.petugas || u.created_by || 'Staf Toko', items: [] };
      }
      acc[dateKey].items.push(u);
      return acc;
    }, {})
  ).sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  const filteredAuditLogs = useMemo(() => {
    if (isWaitingMoreDigits) return [];
    return auditLogs.filter((log) => {
      if (auditFilter === 'status' && log.aksi !== 'UBAH STATUS') return false;
      if (auditFilter === 'void' && log.aksi !== 'VOID UNIT') return false;
      if (auditFilter === 'edit' && log.aksi !== 'EDIT DATA UNIT') return false;
      if (auditFilter === 'reprint' && log.aksi !== 'CETAK ULANG QR') return false;
      if (auditFilter === 'akun' && log.aksi !== 'KELOLA AKUN') return false;
      return !isImeiSearchActive || matchesImei(log.imei);
    });
  }, [auditLogs, auditFilter, isImeiSearchActive, isWaitingMoreDigits, matchesImei]);

  const groupedAuditByDate = useMemo(
    () =>
      Object.values(
        filteredAuditLogs.reduce((acc, log) => {
          const dateKey = formatTanggalWIB(log.created_at);
          (acc[dateKey] ||= { dateKey, latestCreatedAt: log.created_at, items: [] }).items.push(log);
          return acc;
        }, {})
      ).sort((a, b) => b.dateKey.localeCompare(a.dateKey)),
    [filteredAuditLogs]
  );

  const soByDateMap = useMemo(() => {
    const map = {};
    enrichedSoSessions.forEach((so) => {
      const d = so.tanggal || formatTanggalWIB(so.created_at);
      (map[d] ||= []).push(so);
    });
    return map;
  }, [enrichedSoSessions]);

  const calendarGridData = useMemo(() => {
    const [yStr, mStr] = calendarMonth.split('-');
    const year = parseInt(yStr, 10);
    const monthIdx = parseInt(mStr, 10) - 1;
    const firstWeekday = new Date(year, monthIdx, 1).getDay();
    const totalDays = new Date(year, monthIdx + 1, 0).getDate();
    const cells = Array.from({ length: firstWeekday }, () => null);
    for (let d = 1; d <= totalDays; d++) {
      cells.push({ day: d, dateStr: `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}` });
    }
    return { label: `${MONTH_NAMES_ID[monthIdx]} ${year}`, cells };
  }, [calendarMonth]);

  const shiftCalendarMonth = (delta) => {
    const [yStr, mStr] = calendarMonth.split('-');
    const next = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1 + delta, 1);
    setCalendarMonth(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`);
  };

  const handleJumpToToday = () => {
    const latest = formatTanggalWIB(new Date().toISOString());
    setTodayWIB(latest);
    setSelectedSoDate(latest);
    setCalendarMonth(latest.slice(0, 7));
  };

  const displayedSoSessions = useMemo(() => {
    if (isWaitingMoreDigits) return [];
    if (isImeiSearchActive) return !isSupervisor ? enrichedSoSessions : enrichedSoSessions.filter((so) => so.allUnits.some((u) => matchesImei(u.imei)));
    if (!selectedSoDate) return enrichedSoSessions;
    return enrichedSoSessions.filter((so) => (so.tanggal || formatTanggalWIB(so.created_at)) === selectedSoDate);
  }, [enrichedSoSessions, selectedSoDate, isImeiSearchActive, isWaitingMoreDigits, isSupervisor, matchesImei]);

  const renderUnitDesc = (u) => {
    const extraNote = u.catatan || u.keterangan || u.kelengkapan || '';
    const soldTs = u.status === 'terjual' ? u.terjual_at || u.sold_at || u.updated_at || '' : '';
    const actorTrail = [
      u.created_by ? { label: 'Dicetak', name: u.created_by } : null,
      u.masuk_by ? { label: 'Masuk', name: u.masuk_by } : null,
      u.terjual_by ? { label: 'Terjual', name: u.terjual_by } : null,
    ].filter(Boolean);
    return (
      <div className="text-[12.5px] sm:text-[13.5px] text-secondary mt-1">
        <div>
          Warna: <b className="text-ink font-medium">{u.warna || '-'}</b> · Garansi:{' '}
          <b className="text-ink font-medium">{u.garansi || '-'}</b> · EX:{' '}
          <b className="text-ink font-medium">{u.ex || '-'}</b> · BH:{' '}
          <b className="text-ink font-medium">{u.bh != null ? `${u.bh}%` : '-'}</b>
          {isSupervisor && (
            <>
              {' '}· IMEI: <b className="text-ink font-medium font-mono">{u.imei || '-'}</b>
            </>
          )}
          {soldTs && (
            <>
              {' '}· Terjual:{' '}
              <b className="text-ink font-medium">
                {formatTanggalWIB(soldTs)}{formatWaktuWIB(soldTs)}
              </b>
            </>
          )}
          {extraNote && (
            <>
              {' '}· Catatan: <b className="text-ink font-medium">{extraNote}</b>
            </>
          )}
        </div>
        {actorTrail.length > 0 && (
          <div className="text-[11px] sm:text-[12px] text-secondary/90 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {actorTrail.map((a, idx) => (
              <span key={a.label}>
                {idx > 0 && <span className="mr-2 text-border">·</span>}
                {a.label}: <b className="text-gold-light/90 font-semibold">{a.name}</b>
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderStatusBadge = (status) => {
    const cls =
      status === 'aktif' ? 'bg-emerald-500/12 text-emerald-300 border-emerald-400/30'
      : status === 'terjual' ? 'bg-sky-500/12 text-sky-300 border-sky-400/30'
      : status === 'dicetak' ? 'bg-amber-400/12 text-amber-200 border-amber-300/30'
      : status === 'void' ? 'bg-danger-bg text-danger border-danger/35'
      : 'bg-surface text-secondary border-border';
    return <span className={`px-2 py-0.5 rounded-lg border text-[10.5px] sm:text-[12px] font-semibold uppercase ${cls}`}>{status}</span>;
  };

  const renderUnitRow = (u) => {
    const isUpdating = updatingUnitId === u.id;
    const unitAudits = getUnitAudits(u);
    const latestAudit = unitAudits[0] || null;
    return (
      <div key={u.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 sm:px-6 py-3 sm:py-4 hover:bg-surface/45 transition-colors">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {isSupervisor && u.kode && (
              <span className="px-2 py-0.5 rounded-lg bg-gold/15 border border-gold/35 text-gold-light text-[11.5px] sm:text-[12.5px] font-mono font-bold tracking-wide">
                {u.kode}
              </span>
            )}
            <span className="text-[14.5px] sm:text-[16px] font-bold text-ink">{u.type}</span>
            {renderStatusBadge(u.status)}
            {unitAudits.length > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setTab('audit');
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-400/12 border border-amber-300/30 text-amber-200 text-[10.5px] sm:text-[11px] font-bold hover:bg-amber-400/20 transition"
              >
                <ShieldCheck className="w-3 h-3 shrink-0" />
                <span>Diedit SPV ({unitAudits.length}x)</span>
              </button>
            )}
          </div>
          {renderUnitDesc(u)}
          {latestAudit && (
            <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-obsidian/65 border border-border text-[11px] sm:text-[12px] text-secondary">
              <span className="font-semibold text-gold-light">Jejak Edit ({latestAudit.petugas}):</span>
              <span>{maskAuditDetail(latestAudit.detail_perubahan, latestAudit.kode)}</span>
              <span>· {formatTanggalWIB(latestAudit.created_at)}{formatWaktuWIB(latestAudit.created_at)}</span>
            </div>
          )}
        </div>

        {isSupervisor && (
          <div className="flex flex-wrap items-center gap-2 pt-1 sm:pt-0 shrink-0" onClick={(e) => e.stopPropagation()}>
            <LuxSelect
              value={u.status}
              disabled={isUpdating}
              onChange={(val) => handleStatusChange(u.id, val)}
              title={`Ubah Status · ${u.kode || u.type}`}
              options={[
                { value: 'dicetak', label: 'Dicetak', desc: 'Label QR baru dicetak, belum masuk etalase' },
                { value: 'aktif', label: 'Aktif', desc: 'Unit ada di stok fisik & masuk target SO' },
                { value: 'terjual', label: 'Terjual', desc: 'Unit sudah laku terjual & keluar dari SO' },
                { value: 'void', label: 'Void', desc: 'Batal / stiker rusak (wajib isi alasan)' },
              ]}
              className="h-9.5 sm:h-10 min-w-[104px] px-3 rounded-xl lux-input text-[12.5px] sm:text-[13px] font-medium disabled:opacity-50"
            />
            <button
              type="button"
              disabled={isUpdating}
              onClick={() => openEditUnitModal(u)}
              className="h-9.5 sm:h-10 px-3 rounded-xl lux-btn-secondary text-[12.5px] sm:text-[13px] font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Pencil className="w-3.5 h-3.5 text-gold-light" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              disabled={isUpdating || u.status === 'void'}
              title={u.status === 'void' ? 'Unit VOID tidak dapat dicetak ulang' : undefined}
              onClick={() => handleSupervisorReprint(u)}
              className="h-9.5 sm:h-10 px-3 sm:px-4 rounded-xl lux-btn-secondary text-[12.5px] sm:text-[13px] font-semibold flex items-center gap-1.5 disabled:opacity-40"
            >
              <Printer className="w-4 h-4 text-gold-light" />
              <span>Cetak Ulang</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderCollapsibleGroup = ({ keyId, icon: Icon, title, subtitle, items, expandedMap, setExpandedMap, renderItem, headerExtra = null, headerRightExtra = null }) => {
    const isExpanded = isImeiSearchActive || !!expandedMap[keyId];
    const preview = isImeiSearchActive ? items : items.slice(0, PREVIEW_LIMIT);
    const extra = isImeiSearchActive ? [] : items.slice(PREVIEW_LIMIT);
    const hasMore = extra.length > 0;
    const toggle = () => setExpandedMap((prev) => ({ ...prev, [keyId]: !prev[keyId] }));

    return (
      <div
        key={keyId}
        onClick={() => hasMore && toggle()}
        className={`lux-card rounded-2xl sm:rounded-3xl overflow-hidden transition ${
          hasMore ? 'cursor-pointer' : ''
        } ${isExpanded ? 'border-gold/40' : 'hover:border-gold/30'}`}
      >
        <div className="px-3.5 sm:px-6 py-3 sm:py-4 bg-obsidian/55 border-b border-border/80 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {Icon && (
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gold/15 border border-gold/35 text-gold-light flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
              )}
              <div className="min-w-0">
                <div className="text-[13px] sm:text-[15.5px] font-bold text-ink leading-snug">{title}</div>
                <div className="text-[11px] sm:text-[12.5px] text-secondary">{subtitle}</div>
              </div>
            </div>
            {(headerRightExtra || hasMore) && (
              <div className="flex items-center gap-1.5 shrink-0">
                {headerRightExtra}
                {hasMore && (
                  <div className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface border border-gold/25 text-[11px] sm:text-[12px] font-bold text-gold-light shrink-0">
                    <span>{isExpanded ? 'Tutup' : `+${extra.length}`}</span>
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                  </div>
                )}
              </div>
            )}
          </div>
          {headerExtra}
        </div>
        <div className="divide-y divide-border/80">{preview.map(renderItem)}</div>
        {hasMore && isExpanded && <div className="divide-y divide-border/80 border-t border-border/80">{extra.map(renderItem)}</div>}
        {hasMore && !isExpanded && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggle();
            }}
            className="w-full px-3.5 py-2.5 bg-obsidian/45 border-t border-border/80 text-center text-[11.5px] sm:text-[12.5px] font-semibold text-gold-light/85 hover:bg-surface/60 transition"
          >
            + {extra.length} item lainnya · Ketuk untuk lihat semua
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-[100dvh] bg-transparent flex flex-col pb-8">
      <Header
        title="Aktivitas & Laporan"
        subtitle={isSupervisor ? 'Stok, SO & log edit Supervisor' : 'Riwayat stok unit & laporan SO'}
        showLogo={false}
        onBack={onBack}
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 lg:px-12 py-4 sm:py-8 space-y-3.5 sm:space-y-5">
        {/* Ringkasan Angka Cepat Khusus Mobile */}
        <section className="grid grid-cols-4 gap-2 md:hidden">
          {[
            { id: 'aktif', label: 'Aktif', count: countAktif, tone: 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300' },
            { id: 'terjual', label: 'Terjual', count: countTerjual, tone: 'bg-sky-500/12 border-sky-400/30 text-sky-300' },
            { id: 'dicetak', label: 'Dicetak', count: countDicetak, tone: 'bg-amber-400/12 border-amber-300/30 text-amber-200' },
            { id: 'void', label: 'Void', count: countVoid, tone: 'bg-danger-bg border-danger/35 text-danger' },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setTab('stok');
                setStatusFilter(s.id);
              }}
              className={`p-2 rounded-2xl border backdrop-blur-sm text-center active:scale-[0.97] transition ${s.tone}`}
            >
              <div className="text-[17px] font-extrabold leading-tight tabular-nums">{loading ? '-' : s.count}</div>
              <div className="text-[10px] font-semibold mt-0.5">{s.label}</div>
            </button>
          ))}
        </section>

        {/* Tabs & Role Badge (flex-wrap agar tidak terpotong di lebar ~907px) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex flex-wrap gap-1.5 sm:gap-2">
            {[
              { id: 'stok', label: `Semua Unit (${countTotalUnits})` },
              { id: 'so', label: `Laporan SO (${soSessions.length}${hasMoreSessions ? '+' : ''})` },
              ...(isSupervisor ? [{ id: 'audit', label: `Log Supervisor (${auditLogs.length}${hasMoreAudit ? '+' : ''})` }] : []),
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`h-10 sm:h-11 px-3.5 sm:px-5 rounded-xl sm:rounded-2xl text-[12.5px] sm:text-[14px] font-semibold transition whitespace-nowrap ${
                  tab === t.id ? 'lux-btn-gold' : 'lux-btn-secondary'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            {isSupervisor && (
              <>
                <button
                  type="button"
                  disabled={exportingCsv}
                  onClick={() => setCsvModalOpen(true)}
                  className="h-9 px-3 rounded-xl lux-btn-secondary text-[11.5px] sm:text-[12.5px] font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {exportingCsv ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-gold-light" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-gold-light" />
                  )}
                  <span>Backup CSV</span>
                </button>
                <button
                  type="button"
                  disabled={pruning}
                  onClick={handlePruneHistory}
                  className={`h-9 px-3 rounded-xl border text-[11.5px] sm:text-[12.5px] font-semibold flex items-center gap-1.5 transition disabled:opacity-50 ${
                    confirmPrune
                      ? 'bg-red-600 text-white border-red-500'
                      : 'lux-btn-secondary'
                  }`}
                >
                  {pruning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5 text-danger" />
                  )}
                  <span>{confirmPrune ? 'Yakin Hapus >1 Thn?' : 'Bersihkan Log'}</span>
                </button>
              </>
            )}

            <div className="inline-flex items-center gap-2 px-3 py-1.5 sm:py-2 rounded-xl sm:rounded-2xl bg-card/90 border border-gold/25 text-[11.5px] sm:text-[13px] text-secondary shrink-0">
              {isSupervisor ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-gold-light" />
                  <span className="text-gold-light font-semibold">Mode Supervisor (Akses Edit)</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-gold/75" />
                  <span>Mode Karyawan (Akses Lihat)</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Search IMEI */}
        <div className="rounded-2xl lux-card p-3 sm:p-4">
          <div className="flex items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-gold/75 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                inputMode="numeric"
                maxLength={15}
                value={imeiQuery}
                onChange={(e) => setImeiQuery(e.target.value.replace(/\D/g, ''))}
                placeholder="Cari 6 digit terakhir / full IMEI..."
                className="w-full h-10.5 sm:h-11 pl-10 pr-9 rounded-xl lux-input text-[13.5px] sm:text-[14px] font-mono placeholder:font-sans"
              />
              {imeiQuery && (
                <button
                  type="button"
                  onClick={() => setImeiQuery('')}
                  aria-label="Hapus pencarian IMEI"
                  className="w-7 h-7 rounded-lg text-secondary hover:text-ink hover:bg-surface flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            {isImeiSearchActive && (
              <span className="px-3 py-2 rounded-xl bg-gold/18 border border-gold/40 text-gold-light text-[11.5px] sm:text-[12px] font-bold shrink-0">
                {tab === 'stok' ? `${filteredUnits.length} Unit` : tab === 'so' ? `${displayedSoSessions.length} SO` : `${filteredAuditLogs.length} Log`}
              </span>
            )}
          </div>
          {isWaitingMoreDigits && (
            <p className="text-[11.5px] text-amber-200 mt-2 px-1">
              Ketik minimal <b>6 digit terakhir IMEI</b> dari fisik/dus unit ({cleanImeiQuery.length}/6 digit).
            </p>
          )}
        </div>

        {(fetchError || actionError) && (
          <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-danger-bg border border-danger/35 text-danger text-[12.5px] sm:text-[14px] font-medium">
            <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            <span>{actionError || `Gagal memuat data: ${fetchError}`}</span>
          </div>
        )}
        {actionSuccess && (
          <div className="flex items-center justify-between gap-2.5 px-4 py-3 rounded-2xl bg-emerald-500/12 border border-emerald-400/30 text-emerald-300 text-[12.5px] sm:text-[14px] font-medium">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              <span>{actionSuccess}</span>
            </div>
            <button type="button" onClick={() => setActionSuccess('')} aria-label="Tutup pesan" className="text-emerald-200 hover:text-ink">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-16 text-center text-[13px] sm:text-[15px] text-secondary">Memuat data...</div>
        ) : tab === 'audit' && isSupervisor ? (
          <div className="space-y-3 sm:space-y-4">
            <div className="flex flex-wrap gap-1.5 sm:gap-2">
              {[
                { id: 'semua', label: `Semua Edit (${auditLogs.length})` },
                { id: 'status', label: `Ubah Status (${auditLogs.filter((l) => l.aksi === 'UBAH STATUS').length})` },
                { id: 'void', label: `Void (${auditLogs.filter((l) => l.aksi === 'VOID UNIT').length})` },
                { id: 'edit', label: `Edit Data (${auditLogs.filter((l) => l.aksi === 'EDIT DATA UNIT').length})` },
                { id: 'reprint', label: `Cetak Ulang (${auditLogs.filter((l) => l.aksi === 'CETAK ULANG QR').length})` },
                { id: 'akun', label: `Kelola Akun (${auditLogs.filter((l) => l.aksi === 'KELOLA AKUN').length})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAuditFilter(f.id)}
                  className={`h-8.5 sm:h-9 px-3 sm:px-3.5 text-[11.5px] sm:text-[13px] rounded-lg sm:rounded-xl font-semibold border transition ${
                    auditFilter === f.id ? 'bg-gold text-gold-ink border-gold' : 'bg-card/85 text-secondary border-border hover:text-ink hover:border-gold/40'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {groupedAuditByDate.length === 0 ? (
              <div className="lux-card rounded-2xl sm:rounded-3xl p-8 sm:p-10 text-center text-secondary text-[13px] sm:text-[14px]">
                {isWaitingMoreDigits ? 'Masukkan minimal 6 digit terakhir IMEI.' : isImeiSearchActive ? `Tidak ada riwayat edit untuk IMEI "...${cleanImeiQuery}".` : 'Belum ada riwayat editing Supervisor.'}
              </div>
            ) : (
              groupedAuditByDate.map((group) =>
                renderCollapsibleGroup({
                  keyId: group.dateKey,
                  icon: History,
                  title: `Log Supervisor · ${group.dateKey}`,
                  subtitle: `${group.items.length} aktivitas editing tercatat`,
                  items: group.items,
                  expandedMap: expandedAuditDates,
                  setExpandedMap: setExpandedAuditDates,
                  renderItem: (log) => {
                    const badgeCls =
                      log.aksi === 'VOID UNIT' ? 'bg-danger-bg text-danger border-danger/35'
                      : log.aksi === 'EDIT DATA UNIT' ? 'bg-amber-400/12 text-amber-200 border-amber-300/30'
                      : log.aksi === 'CETAK ULANG QR' ? 'bg-sky-500/12 text-sky-300 border-sky-400/30'
                      : log.aksi === 'KELOLA AKUN' ? 'bg-emerald-500/12 text-emerald-300 border-emerald-400/30'
                      : 'bg-gold/18 text-gold-light border-gold/35';
                    return (
                      <div key={log.id} className="px-3.5 sm:px-6 py-3 sm:py-4 hover:bg-surface/45 space-y-1.5 transition-colors">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {isSupervisor && log.kode && (
                              <span className="px-2 py-0.5 rounded-lg bg-gold/15 border border-gold/35 text-gold-light text-[11.5px] font-mono font-bold">{log.kode}</span>
                            )}
                            <span className="text-[14px] sm:text-[15.5px] font-bold text-ink">{log.unit_type || '-'}</span>
                            <span className={`px-2 py-0.5 rounded-lg border text-[10.5px] font-bold uppercase ${badgeCls}`}>{log.aksi}</span>
                          </div>
                          <span className="text-[11.5px] sm:text-[12.5px] text-secondary font-medium whitespace-nowrap">
                            {formatTanggalWIB(log.created_at)}{formatWaktuWIB(log.created_at)}
                          </span>
                        </div>
                        <div className="text-[12.5px] sm:text-[13.5px] text-ink font-medium">
                          {maskAuditDetail(log.detail_perubahan, log.kode)}
                          {isSupervisor && log.imei && <span className="text-secondary font-mono text-[12px] ml-2">· IMEI {log.imei}</span>}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] sm:text-[12.5px] text-secondary">
                          <span>Supervisor: <b className="text-ink">{log.petugas}</b></span>
                          {log.catatan && <span>· Alasan: <b className="text-ink">{log.catatan}</b></span>}
                        </div>
                      </div>
                    );
                  },
                })
              )
            )}
            {hasMoreAudit && !isImeiSearchActive && (
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={handleLoadMoreAudit}
                  className="h-10.5 px-5 rounded-xl lux-btn-secondary text-[13px] font-semibold flex items-center gap-2 disabled:opacity-50"
                >
                  {loadingMore && <Loader2 className="w-4 h-4 animate-spin text-gold-light" />}
                  <span>Muat Log Lebih Lama</span>
                </button>
              </div>
            )}
          </div>
        ) : tab === 'stok' ? (
          <div className="space-y-3 sm:space-y-4">
            <div className="flex flex-wrap gap-1.5 sm:gap-2">
              {[
                { id: 'semua', label: `Semua (${countTotalUnits})` },
                { id: 'aktif', label: `Aktif (${countAktif})` },
                { id: 'terjual', label: `Terjual (${countTerjual})` },
                { id: 'dicetak', label: `Dicetak (${countDicetak})` },
                { id: 'void', label: `Void (${countVoid})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`h-8.5 sm:h-9 px-3 sm:px-3.5 text-[11.5px] sm:text-[13px] rounded-lg sm:rounded-xl font-semibold sm:font-medium border transition ${
                    statusFilter === f.id ? 'bg-gold text-gold-ink border-gold font-semibold' : 'bg-card/85 text-secondary border-border hover:text-ink hover:border-gold/40'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {groupedUnitsByDate.length === 0 ? (
              <div className="lux-card rounded-2xl sm:rounded-3xl p-8 sm:p-10 text-center space-y-2.5">
                <div className="text-secondary text-[13px] sm:text-[14px]">
                  {isWaitingMoreDigits
                    ? 'Masukkan minimal 6 digit terakhir IMEI untuk menampilkan hasil.'
                    : isImeiSearchActive
                    ? `Tidak ada unit dengan IMEI "...${cleanImeiQuery}" pada filter ini.`
                    : 'Tidak ada data unit untuk filter ini.'}
                </div>
                {isImeiSearchActive && statusFilter !== 'semua' && allStatusMatchCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('semua')}
                    className="h-9 sm:h-10 px-4 rounded-xl lux-btn-gold text-[12px] sm:text-[13px]"
                  >
                    Ditemukan {allStatusMatchCount} unit di status lain · Lihat Semua
                  </button>
                )}
              </div>
            ) : (
              groupedUnitsByDate.map((group) =>
                renderCollapsibleGroup({
                  keyId: group.dateKey,
                  icon: Calendar,
                  title: `${group.dateKey}${formatWaktuWIB(group.latestCreatedAt)}`,
                  subtitle: `${group.items.length} unit · Petugas: ${group.petugas}`,
                  items: group.items,
                  expandedMap: expandedDates,
                  setExpandedMap: setExpandedDates,
                  renderItem: renderUnitRow,
                  headerRightExtra: isSupervisor ? (
                    <button
                      type="button"
                      disabled={exportingCsv}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleExportCsv(group.dateKey);
                      }}
                      title={`Backup CSV khusus tanggal ${group.dateKey}`}
                      className="px-2.5 py-1 rounded-lg bg-gold/12 border border-gold/30 text-[11px] sm:text-[12px] font-semibold text-gold-light hover:bg-gold/22 flex items-center gap-1 shrink-0 disabled:opacity-50 transition"
                    >
                      <Download className="w-3 h-3" />
                      <span>CSV</span>
                    </button>
                  ) : null,
                })
              )
            )}
            {hasMoreUnits && (
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={handleLoadMoreUnits}
                  className="h-10.5 px-5 rounded-xl lux-btn-secondary text-[13px] font-semibold flex items-center gap-2 disabled:opacity-50"
                >
                  {loadingMore && <Loader2 className="w-4 h-4 animate-spin text-gold-light" />}
                  <span>Muat Lebih Banyak Unit</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
            {/* Kalender SO */}
            <section className="lg:col-span-4 lg:sticky lg:top-24 rounded-2xl sm:rounded-3xl lux-card p-3.5 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <button type="button" onClick={() => shiftCalendarMonth(-1)} className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl lux-btn-secondary flex items-center justify-center" aria-label="Bulan sebelumnya">
                  <ChevronLeft className="w-4 h-4 text-gold-light" />
                </button>
                <div className="text-center">
                  <div className="text-[13.5px] sm:text-[15px] font-bold text-ink">Kalender SO · {calendarGridData.label}</div>
                  <div className="text-[10.5px] sm:text-[12px] text-secondary">Otomatis menampilkan SO hari ini ({todayWIB})</div>
                </div>
                <button type="button" onClick={() => shiftCalendarMonth(1)} className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl lux-btn-secondary flex items-center justify-center" aria-label="Bulan berikutnya">
                  <ChevronRight className="w-4 h-4 text-gold-light" />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center mb-1.5">
                {DAY_LABELS_ID.map((d) => (
                  <div key={d} className="text-[10px] sm:text-[11.5px] font-bold text-gold/80 py-1">{d}</div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {calendarGridData.cells.map((cell, idx) => {
                  if (!cell) return <div key={`e-${idx}`} className="h-9 sm:h-10" />;
                  const sessionsOnDay = soByDateMap[cell.dateStr] || [];
                  const hasSo = sessionsOnDay.length > 0;
                  const hasDiscrepancy = sessionsOnDay.some((s) => (s.selisihCount || 0) > 0);
                  const isSelected = selectedSoDate === cell.dateStr;
                  const isToday = todayWIB === cell.dateStr;
                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      onClick={() => setSelectedSoDate((prev) => (prev === cell.dateStr ? null : cell.dateStr))}
                      className={`h-9 sm:h-10 text-[12px] sm:text-[13px] rounded-xl flex flex-col items-center justify-center font-semibold transition ${
                        isSelected ? 'bg-gold text-gold-ink' : hasSo ? 'bg-surface border border-gold/30 text-ink hover:border-gold/60' : isToday ? 'border border-gold/50 text-gold-light' : 'text-secondary hover:bg-surface/70 hover:text-ink'
                      }`}
                    >
                      <span>{cell.day}</span>
                      {hasSo && (
                        <span className={`w-1.5 h-1.5 rounded-full mt-0.5 ${isSelected ? 'bg-gold-ink' : hasDiscrepancy ? 'bg-danger' : 'bg-emerald-400'}`} />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2.5 border-t border-border/80 text-[10.5px] sm:text-[12px] text-secondary">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-400" />Klop</span>
                  <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-danger" />Ada Selisih</span>
                </div>
                <div className="flex items-center gap-2.5">
                  {selectedSoDate !== todayWIB && (
                    <button type="button" onClick={handleJumpToToday} className="font-bold text-gold-light underline">Hari Ini</button>
                  )}
                  {selectedSoDate !== null && (
                    <button type="button" onClick={() => setSelectedSoDate(null)} className="font-bold text-secondary hover:text-ink underline">Semua Tanggal</button>
                  )}
                </div>
              </div>
            </section>

            {/* List Sesi SO */}
            <div className="lg:col-span-8 space-y-3 sm:space-y-4">
              {!isImeiSearchActive && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl lux-card text-[12px] sm:text-[13px]">
                  <span className="text-secondary">
                    {selectedSoDate ? (
                      <>
                        Laporan SO tanggal <b className="text-ink whitespace-nowrap">{selectedSoDate}</b>
                        {selectedSoDate === todayWIB && (
                          <span className="ml-1.5 px-2 py-0.5 rounded-md bg-gold/18 border border-gold/35 text-gold-light text-[10px] font-bold">Hari Ini</span>
                        )}{' '}
                        · {displayedSoSessions.length} sesi
                      </>
                    ) : (
                      <>Menampilkan <b className="text-ink">Semua Tanggal</b> ({displayedSoSessions.length} sesi)</>
                    )}
                  </span>
                  <div className="flex items-center gap-3 shrink-0">
                    {selectedSoDate !== todayWIB && (
                      <button type="button" onClick={handleJumpToToday} className="font-bold text-gold-light underline whitespace-nowrap">
                        Hari Ini
                      </button>
                    )}
                    {selectedSoDate !== null && (
                      <button type="button" onClick={() => setSelectedSoDate(null)} className="font-semibold text-secondary hover:text-ink underline whitespace-nowrap">
                        Semua Tanggal
                      </button>
                    )}
                  </div>
                </div>
              )}

              {displayedSoSessions.length === 0 ? (
                <div className="lux-card rounded-2xl sm:rounded-3xl p-8 sm:p-10 text-center space-y-2.5">
                  <div className="text-[13px] sm:text-[14px] text-secondary">
                    {isWaitingMoreDigits
                      ? 'Masukkan minimal 6 digit terakhir IMEI.'
                      : isImeiSearchActive
                      ? `IMEI "...${cleanImeiQuery}" tidak ditemukan di laporan SO.`
                      : selectedSoDate
                      ? `Belum ada laporan SO pada tanggal ${selectedSoDate}.`
                      : 'Belum ada laporan Stock Opname.'}
                  </div>
                  {!isImeiSearchActive && !isWaitingMoreDigits && selectedSoDate && soSessions.length > 0 && (
                    <button type="button" onClick={() => setSelectedSoDate(null)} className="h-9 sm:h-10 px-4 rounded-xl lux-btn-gold text-[12px] sm:text-[13px]">
                      Lihat Semua Riwayat SO ({soSessions.length})
                    </button>
                  )}
                </div>
              ) : (
                displayedSoSessions.map((so) => {
                  const items = isImeiSearchActive && isSupervisor ? so.allUnits.filter((u) => matchesImei(u.imei)) : so.allUnits;
                  const dupList = Array.isArray(so?.dobel_scans) ? so.dobel_scans : [];
                  const unkList = Array.isArray(so?.tidak_dikenal_scans) ? so.tidak_dikenal_scans : [];

                  return renderCollapsibleGroup({
                    keyId: `so-${so.id}`,
                    title: `SO Tanggal ${formatTanggalWIB(so.created_at)}${formatWaktuWIB(so.created_at)} · Petugas: ${so.petugas}`,
                    subtitle: `Target Sesi: ${so.total_aktif} unit`,
                    items,
                    expandedMap: expandedLogs,
                    setExpandedMap: setExpandedLogs,
                    headerExtra: (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <span className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl text-[11px] sm:text-[12px] font-semibold bg-emerald-500/12 text-emerald-300 border border-emerald-400/30">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />Cocok: {so.cocokCount}
                          </span>
                          <span className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl text-[11px] sm:text-[12px] font-semibold bg-sky-500/12 text-sky-300 border border-sky-400/30">
                            <ShoppingBag className="w-3.5 h-3.5 shrink-0" />Terjual: {so.terjualCount}
                          </span>
                          <span className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl text-[11px] sm:text-[12px] font-semibold border ${so.selisihCount > 0 ? 'bg-danger-bg text-danger border-danger/35' : 'bg-surface/80 text-secondary border-border'}`}>
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />Selisih: {so.selisihCount}
                          </span>
                          <span className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl text-[11px] sm:text-[12px] font-semibold border ${so.voidCount > 0 ? 'bg-amber-400/12 text-amber-200 border-amber-300/30' : 'bg-surface/80 text-secondary border-border'}`}>
                            <Ban className="w-3.5 h-3.5 shrink-0" />Void: {so.voidCount}
                          </span>
                        </div>
                        {(dupList.length > 0 || unkList.length > 0) && (
                          <div className="flex flex-wrap gap-1.5 text-[10.5px] sm:text-[11.5px]">
                            {dupList.length > 0 && (
                              <span className="px-2 py-0.5 rounded-lg bg-amber-400/12 border border-amber-300/30 text-amber-200 font-semibold">
                                Dobel Scan: {dupList.length}x
                              </span>
                            )}
                            {unkList.length > 0 && (
                              <span className="px-2 py-0.5 rounded-lg bg-danger-bg border border-danger/35 text-danger font-semibold">
                                Tidak Dikenal: {unkList.length}x
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ),
                    renderItem: (u, idx) => {
                      const badge =
                        u._soStatus === 'missing' ? { label: 'SELISIH', cls: 'bg-danger-bg text-danger border-danger/35' }
                        : u._soStatus === 'sold_missing' ? { label: 'TERJUAL', cls: 'bg-sky-500/12 text-sky-300 border-sky-400/30' }
                        : u._soStatus === 'void' ? { label: 'VOID', cls: 'bg-amber-400/12 text-amber-200 border-amber-300/30' }
                        : { label: 'COCOK', cls: 'bg-emerald-500/12 text-emerald-300 border-emerald-400/30' };
                      return (
                        <div key={`${u.id || u.kode || idx}-${idx}`} className="px-3.5 sm:px-6 py-3 sm:py-4 hover:bg-surface/45 transition-colors">
                          <div className="flex flex-wrap items-center gap-2">
                            {isSupervisor && u.kode && (
                              <span className="px-2 py-0.5 rounded-lg bg-gold/15 border border-gold/35 text-gold-light text-[11.5px] font-mono font-bold">{u.kode}</span>
                            )}
                            <span className="text-[14px] sm:text-[16px] font-bold text-ink">{u.type}</span>
                            <span className={`px-2 py-0.5 rounded-lg border text-[10.5px] sm:text-[11.5px] font-semibold uppercase ${badge.cls}`}>{badge.label}</span>
                          </div>
                          {renderUnitDesc(u)}
                        </div>
                      );
                    },
                  });
                })
              )}
              {hasMoreSessions && !isImeiSearchActive && (
                <div className="pt-1 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={handleLoadMoreSessions}
                    className="h-10.5 px-5 rounded-xl lux-btn-secondary text-[13px] font-semibold flex items-center gap-2 disabled:opacity-50"
                  >
                    {loadingMore && <Loader2 className="w-4 h-4 animate-spin text-gold-light" />}
                    <span>Muat Riwayat SO Lebih Lama</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {isSupervisor && (
        <>
          <StatusReasonModal
            modal={statusModal}
            reason={statusReason}
            onReasonChange={setStatusReason}
            saving={savingStatus}
            error={actionError}
            onClose={() => {
              setStatusModal(null);
              setActionError('');
            }}
            onSubmit={handleConfirmStatusChange}
          />
          <EditUnitModal
            unit={editModalUnit}
            form={editForm}
            onFormChange={setEditForm}
            saving={savingEdit}
            error={actionError}
            onClose={() => {
              setEditModalUnit(null);
              setActionError('');
            }}
            onSubmit={handleConfirmEditUnit}
          />
          <PrintModal units={reprintUnits} onClose={() => setReprintUnits(null)} onPrint={handleConfirmReprint} />
          <BackupCsvModal
            open={csvModalOpen}
            todayWIB={todayWIB}
            exporting={exportingCsv}
            onClose={() => setCsvModalOpen(false)}
            onExportDate={handleExportCsv}
          />
        </>
      )}
    </div>
  );
}
