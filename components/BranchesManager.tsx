import React, { useState } from 'react';
import { type BranchItem, type TenantInfo } from '../types';
import { PencilIcon, PlusCircleIcon, CheckCircleIcon, ExclamationTriangleIcon } from './Icons';

interface BranchesManagerProps {
  branches: BranchItem[];
  tenantInfo: TenantInfo | null;
  getAccessToken: () => Promise<string | null>;
  onBranchesChanged: () => Promise<void> | void;
  isDemoMode?: boolean;
}

const BranchesManager: React.FC<BranchesManagerProps> = ({
  branches,
  tenantInfo,
  getAccessToken,
  onBranchesChanged,
  isDemoMode = false,
}) => {
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<BranchItem | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  if (isDemoMode) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center space-y-2">
        <ExclamationTriangleIcon className="h-8 w-8 text-amber-500 mx-auto" />
        <h3 className="text-base font-bold text-amber-900">Manajemen Cabang Hanya Aktif di Trial Resmi / Berbayar</h3>
        <p className="text-sm text-amber-800 max-w-lg mx-auto">
          Pada mode Uji Cepat Demo 1 Jam, fitur manajemen multi-cabang dinonaktifkan karena seluruh aktivitas berjalan lokal di browser dan tidak memengaruhi data utama.
        </p>
      </div>
    );
  }

  const planCode = (tenantInfo?.plan || 'trial').toLowerCase();
  const maxBranches = tenantInfo?.maxBranches && tenantInfo.maxBranches > 0 ? tenantInfo.maxBranches : 1;
  const activeBranchesCount = branches.filter((b) => b.isActive).length;
  const isAtQuota = activeBranchesCount >= maxBranches;
  const isSuspended = (tenantInfo?.status || '').toLowerCase() === 'suspended';

  const openAddModal = () => {
    setEditingBranch(null);
    setName('');
    setCode(`CBG${String(branches.length + 1).padStart(2, '0')}`);
    setAddress('');
    setPhone('');
    setFeedback(null);
    setIsAddOpen(true);
  };

  const openEditModal = (branch: BranchItem) => {
    setEditingBranch(branch);
    setName(branch.name);
    setCode(branch.code);
    setAddress(branch.address || '');
    setPhone(branch.phone || '');
    setFeedback(null);
    setIsAddOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDemoMode) return;
    setFeedback(null);
    setIsSaving(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      if (editingBranch) {
        const res = await fetch(`/api/branches/${encodeURIComponent(editingBranch.id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ name: name.trim(), address: address.trim(), phone: phone.trim() }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || `Gagal memperbarui cabang (HTTP ${res.status}).`);
        setFeedback({ type: 'success', text: `Cabang "${name.trim()}" berhasil diperbarui.` });
      } else {
        const res = await fetch('/api/branches', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            name: name.trim(),
            code: code.trim().toUpperCase(),
            address: address.trim(),
            phone: phone.trim(),
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || `Gagal menambah cabang (HTTP ${res.status}).`);
        setFeedback({ type: 'success', text: `Cabang baru "${name.trim()}" berhasil ditambahkan.` });
      }

      setIsAddOpen(false);
      await onBranchesChanged();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan data cabang.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (branch: BranchItem) => {
    if (branch.isDefault) return;
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');
      const res = await fetch(`/api/branches/${encodeURIComponent(branch.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isActive: !branch.isActive }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || `Gagal mengubah status cabang.`);
      setFeedback({
        type: 'success',
        text: `Cabang "${branch.name}" ${!branch.isActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
      });
      await onBranchesChanged();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengubah status cabang.',
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-4">
        <div>
          <h3 className="text-lg font-bold text-gray-900">Manajemen Cabang &amp; Lokasi Usaha</h3>
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 mt-1">
            <span>Paket {planCode.toUpperCase()}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums font-semibold text-gray-800">
              {activeBranchesCount} / {maxBranches} cabang aktif digunakan
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {planCode === 'pro' || planCode === 'enterprise'
                ? 'Akun tim diikat ke cabang masing-masing'
                : 'Upgrade ke Pro / Enterprise untuk membuka hingga 3–5 cabang'}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          disabled={isAtQuota || isSuspended}
          title={
            isSuspended
              ? 'Workspace sedang ditangguhkan'
              : isAtQuota
              ? `Batas ${maxBranches} cabang pada paket ${planCode.toUpperCase()} telah tercapai`
              : 'Tambah cabang baru'
          }
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-semibold hover:bg-pink-700 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
        >
          <PlusCircleIcon className="h-4 w-4" />
          Tambah Cabang
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg border text-sm flex items-start gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircleIcon className="h-5 w-5 text-emerald-600 flex-shrink-0" />
          ) : (
            <ExclamationTriangleIcon className="h-5 w-5 text-red-600 flex-shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {branches.length === 0 ? (
        <div className="border border-gray-200 rounded-lg p-8 text-center text-sm text-gray-500">
          Belum ada data cabang termuat.
        </div>
      ) : (
        <div className="overflow-x-auto border border-gray-200 rounded-lg">
          <table className="min-w-full bg-white text-sm">
            <thead className="bg-gray-50 text-xs font-semibold text-gray-600 uppercase border-b border-gray-200">
              <tr>
                <th className="py-3 px-4 text-left">Kode</th>
                <th className="py-3 px-4 text-left">Nama Cabang</th>
                <th className="py-3 px-4 text-left">Alamat &amp; Kontak</th>
                <th className="py-3 px-4 text-right">Akun Tim</th>
                <th className="py-3 px-4 text-left">Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {branches.map((b) => (
                <tr key={b.id} className="hover:bg-gray-50">
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-gray-800 whitespace-nowrap">
                    {b.code}
                  </td>
                  <td className="py-3 px-4">
                    <p className="font-semibold text-gray-900">{b.name}</p>
                    {b.isDefault && <p className="text-xs text-gray-500">Cabang Utama Default</p>}
                  </td>
                  <td className="py-3 px-4 text-xs text-gray-600">
                    <p>{b.address || 'Alamat belum diisi'}</p>
                    {b.phone && <p className="text-gray-500 mt-0.5 tabular-nums">{b.phone}</p>}
                  </td>
                  <td className="py-3 px-4 text-right font-semibold text-gray-800 tabular-nums whitespace-nowrap">
                    {b.userCount ?? 0} akun
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap text-xs font-semibold">
                    <span className={b.isActive ? 'text-emerald-700' : 'text-gray-500'}>
                      {b.isActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(b)}
                        disabled={isSuspended}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-gray-300 text-xs font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-40"
                      >
                        <PencilIcon className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      {!b.isDefault && (
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(b)}
                          disabled={isSuspended}
                          className="px-2.5 py-1.5 rounded-md border border-gray-300 text-xs font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-40"
                        >
                          {b.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAddOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setIsAddOpen(false)}>
          <div className="bg-white rounded-xl border border-gray-200 max-w-md w-full p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-gray-200 pb-3">
              <h4 className="text-lg font-bold text-gray-900">
                {editingBranch ? 'Edit Data Cabang' : 'Tambah Cabang Baru'}
              </h4>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className="text-gray-500 hover:text-gray-800 text-xl leading-none"
              >
                &times;
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              {!editingBranch && (
                <div>
                  <label className="block text-sm font-medium text-gray-700">Kode Cabang</label>
                  <input
                    type="text"
                    required
                    maxLength={20}
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                    placeholder="Contoh: CBG02"
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-md font-mono text-sm uppercase"
                  />
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700">Nama Cabang</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Cabang Selatan"
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Alamat (Opsional)</label>
                <textarea
                  rows={2}
                  maxLength={250}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Alamat lengkap cabang"
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Telepon / WhatsApp (Opsional)</label>
                <input
                  type="text"
                  maxLength={40}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="08xx-xxxx-xxxx"
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-lg bg-pink-600 text-white text-sm font-semibold hover:bg-pink-700 disabled:opacity-50"
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan Cabang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default BranchesManager;
