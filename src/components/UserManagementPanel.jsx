import { useCallback, useEffect, useState } from 'react';
import {
  UserPlus,
  Users,
  KeyRound,
  LogOut,
  Power,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
} from 'lucide-react';
import { apiRequest, notifyDataChanged } from '../lib/api';
import LuxSelect from './LuxSelect';

export default function UserManagementPanel({ currentUser, compact = false }) {
  const [users, setUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [userMsg, setUserMsg] = useState(null);
  const [busyUserId, setBusyUserId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  // Form buat akun baru
  const [newLoginId, setNewLoginId] = useState('');
  const [newNama, setNewNama] = useState('');
  const [newRole, setNewRole] = useState('karyawan');
  const [newUserPass, setNewUserPass] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdCreds, setCreatedCreds] = useState(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Form edit ID / reset password
  const [editTarget, setEditTarget] = useState(null);
  const [editLoginId, setEditLoginId] = useState('');
  const [editPassValue, setEditPassValue] = useState('');

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    const { data, error } = await apiRequest('/api/supervisor', {
      query: { scope: 'users' },
    });
    if (error) {
      setUserMsg({ type: 'error', text: error.message || 'Gagal memuat daftar akun.' });
    } else {
      setUsers(data?.users || []);
    }
    setLoadingUsers(false);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadUsers();
    });
    return () => {
      active = false;
    };
  }, [loadUsers]);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const t = setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => clearTimeout(t);
  }, [confirmDeleteId]);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setUserMsg(null);
    setCreatedCreds(null);
    const cleanId = newLoginId.trim().toLowerCase();
    const cleanNama = newNama.trim();
    if (!cleanId || !cleanNama || !newUserPass) {
      return setUserMsg({ type: 'error', text: 'Lengkapi ID login, Nama, dan Password awal.' });
    }
    if (newUserPass.length < 6) {
      return setUserMsg({ type: 'error', text: 'Password awal minimal 6 karakter.' });
    }

    setCreating(true);
    const { data, error } = await apiRequest('/api/supervisor', {
      method: 'POST',
      body: {
        action: 'create_user',
        loginId: cleanId,
        nama: cleanNama,
        role: newRole,
        password: newUserPass,
      },
    });
    setCreating(false);

    if (error) {
      return setUserMsg({ type: 'error', text: error.message || 'Gagal membuat akun baru.' });
    }

    setCreatedCreds({
      id: cleanId.includes('@') ? cleanId : cleanId,
      email: data?.user?.email || cleanId,
      nama: cleanNama,
      role: newRole.toUpperCase(),
      password: newUserPass,
    });
    setNewLoginId('');
    setNewNama('');
    setNewRole('karyawan');
    setNewUserPass('');
    notifyDataChanged(['users', 'supervisor_audit_logs']);
    await loadUsers();
    setUserMsg({ type: 'success', text: 'Akun akses baru berhasil dibuat!' });
  };

  const handleCopyCreds = async () => {
    if (!createdCreds) return;
    const text = `Akun PALUCAGADA GADGET\nURL: ${window.location.origin}\nNama: ${createdCreds.nama}\nRole: ${createdCreds.role}\nID Login: ${createdCreds.id}\nPassword: ${createdCreds.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 2200);
    } catch {
      // Abaikan
    }
  };

  const handleToggleActive = async (target) => {
    setUserMsg(null);
    setBusyUserId(target.id);
    const { error } = await apiRequest('/api/supervisor', {
      method: 'POST',
      body: {
        action: 'update_user',
        targetUserId: String(target.id),
        active: !target.active,
      },
    });
    setBusyUserId(null);

    if (error) return setUserMsg({ type: 'error', text: error.message });
    notifyDataChanged(['users', 'supervisor_audit_logs']);
    await loadUsers();
    setUserMsg({
      type: 'success',
      text: `Akun ${target.nama} berhasil ${!target.active ? 'diaktifkan' : 'dinonaktifkan'}.`,
    });
  };

  const handleForceLogout = async (target) => {
    setUserMsg(null);
    setBusyUserId(target.id);
    const { error } = await apiRequest('/api/supervisor', {
      method: 'POST',
      body: { action: 'force_logout_user', targetUserId: String(target.id) },
    });
    setBusyUserId(null);

    if (error) return setUserMsg({ type: 'error', text: error.message });
    notifyDataChanged(['supervisor_audit_logs']);
    setUserMsg({
      type: 'success',
      text: `Semua sesi login ${target.nama} berhasil diputus paksa.`,
    });
  };

  const handleDeleteUser = async (target) => {
    if (confirmDeleteId !== target.id) {
      setConfirmDeleteId(target.id);
      return;
    }
    setConfirmDeleteId(null);
    setUserMsg(null);
    setBusyUserId(target.id);
    const { error } = await apiRequest('/api/supervisor', {
      method: 'POST',
      body: { action: 'delete_user', targetUserId: String(target.id) },
    });
    setBusyUserId(null);

    if (error) return setUserMsg({ type: 'error', text: error.message });
    notifyDataChanged(['users', 'supervisor_audit_logs']);
    await loadUsers();
    setUserMsg({ type: 'success', text: `Akun ${target.nama} berhasil dihapus permanen.` });
  };

  const handleConfirmEditUser = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    const cleanNewId = editLoginId.trim().toLowerCase();
    if (!cleanNewId && !editPassValue) {
      return setUserMsg({ type: 'error', text: 'Isi ID Login baru atau Password baru.' });
    }
    if (editPassValue && editPassValue.length < 6) {
      return setUserMsg({ type: 'error', text: 'Password reset minimal 6 karakter.' });
    }

    setBusyUserId(editTarget.id);
    const { error } = await apiRequest('/api/supervisor', {
      method: 'POST',
      body: {
        action: 'update_user',
        targetUserId: String(editTarget.id),
        ...(cleanNewId ? { newLoginId: cleanNewId } : {}),
        ...(editPassValue ? { newPassword: editPassValue } : {}),
      },
    });
    setBusyUserId(null);

    if (error) return setUserMsg({ type: 'error', text: error.message });

    const targetName = editTarget.nama;
    setEditTarget(null);
    setEditLoginId('');
    setEditPassValue('');
    notifyDataChanged(['users', 'supervisor_audit_logs']);
    await loadUsers();
    setUserMsg({
      type: 'success',
      text: `Akun ${targetName} berhasil diperbarui & sesi lamanya otomatis dikeluarkan.`,
    });
  };

  const wrapperCls = compact ? 'space-y-4' : 'grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start';
  const createColCls = compact ? '' : 'lg:col-span-5';
  const listColCls = compact ? '' : 'lg:col-span-7';

  return (
    <div className={wrapperCls}>
      {/* Form Buat Akun Akses */}
      <div className={`${createColCls} ${compact ? 'p-4 rounded-2xl bg-obsidian/65 border border-gold/20' : 'lux-card rounded-3xl p-5 sm:p-6'} space-y-3.5`}>
        <div>
          <div className="flex items-center gap-2 text-[14px] sm:text-[15px] font-bold text-gold-light">
            <UserPlus className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
            <span>Buat Akun Akses Baru</span>
          </div>
          <p className="text-[11.5px] sm:text-[12.5px] text-secondary mt-0.5 leading-relaxed">
            Hanya Supervisor yang dapat membuat akun. Karyawan wajib minta kode OTP Anda untuk mengubah ID/password.
          </p>
        </div>

        {userMsg && (
          <div
            className={`flex items-center gap-2 p-3 rounded-xl border text-[12px] sm:text-[12.5px] font-medium ${
              userMsg.type === 'error'
                ? 'bg-danger-bg border-danger/35 text-danger'
                : 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300'
            }`}
          >
            {userMsg.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{userMsg.text}</span>
          </div>
        )}

        <form onSubmit={handleCreateUser} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11.5px] font-semibold text-ink/90 mb-1">ID Login *</label>
              <input
                type="text"
                required
                value={newLoginId}
                onChange={(e) => setNewLoginId(e.target.value.toLowerCase().replace(/[^a-z0-9._@-]/g, ''))}
                placeholder="Contoh: kasir1"
                className="w-full h-10.5 px-3 rounded-xl lux-input text-[13.5px]"
              />
            </div>
            <div>
              <label className="block text-[11.5px] font-semibold text-ink/90 mb-1">Nama Lengkap *</label>
              <input
                type="text"
                required
                value={newNama}
                onChange={(e) => setNewNama(e.target.value)}
                placeholder="Contoh: Budi Santoso"
                className="w-full h-10.5 px-3 rounded-xl lux-input text-[13.5px]"
              />
            </div>
            <div>
              <label className="block text-[11.5px] font-semibold text-ink/90 mb-1">Hak Akses (Role)</label>
              <LuxSelect
                value={newRole}
                onChange={setNewRole}
                title="Pilih Hak Akses (Role)"
                options={[
                  { value: 'karyawan', label: 'Karyawan', desc: 'Operasional harian (perlu OTP Supervisor untuk ubah akun)' },
                  { value: 'supervisor', label: 'Supervisor', desc: 'Akses penuh: edit/void unit, kelola akun & persetujuan OTP' },
                ]}
                className="w-full h-10.5 px-3 rounded-xl lux-input text-[13.5px]"
              />
            </div>
            <div>
              <label className="block text-[11.5px] font-semibold text-ink/90 mb-1">Password Awal *</label>
              <input
                type="text"
                required
                minLength={6}
                value={newUserPass}
                onChange={(e) => setNewUserPass(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="w-full h-10.5 px-3 rounded-xl lux-input text-[13.5px]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="w-full h-11 rounded-xl lux-btn-gold text-[13.5px] sm:text-[14px] flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {creating && <Loader2 className="w-4 h-4 animate-spin" />}
            <UserPlus className="w-4 h-4" />
            <span>Buat Akun Akses</span>
          </button>
        </form>

        {createdCreds && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-400/30 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-emerald-300">Akun Siap Diserahkan ke Staf</span>
              <button
                type="button"
                onClick={handleCopyCreds}
                className="h-7.5 px-2.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold flex items-center gap-1"
              >
                {copiedCreds ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedCreds ? 'Disalin' : 'Salin Info'}</span>
              </button>
            </div>
            <div className="text-[11.5px] text-ink/90 font-mono space-y-0.5">
              <div>ID Login: <b className="text-gold-light">{createdCreds.id}</b></div>
              <div>Password: <b className="text-gold-light">{createdCreds.password}</b></div>
              <div>Role: <b>{createdCreds.role}</b></div>
            </div>
          </div>
        )}
      </div>

      {/* Daftar Akun */}
      <div className={`${listColCls} ${compact ? '' : 'lux-card rounded-3xl p-5 sm:p-6'} space-y-3`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[14px] sm:text-[15px] font-bold text-ink">
            <Users className="w-4 h-4 text-gold-light" />
            <span>Daftar Akun Terdaftar ({users.length})</span>
          </div>
        </div>

        {/* Inline Edit ID / Reset Password */}
        {editTarget && (
          <form
            onSubmit={handleConfirmEditUser}
            className="p-3.5 rounded-2xl bg-amber-400/10 border border-amber-300/35 space-y-2.5"
          >
            <div className="text-[12.5px] font-bold text-amber-200">
              Ubah ID / Reset Password: {editTarget.nama}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={editLoginId}
                onChange={(e) => setEditLoginId(e.target.value.toLowerCase().replace(/[^a-z0-9._@-]/g, ''))}
                placeholder="ID Login baru (opsional)"
                className="h-9.5 px-3 rounded-xl lux-input text-[13px]"
              />
              <input
                type="text"
                minLength={6}
                value={editPassValue}
                onChange={(e) => setEditPassValue(e.target.value)}
                placeholder="Password baru min. 6 (opsional)"
                className="h-9.5 px-3 rounded-xl lux-input text-[13px]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditTarget(null);
                  setEditLoginId('');
                  setEditPassValue('');
                }}
                className="h-9 px-3 rounded-xl lux-btn-secondary text-[12px] font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyUserId === editTarget.id}
                className="h-9 px-4 rounded-xl lux-btn-gold text-[12px] flex items-center gap-1.5 disabled:opacity-50"
              >
                {busyUserId === editTarget.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Simpan</span>
              </button>
            </div>
          </form>
        )}

        {loadingUsers ? (
          <div className="py-10 text-center text-[13px] text-secondary">Memuat daftar akun...</div>
        ) : (
          <div className="border border-border rounded-2xl divide-y divide-border/80 bg-obsidian/55">
            {users.map((u) => {
              const isSelf = String(u.id) === String(currentUser?.id);
              const isBusy = busyUserId === u.id;
              return (
                <div
                  key={u.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13.5px] font-bold text-ink">{u.nama}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${
                          u.role === 'supervisor'
                            ? 'bg-gold/15 border-gold/35 text-gold-light'
                            : 'bg-surface border-border text-secondary'
                        }`}
                      >
                        {u.role}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${
                          u.active
                            ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300'
                            : 'bg-danger-bg border-danger/35 text-danger'
                        }`}
                      >
                        {u.active ? 'Aktif' : 'Nonaktif'}
                      </span>
                      {isSelf && <span className="text-[10px] text-gold-light font-semibold">(Anda)</span>}
                    </div>
                    <div className="text-[11.5px] text-secondary font-mono truncate mt-0.5">
                      {u.email}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setEditTarget(u);
                        setEditLoginId('');
                        setEditPassValue('');
                        setUserMsg(null);
                      }}
                      className="h-8 px-2.5 rounded-lg lux-btn-secondary text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40"
                    >
                      <KeyRound className="w-3 h-3 text-gold-light" />
                      <span>ID/Pass</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleForceLogout(u)}
                      title="Putus semua sesi aktif akun ini"
                      className="h-8 px-2.5 rounded-lg lux-btn-secondary text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40"
                    >
                      <LogOut className="w-3 h-3 text-amber-300" />
                      <span>Logout</span>
                    </button>
                    {!isSelf && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleActive(u)}
                          className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40 transition ${
                            u.active
                              ? 'bg-amber-400/10 border-amber-300/35 text-amber-200 hover:bg-amber-400/20'
                              : 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300 hover:bg-emerald-500/20'
                          }`}
                        >
                          <Power className="w-3 h-3" />
                          <span>{u.active ? 'Nonaktif' : 'Aktifkan'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDeleteUser(u)}
                          className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40 transition ${
                            confirmDeleteId === u.id
                              ? 'bg-red-600 text-white border-red-500'
                              : 'bg-danger-bg border-danger/35 text-danger hover:bg-red-500/25'
                          }`}
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{confirmDeleteId === u.id ? 'Yakin?' : 'Hapus'}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
