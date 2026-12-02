import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { type MemberAuditItem } from '../types';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  CircleStackIcon,
  ExclamationTriangleIcon,
  MagnifyingGlassIcon,
  ShieldCheckIcon,
  TrashIcon,
} from './Icons';

interface DevMemberAuditTabProps {
  getAccessToken: () => Promise<string | null>;
  onAuditChanged?: () => void;
}

interface MemberAuditSummary {
  totalTenants: number;
  eligibleCount: number;
  archivedCount: number;
  storagePurgedCount: number;
  protectedCount: number;
  eligibleStorageBytes: number;
}

const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const formatDateId = (iso?: string | null): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const RETENTION_META: Record<string, { label: string; tone: string }> = {
  none: { label: 'Belum Ditandai', tone: 'text-gray-500' },
  keep_archived: { label: 'Diarsipkan (Biarkan Tersimpan)', tone: 'text-indigo-700 font-semibold' },
  storage_purged: { label: 'Aset Storage Dibersihkan', tone: 'text-amber-700 font-semibold' },
};

const STATUS_TEXT: Record<string, { label: string; tone: string }> = {
  active: { label: 'Aktif', tone: 'text-emerald-700' },
  trial: { label: 'Trial', tone: 'text-blue-700' },
  past_due: { label: 'Menunggu Bayar', tone: 'text-amber-700' },
  suspended: { label: 'Ditangguhkan', tone: 'text-red-700' },
};

