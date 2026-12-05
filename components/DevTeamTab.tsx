import React, { useCallback, useEffect, useRef, useState } from 'react';
import { type DeveloperRole, type DeveloperTeamMemberItem } from '../types';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  PencilIcon,
  PlusCircleIcon,
  TrashIcon,
} from './Icons';

const DEV_TEAM_SWR_TTL_MS = 30_000;

interface DevTeamTabProps {
  getAccessToken: () => Promise<string | null>;
  currentUserEmail: string;
  isActive?: boolean;
  refreshTrigger?: number;
  onTeamChanged?: () => void;
}

const formatDateTimeId = (iso?: string | null): string => {
  if (!iso) return 'Belum pernah login';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const DevTeamTab: React.FC<DevTeamTabProps> = ({
  getAccessToken,
  currentUserEmail,
  isActive = true,
  refreshTrigger = 0,
  onTeamChanged,
}) => {
  const [members, setMembers] = useState<DeveloperTeamMemberItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const lastFetchedAtRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const prevActiveRef = useRef(isActive);
  const prevRefreshTriggerRef = useRef(refreshTrigger);

  // Add Member Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [addForm, setAddForm] = useState({
    email: '',
    fullName: '',
    role: 'support_admin' as DeveloperRole,
    canCreateTrial: true,
    canExtendTrial: true,
    password: '',
    notes: '',
  });

  // Edit Member Modal
  const [editingMember, setEditingMember] = useState<DeveloperTeamMemberItem | null>(null);
  const [editForm, setEditForm] = useState({
    fullName: '',
    role: 'support_admin' as DeveloperRole,
    canCreateTrial: true,
    canExtendTrial: true,
    isActive: true,
    notes: '',
  });

  // Delete Confirmation Modal
  const [deletingMember, setDeletingMember] = useState<DeveloperTeamMemberItem | null>(null);

  const loadTeam = useCallback(
    async (silent = false) => {
      if (silent) setIsRefreshing(true);
      else setIsLoading(true);
      setErrorMsg('');
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sesi login tidak ditemukan.');

        const res = await fetch('/api/super-admin/team', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat Tim Developer (HTTP ${res.status}).`);
        }
        setMembers(Array.isArray(json.members) ? json.members : []);
        lastFetchedAtRef.current = Date.now();
        hasLoadedOnceRef.current = true;
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Tim Developer.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [getAccessToken]
  );

  useEffect(() => {
    void loadTeam(false);
  }, [loadTeam]);

  // SWR: refresh diam-diam saat kembali ke tab jika cache > 30 detik
  useEffect(() => {
    const wasActive = prevActiveRef.current;
    prevActiveRef.current = isActive;
    if (!wasActive && isActive && hasLoadedOnceRef.current) {
      if (Date.now() - lastFetchedAtRef.current >= DEV_TEAM_SWR_TTL_MS) {
        void loadTeam(true);
      }
    }
  }, [isActive, loadTeam]);

  // Ikut segarkan saat tombol Segarkan header ditekan
  useEffect(() => {
    if (refreshTrigger === prevRefreshTriggerRef.current) return;
    prevRefreshTriggerRef.current = refreshTrigger;
    if (isActive) {
      void loadTeam(true);
    } else {
      lastFetchedAtRef.current = 0;
    }
  }, [refreshTrigger, isActive, loadTeam]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setIsSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/team', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          email: addForm.email.trim().toLowerCase(),
          fullName: addForm.fullName.trim(),
          role: addForm.role,
          canCreateTrial: addForm.role === 'super_admin' ? true : addForm.canCreateTrial,
          canExtendTrial: addForm.role === 'super_admin' ? true : addForm.canExtendTrial,
          password: addForm.password,
          notes: addForm.notes.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menambahkan anggota tim (HTTP ${res.status}).`);
      }

      setSuccessMsg(
        json.authAccountCreated
          ? `${addForm.fullName.trim()} ditambahkan ke Tim Developer sekaligus akun login baru berhasil dibuat.`
          : `${addForm.fullName.trim()} berhasil ditambahkan ke Tim Developer.`
      );
      setShowAddModal(false);
      setAddForm({
        email: '',
        fullName: '',
        role: 'support_admin',
        canCreateTrial: true,
        canExtendTrial: true,
        password: '',
        notes: '',
      });
      await loadTeam(true);
      onTeamChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambahkan anggota tim.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openEditModal = (member: DeveloperTeamMemberItem) => {
    setErrorMsg('');
    setEditingMember(member);
    setEditForm({
      fullName: member.fullName,
      role: member.role,
      canCreateTrial: member.canCreateTrial,
      canExtendTrial: member.canExtendTrial,
      isActive: member.isActive,
      notes: member.notes || '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    setErrorMsg('');
    setSuccessMsg('');
    setIsSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(`/api/super-admin/team/${editingMember.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fullName: editForm.fullName.trim(),
          role: editForm.role,
          canCreateTrial: editForm.role === 'super_admin' ? true : editForm.canCreateTrial,
          canExtendTrial: editForm.role === 'super_admin' ? true : editForm.canExtendTrial,
          isActive: editForm.isActive,
          notes: editForm.notes.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal memperbarui anggota tim (HTTP ${res.status}).`);
      }

      setSuccessMsg(`Hak akses ${editForm.fullName.trim()} berhasil diperbarui.`);
      setEditingMember(null);
      await loadTeam(true);
      onTeamChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui anggota tim.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingMember) return;
    setErrorMsg('');
    setSuccessMsg('');
    setIsSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(`/api/super-admin/team/${deletingMember.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menghapus anggota tim (HTTP ${res.status}).`);
      }

      setSuccessMsg(`Akses Portal Developer untuk ${deletingMember.email} telah dicabut.`);
      setDeletingMember(null);
      await loadTeam(true);
      onTeamChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus anggota tim.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const normalizedSelf = currentUserEmail.trim().toLowerCase();

  const renderRoleBadge = (role: DeveloperRole) =>
    role === 'super_admin' ? (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-pink-50 text-pink-700 border border-pink-200 whitespace-nowrap">
        Super Admin (Owner)
      </span>
    ) : (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200 whitespace-nowrap">
        Admin / Support
      </span>
    );

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3.5 sm:p-4 flex items-start gap-3 text-sm">
          <ExclamationTriangleIcon className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
          <p className="flex-1">{errorMsg}</p>
        </div>
      )}

      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3.5 sm:p-4 flex items-start gap-3 text-sm">
          <CheckCircleIcon className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
          <p className="flex-1 font-medium">{successMsg}</p>
        </div>
      )}

      {/* Daftar Tim Developer */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="p-4 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-gray-900">
              Anggota Tim Developer ({members.length})
            </h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadTeam(true)}
              disabled={isLoading || isRefreshing}
              aria-label="Segarkan daftar tim developer"
              title="Segarkan"
              className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-50 transition-colors"
            >
              <ArrowPathIcon className={`h-4 w-4 ${isRefreshing ? 'animate-spin text-pink-600' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setShowAddModal(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[40px] rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors"
            >
              <PlusCircleIcon className="h-4 w-4" />
              Tambah Tim
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="p-10 text-center text-sm text-gray-500">Memuat daftar Tim Developer...</div>
        ) : members.length === 0 ? (
          <div className="p-10 text-center text-sm text-gray-500">Belum ada anggota tim terdaftar.</div>
        ) : (
          <>
            {/* Mobile Card View (< md) */}
            <div className="divide-y divide-gray-200 md:hidden">
              {members.map((m) => {
                const isSelf = m.email.trim().toLowerCase() === normalizedSelf;
                return (
                  <div key={m.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 truncate">
                          {m.fullName}
                          {isSelf && <span className="ml-1.5 text-xs font-semibold text-pink-600">· Anda</span>}
                        </p>
                        <p className="text-xs text-gray-600 truncate">{m.email}</p>
                      </div>
                      <span
                        className={`text-xs font-bold shrink-0 ${
                          m.isActive ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {m.isActive ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>

                    <div className="text-xs text-gray-700 space-y-2 bg-gray-50 p-3 rounded-lg border border-gray-100">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        {renderRoleBadge(m.role)}
                        <span className="text-[11px] text-gray-500 tabular-nums">
                          {formatDateTimeId(m.lastLoginAt)}
                        </span>
                      </div>
                      <p className="text-gray-600">
                        Izin:{' '}
                        {m.role === 'super_admin'
                          ? 'Akses Penuh'
                          : `${m.canCreateTrial ? 'Buat Trial' : 'Tanpa Buat Trial'} · ${
                              m.canExtendTrial ? 'Perpanjang Trial' : 'Tanpa Perpanjang Trial'
                            }`}
                      </p>
                      {m.notes && <p className="text-[11px] text-gray-500">Catatan: {m.notes}</p>}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(m)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-800 hover:bg-gray-50"
                      >
                        <PencilIcon className="h-3.5 w-3.5" />
                        Edit Peran
                      </button>
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => setDeletingMember(m)}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100"
                        >
                          <TrashIcon className="h-3.5 w-3.5" />
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-xs">
                <thead className="bg-gray-50 text-gray-600 uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Anggota</th>
                    <th className="px-4 py-3 text-left">Peran</th>
                    <th className="px-4 py-3 text-left">Hak Izin Trial</th>
                    <th className="px-4 py-3 text-left">Status &amp; Login Terakhir</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {members.map((m) => {
                    const isSelf = m.email.trim().toLowerCase() === normalizedSelf;
                    return (
                      <tr key={m.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 align-top">
                          <p className="font-semibold text-gray-900 text-sm">
                            {m.fullName}
                            {isSelf && <span className="ml-1.5 text-xs font-semibold text-pink-600">· Anda</span>}
                          </p>
                          <p className="text-gray-600 mt-0.5">{m.email}</p>
                          {m.notes && <p className="text-[11px] text-gray-400 mt-0.5">{m.notes}</p>}
                        </td>
                        <td className="px-4 py-3 align-top whitespace-nowrap">
                          {renderRoleBadge(m.role)}
                        </td>
                        <td className="px-4 py-3 align-top text-gray-700">
                          {m.role === 'super_admin' ? (
                            <span className="font-semibold text-gray-800">Akses Penuh</span>
                          ) : (
                            <div className="space-y-0.5">
                              <p>{m.canCreateTrial ? 'Boleh buat Trial' : 'Tidak boleh buat Trial'}</p>
                              <p>{m.canExtendTrial ? 'Boleh perpanjang Trial' : 'Tidak boleh perpanjang Trial'}</p>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top tabular-nums">
                          <p className={`font-bold ${m.isActive ? 'text-emerald-700' : 'text-red-600'}`}>
                            {m.isActive ? 'Aktif' : 'Nonaktif'}
                          </p>
                          <p className="text-[11px] text-gray-500 mt-0.5">{formatDateTimeId(m.lastLoginAt)}</p>
                        </td>
                        <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(m)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-gray-100 text-gray-800 font-semibold hover:bg-gray-200"
                            >
                              <PencilIcon className="h-3.5 w-3.5" />
                              Edit
                            </button>
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => setDeletingMember(m)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 font-semibold hover:bg-red-100"
                              >
                                <TrashIcon className="h-3.5 w-3.5" />
                                Hapus
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Modal Tambah Anggota Tim Developer */}
      {showAddModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => !isSubmitting && setShowAddModal(false)}
        >
          <div
            className="bg-white rounded-xl border border-gray-200 max-w-lg w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-gray-200 pb-3">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-gray-900">Tambah Anggota Tim Developer</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Daftarkan email tim support atau co-owner untuk masuk ke Portal Developer.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-gray-400 hover:text-gray-700 text-xl leading-none px-1"
                aria-label="Tutup modal"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleAddMember} className="space-y-4" autoComplete="off">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Nama Lengkap *</label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={addForm.fullName}
                    onChange={(e) => setAddForm((p) => ({ ...p, fullName: e.target.value }))}
                    placeholder="Contoh: Rina Support"
                    className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Email Login *</label>
                  <input
                    type="email"
                    required
                    value={addForm.email}
                    onChange={(e) => setAddForm((p) => ({ ...p, email: e.target.value }))}
                    placeholder="support@nalamedia.com"
                    className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-gray-700">Peran Hak Akses *</label>
                  {renderRoleBadge(addForm.role)}
                </div>
                <select
                  value={addForm.role}
                  onChange={(e) => setAddForm((p) => ({ ...p, role: e.target.value as DeveloperRole }))}
                  className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg bg-white"
                >
                  <option value="support_admin">Admin / Operator Support</option>
                  <option value="super_admin">Super Admin (Owner — Akses Penuh)</option>
                </select>
              </div>

              {addForm.role === 'support_admin' && (
                <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-3.5 space-y-2.5 text-xs">
                  <p className="font-semibold text-blue-900">Izin Tambahan Operator Support:</p>
                  <label className="flex items-center gap-2.5 text-gray-800 cursor-pointer min-h-[28px]">
                    <input
                      type="checkbox"
                      checked={addForm.canCreateTrial}
                      onChange={(e) => setAddForm((p) => ({ ...p, canCreateTrial: e.target.checked }))}
                      className="h-4 w-4 rounded border-gray-300 text-pink-600"
                    />
                    Boleh membuat akun Trial baru (khusus paket Trial maks 14 hari)
                  </label>
                  <label className="flex items-center gap-2.5 text-gray-800 cursor-pointer min-h-[28px]">
                    <input
                      type="checkbox"
                      checked={addForm.canExtendTrial}
                      onChange={(e) => setAddForm((p) => ({ ...p, canExtendTrial: e.target.checked }))}
                      className="h-4 w-4 rounded border-gray-300 text-pink-600"
                    />
                    Boleh memperpanjang masa Trial (+1 hari)
                  </label>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Password Akun Baru (Opsional)
                </label>
                <input
                  type="text"
                  minLength={6}
                  maxLength={128}
                  value={addForm.password}
                  onChange={(e) => setAddForm((p) => ({ ...p, password: e.target.value }))}
                  placeholder="Isi min 6 karakter jika email belum memiliki akun login"
                  className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg"
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  Kosongkan jika email sudah memiliki akun login aktif.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Catatan (Opsional)</label>
                <input
                  type="text"
                  maxLength={300}
                  value={addForm.notes}
                  onChange={(e) => setAddForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Contoh: Shift CS pagi & verifikasi pembayaran"
                  className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg"
                />
              </div>

              <div className="pt-3 border-t border-gray-200 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setShowAddModal(false)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-semibold hover:bg-pink-700 disabled:opacity-50"
                >
                  {isSubmitting ? 'Menyimpan...' : 'Tambahkan Anggota'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Edit Anggota Tim Developer */}
      {editingMember && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => !isSubmitting && setEditingMember(null)}
        >
          <div
            className="bg-white rounded-xl border border-gray-200 max-w-lg w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-gray-200 pb-3">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-gray-900">Edit Anggota Tim Developer</h3>
                <p className="text-xs text-gray-500 mt-0.5">{editingMember.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="text-gray-400 hover:text-gray-700 text-xl leading-none px-1"
                aria-label="Tutup modal"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Nama Lengkap *</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={editForm.fullName}
                  onChange={(e) => setEditForm((p) => ({ ...p, fullName: e.target.value }))}
                  className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-gray-700">Peran</label>
                    {renderRoleBadge(editForm.role)}
                  </div>
                  <select
                    value={editForm.role}
                    disabled={editingMember.email.trim().toLowerCase() === normalizedSelf}
                    onChange={(e) => setEditForm((p) => ({ ...p, role: e.target.value as DeveloperRole }))}
                    className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg bg-white disabled:bg-gray-100"
                  >
                    <option value="support_admin">Admin / Operator Support</option>
                    <option value="super_admin">Super Admin (Owner)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Status Akses</label>
                  <select
                    value={editForm.isActive ? 'active' : 'inactive'}
                    disabled={editingMember.email.trim().toLowerCase() === normalizedSelf}
                    onChange={(e) => setEditForm((p) => ({ ...p, isActive: e.target.value === 'active' }))}
                    className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg bg-white disabled:bg-gray-100"
                  >
                    <option value="active">Aktif</option>
                    <option value="inactive">Nonaktif (Blokir Login)</option>
                  </select>
                </div>
              </div>

              {editForm.role === 'support_admin' && (
                <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-3.5 space-y-2.5 text-xs">
                  <p className="font-semibold text-blue-900">Izin Operator Support:</p>
                  <label className="flex items-center gap-2.5 text-gray-800 cursor-pointer min-h-[28px]">
                    <input
                      type="checkbox"
                      checked={editForm.canCreateTrial}
                      onChange={(e) => setEditForm((p) => ({ ...p, canCreateTrial: e.target.checked }))}
                      className="h-4 w-4 rounded border-gray-300 text-pink-600"
                    />
                    Boleh membuat akun Trial baru
                  </label>
                  <label className="flex items-center gap-2.5 text-gray-800 cursor-pointer min-h-[28px]">
                    <input
                      type="checkbox"
                      checked={editForm.canExtendTrial}
                      onChange={(e) => setEditForm((p) => ({ ...p, canExtendTrial: e.target.checked }))}
                      className="h-4 w-4 rounded border-gray-300 text-pink-600"
                    />
                    Boleh memperpanjang masa Trial
                  </label>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Catatan</label>
                <input
                  type="text"
                  maxLength={300}
                  value={editForm.notes}
                  onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
                  className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg"
                />
              </div>

              <div className="pt-3 border-t border-gray-200 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setEditingMember(null)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-semibold hover:bg-pink-700 disabled:opacity-50"
                >
                  {isSubmitting ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Anggota Tim */}
      {deletingMember && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => !isSubmitting && setDeletingMember(null)}
        >
          <div
            className="bg-white rounded-xl border border-gray-200 max-w-md w-full p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base sm:text-lg font-bold text-gray-900">Cabut Akses Tim Developer?</h3>
            <p className="text-xs text-gray-600 leading-relaxed">
              Anggota <strong>{deletingMember.fullName}</strong> ({deletingMember.email}) tidak lagi bisa masuk ke Portal Developer. Tindakan ini dicatat di Audit Log.
            </p>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setDeletingMember(null)}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-50"
              >
                {isSubmitting ? 'Mencabut Akses...' : 'Ya, Cabut Akses'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DevTeamTab;
