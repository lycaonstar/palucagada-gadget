import { useCallback, useEffect, useState } from 'react';
import {
  KeyRound,
  Users,
  X,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Eye,
  EyeOff,
  Clock,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';
import { authApi, notifyDataChanged } from '../lib/api';
import { registerBackHandler } from '../lib/backHandler';
import UserManagementPanel from './UserManagementPanel';

export default function AccountModal({ user, onClose, onUserUpdated }) {
  const isSupervisor = (user?.app_metadata?.role || user?.role || 'karyawan') === 'supervisor';
  const [tab, setTab] = useState('security');

  // Shared fields (Supervisor direct update / Karyawan OTP request)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newLoginId, setNewLoginId] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [catatan, setCatatan] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);

  // Employee OTP request state
  const [loadingReq, setLoadingReq] = useState(!isSupervisor);
  const [activeRequest, setActiveRequest] = useState(null);
  const [otpInput, setOtpInput] = useState('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    const unregisterBack = registerBackHandler(() => {
      onClose?.();
      return true;
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      unregisterBack();
    };
  }, [onClose]);

  const loadChangeRequest = useCallback(async () => {
    if (isSupervisor) return;
    setLoadingReq(true);
    const { activeRequest: reqData, error } = await authApi.getChangeRequest();
    if (error) {
      setMsg({ type: 'error', text: error.message || 'Gagal memuat status permintaan.' });
    } else {
      setActiveRequest(reqData || null);
    }
    setLoadingReq(false);
  }, [isSupervisor]);

  useEffect(() => {
    if (!isSupervisor) {
      let active = true;
      Promise.resolve().then(() => {
        if (active) loadChangeRequest();
      });
      return () => {
        active = false;
      };
    }
  }, [isSupervisor, loadChangeRequest]);

  // Supervisor direct ID/Password update
  const handleSupervisorUpdate = async (e) => {
    e.preventDefault();
    setMsg(null);
    if (!currentPassword) {
      return setMsg({ type: 'error', text: 'Masukkan password saat ini.' });
    }
    if (!newLoginId.trim() && !newPassword) {
      return setMsg({ type: 'error', text: 'Isi ID Login baru atau Password baru.' });
    }
    if (newPassword && newPassword.length < 6) {
      return setMsg({ type: 'error', text: 'Password baru minimal 6 karakter.' });
    }
    if (newPassword && newPassword !== confirmPassword) {
      return setMsg({ type: 'error', text: 'Konfirmasi password baru tidak cocok.' });
    }

    setSaving(true);
    const { user: updatedUser, error } = await authApi.changePassword(
      currentPassword,
      newPassword,
      newLoginId.trim()
    );
    setSaving(false);

    if (error) {
      return setMsg({ type: 'error', text: error.message || 'Gagal memperbarui akun.' });
    }

    setCurrentPassword('');
    setNewLoginId('');
    setNewPassword('');
    setConfirmPassword('');
    notifyDataChanged(['supervisor_audit_logs', 'users']);
    if (updatedUser) onUserUpdated?.(updatedUser);
    setMsg({
      type: 'success',
      text: 'Akun Anda berhasil diperbarui! Sesi di perangkat lain otomatis dikeluarkan.',
    });
  };

  // Karyawan submit OTP approval request
  const handleRequestChange = async (e) => {
    e.preventDefault();
    setMsg(null);
    if (!currentPassword) {
      return setMsg({ type: 'error', text: 'Masukkan password saat ini untuk verifikasi.' });
    }
    if (!newLoginId.trim() && !newPassword) {
      return setMsg({ type: 'error', text: 'Isi ID Login baru dan/atau Password baru.' });
    }
    if (newPassword && newPassword.length < 6) {
      return setMsg({ type: 'error', text: 'Password baru minimal 6 karakter.' });
    }
    if (newPassword && newPassword !== confirmPassword) {
      return setMsg({ type: 'error', text: 'Konfirmasi password baru tidak cocok.' });
    }

    setSaving(true);
    const { request, error } = await authApi.requestAccountChange({
      currentPassword,
      newLoginId: newLoginId.trim(),
      newPassword,
      catatan: catatan.trim(),
    });
    setSaving(false);

    if (error) {
      return setMsg({ type: 'error', text: error.message || 'Gagal mengirim permintaan.' });
    }

    setCurrentPassword('');
    setNewLoginId('');
    setNewPassword('');
    setConfirmPassword('');
    setCatatan('');
    setActiveRequest(request);
    notifyDataChanged(['users']);
    setMsg({
      type: 'success',
      text: 'Permintaan terkirim! Minta Supervisor menyetujui di menu Lonceng Notifikasi untuk mendapatkan 6 digit kode OTP.',
    });
  };

  const handleCancelRequest = async () => {
    setCancelling(true);
    setMsg(null);
    const { error } = await authApi.cancelAccountChange();
    setCancelling(false);
    if (error) {
      return setMsg({ type: 'error', text: error.message || 'Gagal membatalkan permintaan.' });
    }
    setActiveRequest(null);
    setOtpInput('');
    notifyDataChanged(['users']);
    setMsg({ type: 'success', text: 'Permintaan perubahan akun dibatalkan.' });
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (!activeRequest) return;
    const cleanOtp = otpInput.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      return setMsg({ type: 'error', text: 'Masukkan 6 digit kode OTP dari Supervisor.' });
    }

    setVerifyingOtp(true);
    setMsg(null);
    const { user: updatedUser, error } = await authApi.verifyAccountChangeOtp(
      activeRequest.id,
      cleanOtp
    );
    setVerifyingOtp(false);

    if (error) {
      await loadChangeRequest();
      return setMsg({ type: 'error', text: error.message || 'Kode OTP tidak valid.' });
    }

    setActiveRequest(null);
    setOtpInput('');
    if (updatedUser) onUserUpdated?.(updatedUser);
    notifyDataChanged(['users', 'supervisor_audit_logs']);
    setMsg({
      type: 'success',
      text: 'Berhasil! ID/Password Anda resmi diperbarui atas persetujuan Supervisor.',
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="lux-card rounded-3xl w-full max-w-2xl p-5 sm:p-7 shadow-2xl max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-border/80">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-gold/12 border border-gold/30 text-[10.5px] font-bold tracking-[0.14em] uppercase text-gold-light">
              <ShieldCheck className="w-3.5 h-3.5" />
              Keamanan Akun
            </span>
            <h2 className="font-display text-[20px] sm:text-[24px] font-bold text-ink mt-1.5 leading-tight">
              {user?.user_metadata?.nama || user?.nama || 'Akun Saya'}
            </h2>
            <p className="text-[12px] text-secondary mt-0.5">
              {user?.email} ·{' '}
              <span className="text-gold-light font-semibold uppercase">
                {isSupervisor ? 'SUPERVISOR' : 'KARYAWAN'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan akun"
            className="w-9 h-9 rounded-xl lux-btn-secondary flex items-center justify-center text-secondary hover:text-ink shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs khusus Supervisor */}
        {isSupervisor && (
          <div className="flex gap-2 p-1 rounded-xl bg-obsidian/80 border border-border mt-4 shrink-0">
            <button
              type="button"
              onClick={() => {
                setTab('security');
                setMsg(null);
              }}
              className={`flex-1 h-9 rounded-lg text-[12.5px] sm:text-[13.5px] font-semibold flex items-center justify-center gap-1.5 transition ${
                tab === 'security' ? 'bg-gold text-gold-ink' : 'text-secondary hover:text-ink'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>ID &amp; Password Saya</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('users');
                setMsg(null);
              }}
              className={`flex-1 h-9 rounded-lg text-[12.5px] sm:text-[13.5px] font-semibold flex items-center justify-center gap-1.5 transition ${
                tab === 'users' ? 'bg-gold text-gold-ink' : 'text-secondary hover:text-ink'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Kelola Akun Staf</span>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto pt-4 pr-0.5 space-y-4">
          {msg && (
            <div
              className={`flex items-center gap-2 p-3 rounded-xl border text-[12.5px] font-medium ${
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

          {isSupervisor && tab === 'users' ? (
            <UserManagementPanel currentUser={user} compact />
          ) : !isSupervisor && loadingReq ? (
            <div className="py-10 text-center text-[13px] text-secondary">
              Memeriksa status permintaan akun...
            </div>
          ) : !isSupervisor && activeRequest ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-obsidian/70 border border-gold/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold uppercase ${
                      activeRequest.status === 'approved'
                        ? activeRequest.isExpiredOtp
                          ? 'bg-danger-bg border-danger/35 text-danger'
                          : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                        : 'bg-amber-400/15 border-amber-300/35 text-amber-200'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    {activeRequest.status === 'approved'
                      ? activeRequest.isExpiredOtp
                        ? 'OTP Kadaluarsa'
                        : 'Disetujui · Masukkan OTP'
                      : 'Menunggu Persetujuan Supervisor'}
                  </span>
                  <button
                    type="button"
                    onClick={loadChangeRequest}
                    className="h-8 px-2.5 rounded-lg lux-btn-secondary text-[11.5px] font-semibold flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3 text-gold-light" />
                    <span>Cek Status</span>
                  </button>
                </div>

                <div className="text-[12.5px] text-ink/90 space-y-1">
                  {activeRequest.requested_email && (
                    <div>
                      <span className="text-secondary">ID Login Baru:</span>{' '}
                      <b className="font-mono text-gold-light">{activeRequest.requested_email}</b>
                    </div>
                  )}
                  {activeRequest.change_password && (
                    <div>
                      <span className="text-secondary">Perubahan:</span>{' '}
                      <b>Ganti Password Baru</b>
                    </div>
                  )}
                  {activeRequest.catatan && (
                    <div>
                      <span className="text-secondary">Alasan:</span> &quot;{activeRequest.catatan}&quot;
                    </div>
                  )}
                </div>

                {activeRequest.status === 'approved' && !activeRequest.isExpiredOtp ? (
                  <form onSubmit={handleVerifyOtp} className="pt-2 border-t border-border/80 space-y-3">
                    <div>
                      <label className="block text-[12.5px] font-semibold text-gold-light mb-1.5">
                        Masukkan 6 Digit Kode OTP dari Supervisor
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        autoFocus
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full h-13 px-4 rounded-xl lux-input text-center font-mono text-[22px] font-bold tracking-[0.4em]"
                      />
                      <p className="text-[11px] text-secondary mt-1.5">
                        Sisa percobaan: {Math.max(0, 5 - Number(activeRequest.otp_attempts || 0))}×
                      </p>
                    </div>

                    <div className="flex flex-wrap justify-between gap-2">
                      <button
                        type="button"
                        disabled={cancelling || verifyingOtp}
                        onClick={handleCancelRequest}
                        className="h-10.5 px-4 rounded-xl border border-danger/35 bg-danger-bg text-danger text-[13px] font-semibold flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Batalkan</span>
                      </button>
                      <button
                        type="submit"
                        disabled={verifyingOtp || otpInput.length !== 6}
                        className="h-10.5 px-5 rounded-xl lux-btn-gold text-[13.5px] flex items-center gap-2 disabled:opacity-45"
                      >
                        {verifyingOtp && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>Verifikasi OTP &amp; Simpan</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="pt-2 border-t border-border/80 space-y-3">
                    <p className="text-[12.5px] text-secondary leading-relaxed">
                      {activeRequest.isExpiredOtp
                        ? 'Kode OTP sebelumnya sudah lewat 10 menit. Minta Supervisor membuka Lonceng Notifikasi lalu klik "Terbitkan Ulang OTP".'
                        : 'Demi keamanan anti-fraud, perubahan ID/password karyawan menunggu persetujuan Supervisor. Setelah Supervisor menyetujui, masukkan 6 digit kode OTP di sini.'}
                    </p>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={cancelling}
                        onClick={handleCancelRequest}
                        className="h-9.5 px-4 rounded-xl border border-danger/35 bg-danger-bg text-danger text-[12.5px] font-semibold flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Batalkan Pengajuan</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <form
              onSubmit={isSupervisor ? handleSupervisorUpdate : handleRequestChange}
              className="space-y-3.5"
            >
              <p className="text-[12.5px] text-secondary leading-relaxed">
                {isSupervisor
                  ? 'Sebagai Supervisor, Anda dapat langsung memperbarui ID Login dan Password akun Anda sendiri.'
                  : 'Demi keamanan anti-fraud, karyawan tidak dapat mengubah ID/Password sesuka hati. Kirim permintaan di bawah ini dan minta kode OTP 6 digit dari Supervisor.'}
              </p>

              <div>
                <label className="block text-[12.5px] font-semibold text-ink mb-1">
                  Password Saat Ini *
                </label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Masukkan password saat ini"
                    className="w-full h-11 pl-3.5 pr-10 rounded-xl lux-input text-[14px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((p) => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary hover:text-gold-light"
                    aria-label="Tampilkan password"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[12.5px] font-semibold text-ink mb-1">
                  ID Login Baru <span className="text-secondary font-normal">(opsional)</span>
                </label>
                <input
                  type="text"
                  value={newLoginId}
                  onChange={(e) =>
                    setNewLoginId(e.target.value.toLowerCase().replace(/[^a-z0-9._@-]/g, ''))
                  }
                  placeholder="Kosongkan jika tidak ingin ganti ID"
                  className="w-full h-11 px-3.5 rounded-xl lux-input text-[14px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12.5px] font-semibold text-ink mb-1">
                    Password Baru <span className="text-secondary font-normal">(opsional)</span>
                  </label>
                  <input
                    type={showPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full h-11 px-3.5 rounded-xl lux-input text-[14px]"
                  />
                </div>
                <div>
                  <label className="block text-[12.5px] font-semibold text-ink mb-1">
                    Konfirmasi Password Baru
                  </label>
                  <input
                    type={showPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi password baru"
                    className="w-full h-11 px-3.5 rounded-xl lux-input text-[14px]"
                  />
                </div>
              </div>

              {!isSupervisor && (
                <div>
                  <label className="block text-[12.5px] font-semibold text-ink mb-1">
                    Alasan Perubahan <span className="text-secondary font-normal">(disarankan)</span>
                  </label>
                  <input
                    type="text"
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    placeholder="Contoh: Rutin ganti password bulanan"
                    className="w-full h-11 px-3.5 rounded-xl lux-input text-[14px]"
                  />
                </div>
              )}

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="h-11 px-6 rounded-xl lux-btn-gold text-[13.5px] sm:text-[14px] flex items-center gap-2 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isSupervisor ? (
                    <KeyRound className="w-4 h-4" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>
                    {isSupervisor
                      ? 'Simpan Perubahan Akun'
                      : 'Kirim Permintaan OTP ke Supervisor'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
