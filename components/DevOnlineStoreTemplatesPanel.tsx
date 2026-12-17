import React, { useCallback, useEffect, useState } from 'react';
import {
  buildOnlineStorePublicUrl,
  type OnlineStoreTemplateMeta,
  type OnlineStoreThemePresetId,
} from '../shared/onlineStoreTypes';
import { ArrowPathIcon, CheckCircleIcon, ExclamationTriangleIcon } from './Icons';
import { getPlatformOrderDomain } from '../shared/platformDomainConfig';

interface DevOnlineStoreTemplatesPanelProps {
  getAccessToken: () => Promise<string | null>;
  isActive: boolean;
}

interface PublishedStoreOverviewItem {
  id: string;
  tenantId: string;
  tenantName: string;
  slug: string;
  templateCode: string;
  themePreset: OnlineStoreThemePresetId;
  isPublished: boolean;
  isOpen: boolean;
  updatedAt: string | null;
}

const DevOnlineStoreTemplatesPanel: React.FC<DevOnlineStoreTemplatesPanelProps> = ({
  getAccessToken,
  isActive,
}) => {
  const [isLoading, setIsLoading] = useState(false);
  const [schemaNotReady, setSchemaNotReady] = useState(false);
  const [templates, setTemplates] = useState<OnlineStoreTemplateMeta[]>([]);
  const [stores, setStores] = useState<PublishedStoreOverviewItem[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [busyCode, setBusyCode] = useState<string | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('general');
  const [newVersion, setNewVersion] = useState('1.0.0');
  const [newDescription, setNewDescription] = useState('');
  const [isSubmittingNew, setIsSubmittingNew] = useState(false);

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch('/api/super-admin/online-store/templates', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || 'Gagal memuat katalog template resmi Online Store.');
      }
      setSchemaNotReady(Boolean(json.schemaNotReady));
      setTemplates(Array.isArray(json.templates) ? json.templates : []);
      setStores(Array.isArray(json.stores) ? json.stores : []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat katalog template resmi.');
    } finally {
      setIsLoading(false);
    }
  }, [getAccessToken]);

  useEffect(() => {
    if (isActive) {
      void loadOverview();
    }
  }, [isActive, loadOverview]);

  const handleToggleTemplateActive = async (tpl: OnlineStoreTemplateMeta) => {
    setBusyCode(tpl.code);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');
      const res = await fetch(
        `/api/super-admin/online-store/templates/${encodeURIComponent(tpl.code)}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ isActive: !tpl.isActive }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || 'Gagal memperbarui status template.');
      }
      setSuccessMsg(
        `Template "${tpl.name}" berhasil ${!tpl.isActive ? 'diaktifkan' : 'dinonaktifkan untuk pilihan baru'}.`
      );
      await loadOverview();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui template.');
    } finally {
      setBusyCode(null);
    }
  };

  const handleAddTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setIsSubmittingNew(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');
      const res = await fetch('/api/super-admin/online-store/templates', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          code: newCode.trim().toLowerCase(),
          name: newName.trim(),
          category: newCategory.trim().toLowerCase() || 'general',
          version: newVersion.trim() || '1.0.0',
          description: newDescription.trim(),
          isActive: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || 'Gagal mendaftarkan template resmi.');
      }
      setSuccessMsg(`Template resmi "${json.template?.name || newCode}" berhasil didaftarkan.`);
      setNewCode('');
      setNewName('');
      setNewDescription('');
      setShowAddForm(false);
      await loadOverview();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambahkan template.');
    } finally {
      setIsSubmittingNew(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <div className="px-4 sm:px-5 py-4 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-gray-900">
            Katalog Template Resmi &amp; Pantauan Online Store
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Kelola template resmi ringan untuk <span className="font-mono">{getPlatformOrderDomain()}/&lt;slug&gt;</span> tanpa merusak toko yang sudah terbit.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            disabled={schemaNotReady}
            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {showAddForm ? 'Tutup Form' : '+ Daftarkan Template'}
          </button>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={isLoading}
            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <ArrowPathIcon className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {schemaNotReady && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2">
            <ExclamationTriangleIcon className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Migrasi <span className="font-mono font-semibold">supabase_stage3_26_online_store_addon.sql</span> belum dijalankan di Supabase SQL Editor. Daftar template di bawah menampilkan pratinjau bawaan.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircleIcon className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {showAddForm && !schemaNotReady && (
          <form
            onSubmit={handleAddTemplate}
            className="rounded-xl border border-gray-200 bg-gray-50 p-4 space-y-3"
          >
            <p className="text-xs font-bold text-gray-800">
              Daftarkan Metadata Template Resmi Baru
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Kode Template
                </label>
                <input
                  type="text"
                  required
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="mis. galeri-modern"
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono bg-white border border-gray-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Nama Tampil
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Galeri Modern"
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-white border border-gray-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Kategori
                </label>
                <input
                  type="text"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  placeholder="editorial / studio / express"
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-white border border-gray-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Versi
                </label>
                <input
                  type="text"
                  value={newVersion}
                  onChange={(e) => setNewVersion(e.target.value)}
                  placeholder="1.0.0"
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono bg-white border border-gray-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                Deskripsi Ringkas
              </label>
              <input
                type="text"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Karakteristik layout & jenis percetakan yang cocok..."
                className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-white border border-gray-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSubmittingNew}
                className="min-h-[36px] px-4 py-1.5 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:opacity-50"
              >
                {isSubmittingNew ? 'Menyimpan...' : 'Simpan Template'}
              </button>
            </div>
          </form>
        )}

        {/* Daftar Template Resmi */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {templates.map((tpl) => (
            <div
              key={tpl.code}
              className="rounded-xl border border-gray-200 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-gray-900">{tpl.name}</p>
                  <span
                    className={`text-[11px] font-semibold ${
                      tpl.isActive ? 'text-emerald-700' : 'text-gray-500'
                    }`}
                  >
                    {tpl.isActive ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>
                <p className="text-[11px] text-gray-500 font-mono">
                  {tpl.code} · v{tpl.version} · {tpl.category}
                </p>
                <p className="text-xs text-gray-600 leading-relaxed">{tpl.description}</p>
              </div>
              <div className="pt-2 border-t border-gray-100 flex items-center justify-between gap-2">
                <span className="text-[11px] text-gray-500 tabular-nums">
                  Dipakai: <strong className="text-gray-800">{tpl.activeStoreCount ?? 0}</strong> toko
                </span>
                <button
                  type="button"
                  disabled={schemaNotReady || busyCode === tpl.code}
                  onClick={() => void handleToggleTemplateActive(tpl)}
                  className="text-xs font-semibold text-pink-700 hover:underline disabled:opacity-40"
                >
                  {busyCode === tpl.code
                    ? 'Memproses...'
                    : tpl.isActive
                      ? 'Nonaktifkan Pilihan Baru'
                      : 'Aktifkan'}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Pantauan Toko Terbit */}
        {stores.length > 0 && (
          <div className="pt-2 space-y-2">
            <h3 className="text-xs font-bold text-gray-700">
              Toko Online Terinisialisasi ({stores.length})
            </h3>
            <div className="overflow-x-auto border border-gray-200 rounded-lg">
              <table className="min-w-full divide-y divide-gray-200 text-xs">
                <thead className="bg-gray-50 text-gray-600">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Tenant</th>
                    <th className="px-3 py-2 text-left font-semibold">URL Toko</th>
                    <th className="px-3 py-2 text-left font-semibold">Template / Tema</th>
                    <th className="px-3 py-2 text-left font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {stores.map((s) => (
                    <tr key={s.id}>
                      <td className="px-3 py-2 font-medium text-gray-900">{s.tenantName || s.tenantId}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-gray-700">
                        <a
                          href={buildOnlineStorePublicUrl(s.slug)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-pink-700 hover:underline"
                        >
                          {getPlatformOrderDomain()}/{s.slug}
                        </a>
                      </td>
                      <td className="px-3 py-2 text-gray-600">
                        {s.templateCode} · {s.themePreset}
                      </td>
                      <td className="px-3 py-2 text-gray-700">
                        {s.isPublished
                          ? s.isOpen
                            ? 'Terbit · Buka'
                            : 'Terbit · Tutup Sementara'
                          : 'Draf (Belum Terbit)'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default DevOnlineStoreTemplatesPanel;