const DevMemberAuditTab: React.FC<DevMemberAuditTabProps> = ({
  getAccessToken,
  onAuditChanged,
}) => {
  const [items, setItems] = useState<MemberAuditItem[]>([]);
  const [gracePeriodDays, setGracePeriodDays] = useState(1);
  const [summary, setSummary] = useState<MemberAuditSummary>({
    totalTenants: 0,
    eligibleCount: 0,
    archivedCount: 0,
    storagePurgedCount: 0,
    protectedCount: 0,
    eligibleStorageBytes: 0,
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'eligible' | 'archived' | 'storage_purged' | 'protected'>('all');

  // Modals
  const [archiveTarget, setArchiveTarget] = useState<{ item: MemberAuditItem; nextStatus: 'keep_archived' | 'none' } | null>(null);
  const [archiveNote, setArchiveNote] = useState('');

  const [purgeTarget, setPurgeTarget] = useState<MemberAuditItem | null>(null);
  const [purgeReason, setPurgeReason] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<MemberAuditItem | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleteReason, setDeleteReason] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadAuditData = useCallback(
    async (silent = false) => {
      if (silent) setIsRefreshing(true);
      else setIsLoading(true);
      setErrorMsg('');
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sesi login tidak ditemukan.');

        const res = await fetch('/api/super-admin/member-audit', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat audit data member (HTTP ${res.status}).`);
        }

        setItems(Array.isArray(json.items) ? json.items : []);
        setGracePeriodDays(Number(json.gracePeriodDays || 1));
        if (json.summary) {
          setSummary(json.summary);
        }
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat audit data member.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [getAccessToken]
  );

  useEffect(() => {
    void loadAuditData(false);
  }, [loadAuditData]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (filterMode === 'eligible' && !item.eligible) return false;
      if (filterMode === 'archived' && item.dataRetentionStatus !== 'keep_archived') return false;
      if (filterMode === 'storage_purged' && item.dataRetentionStatus !== 'storage_purged') return false;
      if (filterMode === 'protected' && item.eligible) return false;
      if (!q) return true;
      return (
        item.tenantName.toLowerCase().includes(q) ||
        (item.ownerEmail || '').toLowerCase().includes(q) ||
        (item.ownerName || '').toLowerCase().includes(q) ||
        item.tenantId.toLowerCase().includes(q)
      );
    });
  }, [items, filterMode, searchQuery]);

  const handleConfirmArchive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!archiveTarget) return;
    setErrorMsg('');
    setSuccessMsg('');
    setIsSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(`/api/super-admin/member-audit/${archiveTarget.item.tenantId}/retention`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: archiveTarget.nextStatus,
          note: archiveNote.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal memperbarui arsip (HTTP ${res.status}).`);
      }

      setSuccessMsg(
        archiveTarget.nextStatus === 'keep_archived'
          ? `"${archiveTarget.item.tenantName}" ditandai Biarkan Data Tersimpan (Arsip).`
          : `Penanda arsip untuk "${archiveTarget.item.tenantName}" dikembalikan ke normal.`
      );
      setArchiveTarget(null);
      setArchiveNote('');
      await loadAuditData(true);
      onAuditChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui status retensi.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmPurgeStorage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purgeTarget) return;
    setErrorMsg('');
    setSuccessMsg('');
    setIsSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(`/api/super-admin/member-audit/${purgeTarget.tenantId}/purge-storage`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          reason: purgeReason.trim() || 'Pembersihan aset Storage Tingkat 1 untuk hemat kuota',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal membersihkan aset Storage (HTTP ${res.status}).`);
      }

      const totalFiles = Number(json.removedLogos || 0) + Number(json.removedProofs || 0);
      setSuccessMsg(
        `Tingkat 1 selesai untuk "${purgeTarget.tenantName}": ${totalFiles} file Storage (${formatBytes(
          Number(json.removedBytes || 0)
        )}) dihapus & referensi URL dibersihkan. Record tenant dan data transaksi tetap utuh.`
      );
      setPurgeTarget(null);
      setPurgeReason('');
      await loadAuditData(true);
      onAuditChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membersihkan aset Storage.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmPermanentDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setErrorMsg('');
    setSuccessMsg('');

    if (deleteConfirmName.trim() !== deleteTarget.tenantName.trim()) {
      setErrorMsg('Nama toko yang diketik belum persis sama.');
      return;
    }

    setIsSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(`/api/super-admin/member-audit/${deleteTarget.tenantId}/delete-permanent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmTenantName: deleteConfirmName.trim(),
          reason: deleteReason.trim() || 'Hapus permanen member kedaluwarsa melewati masa tenggang',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menghapus permanen member (HTTP ${res.status}).`);
      }

      const totalFiles = Number(json.removedLogos || 0) + Number(json.removedProofs || 0);
      setSuccessMsg(
        `Tingkat 2 selesai: "${deleteTarget.tenantName}" dihapus permanen (${json.deletedProfiles || 0} akun, ${
          json.deletedOrders || 0
        } order, ${totalFiles} file Storage, ${json.deletedAuthUsers || 0} login Auth yatim) dan tercatat di Audit Log.`
      );
      setDeleteTarget(null);
      setDeleteConfirmName('');
      setDeleteReason('');
      await loadAuditData(true);
      onAuditChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus permanen member.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Summary KPIs Modern */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-xl border border-gray-200 p-3.5 sm:p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <ExclamationTriangleIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-amber-700 truncate">Layak Dibersihkan</p>
            <p className="text-xl font-bold text-gray-900 tabular-nums leading-tight mt-0.5">
              {summary.eligibleCount}
            </p>
            <p className="text-[11px] text-gray-500 tabular-nums truncate">
              Hemat {formatBytes(summary.eligibleStorageBytes)}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-3.5 sm:p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <CircleStackIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-indigo-700 truncate">Arsip Tersimpan</p>
            <p className="text-xl font-bold text-indigo-700 tabular-nums leading-tight mt-0.5">
              {summary.archivedCount}
            </p>
            <p className="text-[11px] text-gray-500 truncate">Dipertahankan</p>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-3.5 sm:p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
            <TrashIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-gray-600 truncate">Storage Bersih</p>
            <p className="text-xl font-bold text-gray-900 tabular-nums leading-tight mt-0.5">
              {summary.storagePurgedCount}
            </p>
            <p className="text-[11px] text-gray-500 truncate">Record DB utuh</p>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-3.5 sm:p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <ShieldCheckIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-emerald-700 truncate">Dilindungi</p>
            <p className="text-xl font-bold text-emerald-700 tabular-nums leading-tight mt-0.5">
              {summary.protectedCount}
            </p>
            <p className="text-[11px] text-gray-500 truncate">Aktif / Grace {gracePeriodDays}h</p>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-4 flex items-start gap-3 text-sm">
          <ExclamationTriangleIcon className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
          <p className="flex-1">{errorMsg}</p>
        </div>
      )}

      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-4 flex items-start gap-3 text-sm">
          <CheckCircleIcon className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
          <p className="flex-1 font-medium">{successMsg}</p>
        </div>
      )}

      {/* Filter & List Container */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="p-4 border-b border-gray-200 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-md">
            <MagnifyingGlassIcon className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama toko, email owner, atau ID..."
              className="w-full pl-9 pr-3 min-h-[42px] text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </div>
          <div className="flex items-center gap-2">
            <select
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as typeof filterMode)}
              aria-label="Filter status audit member"
              className="flex-1 sm:flex-none px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg bg-white"
            >
              <option value="all">Semua Toko ({items.length})</option>
              <option value="eligible">Layak Dibersihkan ({summary.eligibleCount})</option>
              <option value="archived">Arsip Tersimpan ({summary.archivedCount})</option>
              <option value="storage_purged">Storage Sudah Dibersihkan ({summary.storagePurgedCount})</option>
              <option value="protected">Dilindungi / Aktif ({summary.protectedCount})</option>
            </select>
            <button
              type="button"
              onClick={() => void loadAuditData(true)}
              disabled={isLoading || isRefreshing}
              aria-label="Periksa ulang audit data member"
              title="Periksa ulang"
              className="inline-flex items-center justify-center min-h-[42px] min-w-[42px] rounded-lg border border-gray-300 bg-white text-gray-600 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-50 shrink-0 transition-colors"
            >
              <ArrowPathIcon className={`h-4 w-4 ${isRefreshing ? 'animate-spin text-pink-600' : ''}`} />
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="p-10 text-center text-sm text-gray-500">Memeriksa kelayakan data &amp; aset Storage member...</div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center text-sm text-gray-500">
            Tidak ada toko yang cocok dengan filter Audit Data Member saat ini.
          </div>
        ) : (
          <>
            {/* Mobile & Tablet Card View (< lg) */}
            <div className="divide-y divide-gray-200 lg:hidden">
              {filteredItems.map((item) => {
                const st = STATUS_TEXT[item.status] || { label: item.status, tone: 'text-gray-700' };
                const ret = RETENTION_META[item.dataRetentionStatus] || RETENTION_META.none;
                return (
                  <div key={item.tenantId} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 truncate">{item.tenantName}</p>
                        <p className="text-xs text-gray-600 truncate">
                          {item.ownerName || 'Owner'}
                          {item.ownerEmail ? ` · ${item.ownerEmail}` : ''}
                        </p>
                      </div>
                      <span className={`text-xs font-bold shrink-0 ${st.tone}`}>
                        {item.plan.toUpperCase()} · {st.label}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs bg-gray-50 rounded-lg p-3 border border-gray-100 tabular-nums">
                      <div>
                        <p className="text-gray-500">Berakhir / Grace</p>
                        <p className="font-semibold text-gray-900 mt-0.5">{formatDateId(item.expiredAt)}</p>
                        <p className="text-[11px] text-gray-500">
                          {item.eligible
                            ? `Lewat grace +${item.daysPastGrace} hari`
                            : `Grace s/d ${formatDateId(item.graceEndsAt)}`}
                        </p>
                      </div>
                      <div>
                        <p className="text-gray-500">Data &amp; Storage</p>
                        <p className="font-semibold text-gray-900 mt-0.5">
                          {item.storageFileCount} file ({formatBytes(item.storageBytes)})
                        </p>
                        <p className="text-[11px] text-gray-500">
                          {item.userCount} akun · {item.orderCount} order
                        </p>
                      </div>
                    </div>

                    <div className="text-xs space-y-1">
                      <p className={item.eligible ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-medium'}>
                        {item.eligibilityReason}
                      </p>
                      <p className={ret.tone}>
                        Retensi: {ret.label}
                        {item.dataRetentionNote ? ` — "${item.dataRetentionNote}"` : ''}
                      </p>
                    </div>

                    {item.eligible ? (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setArchiveTarget({
                              item,
                              nextStatus: item.dataRetentionStatus === 'keep_archived' ? 'none' : 'keep_archived',
                            });
                            setArchiveNote(item.dataRetentionNote || '');
                          }}
                          className="min-h-[42px] px-3 py-2 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-800 text-xs font-semibold hover:bg-indigo-100"
                        >
                          {item.dataRetentionStatus === 'keep_archived'
                            ? 'Batal Arsip'
                            : 'Biarkan Data Tersimpan'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPurgeTarget(item);
                            setPurgeReason('');
                          }}
                          className="min-h-[42px] px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100"
                        >
                          Tingkat 1: Hapus Storage
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteTarget(item);
                            setDeleteConfirmName('');
                            setDeleteReason('');
                          }}
                          className="min-h-[42px] px-3 py-2 rounded-lg border border-red-300 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
                        >
                          Tingkat 2: Hapus Permanen
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-gray-400 pt-1">
                        Tindakan pembersihan terkunci selama toko masih aktif atau dalam masa tenggang.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View (>= lg) */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-xs">
                <thead className="bg-gray-50 text-gray-600 uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Toko &amp; Owner</th>
                    <th className="px-4 py-3 text-left">Kelayakan &amp; Masa Tenggang</th>
                    <th className="px-4 py-3 text-left">Storage &amp; Data</th>
                    <th className="px-4 py-3 text-left">Status Retensi</th>
                    <th className="px-4 py-3 text-right">Tindakan Audit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {filteredItems.map((item) => {
                    const st = STATUS_TEXT[item.status] || { label: item.status, tone: 'text-gray-700' };
                    const ret = RETENTION_META[item.dataRetentionStatus] || RETENTION_META.none;
                    return (
                      <tr key={item.tenantId} className="hover:bg-gray-50">
                        <td className="px-4 py-3 align-top">
                          <p className="font-semibold text-gray-900 text-sm">{item.tenantName}</p>
                          <p className="text-gray-600 mt-0.5">
                            {item.ownerName || 'Owner'}
                            {item.ownerEmail ? ` · ${item.ownerEmail}` : ''}
                          </p>
                          <p className={`mt-1 font-semibold ${st.tone}`}>
                            {item.plan.toUpperCase()} · {st.label}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-top max-w-xs">
                          <p className={item.eligible ? 'font-bold text-amber-700' : 'font-semibold text-emerald-700'}>
                            {item.eligible
                              ? `Layak · Lewat grace +${item.daysPastGrace} hari`
                              : 'Dilindungi'}
                          </p>
                          <p className="text-gray-600 mt-0.5">{item.eligibilityReason}</p>
                          <p className="text-[11px] text-gray-400 mt-1 tabular-nums">
                            Berakhir: {formatDateId(item.expiredAt)} · Grace s/d: {formatDateId(item.graceEndsAt)}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-top tabular-nums">
                          <p className="font-semibold text-gray-900">
                            {item.storageFileCount} file · {formatBytes(item.storageBytes)}
                          </p>
                          <p className="text-gray-500 mt-0.5">
                            {item.branchCount} cabang · {item.userCount} akun · {item.orderCount} order
                          </p>
                          {(item.hasLogoReference || item.invoiceProofCount > 0) && (
                            <p className="text-[11px] text-amber-700 mt-0.5">
                              {item.hasLogoReference ? 'Ada logo' : ''}
                              {item.hasLogoReference && item.invoiceProofCount > 0 ? ' · ' : ''}
                              {item.invoiceProofCount > 0 ? `${item.invoiceProofCount} bukti bayar` : ''}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top max-w-[200px]">
                          <p className={ret.tone}>{ret.label}</p>
                          {item.dataRetentionNote && (
                            <p className="text-gray-500 mt-0.5 break-words">{item.dataRetentionNote}</p>
                          )}
                          {item.storagePurgedAt && (
                            <p className="text-[11px] text-gray-400 mt-0.5 tabular-nums">
                              Purge: {formatDateId(item.storagePurgedAt)}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top text-right">
                          {item.eligible ? (
                            <div className="inline-flex flex-col items-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setArchiveTarget({
                                    item,
                                    nextStatus: item.dataRetentionStatus === 'keep_archived' ? 'none' : 'keep_archived',
                                  });
                                  setArchiveNote(item.dataRetentionNote || '');
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-800 font-semibold hover:bg-indigo-100 whitespace-nowrap"
                              >
                                {item.dataRetentionStatus === 'keep_archived'
                                  ? 'Batal Arsip'
                                  : 'Biarkan Data Tersimpan'}
                              </button>
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPurgeTarget(item);
                                    setPurgeReason('');
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 font-semibold hover:bg-amber-100 whitespace-nowrap"
                                >
                                  Hapus Storage Saja
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteTarget(item);
                                    setDeleteConfirmName('');
                                    setDeleteReason('');
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-300 bg-red-50 text-red-700 font-semibold hover:bg-red-100 whitespace-nowrap"
                                >
                                  <TrashIcon className="h-3.5 w-3.5" />
                                  Hapus Permanen
                                </button>
                              </div>
                            </div>
                          ) : (
                            <span className="text-gray-400 font-medium">Terkunci (Aktif / Grace)</span>
                          )}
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

      {/* Modal Arsip: Biarkan Data Tersimpan */}
      {archiveTarget && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => !isSubmitting && setArchiveTarget(null)}
        >
          <div
            className="bg-white rounded-xl border border-gray-200 max-w-md w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base sm:text-lg font-bold text-gray-900">
              {archiveTarget.nextStatus === 'keep_archived'
                ? 'Biarkan Data Tersimpan (Arsip)'
                : 'Kembalikan Status Retensi ke Normal'}
            </h3>
            <p className="text-xs text-gray-600 leading-relaxed">
              Toko <strong>{archiveTarget.item.tenantName}</strong>{' '}
              {archiveTarget.nextStatus === 'keep_archived'
                ? 'akan ditandai sebagai arsip sehingga tim mengetahui data toko ini sengaja dipertahankan.'
                : 'akan dilepas penanda arsipnya.'}
            </p>
            <form onSubmit={handleConfirmArchive} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Catatan Arsip (Opsional)</label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={archiveNote}
                  onChange={(e) => setArchiveNote(e.target.value)}
                  placeholder="Contoh: Klien berencana lanjut langganan bulan depan"
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setArchiveTarget(null)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50"
                >
                  {isSubmitting ? 'Menyimpan...' : 'Simpan Status Arsip'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tingkat 1: Hapus Aset Storage Saja */}
      {purgeTarget && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => !isSubmitting && setPurgeTarget(null)}
        >
          <div
            className="bg-white rounded-xl border border-gray-200 max-w-lg w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <ExclamationTriangleIcon className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-gray-900">
                  Tingkat 1 — Hapus Aset Storage Saja
                </h3>
                <p className="text-xs text-gray-600 mt-1">
                  Toko: <strong>{purgeTarget.tenantName}</strong> ({purgeTarget.storageFileCount} file ·{' '}
                  {formatBytes(purgeTarget.storageBytes)})
                </p>
              </div>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 text-xs text-amber-900 space-y-1.5">
              <p className="font-semibold">Apa yang akan dibersihkan:</p>
              <p>• File logo toko di bucket Storage dan bukti pembayaran di bucket tagihan dihapus permanen.</p>
              <p>• URL logo pada pengaturan toko dan path bukti bayar di tagihan dibersihkan agar tidak menjadi tautan rusak.</p>
              <p className="font-semibold pt-1 text-emerald-800">
                Yang tetap aman: Record toko, akun pengguna, pelanggan, order, dan riwayat transaksi tetap utuh.
              </p>
            </div>

            <form onSubmit={handleConfirmPurgeStorage} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Alasan Pembersihan (Audit Log)</label>
                <input
                  type="text"
                  maxLength={300}
                  value={purgeReason}
                  onChange={(e) => setPurgeReason(e.target.value)}
                  placeholder="Contoh: Hemat kuota Storage untuk member nonaktif > masa tenggang"
                  className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setPurgeTarget(null)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700 disabled:opacity-50"
                >
                  {isSubmitting ? 'Membersihkan Storage...' : 'Hapus Aset Storage Saja'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tingkat 2: Hapus Permanen Member */}
      {deleteTarget && (
        <div
          className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
          onClick={() => !isSubmitting && setDeleteTarget(null)}
        >
          <div
            className="bg-white rounded-xl border border-red-200 max-w-lg w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                <TrashIcon className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-red-800">
                  Tingkat 2 — Hapus Permanen Member
                </h3>
                <p className="text-xs text-gray-600 mt-1">
                  Tindakan ini tidak dapat dibatalkan dan akan membersihkan seluruh jejak toko secara atomik.
                </p>
              </div>
            </div>

            <div className="bg-red-50 border border-red-200 rounded-lg p-3.5 text-xs text-red-900 space-y-1.5">
              <p>
                Toko <strong>{deleteTarget.tenantName}</strong> ({deleteTarget.userCount} akun, {deleteTarget.branchCount} cabang,{' '}
                {deleteTarget.orderCount} order, {deleteTarget.storageFileCount} file Storage) akan dihapus permanen.
              </p>
              <p>
                • Profil, cabang, order, piutang, tagihan, file Storage, dan akun login yatim milik toko ini akan dibersihkan aman tanpa hambatan relasi database.
              </p>
              <p>• Akun Tim Developer tidak akan pernah ikut terhapus. Catatan penghapusan tersimpan permanen di Audit Log.</p>
            </div>

            <form onSubmit={handleConfirmPermanentDelete} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Ketik <strong className="text-red-700 select-all">{deleteTarget.tenantName}</strong> untuk konfirmasi:
                </label>
                <input
                  type="text"
                  required
                  value={deleteConfirmName}
                  onChange={(e) => setDeleteConfirmName(e.target.value)}
                  placeholder={deleteTarget.tenantName}
                  className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Alasan Penghapusan (Audit Log)</label>
                <input
                  type="text"
                  maxLength={300}
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="Contoh: Trial kedaluwarsa tidak dilanjutkan"
                  className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setDeleteTarget(null)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || deleteConfirmName.trim() !== deleteTarget.tenantName.trim()}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-50"
                >
                  {isSubmitting ? 'Menghapus Permanen...' : 'Saya Mengerti, Hapus Permanen'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default DevMemberAuditTab;
