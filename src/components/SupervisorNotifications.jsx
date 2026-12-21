import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  X,
  KeyRound,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  RefreshCw,
  Loader2,
  AlertCircle,
  Clock,
  QrCode,
  PackageCheck,
  ShoppingBag,
  ClipboardCheck,
  History,
  UserCog,
} from 'lucide-react';
import { apiRequest, notifyDataChanged } from '../lib/api';
import { registerBackHandler } from '../lib/backHandler';
import { useRealtimeSync } from '../hooks/useRealtimeSync';

const SupervisorNotifContext = createContext(null);

function formatWibDateTime(iso) {
  if (!iso) return '-';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    })
      .format(new Date(iso))
      .replace('.', ':') + ' WIB';
  } catch {
    return String(iso).slice(0, 16);
  }
}

const FEED_FILTERS = [
  { id: 'semua', label: 'Semua' },
  { id: 'akun', label: 'Akun & OTP' },
  { id: 'cetak', label: 'Cetak QR' },
  { id: 'masuk', label: 'Masuk' },
  { id: 'terjual', label: 'Terjual' },
  { id: 'so', label: 'SO' },
  { id: 'audit', label: 'Edit/Void' },
];

function getFeedMeta(category) {
  if (category === 'akun') {
    return { icon: UserCog, cls: 'bg-gold/15 border-gold/35 text-gold-light' };
  }
  if (category === 'cetak') {
    return { icon: QrCode, cls: 'bg-amber-400/12 border-amber-300/30 text-amber-200' };
  }
  if (category === 'masuk') {
    return { icon: PackageCheck, cls: 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300' };
  }
  if (category === 'terjual') {
    return { icon: ShoppingBag, cls: 'bg-sky-500/12 border-sky-400/30 text-sky-300' };
  }
  if (category === 'so') {
    return { icon: ClipboardCheck, cls: 'bg-gold/12 border-gold/30 text-gold-light' };
  }
  return { icon: History, cls: 'bg-danger-bg border-danger/35 text-danger' };
}

export function SupervisorNotifProvider({ user, children }) {
  const isSupervisor = (user?.app_metadata?.role || user?.role || 'karyawan') === 'supervisor';
  const seenStorageKey = `palucagada_spv_notif_seen_${user?.id || 'spv'}`;

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('otp');
  const [feedFilter, setFeedFilter] = useState('semua');
  const [showCheckedHistory, setShowCheckedHistory] = useState(false);
  const [pendingOtpCount, setPendingOtpCount] = useState(0);
  const [latestActivityAt, setLatestActivityAt] = useState(null);
  const [lastSeenAt, setLastSeenAt] = useState(() => {
    try {
      return localStorage.getItem(seenStorageKey) || '';
    } catch {
      return '';
    }
  });
  const [requests, setRequests] = useState([]);
  const [feed, setFeed] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [msg, setMsg] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const loadBadge = useCallback(async () => {
    if (!isSupervisor) return;
    const { data, error } = await apiRequest('/api/supervisor', {
      query: { scope: 'notif_badge' },
    });
    if (!error && data) {
      setPendingOtpCount(Number(data.pendingOtpCount || 0));
      setLatestActivityAt(data.latestActivityAt || null);
    }
  }, [isSupervisor]);

  const loadNotifications = useCallback(async () => {
    if (!isSupervisor) return;
    setLoading(true);
    setMsg(null);
    const { data, error } = await apiRequest('/api/supervisor', {
      query: { scope: 'notifications' },
    });
    if (error) {
      setMsg({ type: 'error', text: error.message || 'Gagal memuat notifikasi.' });
    } else if (data) {
      setPendingOtpCount(Number(data.pendingOtpCount || 0));
      setRequests(Array.isArray(data.requests) ? data.requests : []);
      setFeed(Array.isArray(data.feed) ? data.feed : []);
      if (data.latestActivityAt) setLatestActivityAt(data.latestActivityAt);
    }
    setLoading(false);
  }, [isSupervisor]);

  useEffect(() => {
    if (!isSupervisor) return;
    try {
      setLastSeenAt(localStorage.getItem(seenStorageKey) || '');
    } catch {
      setLastSeenAt('');
    }
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadBadge();
    });
    return () => {
      active = false;
    };
  }, [isSupervisor, seenStorageKey, loadBadge]);

  useRealtimeSync(
    isSupervisor ? ['units', 'inbound_logs', 'so_sessions', 'supervisor_audit_logs', 'users'] : [],
    () => {
      loadBadge();
      if (open) loadNotifications();
    }
  );

  const markFeedSeen = useCallback(() => {
    const latestFeedMs = feed[0]?.created_at ? new Date(feed[0].created_at).getTime() : 0;
    const latestBadgeMs = latestActivityAt ? new Date(latestActivityAt).getTime() : 0;
    const safeMs = Math.max(Date.now(), latestFeedMs || 0, latestBadgeMs || 0);
    const ts = new Date(safeMs).toISOString();
    setLastSeenAt(ts);
    setShowCheckedHistory(false);
    try {
      localStorage.setItem(seenStorageKey, ts);
    } catch {
      // Abaikan
    }
  }, [feed, latestActivityAt, seenStorageKey]);

  const openModal = useCallback(() => {
    if (!isSupervisor) return;
    setOpen(true);
    setShowCheckedHistory(false);
    setTab(pendingOtpCount > 0 ? 'otp' : 'feed');
    loadNotifications();
  }, [isSupervisor, pendingOtpCount, loadNotifications]);

  const closeModal = useCallback(() => {
    setOpen(false);
    setMsg(null);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKey);
    const unregisterBack = registerBackHandler(() => {
      closeModal();
      return true;
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      unregisterBack();
    };
  }, [open, closeModal]);

  const handleApprove = async (requestId) => {
    setBusyId(requestId);
    setMsg(null);
    const { data, error } = await apiRequest('/api/supervisor', {
      method: 'POST',
      body: { action: 'approve_account_request', requestId: String(requestId) },
    });
    setBusyId(null);
    if (error) {
      return setMsg({ type: 'error', text: error.message || 'Gagal menyetujui permintaan.' });
    }
    notifyDataChanged(['supervisor_audit_logs', 'users']);
    await loadNotifications();
    setMsg({
      type: 'success',
      text: `Kode OTP ${data?.otpCode || ''} berhasil diterbitkan (berlaku 10 menit). Berikan kode ini ke karyawan.`,
    });
  };

  const handleReject = async (requestId) => {
    setBusyId(requestId);
    setMsg(null);
    const { error } = await apiRequest('/api/supervisor', {
      method: 'POST',
      body: {
        action: 'reject_account_request',
        requestId: String(requestId),
        catatan: 'Ditolak oleh Supervisor',
      },
    });
    setBusyId(null);
    if (error) {
      return setMsg({ type: 'error', text: error.message || 'Gagal menolak permintaan.' });
    }
    notifyDataChanged(['supervisor_audit_logs', 'users']);
    await loadNotifications();
    setMsg({ type: 'success', text: 'Permintaan perubahan akun berhasil ditolak.' });
  };

  const handleCopyOtp = async (id, code) => {
    try {
      await navigator.clipboard.writeText(String(code));
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Fallback
    }
  };

  const lastSeenMs = useMemo(() => {
    if (!lastSeenAt) return 0;
    const ms = new Date(lastSeenAt).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }, [lastSeenAt]);

  const unreadFeed = useMemo(() => {
    if (!lastSeenMs) return feed;
    return feed.filter((item) => {
      const ms = item?.created_at ? new Date(item.created_at).getTime() : 0;
      return ms > lastSeenMs;
    });
  }, [feed, lastSeenMs]);

  const hasUnreadFeed = useMemo(() => {
    if (unreadFeed.length > 0) return true;
    if (!latestActivityAt) return false;
    if (!lastSeenMs) return true;
    return new Date(latestActivityAt).getTime() > lastSeenMs;
  }, [unreadFeed.length, latestActivityAt, lastSeenMs]);

  const activeFeedSource = showCheckedHistory ? feed : unreadFeed;

  const filteredFeed = useMemo(
    () =>
      feedFilter === 'semua'
        ? activeFeedSource
        : activeFeedSource.filter((item) => item.category === feedFilter),
    [activeFeedSource, feedFilter]
  );

  const ctxValue = useMemo(
    () => ({ user, isSupervisor, pendingOtpCount, hasUnreadFeed, openModal }),
    [user, isSupervisor, pendingOtpCount, hasUnreadFeed, openModal]
  );

  return (
    <SupervisorNotifContext.Provider value={ctxValue}>
      {children}

      {isSupervisor && open && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="lux-card rounded-3xl w-full max-w-3xl p-4 sm:p-6 shadow-2xl max-h-[92dvh] flex flex-col">
            {/* Header Modal */}
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-border/80">
              <div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-gold/12 border border-gold/30 text-[10.5px] font-bold tracking-[0.14em] uppercase text-gold-light">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Pusat Kontrol Supervisor
                </span>
                <h2 className="font-display text-[19px] sm:text-[23px] font-bold text-ink mt-1.5 leading-tight">
                  Notifikasi &amp; Persetujuan OTP
                </h2>
                <p className="text-[12px] text-secondary mt-0.5">
                  Pantau permintaan ubah ID/password karyawan &amp; seluruh perubahan data toko.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={loadNotifications}
                  disabled={loading}
                  aria-label="Muat ulang notifikasi"
                  className="w-9 h-9 rounded-xl lux-btn-secondary flex items-center justify-center text-gold-light disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Tutup notifikasi"
                  className="w-9 h-9 rounded-xl lux-btn-secondary flex items-center justify-center text-secondary hover:text-ink"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Tabs */}
            <div className="flex gap-2 p-1 rounded-xl bg-obsidian/80 border border-border mt-4 shrink-0">
              <button
                type="button"
                onClick={() => setTab('otp')}
                className={`flex-1 h-9.5 rounded-lg text-[12px] sm:text-[13.5px] font-semibold flex items-center justify-center gap-1.5 transition ${
                  tab === 'otp' ? 'bg-gold text-gold-ink' : 'text-secondary hover:text-ink'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Permintaan OTP</span>
                {pendingOtpCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                      tab === 'otp' ? 'bg-obsidian text-gold-light' : 'bg-red-600 text-white'
                    }`}
                  >
                    {pendingOtpCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setTab('feed')}
                className={`flex-1 h-9.5 rounded-lg text-[12px] sm:text-[13.5px] font-semibold flex items-center justify-center gap-1.5 transition ${
                  tab === 'feed' ? 'bg-gold text-gold-ink' : 'text-secondary hover:text-ink'
                }`}
              >
                <Bell className="w-3.5 h-3.5" />
                <span>Perubahan Data</span>
                {unreadFeed.length > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                      tab === 'feed' ? 'bg-obsidian text-gold-light' : 'bg-gold/25 text-gold-light'
                    }`}
                  >
                    {unreadFeed.length > 99 ? '99+' : unreadFeed.length}
                  </span>
                )}
              </button>
            </div>

            {/* Feedback Banner */}
            {msg && (
              <div
                className={`mt-3 flex items-center gap-2 p-3 rounded-xl border text-[12.5px] font-medium shrink-0 ${
                  msg.type === 'error'
                    ? 'bg-danger-bg border-danger/35 text-danger'
                    : 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300'
                }`}
              >
                {msg.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{msg.text}</span>
              </div>
            )}

            {/* Content */}
            <div className="flex-1 overflow-y-auto pt-4 pr-0.5 space-y-3">
              {loading && requests.length === 0 && feed.length === 0 ? (
                <div className="py-12 text-center text-[13px] text-secondary">
                  Memuat notifikasi...
                </div>
              ) : tab === 'otp' ? (
                requests.length === 0 ? (
                  <div className="py-12 rounded-2xl border border-dashed border-border bg-obsidian/50 text-center text-[13px] text-secondary px-4">
                    Belum ada permintaan ubah ID atau password dari karyawan.
                  </div>
                ) : (
                  requests.map((r) => {
                    const isBusy = busyId === r.id;
                    const badgeCls =
                      r.status === 'pending'
                        ? 'bg-amber-400/15 border-amber-300/40 text-amber-200'
                        : r.status === 'approved'
                        ? r.isExpiredOtp
                          ? 'bg-danger-bg border-danger/35 text-danger'
                          : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                        : r.status === 'completed'
                        ? 'bg-sky-500/15 border-sky-400/35 text-sky-300'
                        : 'bg-surface border-border text-secondary';

                    return (
                      <div
                        key={r.id}
                        className="rounded-2xl border border-border/90 bg-obsidian/65 p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[14px] font-bold text-ink">{r.user_nama}</span>
                              <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${badgeCls}`}>
                                {r.status === 'approved' && r.isExpiredOtp ? 'OTP KADALUARSA' : r.status}
                              </span>
                            </div>
                            <div className="text-[11.5px] text-secondary font-mono mt-0.5 truncate">
                              {r.current_email}
                            </div>
                          </div>
                          <span className="text-[11px] text-secondary flex items-center gap-1 whitespace-nowrap">
                            <Clock className="w-3 h-3" />
                            {formatWibDateTime(r.created_at)}
                          </span>
                        </div>

                        <div className="text-[12.5px] space-y-1 text-ink/90">
                          {r.requested_email && (
                            <div>
                              <span className="text-secondary">ID Login Baru:</span>{' '}
                              <b className="font-mono text-gold-light">{r.requested_email}</b>
                            </div>
                          )}
                          {r.change_password && (
                            <div>
                              <span className="text-secondary">Permintaan:</span>{' '}
                              <b className="text-ink">Ganti Password</b>
                            </div>
                          )}
                          {r.catatan && (
                            <div>
                              <span className="text-secondary">Alasan:</span>{' '}
                              <span>&quot;{r.catatan}&quot;</span>
                            </div>
                          )}
                        </div>

                        {/* Kode OTP Aktif */}
                        {r.status === 'approved' && r.otp_code && !r.isExpiredOtp && (
                          <div className="p-3.5 rounded-xl bg-gradient-to-r from-gold/15 via-gold/8 to-transparent border border-gold/40 flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <div className="text-[10.5px] font-bold uppercase tracking-wider text-gold-light">
                                Kode OTP Persetujuan (Berlaku 10 Menit)
                              </div>
                              <div className="font-mono text-[24px] font-extrabold tracking-[0.28em] lux-gold-text mt-0.5">
                                {r.otp_code}
                              </div>
                              <div className="text-[10.5px] text-secondary mt-0.5">
                                Exp: {formatWibDateTime(r.otp_expires_at)} · Salah {r.otp_attempts}/5×
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyOtp(r.id, r.otp_code)}
                              className="h-9.5 px-3.5 rounded-xl lux-btn-gold text-[12.5px] flex items-center gap-1.5"
                            >
                              {copiedId === r.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedId === r.id ? 'Disalin' : 'Salin OTP'}</span>
                            </button>
                          </div>
                        )}

                        {/* Tombol Aksi Supervisor */}
                        {(r.status === 'pending' || r.status === 'approved') && (
                          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleReject(r.id)}
                              className="h-9 px-3.5 rounded-xl border border-danger/35 bg-danger-bg text-danger text-[12px] font-semibold flex items-center gap-1.5 hover:bg-red-500/20 disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Tolak</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleApprove(r.id)}
                              className="h-9 px-4 rounded-xl lux-btn-gold text-[12px] flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>
                                {r.status === 'approved' ? 'Terbitkan Ulang OTP' : 'Setujui & Terbitkan OTP'}
                              </span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {FEED_FILTERS.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setFeedFilter(f.id)}
                          className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold border transition ${
                            feedFilter === f.id
                              ? 'bg-gold text-gold-ink border-gold'
                              : 'bg-surface/70 text-secondary border-border hover:text-ink'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      {unreadFeed.length > 0 && !showCheckedHistory && (
                        <button
                          type="button"
                          onClick={markFeedSeen}
                          className="h-8 px-3 rounded-lg bg-gold/15 border border-gold/40 text-[11.5px] font-semibold text-gold-light hover:bg-gold/25 transition"
                        >
                          Tandai Sudah Dicek
                        </button>
                      )}
                      {feed.length > unreadFeed.length && (
                        <button
                          type="button"
                          onClick={() => setShowCheckedHistory((prev) => !prev)}
                          className="text-[11.5px] font-semibold text-secondary hover:text-gold-light transition"
                        >
                          {showCheckedHistory ? 'Tampilkan Belum Dicek' : 'Lihat Riwayat Lama'}
                        </button>
                      )}
                    </div>
                  </div>

                  {filteredFeed.length === 0 ? (
                    <div className="py-10 rounded-2xl border border-dashed border-border bg-obsidian/50 text-center space-y-2 px-4">
                      <div className="text-[13px] font-medium text-secondary">
                        {!showCheckedHistory && unreadFeed.length === 0
                          ? 'Semua perubahan data sudah dicek.'
                          : 'Belum ada aktivitas pada kategori ini.'}
                      </div>
                      {!showCheckedHistory && feed.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowCheckedHistory(true)}
                          className="text-[12px] font-semibold text-gold-light hover:underline"
                        >
                          Lihat {feed.length} riwayat sebelumnya
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="border border-border rounded-2xl divide-y divide-border/80 bg-obsidian/55">
                      {filteredFeed.map((item) => {
                        const meta = getFeedMeta(item.category);
                        const Icon = meta.icon;
                        return (
                          <div key={item.id} className="p-3 sm:p-3.5 flex items-start gap-3">
                            <div
                              className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${meta.cls}`}
                            >
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="text-[13px] font-bold text-ink">{item.title}</span>
                                <span className="text-[10.5px] text-secondary whitespace-nowrap">
                                  {formatWibDateTime(item.created_at)}
                                </span>
                              </div>
                              <p className="text-[12px] text-secondary mt-0.5 break-words leading-snug">
                                {item.detail}
                              </p>
                              <div className="text-[10.5px] text-gold-light/80 mt-0.5">
                                Oleh: {item.actor || '-'}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </SupervisorNotifContext.Provider>
  );
}

export function SupervisorBellButton({ className = '' }) {
  const ctx = useContext(SupervisorNotifContext);
  if (!ctx || !ctx.isSupervisor) return null;

  const { pendingOtpCount, hasUnreadFeed, openModal } = ctx;

  return (
    <button
      type="button"
      onClick={openModal}
      aria-label="Notifikasi & Persetujuan Supervisor"
      title="Notifikasi & Persetujuan OTP Supervisor"
      className={`relative h-8 w-8 sm:h-10.5 sm:w-10.5 rounded-xl lux-btn-secondary flex items-center justify-center shrink-0 ${
        pendingOtpCount > 0 ? 'border-gold/60' : ''
      } ${className}`}
    >
      <Bell className={`w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 ${pendingOtpCount > 0 ? 'text-gold-light' : 'text-ink'}`} />
      {pendingOtpCount > 0 ? (
        <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center border border-obsidian shadow-md">
          {pendingOtpCount > 9 ? '9+' : pendingOtpCount}
        </span>
      ) : hasUnreadFeed ? (
        <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-gold-light shadow-[0_0_8px_rgba(235,208,138,0.9)]" />
      ) : null}
    </button>
  );
}

export function useCurrentUser() {
  return useContext(SupervisorNotifContext)?.user || null;
}
