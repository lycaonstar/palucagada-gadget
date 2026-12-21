import { useCallback, useEffect, useRef, useState } from 'react';
import {
  QrCode,
  ScanLine,
  ClipboardCheck,
  ShoppingBag,
  History,
  BookOpen,
  ArrowUpRight,
  LogOut,
  KeyRound,
  LayoutGrid,
  UserPlus,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getCache, setCache } from '../lib/cache';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { registerBackHandler } from '../lib/backHandler';
import AccountModal from '../components/AccountModal';
import RefreshButton from '../components/RefreshButton';
import UserManagementPanel from '../components/UserManagementPanel';
import { SupervisorBellButton } from '../components/SupervisorNotifications';

const MENUS = [
  {
    id: 'cetak',
    title: 'Cetak QR code',
    desc: 'Input 7 data & cetak stiker QR',
    icon: QrCode,
    glow: 'from-amber-400/22 via-gold/10 to-transparent',
    iconBox: 'from-amber-400/28 via-gold/14 to-transparent border-gold/45 text-gold-light',
  },
  {
    id: 'masuk',
    title: 'Scan barang masuk',
    desc: 'Aktivasi stok unit ke status Aktif',
    icon: ScanLine,
    glow: 'from-emerald-400/20 via-emerald-500/8 to-transparent',
    iconBox: 'from-emerald-400/25 via-emerald-500/10 to-transparent border-emerald-400/40 text-emerald-300',
  },
  {
    id: 'terjual',
    title: 'Scan unit terjual',
    desc: 'Tandai laku & keluarkan dari SO',
    icon: ShoppingBag,
    glow: 'from-sky-400/20 via-sky-500/8 to-transparent',
    iconBox: 'from-sky-400/25 via-sky-500/10 to-transparent border-sky-400/40 text-sky-300',
  },
  {
    id: 'so',
    title: 'Scan SO',
    desc: 'Audit fisik harian (Stock Opname)',
    icon: ClipboardCheck,
    glow: 'from-gold/24 via-amber-300/8 to-transparent',
    iconBox: 'from-gold/30 via-gold/12 to-transparent border-gold/45 text-gold-light',
  },
  {
    id: 'aktivitas',
    title: 'Aktivitas & Laporan',
    desc: 'Riwayat unit, masuk, terjual & SO',
    icon: History,
    glow: 'from-violet-400/18 via-gold/8 to-transparent',
    iconBox: 'from-gold/25 via-white/8 to-transparent border-gold/38 text-gold-light',
  },
  {
    id: 'panduan',
    title: 'Panduan & SOP',
    desc: 'Alur harian, akses & setting printer',
    icon: BookOpen,
    glow: 'from-slate-300/15 via-gold/8 to-transparent',
    iconBox: 'from-slate-300/20 via-gold/10 to-transparent border-gold/35 text-gold-light',
  },
];

const renderStatValue = (value) =>
  typeof value === 'number' && Number.isFinite(value) ? (
    value.toLocaleString('id-ID')
  ) : (
    <span className="inline-block w-7 h-5 rounded bg-current/15 animate-pulse align-middle" />
  );

