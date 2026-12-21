import { Component, Suspense, lazy, useEffect, useRef, useState } from 'react';
import { UNAUTHORIZED_EVENT_NAME, authApi } from './lib/api';
import { consumeBackHandler } from './lib/backHandler';
import { SupervisorNotifProvider } from './components/SupervisorNotifications';
import UpdateGateModal from './components/UpdateGateModal';
import Login from './pages/Login';

const loadDashboard = () => import('./pages/Dashboard');
const loadCetakQr = () => import('./pages/CetakQr');
const loadScanMasuk = () => import('./pages/ScanMasuk');
const loadScanSo = () => import('./pages/ScanSo');
const loadScanTerjual = () => import('./pages/ScanTerjual');
const loadAktivitas = () => import('./pages/Aktivitas');
const loadPanduanSop = () => import('./pages/PanduanSop');

const Dashboard = lazy(loadDashboard);
const CetakQr = lazy(loadCetakQr);
const ScanMasuk = lazy(loadScanMasuk);
const ScanSo = lazy(loadScanSo);
const ScanTerjual = lazy(loadScanTerjual);
const Aktivitas = lazy(loadAktivitas);
const PanduanSop = lazy(loadPanduanSop);

const TAB_SESSION_KEY = 'cees_tab_session_active';

const VALID_PAGES = new Set([
  'dashboard',
  'cetak',
  'masuk',
  'so',
  'terjual',
  'aktivitas',
  'panduan',
]);

class PageErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] bg-transparent flex items-center justify-center px-5 py-6">
          <div className="w-full max-w-[380px] rounded-[24px] lux-card p-6 text-center">
            <h2 className="text-[18px] font-bold text-ink tracking-tight mb-2">
              Halaman gagal dimuat
            </h2>
            <p className="text-[13px] sm:text-[14px] text-secondary leading-relaxed mb-5">
              Terjadi kendala saat mengambil modul halaman. Periksa koneksi internet atau muat ulang halaman.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full h-11 rounded-2xl lux-btn-gold text-[14px]"
            >
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default function App() {
  const [user, setUser] = useState(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [page, setPage] = useState('dashboard');
  const [exitHintVisible, setExitHintVisible] = useState(false);

  const initializingRef = useRef(true);
  const hasUserRef = useRef(false);
  const pageRef = useRef('dashboard');
  const inAppBackRef = useRef(false);
  const lastBackPressRef = useRef(0);
  const exitHintTimerRef = useRef(null);

  useEffect(() => {
    hasUserRef.current = Boolean(user);
  }, [user]);

  useEffect(() => {
    pageRef.current = page;
  }, [page]);

  // Preload seluruh modul halaman di background setelah login agar pindah menu instan (0ms)
  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => {
      loadCetakQr();
      loadScanMasuk();
      loadScanTerjual();
      loadScanSo();
      loadAktivitas();
      loadPanduanSop();
    }, 120);
    return () => clearTimeout(timer);
  }, [user]);

  // Kunci scroll mati HANYA di HP (via CSS @media max-width: 767px) saat di Dashboard
  useEffect(() => {
    const shouldLock = Boolean(user) && page === 'dashboard';

    if (shouldLock) {
      document.documentElement.classList.add('lock-screen');
      document.body.classList.add('lock-screen');
    } else {
      document.documentElement.classList.remove('lock-screen');
      document.body.classList.remove('lock-screen');
    }

    return () => {
      document.documentElement.classList.remove('lock-screen');
      document.body.classList.remove('lock-screen');
    };
  }, [user, page]);

  useEffect(() => {
    let active = true;
    initializingRef.current = true;
    // CEK SESSION EXISTING DULU
    const checkSession = async () => {
      let hasTabSession = false;
      try {
        hasTabSession = sessionStorage.getItem(TAB_SESSION_KEY) === '1';
      } catch {
        hasTabSession = false;
      }

      if (!hasTabSession) {
        try {
          await authApi.logout();
        } catch {
          // Abaikan error jaringan saat membersihkan cookie lama
        }
        try {
          localStorage.removeItem('cees_last_page');
        } catch {
          // Abaikan error storage
        }
        if (!active) return;
        hasUserRef.current = false;
        setUser(null);
        setPage('dashboard');
        window.history.replaceState({ page: 'login' }, '');
        setLoadingAuth(false);
        initializingRef.current = false;
        return;
      }

      const { user: sessionUser } = await authApi.getSession();

      if (!active) return;

      if (sessionUser) {
        hasUserRef.current = true;
        setUser(sessionUser);

        // RESTORE lastPage DARI localStorage (kalau ada & valid)
        const savedPage = localStorage.getItem('cees_last_page');
        const restorePage = (savedPage && VALID_PAGES.has(savedPage)) ? savedPage : 'dashboard';
        setPage(restorePage);

        // Gunakan replaceState/pushState agar dashboard selalu berada di bawah restorePage
        window.history.replaceState({ page: 'login_guard' }, '');
        window.history.pushState({ page: 'dashboard' }, '');
        if (restorePage !== 'dashboard') {
          window.history.pushState({ page: restorePage }, '');
        }
      } else {
        hasUserRef.current = false;
        setUser(null);
        setPage('dashboard');
        try {
          sessionStorage.removeItem(TAB_SESSION_KEY);
          localStorage.removeItem('cees_last_page');
        } catch {
          // Abaikan error storage
        }
        // Login page - replaceState biar back dari login keluar app
        window.history.replaceState({ page: 'login' }, '');
      }
      setLoadingAuth(false);
      initializingRef.current = false;
    };
    checkSession();

    const handleUnauthorized = () => {
      if (initializingRef.current) return;
      hasUserRef.current = false;
      setUser(null);
      setPage('dashboard');
      try {
        sessionStorage.removeItem(TAB_SESSION_KEY);
        localStorage.removeItem('cees_last_page');
      } catch {
        // Abaikan error storage
      }
      window.history.replaceState({ page: 'login' }, '');
    };

    window.addEventListener(UNAUTHORIZED_EVENT_NAME, handleUnauthorized);
    return () => {
      active = false;
      window.removeEventListener(UNAUTHORIZED_EVENT_NAME, handleUnauthorized);
    };
  }, []);

  // Tombol Back Browser (non-APK): sub-menu -> dashboard (tidak auto-logout saat salah tekan)
  useEffect(() => {
    const handlePopState = (event) => {
      const targetPage = event.state?.page;

      if (consumeBackHandler()) {
        if (hasUserRef.current) {
          window.history.pushState({ page: pageRef.current }, '');
        }
        return;
      }

      if (targetPage === 'login_guard' || targetPage === 'login') {
        if (hasUserRef.current) {
          inAppBackRef.current = false;
          setPage('dashboard');
          try {
            localStorage.setItem('cees_last_page', 'dashboard');
          } catch {
            // Abaikan error storage
          }
          window.scrollTo(0, 0);
          window.history.pushState({ page: 'dashboard' }, '');
        }
        return;
      }

      if (!hasUserRef.current) {
        inAppBackRef.current = false;
        setPage('dashboard');
        return;
      }

      if (VALID_PAGES.has(targetPage)) {
        inAppBackRef.current = false;
        setPage(targetPage);
        try {
          localStorage.setItem('cees_last_page', targetPage);
        } catch {
          // Abaikan error storage
        }
        window.scrollTo(0, 0);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Tombol Back Native Android (APK): tutup modal → balik Dashboard → tekan 2x untuk keluar
  useEffect(() => {
    const handleAndroidBack = () => {
      // 1. Jika ada modal / popup / tab Buat Akun terbuka → tutup duluan
      if (consumeBackHandler()) {
        return;
      }

      // 2. Jika sedang di sub-halaman → kembali ke Dashboard (TIDAK keluar aplikasi)
      if (hasUserRef.current && pageRef.current !== 'dashboard') {
        try {
          localStorage.setItem('cees_last_page', 'dashboard');
        } catch {
          // Abaikan error storage
        }
        inAppBackRef.current = false;
        setPage('dashboard');
        window.scrollTo(0, 0);
        window.history.replaceState({ page: 'dashboard' }, '');
        return;
      }

      // 3. Sudah di Dashboard atau Login → wajib tekan 2x dalam 2.2 detik untuk keluar aplikasi
      const now = Date.now();
      if (now - lastBackPressRef.current < 2200) {
        lastBackPressRef.current = 0;
        setExitHintVisible(false);
        if (exitHintTimerRef.current) clearTimeout(exitHintTimerRef.current);
        if (typeof window.PalucagadaAndroid?.exitApp === 'function') {
          window.PalucagadaAndroid.exitApp();
        }
        return;
      }

      lastBackPressRef.current = now;
      setExitHintVisible(true);
      if (exitHintTimerRef.current) clearTimeout(exitHintTimerRef.current);
      exitHintTimerRef.current = setTimeout(() => {
        setExitHintVisible(false);
      }, 2200);
    };

    window.addEventListener('android:back-pressed', handleAndroidBack);
    return () => {
      window.removeEventListener('android:back-pressed', handleAndroidBack);
      if (exitHintTimerRef.current) clearTimeout(exitHintTimerRef.current);
    };
  }, []);

  const handleLoginSuccess = (loggedInUser) => {
    hasUserRef.current = Boolean(loggedInUser);
    inAppBackRef.current = false;
    try {
      sessionStorage.setItem(TAB_SESSION_KEY, '1');
      localStorage.setItem('cees_last_page', 'dashboard');
    } catch {
      // Abaikan error storage
    }
    setUser(loggedInUser);
    setPage('dashboard');
    window.scrollTo(0, 0);
    window.history.replaceState({ page: 'login_guard' }, '');
    window.history.pushState({ page: 'dashboard' }, '');
  };

  const navigateTo = (targetPage) => {
    if (!VALID_PAGES.has(targetPage) || targetPage === page) return;

    // SIMPAN lastPage KE localStorage SEBELUM setPage
    localStorage.setItem('cees_last_page', targetPage);

    setPage(targetPage);
    window.scrollTo(0, 0);
    window.history.pushState({ page: targetPage }, '');
  };

  const handleBack = () => {
    if (page !== 'dashboard') {
      try {
        localStorage.setItem('cees_last_page', 'dashboard');
      } catch {
        // Abaikan error storage
      }
      inAppBackRef.current = true;
      if (window.history.state?.page === page) {
        window.history.back();
      } else {
        inAppBackRef.current = false;
        setPage('dashboard');
        window.scrollTo(0, 0);
        window.history.replaceState({ page: 'dashboard' }, '');
      }
    }
  };

  const handleLogout = async () => {
    try {
      await authApi.logout();
    } catch {
      // Abaikan error jaringan
    } finally {
      hasUserRef.current = false;
      setUser(null);
      setPage('dashboard');
      try {
        sessionStorage.removeItem(TAB_SESSION_KEY);
        localStorage.removeItem('cees_last_page'); // CLEAR
      } catch {
        // Abaikan error storage
      }
      window.history.replaceState({ page: 'login' }, '');
    }
  };

  const renderContent = () => {
    if (loadingAuth) {
      return (
        <div className="min-h-[100dvh] bg-transparent flex items-center justify-center text-secondary text-sm">
          Menyiapkan aplikasi...
        </div>
      );
    }

    if (!user) {
      return <Login onLoginSuccess={handleLoginSuccess} />;
    }

    const pageUserKey = user?.id || 'anon';

    if (page === 'cetak') {
      return <CetakQr key={pageUserKey} user={user} onBack={handleBack} />;
    }

    if (page === 'masuk') {
      return <ScanMasuk key={pageUserKey} user={user} onBack={handleBack} />;
    }

    if (page === 'so') {
      return <ScanSo key={pageUserKey} user={user} onBack={handleBack} />;
    }

    if (page === 'terjual') {
      return <ScanTerjual key={pageUserKey} user={user} onBack={handleBack} />;
    }

    if (page === 'aktivitas') {
      return <Aktivitas user={user} onBack={handleBack} />;
    }

    if (page === 'panduan') {
      return <PanduanSop onBack={handleBack} />;
    }

    return (
      <Dashboard
        user={user}
        onNavigate={navigateTo}
        onLogout={handleLogout}
        onUserUpdated={setUser}
      />
    );
  };

  return (
    <div className="relative min-h-[100dvh]">
      {/* Background Obsidian Slate & Champagne Gold */}
      <div className="fixed inset-0 z-0 lux-backdrop pointer-events-none" />
      <div className="relative z-10">
        <PageErrorBoundary>
          <UpdateGateModal />
          <SupervisorNotifProvider user={user}>
            <Suspense
              fallback={
                <div className="min-h-[100dvh] bg-transparent flex items-center justify-center text-secondary text-sm">
                  Memuat halaman...
                </div>
              }
            >
              {renderContent()}
            </Suspense>
          </SupervisorNotifProvider>
        </PageErrorBoundary>
      </div>

      {exitHintVisible && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-8 left-1/2 -translate-x-1/2 z-[110] px-4 py-2.5 rounded-full bg-obsidian/95 border border-gold/45 text-ink text-[12.5px] font-semibold shadow-2xl whitespace-nowrap backdrop-blur-md"
        >
          Tekan kembali sekali lagi untuk keluar aplikasi
        </div>
      )}
    </div>
  );
}