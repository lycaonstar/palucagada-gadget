import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, AlertCircle, Loader2, User, Lock } from 'lucide-react';
import { authApi } from '../lib/api';

export default function Login({ onLoginSuccess }) {
  const [staffId, setStaffId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submitLockRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    setError('');

    const cleanId = staffId.trim().toLowerCase();
    if (!cleanId || !password.trim()) {
      setError('Masukkan ID dan password terlebih dahulu.');
      return;
    }

    submitLockRef.current = true;
    setLoading(true);

    try {
      const { user, error: authError, status } = await authApi.login(cleanId, password);

      if (authError) {
        const errObj = new Error(authError.message);
        errObj.status = status;
        throw errObj;
      }
      if (!user) throw new Error('Data pengguna tidak ditemukan.');
      if (mountedRef.current) onLoginSuccess?.(user);
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = String(err?.message || '').toLowerCase();
      const status = err?.status;

      if (
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        msg.includes('failed to fetch') ||
        msg.includes('networkerror') ||
        msg.includes('network request failed') ||
        msg.includes('load failed') ||
        status === 0
      ) {
        setError('Gagal terhubung ke server. Periksa koneksi internet lalu coba lagi.');
      } else if (status === 429 || msg.includes('rate limit') || msg.includes('too many')) {
        setError('Terlalu banyak percobaan login. Tunggu sebentar lalu coba lagi.');
      } else {
        setError('ID atau password salah. Periksa kembali dari admin.');
      }
    } finally {
      submitLockRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full flex flex-col md:grid md:grid-cols-2 bg-transparent">
      {/* KIRI (Desktop/Tablet): Luxury Brand Showcase */}
      <div className="hidden md:flex relative flex-col items-center justify-center p-12 border-r border-gold/18 overflow-hidden bg-gradient-to-br from-[#232936]/70 via-[#151A23]/80 to-[#0C0F14]/90 backdrop-blur-sm">
        <div className="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-gold/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 -right-20 w-96 h-96 rounded-full bg-[#535A6A]/22 blur-3xl" />

        <div className="relative z-10 flex flex-col items-center text-center max-w-sm">
          <div className="p-2 rounded-[32px] bg-gradient-to-br from-gold/40 via-gold/12 to-white/8 shadow-[0_28px_80px_rgba(0,0,0,0.68),0_0_52px_rgba(216,180,94,0.16)]">
            <img
              src="/logo-palucagada.png"
              alt="PALUCAGADA GADGET"
              className="w-72 lg:w-80 h-auto rounded-[26px] object-cover block"
            />
          </div>

          <div className="w-40 h-px lux-gold-divider my-7" />

          <p className="font-display text-[13px] lg:text-[14px] tracking-[0.26em] uppercase lux-gold-text font-semibold">
            Sistem Inventori &amp; Stock Opname
          </p>
          <p className="text-[13px] text-secondary mt-2 leading-relaxed">
            Manajemen unit presisi, label QR, dan audit harian eksklusif toko.
          </p>
        </div>
      </div>

      {/* KANAN (Desktop) / TENGAH (Mobile): Form Login */}
      <div className="flex-1 flex flex-col items-center justify-center px-5 py-5 sm:py-8 md:p-10 lg:p-16 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-[400px] md:max-w-[440px] rounded-[28px] lux-card px-6 py-6 sm:px-8 sm:py-9 md:px-10 md:py-10">
          {/* Header Logo Mobile */}
          <div className="flex flex-col items-center text-center md:hidden mb-5">
            <div className="p-1.5 rounded-[20px] bg-gradient-to-br from-gold/45 via-gold/15 to-white/10 shadow-[0_14px_36px_rgba(0,0,0,0.55),0_0_24px_rgba(216,180,94,0.18)] mb-3.5">
              <img
                src="/logo-palucagada.png"
                alt="PALUCAGADA GADGET"
                className="w-24 h-24 rounded-[15px] object-cover block"
              />
            </div>
            <h1 className="font-display text-[20px] font-bold tracking-[0.08em] lux-gold-text leading-tight">
              PALUCAGADA GADGET
            </h1>
            <p className="text-[12px] text-secondary mt-1 tracking-wide">
              Apa Lu Cari Gua Ada · Inventori &amp; SO
            </p>
            <div className="w-36 h-px lux-gold-divider mt-5" />
          </div>

          {/* Header Desktop */}
          <div className="hidden md:block mb-6">
            <span className="inline-flex items-center px-3 py-1 rounded-full border border-gold/30 bg-gold/10 text-[10.5px] font-bold tracking-[0.16em] uppercase text-gold-light mb-3.5">
              Portal Karyawan
            </span>
            <h1 className="font-display text-[32px] lg:text-[36px] font-bold text-ink tracking-wide leading-tight">
              Masuk
            </h1>
            <p className="text-[14px] text-secondary mt-1.5 leading-relaxed">
              Gunakan ID dan password terdaftar dari admin.
            </p>
            <div className="w-full h-px lux-gold-divider mt-5" />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2.5 md:gap-3 p-3 md:p-4 mb-4 md:mb-6 rounded-xl md:rounded-2xl bg-danger-bg border border-danger/35 text-danger text-[12.5px] md:text-[14px] font-medium"
            >
              <AlertCircle className="w-4 h-4 md:w-5 md:h-5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[13px] md:text-[13.5px] font-semibold text-ink/95 mb-1.5">
                ID Karyawan
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-gold/75 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  name="cees_staff_id"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={loading}
                  value={staffId}
                  onChange={(e) => setStaffId(e.target.value)}
                  placeholder="Masukkan ID karyawan"
                  className="w-full h-12 md:h-13 pl-10 pr-3.5 rounded-xl md:rounded-2xl lux-input text-[15px] disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label className="block text-[13px] md:text-[13.5px] font-semibold text-ink/95 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-gold/75 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="cees_staff_pass"
                  autoComplete="current-password"
                  disabled={loading}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password"
                  className="w-full h-12 md:h-13 pl-10 pr-11 rounded-xl md:rounded-2xl lux-input text-[15px] disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary hover:text-gold-light p-1 disabled:opacity-50 transition"
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4 md:w-5 md:h-5" /> : <Eye className="w-4 h-4 md:w-5 md:h-5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 md:h-14 rounded-xl md:rounded-2xl lux-btn-gold text-[15px] md:text-[16px] flex items-center justify-center gap-2 disabled:opacity-60 mt-3"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 md:w-5 md:h-5 animate-spin" />
                  <span>Memproses...</span>
                </>
              ) : (
                <span>Masuk</span>
              )}
            </button>
          </form>

          <p className="md:hidden text-center text-[11.5px] text-secondary mt-5">
            Hanya untuk staf &amp; karyawan terdaftar
          </p>
        </div>

        <footer className="md:hidden text-center pt-4 shrink-0">
          <p className="font-display text-[11px] tracking-[0.16em] text-gold/75 uppercase">
            PALUCAGADA GADGET
          </p>
        </footer>
      </div>
    </div>
  );
}