export default function Dashboard({ user, onNavigate, onLogout, onUserUpdated }) {
  const nama = user?.user_metadata?.nama || user?.email?.split('@')[0] || 'Staf Toko';
  const roleKey = (user?.app_metadata?.role || user?.role || 'karyawan').toLowerCase();
  const isSupervisor = roleKey === 'supervisor';
  const role = roleKey.toUpperCase();

  const [stats, setStats] = useState(
    () => getCache('stats') || { aktif: null, terjual: null, dicetak: null, void: null }
  );
  const [loggingOut, setLoggingOut] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [dashboardTab, setDashboardTab] = useState('menu');

  const mountedRef = useRef(true);
  const fetchSeqRef = useRef(0);
  const logoutLockRef = useRef(false);

  const activeTab = isSupervisor ? dashboardTab : 'menu';

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Izinkan scroll HP saat tab Buat Akun terbuka
  useEffect(() => {
    if (activeTab === 'buat_akun') {
      document.documentElement.classList.remove('lock-screen');
      document.body.classList.remove('lock-screen');
    } else {
      document.documentElement.classList.add('lock-screen');
      document.body.classList.add('lock-screen');
    }
  }, [activeTab]);

  const loadStats = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    try {
      const { data, error } = await apiRequest('/api/stats');
      if (!mountedRef.current || seq !== fetchSeqRef.current || error || !data) return;
      const next = {
        aktif: Number.isFinite(Number(data.aktif)) ? Number(data.aktif) : 0,
        terjual: Number.isFinite(Number(data.terjual)) ? Number(data.terjual) : 0,
        dicetak: Number.isFinite(Number(data.dicetak)) ? Number(data.dicetak) : 0,
        void: Number.isFinite(Number(data.void)) ? Number(data.void) : 0,
      };
      setCache('stats', next);
      setStats(next);
    } catch {
      // Abaikan error jaringan sesaat
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadStats();
    });
    return () => {
      active = false;
    };
  }, [loadStats]);

  useRealtimeSync(['units'], loadStats);

  // Tombol Back Android di tab Buat Akun → kembali ke tab Menu Operasional
  useEffect(() => {
    if (activeTab !== 'buat_akun') return undefined;
    return registerBackHandler(() => {
      setDashboardTab('menu');
      return true;
    });
  }, [activeTab]);

  const handleLogout = async () => {
    if (logoutLockRef.current) return;
    logoutLockRef.current = true;
    setLoggingOut(true);
    try {
      await onLogout?.();
    } finally {
      logoutLockRef.current = false;
      if (mountedRef.current) setLoggingOut(false);
    }
  };

  const statItems = [
    { label: 'Unit Aktif', shortLabel: 'Aktif', val: stats.aktif, tone: 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300' },
    { label: 'Terjual', shortLabel: 'Terjual', val: stats.terjual, tone: 'bg-sky-500/12 border-sky-400/30 text-sky-300' },
    { label: 'Dicetak', shortLabel: 'Dicetak', val: stats.dicetak, tone: 'bg-amber-400/12 border-amber-300/30 text-amber-200' },
    { label: 'Void', shortLabel: 'Void', val: stats.void, tone: 'bg-danger-bg border-danger/35 text-danger' },
  ];

  const isMenuView = activeTab === 'menu';

  return (
    <div
      className={`${
        isMenuView
          ? 'fixed inset-0 overflow-hidden md:static md:min-h-screen md:overflow-visible select-none md:select-auto'
          : 'min-h-[100dvh] overflow-y-auto'
      } w-full bg-transparent flex flex-col justify-between pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:pt-0 md:pb-0`}
    >
      <header className="lux-header shrink-0 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-3.5 sm:px-4 md:px-8 h-15 md:h-[76px] flex items-center justify-between gap-2 md:gap-4">
          <div className="flex items-center gap-2 sm:gap-2.5 md:gap-3.5 min-w-0">
            <img
              src="/logo-palucagada-icon.png"
              alt="PALUCAGADA GADGET"
              className="h-8 w-8 sm:h-9 sm:w-9 md:h-11 md:w-11 rounded-xl border border-gold/40 object-cover shrink-0 shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
            />
            <div className="min-w-0">
              <h1 className="font-display text-[12.5px] sm:text-[16px] md:text-[18px] font-bold tracking-[0.04em] sm:tracking-[0.07em] lux-gold-text truncate leading-tight">
                PALUCAGADA GADGET
              </h1>
              <p className="text-[11px] md:text-[12.5px] text-secondary truncate">
                <span className="font-bold text-ink">{nama}</span> ·{' '}
                <span className="font-semibold text-gold-light tracking-wide">{role}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 md:gap-2.5 shrink-0">
            <SupervisorBellButton />
            <RefreshButton onRefresh={loadStats} />

            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className="w-8 h-8 sm:w-auto sm:h-10.5 px-0 sm:px-4 justify-center rounded-xl lux-btn-secondary text-[12px] md:text-[13.5px] font-semibold flex items-center gap-1.5 shrink-0"
              aria-label="Pengaturan Akun & Password"
            >
              <KeyRound className="w-3.5 h-3.5 md:w-4 md:h-4 text-gold-light" />
              <span className="hidden sm:inline">Akun</span>
            </button>

            <button
              type="button"
              disabled={loggingOut}
              onClick={handleLogout}
              aria-label="Keluar"
              className="w-8 h-8 sm:w-auto sm:h-10.5 px-0 sm:px-4.5 justify-center rounded-xl lux-btn-secondary text-[12.5px] md:text-[14px] font-semibold flex items-center gap-1.5 md:gap-2 shrink-0 disabled:opacity-50"
            >
              <LogOut className="w-3.5 h-3.5 md:w-4 md:h-4 text-gold-light" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </div>
      </header>

      <main
        className={`flex-1 min-h-0 max-w-6xl w-full mx-auto px-4 md:px-8 py-2.5 md:py-8 flex flex-col ${
          isMenuView ? 'md:justify-center' : 'pb-8'
        }`}
      >
        {/* Tab Khusus Supervisor: Menu Operasional vs Buat Akun */}
        {isSupervisor && (
          <div className="flex items-center gap-2 p-1 rounded-2xl bg-card/85 border border-gold/22 backdrop-blur-md w-full sm:w-fit mb-2.5 md:mb-5 shrink-0">
            <button
              type="button"
              onClick={() => setDashboardTab('menu')}
              className={`flex-1 sm:flex-none h-9 px-3.5 sm:px-5 rounded-xl text-[12.5px] sm:text-[13.5px] font-semibold flex items-center justify-center gap-1.5 transition ${
                activeTab === 'menu' ? 'bg-gold text-gold-ink' : 'text-secondary hover:text-ink'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Menu Operasional</span>
            </button>
            <button
              type="button"
              onClick={() => setDashboardTab('buat_akun')}
              className={`flex-1 sm:flex-none h-9 px-3.5 sm:px-5 rounded-xl text-[12.5px] sm:text-[13.5px] font-semibold flex items-center justify-center gap-1.5 transition ${
                activeTab === 'buat_akun' ? 'bg-gold text-gold-ink' : 'text-secondary hover:text-ink'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Buat Akun</span>
            </button>
          </div>
        )}

        {isMenuView ? (
          <>
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 md:gap-5 mb-2.5 md:mb-6 shrink-0">
              <div className="flex flex-col">
                <h2 className="font-display text-[17.5px] md:text-[23px] font-bold tracking-[0.04em] text-ink leading-tight">
                  Menu Operasional
                </h2>
                <p className="text-[11px] md:text-[13px] text-secondary mt-0.5">
                  Pilih aktivitas inventori yang ingin dijalankan.
                </p>
              </div>

              <div className="grid grid-cols-4 gap-2 md:gap-3 select-none">
                {statItems.map((s) => (
                  <div
                    key={s.label}
                    className={`px-2 md:px-4.5 py-1.5 md:py-2.5 rounded-xl md:rounded-2xl border backdrop-blur-md text-center md:text-left shadow-[0_8px_24px_rgba(0,0,0,0.28)] ${s.tone}`}
                  >
                    <div className="text-[15.5px] md:text-[22px] font-extrabold leading-tight tabular-nums">
                      {renderStatValue(s.val)}
                    </div>
                    <div className="text-[10px] md:text-[11.5px] font-semibold opacity-90 whitespace-nowrap">
                      <span className="md:hidden">{s.shortLabel}</span>
                      <span className="hidden md:inline">{s.label}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex-1 min-h-0 md:flex-none grid grid-cols-2 grid-rows-3 md:grid-cols-3 md:grid-rows-2 gap-3 md:gap-5">
              {MENUS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigate?.(item.id)}
                    className="group relative overflow-hidden text-left p-4 md:p-7 rounded-[22px] md:rounded-3xl lux-card-interactive active:scale-[0.97] md:active:scale-[0.99] flex flex-col justify-between h-full min-h-0 md:min-h-[212px]"
                  >
                    {/* Ambient luxury glow di sudut kartu */}
                    <div
                      className={`pointer-events-none absolute -top-10 -left-10 w-32 h-32 md:w-40 md:h-40 rounded-full bg-gradient-to-br ${item.glow} blur-2xl opacity-80 group-hover:opacity-100 transition-opacity`}
                    />

                    <div className="relative z-10 flex items-start justify-between gap-2">
                      <div
                        className={`w-14 h-14 sm:w-15 sm:h-15 md:w-16 md:h-16 rounded-2xl bg-gradient-to-br ${item.iconBox} border flex items-center justify-center md:group-hover:scale-105 transition-all shrink-0 shadow-[inset_0_1px_0_rgba(255,244,210,0.22),0_8px_20px_rgba(0,0,0,0.38)]`}
                      >
                        <Icon className="w-7 h-7 sm:w-7.5 sm:h-7.5 md:w-8 md:h-8" strokeWidth={1.9} />
                      </div>
                      <span className="w-7 h-7 md:w-8 md:h-8 rounded-xl bg-obsidian/55 border border-gold/18 flex items-center justify-center text-secondary/80 md:group-hover:text-gold-light md:group-hover:border-gold/45 transition-all shrink-0">
                        <ArrowUpRight className="w-4 h-4 md:w-4.5 md:h-4.5 md:group-hover:translate-x-0.5 md:group-hover:-translate-y-0.5 transition-transform" />
                      </span>
                    </div>

                    <div className="relative z-10 mt-2 md:mt-6">
                      <div className="text-[14.5px] sm:text-[15.5px] md:text-[19px] font-bold tracking-tight text-ink md:group-hover:text-gold-light transition-colors leading-snug">
                        {item.title}
                      </div>
                      <div className="text-[11.5px] sm:text-[12px] md:text-[13.5px] text-secondary mt-1 leading-snug line-clamp-2">
                        {item.desc}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-[19px] md:text-[24px] font-bold tracking-[0.04em] text-ink leading-tight">
                Buat Akun &amp; Kelola Akses
              </h2>
              <p className="text-[12px] md:text-[13.5px] text-secondary mt-0.5">
                Buat akun karyawan/supervisor baru, atur ulang ID/password, atau hapus akun testing sebelum serah terima.
              </p>
            </div>
            <UserManagementPanel currentUser={user} />
          </div>
        )}
      </main>

      <footer className="py-2 md:py-5 px-4 text-center shrink-0">
        <span className="md:inline-block md:px-5 md:py-1.5 md:rounded-full md:bg-card/80 md:border md:border-gold/20 md:backdrop-blur-md text-[10.5px] md:text-[11.5px] text-secondary font-medium tracking-wide">
          <span className="text-gold-light font-semibold">PALUCAGADA GADGET</span> · Sistem Inventori &amp; SO · v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.1'}
        </span>
      </footer>

      {accountOpen && (
        <AccountModal
          user={user}
          onClose={() => setAccountOpen(false)}
          onUserUpdated={onUserUpdated}
        />
      )}
    </div>
  );
}
