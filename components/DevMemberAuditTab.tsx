import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import Pagination from './Pagination';

const MEMBER_AUDIT_PAGE_SIZE = 10;
const MEMBER_AUDIT_SWR_TTL_MS = 30_000;

interface DevMemberAuditTabProps {
  getAccessToken: () => Promise<string | null>;
  isActive?: boolean;
  refreshTrigger?: number;
  onAuditChanged?: () => void;
}

interface MemberAuditSummary {
  totalTenants: number;
  eligibleCount: number;
  suspendedCount: number;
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

const isSuspendedStatus = (status?: string | null): boolean =>
  String(status || '').trim().toLowerCase() === 'suspended';

const isItemAuditable = (item: MemberAuditItem): boolean =>
  Boolean(item.eligible || isSuspendedStatus(item.status));

const hasFutureExpiry = (iso?: string | null): boolean => {
  if (!iso) return false;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) && ms > Date.now();
};

const DevMemberAuditTab: React.FC<DevMemberAuditTabProps> = ({
  getAccessToken,
  isActive = true,
  refreshTrigger = 0,
  onAuditChanged,
}) => {
  const [items, setItems] = useState<MemberAuditItem[]>([]);
  const [gracePeriodDays, setGracePeriodDays] = useState(1);
  const [summary, setSummary] = useState<MemberAuditSummary>({
    totalTenants: 0,
    eligibleCount: 0,
    suspendedCount: 0,
    archivedCount: 0,
    storagePurgedCount: 0,
    protectedCount: 0,
    eligibleStorageBytes: 0,
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isBackgroundRefreshing, setIsBackgroundRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'eligible' | 'suspended' | 'archived' | 'storage_purged' | 'protected'>('all');
  const [page, setPage] = useState<number>(1);
  const [totalFiltered, setTotalFiltered] = useState<number>(0);

  const reqSeqRef = useRef(0);
  const scanSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const lastFetchedAtRef = useRef(0);
  const prevActiveRef = useRef(isActive);
  const prevRefreshTriggerRef = useRef(refreshTrigger);
  const storageCacheRef = useRef<Record<string, { storageFileCount: number; storageBytes: number }>>({});

  // Modals
  const [auditPanelTarget, setAuditPanelTarget] = useState<MemberAuditItem | null>(null);
  const [isScanningStorage, setIsScanningStorage] = useState(false);
  const [storageScanError, setStorageScanError] = useState('');

  const [archiveTarget, setArchiveTarget] = useState<{ item: MemberAuditItem; nextStatus: 'keep_archived' | 'none' } | null>(null);
  const [archiveNote, setArchiveNote] = useState('');

  const [purgeTarget, setPurgeTarget] = useState<MemberAuditItem | null>(null);
  const [purgeReason, setPurgeReason] = useState('');
  const [purgeAcknowledged, setPurgeAcknowledged] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<MemberAuditItem | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteAcknowledged, setDeleteAcknowledged] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearchQuery((prev) => {
        if (prev !== searchQuery) {
          setPage(1);
        }
        return searchQuery;
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadAuditData = useCallback(
    async (silent = false, background = false) => {
      const seq = ++reqSeqRef.current;
      if (background && hasLoadedOnceRef.current) {
        setIsBackgroundRefreshing(true);
      } else if (silent || hasLoadedOnceRef.current) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      if (!background) setErrorMsg('');
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sesi login tidak ditemukan.');

        const params = new URLSearchParams({
          page: String(page),
          limit: String(MEMBER_AUDIT_PAGE_SIZE),
          filter: filterMode,
        });
        if (debouncedSearchQuery.trim()) {
          params.set('search', debouncedSearchQuery.trim());
        }

        const res = await fetch(`/api/super-admin/member-audit?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat audit data member (HTTP ${res.status}).`);
        }
        if (seq !== reqSeqRef.current) return;

        const rawItems: MemberAuditItem[] = Array.isArray(json.items) ? json.items : [];
        const normalized = rawItems.map((raw) => {
          const cachedStorage = storageCacheRef.current[raw.tenantId];
          const item: MemberAuditItem = cachedStorage
            ? {
                ...raw,
                storageFileCount: cachedStorage.storageFileCount,
                storageBytes: cachedStorage.storageBytes,
                storageScanned: true,
              }
            : {
                ...raw,
                storageScanned: Boolean(raw.storageScanned),
              };
          const suspended = isSuspendedStatus(item.status);
          if (!suspended || item.eligible) return item;
          const remaining = hasFutureExpiry(item.expiredAt || item.currentPeriodEnd || item.trialEndsAt);
          return {
            ...item,
            eligible: true,
            eligibilityCode: 'suspended',
            eligibilityReason: remaining
              ? 'Member berstatus Suspend (masih memiliki sisa masa berlaku) — dapat diaudit atau dibersihkan secara manual oleh Developer.'
              : 'Member berstatus Suspend — memenuhi syarat audit dan pembersihan manual oleh Developer.',
          };
        });

        setItems(normalized);
        setGracePeriodDays(Number(json.gracePeriodDays || 1));

        if (json.summary && typeof json.summary === 'object') {
          setSummary({
            totalTenants: Number(json.summary.totalTenants || 0),
            eligibleCount: Number(json.summary.eligibleCount || 0),
            suspendedCount: Number(json.summary.suspendedCount || 0),
            archivedCount: Number(json.summary.archivedCount || 0),
            storagePurgedCount: Number(json.summary.storagePurgedCount || 0),
            protectedCount: Number(json.summary.protectedCount || 0),
            eligibleStorageBytes: Number(json.summary.eligibleStorageBytes || 0),
          });
        }

        if (json.pagination && typeof json.pagination.total === 'number') {
          setTotalFiltered(json.pagination.total);
          const maxPage = Math.max(1, Number(json.pagination.totalPages || 1));
          if (page > maxPage) {
            setPage(maxPage);
          }
        } else {
          setTotalFiltered(normalized.length);
        }
        hasLoadedOnceRef.current = true;
        lastFetchedAtRef.current = Date.now();
      } catch (err: unknown) {
        if (seq === reqSeqRef.current) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat audit data member.');
        }
      } finally {
        if (seq === reqSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
          setIsBackgroundRefreshing(false);
        }
      }
    },
    [getAccessToken, page, filterMode, debouncedSearchQuery]
  );

  useEffect(() => {
    void loadAuditData(false);
  }, [loadAuditData]);

  // SWR: refresh diam-diam saat tab dibuka kembali jika data > 30 detik
  useEffect(() => {
    const wasActive = prevActiveRef.current;
    prevActiveRef.current = isActive;
    if (!wasActive && isActive && hasLoadedOnceRef.current) {
      if (Date.now() - lastFetchedAtRef.current >= MEMBER_AUDIT_SWR_TTL_MS) {
        void loadAuditData(true, true);
      }
    }
  }, [isActive, loadAuditData]);

  // Ikut segarkan saat tombol Segarkan header ditekan
  useEffect(() => {
    if (refreshTrigger === prevRefreshTriggerRef.current) return;
    prevRefreshTriggerRef.current = refreshTrigger;
    if (isActive) {
      void loadAuditData(true, false);
    } else {
      lastFetchedAtRef.current = 0;
    }
  }, [refreshTrigger, isActive, loadAuditData]);

  const handleOpenAuditPanel = useCallback(
    async (item: MemberAuditItem) => {
      setStorageScanError('');
      const cached = storageCacheRef.current[item.tenantId];
      if (item.storageScanned || cached) {
        const merged: MemberAuditItem = cached
          ? {
              ...item,
              storageFileCount: cached.storageFileCount,
              storageBytes: cached.storageBytes,
              storageScanned: true,
            }
          : item;
        setAuditPanelTarget(merged);
        setIsScanningStorage(false);
        return;
      }

      setAuditPanelTarget(item);
      const seq = ++scanSeqRef.current;
      setIsScanningStorage(true);
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sesi login tidak ditemukan.');

        const res = await fetch(`/api/super-admin/member-audit/${item.tenantId}/storage`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memindai Storage (HTTP ${res.status}).`);
        }
        if (seq !== scanSeqRef.current) return;

        const fileCount = Number(json.storageFileCount || 0);
        const bytes = Number(json.storageBytes || 0);
        storageCacheRef.current[item.tenantId] = {
          storageFileCount: fileCount,
          storageBytes: bytes,
        };

        setItems((prev) =>
          prev.map((row) =>
            row.tenantId === item.tenantId
              ? { ...row, storageFileCount: fileCount, storageBytes: bytes, storageScanned: true }
              : row
          )
        );
        setAuditPanelTarget((prev) =>
          prev && prev.tenantId === item.tenantId
            ? { ...prev, storageFileCount: fileCount, storageBytes: bytes, storageScanned: true }
            : prev
        );
      } catch (err: unknown) {
        if (seq === scanSeqRef.current) {
          setStorageScanError(err instanceof Error ? err.message : 'Gagal memindai ukuran Storage.');
        }
      } finally {
        if (seq === scanSeqRef.current) {
          setIsScanningStorage(false);
        }
      }
    },
    [getAccessToken]
  );

  const openPurgeModal = (item: MemberAuditItem) => {
    setAuditPanelTarget(null);
    setPurgeTarget(item);
    setPurgeReason('');
    setPurgeAcknowledged(false);
  };

  const openDeleteModal = (item: MemberAuditItem) => {
    setAuditPanelTarget(null);
    setDeleteTarget(item);
    setDeleteConfirmName('');
    setDeleteReason('');
    setDeleteAcknowledged(false);
  };

  const openArchiveModal = (item: MemberAuditItem) => {
    setAuditPanelTarget(null);
    setArchiveTarget({
      item,
      nextStatus: item.dataRetentionStatus === 'keep_archived' ? 'none' : 'keep_archived',
    });
    setArchiveNote(item.dataRetentionNote || '');
  };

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

      storageCacheRef.current[purgeTarget.tenantId] = {
        storageFileCount: 0,
        storageBytes: 0,
      };
      const totalFiles = Number(json.removedLogos || 0) + Number(json.removedProofs || 0);
      setSuccessMsg(
        `Tingkat 1 selesai untuk "${purgeTarget.tenantName}": ${totalFiles} file Storage (${formatBytes(
          Number(json.removedBytes || 0)
        )}) dihapus & referensi URL dibersihkan. Record tenant dan data transaksi tetap utuh.`
      );
      setPurgeTarget(null);
      setPurgeReason('');
      setPurgeAcknowledged(false);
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
    if (!deleteAcknowledged) {
      setErrorMsg('Centang konfirmasi pemahaman risiko terlebih dahulu.');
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
          reason:
            deleteReason.trim() ||
            (isSuspendedStatus(deleteTarget.status)
              ? 'Hapus permanen member berstatus Suspend melalui Audit Data Member'
              : 'Hapus permanen member kedaluwarsa melewati masa tenggang'),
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
        } order, ${totalFiles} file Storage, ${json.deletedAuthUsers || 0} akun login terkait) dan tercatat di Audit Log.`
      );
      setDeleteTarget(null);
      setDeleteConfirmName('');
      setDeleteReason('');
      setDeleteAcknowledged(false);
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
              {summary.suspendedCount > 0
                ? `${summary.suspendedCount} berstatus Suspend`
                : 'Pindai Storage per toko'}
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
            <p className="text-[11px] text-gray-500 truncate">Data transaksi utuh</p>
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
              onChange={(e) => {
                setFilterMode(e.target.value as typeof filterMode);
                setPage(1);
              }}
              aria-label="Filter status audit member"
              className="flex-1 sm:flex-none px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg bg-white"
            >
              <option value="all">Semua Toko ({summary.totalTenants})</option>
              <option value="eligible">Layak Dibersihkan ({summary.eligibleCount})</option>
              <option value="suspended">Status Suspend ({summary.suspendedCount})</option>
              <option value="archived">Arsip Tersimpan ({summary.archivedCount})</option>
              <option value="storage_purged">Storage Sudah Dibersihkan ({summary.storagePurgedCount})</option>
              <option value="protected">Dilindungi / Aktif ({summary.protectedCount})</option>
            </select>
            <button
              type="button"
              onClick={() => void loadAuditData(true, false)}
              disabled={isLoading || isRefreshing}
              aria-label="Periksa ulang audit data member"
              title="Periksa ulang"
              className="inline-flex items-center justify-center min-h-[42px] min-w-[42px] rounded-lg border border-gray-300 bg-white text-gray-600 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-50 shrink-0 transition-colors"
            >
              <ArrowPathIcon
                className={`h-4 w-4 ${isRefreshing || isBackgroundRefreshing ? 'animate-spin text-pink-600' : ''}`}
              />
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="p-10 text-center text-sm text-gray-500">Memuat daftar Audit Data Member...</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-gray-500">
            Tidak ada toko yang cocok dengan filter Audit Data Member saat ini.
          </div>
        ) : (
          <div className={isRefreshing && !isBackgroundRefreshing ? 'opacity-60 transition-opacity' : ''}>
            {/* Mobile & Tablet Card View (< lg) */}
            <div className="divide-y divide-gray-200 lg:hidden">
              {items.map((item) => {
                const suspended = isSuspendedStatus(item.status);
                const auditable = isItemAuditable(item);
                const st = STATUS_TEXT[String(item.status || '').toLowerCase()] || { label: item.status, tone: 'text-gray-700' };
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
                      <span
                        className={`text-xs font-bold shrink-0 ${
                          suspended
                            ? 'px-2 py-0.5 rounded bg-red-50 border border-red-200 text-red-700'
                            : st.tone
                        }`}
                      >
                        {item.plan.toUpperCase()} · {st.label}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs bg-gray-50 rounded-lg p-3 border border-gray-100 tabular-nums">
                      <div>
                        <p className="text-gray-500">Berakhir / Grace</p>
                        <p className="font-semibold text-gray-900 mt-0.5">{formatDateId(item.expiredAt)}</p>
                        <p className="text-[11px] text-gray-500">
                          {suspended
                            ? 'Ditangguhkan · Siap Diaudit'
                            : auditable
                            ? `Lewat grace +${item.daysPastGrace} hari`
                            : `Grace s/d ${formatDateId(item.graceEndsAt)}`}
                        </p>
                      </div>
                      <div>
                        <p className="text-gray-500">Data &amp; Storage</p>
                        <p className="font-semibold text-gray-900 mt-0.5">
                          {item.storageScanned
                            ? `${item.storageFileCount} file (${formatBytes(item.storageBytes)})`
                            : item.hasLogoReference || item.invoiceProofCount > 0
                            ? 'Ada aset · cek saat Audit'
                            : item.dataRetentionStatus === 'storage_purged'
                            ? '0 file (sudah dibersihkan)'
                            : 'Cek ukuran saat Audit'}
                        </p>
                        <p className="text-[11px] text-gray-500">
                          {item.userCount} akun · {item.orderCount} order
                        </p>
                      </div>
                    </div>

                    <div className="text-xs space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {suspended ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-amber-800 text-[11px] font-bold">
                            Ditangguhkan · Siap Diaudit
                          </span>
                        ) : auditable ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                            Layak · Lewat grace +{item.daysPastGrace} hari
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">Dilindungi</span>
                        )}
                      </div>
                      <p className="text-gray-600">{item.eligibilityReason}</p>
                      <p className={ret.tone}>
                        Retensi: {ret.label}
                        {item.dataRetentionNote ? ` — "${item.dataRetentionNote}"` : ''}
                      </p>
                    </div>

                    {auditable ? (
                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleOpenAuditPanel(item)}
                          className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors inline-flex items-center justify-center gap-2"
                        >
                          <ShieldCheckIcon className="h-4 w-4" />
                          Audit Data (Tingkat 1 &amp; 2)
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
                  {items.map((item) => {
                    const suspended = isSuspendedStatus(item.status);
                    const auditable = isItemAuditable(item);
                    const st = STATUS_TEXT[String(item.status || '').toLowerCase()] || { label: item.status, tone: 'text-gray-700' };
                    const ret = RETENTION_META[item.dataRetentionStatus] || RETENTION_META.none;
                    return (
                      <tr key={item.tenantId} className="hover:bg-gray-50">
                        <td className="px-4 py-3 align-top">
                          <p className="font-semibold text-gray-900 text-sm">{item.tenantName}</p>
                          <p className="text-gray-600 mt-0.5">
                            {item.ownerName || 'Owner'}
                            {item.ownerEmail ? ` · ${item.ownerEmail}` : ''}
                          </p>
                          <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                            <span className={`font-semibold ${st.tone}`}>{item.plan.toUpperCase()}</span>
                            <span className="text-gray-300">·</span>
                            {suspended ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-red-50 border border-red-200 text-[11px] font-bold text-red-700">
                                {st.label}
                              </span>
                            ) : (
                              <span className={`font-semibold ${st.tone}`}>{st.label}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top max-w-xs">
                          {suspended ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-[11px] font-bold text-amber-800">
                              Ditangguhkan · Siap Diaudit
                            </span>
                          ) : auditable ? (
                            <p className="font-bold text-amber-700">
                              Layak · Lewat grace +{item.daysPastGrace} hari
                            </p>
                          ) : (
                            <p className="font-semibold text-emerald-700">Dilindungi</p>
                          )}
                          <p className="text-gray-600 mt-1">{item.eligibilityReason}</p>
                          <p className="text-[11px] text-gray-400 mt-1 tabular-nums">
                            Berakhir: {formatDateId(item.expiredAt)} · Grace s/d: {formatDateId(item.graceEndsAt)}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-top tabular-nums">
                          <p className="font-semibold text-gray-900">
                            {item.storageScanned
                              ? `${item.storageFileCount} file · ${formatBytes(item.storageBytes)}`
                              : item.hasLogoReference || item.invoiceProofCount > 0
                              ? 'Ada aset · pindai saat Audit'
                              : item.dataRetentionStatus === 'storage_purged'
                              ? '0 file (sudah dibersihkan)'
                              : 'Belum dipindai'}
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
                          {auditable ? (
                            <div className="inline-flex flex-col items-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleOpenAuditPanel(item)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap"
                              >
                                <ShieldCheckIcon className="h-4 w-4" />
                                Audit Data
                              </button>
                              <span className="text-[11px] text-gray-500">
                                Arsip · Tingkat 1 · Tingkat 2
                              </span>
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

            <div className="px-4 py-3 border-t border-gray-200 bg-gray-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <p className="text-xs text-gray-600 tabular-nums">
                Menampilkan{' '}
                <span className="font-semibold text-gray-900">
                  {(page - 1) * MEMBER_AUDIT_PAGE_SIZE + 1}–
                  {Math.min((page - 1) * MEMBER_AUDIT_PAGE_SIZE + items.length, totalFiltered)}
                </span>{' '}
                dari <span className="font-semibold text-gray-900">{totalFiltered}</span> toko (default 10 per halaman)
              </p>
              <div className="[&>nav]:mt-0">
                <Pagination
                  totalItems={totalFiltered}
                  itemsPerPage={MEMBER_AUDIT_PAGE_SIZE}
                  currentPage={page}
                  onPageChange={setPage}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Panel Pilihan Audit Data Member (Membuka Arsip, Tingkat 1, atau Tingkat 2) */}
      {auditPanelTarget && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setAuditPanelTarget(null)}
        >
          <div
            className="bg-white rounded-xl border border-gray-200 max-w-lg w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-gray-900">
                  Audit Data Member
                </h3>
                <p className="text-xs text-gray-600 mt-0.5">
                  <strong>{auditPanelTarget.tenantName}</strong>
                  {auditPanelTarget.ownerEmail ? ` · ${auditPanelTarget.ownerEmail}` : ''}
                </p>
              </div>
              {isSuspendedStatus(auditPanelTarget.status) ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-[11px] font-bold text-amber-800 shrink-0">
                  Ditangguhkan · Siap Diaudit
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800 shrink-0">
                  Lewat Grace +{auditPanelTarget.daysPastGrace}h
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 tabular-nums">
              <div>
                <p className="text-gray-500">Cabang</p>
                <p className="font-bold text-gray-900 mt-0.5">{auditPanelTarget.branchCount}</p>
              </div>
              <div>
                <p className="text-gray-500">Akun</p>
                <p className="font-bold text-gray-900 mt-0.5">{auditPanelTarget.userCount}</p>
              </div>
              <div>
                <p className="text-gray-500">Order</p>
                <p className="font-bold text-gray-900 mt-0.5">{auditPanelTarget.orderCount}</p>
              </div>
              <div>
                <p className="text-gray-500">Storage</p>
                <p className="font-bold text-gray-900 mt-0.5">
                  {isScanningStorage
                    ? 'Memindai...'
                    : storageScanError
                    ? 'Gagal pindai'
                    : `${auditPanelTarget.storageFileCount} file (${formatBytes(auditPanelTarget.storageBytes)})`}
                </p>
              </div>
            </div>

            {storageScanError && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-2.5 text-xs text-red-700">
                {storageScanError}
              </div>
            )}

            {isSuspendedStatus(auditPanelTarget.status) && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900 space-y-1">
                <p className="font-semibold">Status Ditangguhkan (Audit Manual)</p>
                <p>
                  Menangguhkan member tidak pernah menghapus data secara otomatis. Pilih tingkat tindakan secara manual di bawah ini sesuai kebutuhan.
                  {hasFutureExpiry(auditPanelTarget.expiredAt)
                    ? ` Masa berlaku toko tercatat hingga ${formatDateId(auditPanelTarget.expiredAt)}.`
                    : ''}
                </p>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => openArchiveModal(auditPanelTarget)}
                className="w-full text-left p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/60 hover:bg-indigo-50 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-indigo-900">
                    {auditPanelTarget.dataRetentionStatus === 'keep_archived'
                      ? 'Batal Penanda Arsip'
                      : 'Arsipkan — Biarkan Data Tersimpan'}
                  </p>
                  <span className="text-[11px] font-semibold text-indigo-700">Aman</span>
                </div>
                <p className="text-xs text-indigo-800/80 mt-0.5">
                  Tandai toko sebagai arsip yang sengaja dipertahankan tanpa menghapus file atau transaksi apa pun.
                </p>
              </button>

              <button
                type="button"
                onClick={() => openPurgeModal(auditPanelTarget)}
                className="w-full text-left p-3.5 rounded-xl border border-amber-300 bg-amber-50/70 hover:bg-amber-50 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-amber-900">
                    Tingkat 1 — Hapus Aset Storage Saja
                  </p>
                  <span className="text-[11px] font-semibold text-amber-800">Hemat Storage</span>
                </div>
                <p className="text-xs text-amber-900/80 mt-0.5">
                  {isScanningStorage
                    ? 'Menghitung total file & ukuran logo serta bukti bayar di Storage...'
                    : `Menghapus permanen ${auditPanelTarget.storageFileCount} file (${formatBytes(
                        auditPanelTarget.storageBytes
                      )}) logo & bukti bayar. Data toko, akun, dan transaksi tetap utuh.`}
                </p>
              </button>

              <button
                type="button"
                onClick={() => openDeleteModal(auditPanelTarget)}
                className="w-full text-left p-3.5 rounded-xl border border-red-300 bg-red-50/70 hover:bg-red-50 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-red-800 inline-flex items-center gap-1.5">
                    <TrashIcon className="h-4 w-4" />
                    Tingkat 2 — Hapus Permanen Member
                  </p>
                  <span className="text-[11px] font-bold text-red-700">Permanen</span>
                </div>
                <p className="text-xs text-red-800/80 mt-0.5">
                  {isScanningStorage
                    ? `Menghapus menyeluruh seluruh data toko, ${auditPanelTarget.userCount} akun, ${auditPanelTarget.orderCount} order, dan seluruh aset Storage terkait. Tidak dapat dipulihkan.`
                    : `Menghapus menyeluruh seluruh data toko, ${auditPanelTarget.userCount} akun, ${auditPanelTarget.orderCount} order, dan ${auditPanelTarget.storageFileCount} file Storage. Tidak dapat dipulihkan.`}
                </p>
              </button>
            </div>

            <div className="flex justify-end pt-2 border-t border-gray-200">
              <button
                type="button"
                onClick={() => setAuditPanelTarget(null)}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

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
                  Konfirmasi Tingkat 1 — Hapus Aset Storage Saja
                </h3>
                <p className="text-xs text-gray-600 mt-0.5">
                  Toko: <strong>{purgeTarget.tenantName}</strong>
                  {purgeTarget.ownerEmail ? ` · ${purgeTarget.ownerEmail}` : ''}
                </p>
              </div>
            </div>

            {/* Ringkasan File & Data Terdampak */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 tabular-nums">
              <div>
                <p className="text-gray-500">File Storage</p>
                <p className="font-bold text-amber-800 mt-0.5">{purgeTarget.storageFileCount} file</p>
              </div>
              <div>
                <p className="text-gray-500">Total Ukuran</p>
                <p className="font-bold text-amber-800 mt-0.5">{formatBytes(purgeTarget.storageBytes)}</p>
              </div>
              <div>
                <p className="text-gray-500">Logo Toko</p>
                <p className="font-bold text-gray-900 mt-0.5">{purgeTarget.hasLogoReference ? 'Ada' : 'Tidak ada'}</p>
              </div>
              <div>
                <p className="text-gray-500">Bukti Bayar</p>
                <p className="font-bold text-gray-900 mt-0.5">{purgeTarget.invoiceProofCount} file</p>
              </div>
            </div>

            {isSuspendedStatus(purgeTarget.status) && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-800 space-y-1">
                <p className="font-bold">Konfirmasi Member Berstatus Ditangguhkan (Suspend)</p>
                <p>
                  Pembersihan ini dijalankan secara manual oleh Developer (tombol Suspend tidak pernah menghapus data secara otomatis).
                  {hasFutureExpiry(purgeTarget.expiredAt)
                    ? ` Perhatikan bahwa masa berlaku toko masih tercatat hingga ${formatDateId(purgeTarget.expiredAt)}.`
                    : ''}
                </p>
              </div>
            )}

            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 text-xs text-amber-900 space-y-1.5">
              <p className="font-semibold">Dampak &amp; Peringatan Risiko:</p>
              <p>• File logo toko dan bukti pembayaran di penyimpanan file dihapus permanen dan tidak dapat dikembalikan.</p>
              <p>• Tautan logo pada pengaturan toko dan bukti bayar pada tagihan dibersihkan agar tidak menjadi tautan rusak.</p>
              <p className="font-semibold pt-1 text-emerald-800">
                Tetap aman ({purgeTarget.branchCount} cabang · {purgeTarget.userCount} akun · {purgeTarget.orderCount} order): Data toko, akun pengguna, pelanggan, order, dan riwayat transaksi tetap utuh.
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
                  placeholder="Contoh: Hemat kuota Storage untuk member ditangguhkan / nonaktif"
                  className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-gray-50 border border-gray-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={purgeAcknowledged}
                  onChange={(e) => setPurgeAcknowledged(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                />
                <span className="text-xs text-gray-700 leading-relaxed">
                  Saya memahami bahwa file logo dan bukti pembayaran milik <strong>{purgeTarget.tenantName}</strong> akan dihapus permanen, sementara data transaksi tetap dipertahankan.
                </span>
              </label>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    const current = purgeTarget;
                    setPurgeTarget(null);
                    setAuditPanelTarget(current);
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Kembali
                </button>
                <div className="flex flex-col-reverse sm:flex-row gap-2">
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
                    disabled={isSubmitting || !purgeAcknowledged}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700 disabled:opacity-50"
                  >
                    {isSubmitting ? 'Membersihkan Storage...' : 'Konfirmasi Hapus Storage'}
                  </button>
                </div>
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
                  Konfirmasi Tingkat 2 — Hapus Permanen Member
                </h3>
                <p className="text-xs text-gray-600 mt-0.5">
                  Tindakan ini tidak dapat dibatalkan dan akan membersihkan seluruh jejak toko secara permanen.
                </p>
              </div>
            </div>

            {/* Ringkasan Data & File Terdampak */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-red-50/60 border border-red-200 rounded-lg p-3 tabular-nums">
              <div>
                <p className="text-red-700/80">Cabang</p>
                <p className="font-bold text-red-900 mt-0.5">{deleteTarget.branchCount} cabang</p>
              </div>
              <div>
                <p className="text-red-700/80">Akun Pengguna</p>
                <p className="font-bold text-red-900 mt-0.5">{deleteTarget.userCount} akun</p>
              </div>
              <div>
                <p className="text-red-700/80">Order</p>
                <p className="font-bold text-red-900 mt-0.5">{deleteTarget.orderCount} order</p>
              </div>
              <div>
                <p className="text-red-700/80">File Storage</p>
                <p className="font-bold text-red-900 mt-0.5">
                  {deleteTarget.storageFileCount} ({formatBytes(deleteTarget.storageBytes)})
                </p>
              </div>
            </div>

            {isSuspendedStatus(deleteTarget.status) && (
              <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 text-xs text-amber-900 space-y-1">
                <p className="font-bold">Perhatian Khusus — Member Berstatus Ditangguhkan (Suspend)</p>
                <p>
                  Penghapusan permanen ini dijalankan secara manual dari panel Audit Data Member. Pastikan tidak ada sengketa atau rencana pengaktifan kembali sebelum melanjutkan.
                  {hasFutureExpiry(deleteTarget.expiredAt)
                    ? ` Toko ini masih memiliki sisa masa berlaku hingga ${formatDateId(deleteTarget.expiredAt)}.`
                    : ''}
                </p>
              </div>
            )}

            <div className="bg-red-50 border border-red-200 rounded-lg p-3.5 text-xs text-red-900 space-y-1.5">
              <p className="font-semibold">Peringatan Risiko Permanen:</p>
              <p>
                • Seluruh data milik <strong>{deleteTarget.tenantName}</strong> (profil, cabang, pelanggan, order, piutang, tagihan, file Storage, dan akun login terkait) akan dihapus permanen.
              </p>
              <p>• Data yang sudah dihapus tidak dapat dipulihkan kembali.</p>
              <p>• Akun Tim Developer tidak akan pernah ikut terhapus. Catatan penghapusan tersimpan permanen di Audit Log.</p>
            </div>

            <form onSubmit={handleConfirmPermanentDelete} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Pengaman 1 — Ketik <strong className="text-red-700 select-all">{deleteTarget.tenantName}</strong> untuk konfirmasi:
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
                  placeholder="Contoh: Akun ditangguhkan / tidak dilanjutkan"
                  className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50/50 border border-red-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteAcknowledged}
                  onChange={(e) => setDeleteAcknowledged(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-red-300 text-red-600 focus:ring-red-500"
                />
                <span className="text-xs text-red-900 leading-relaxed">
                  <strong>Pengaman 2:</strong> Saya memahami sepenuhnya bahwa seluruh data dan file milik <strong>{deleteTarget.tenantName}</strong> akan dihapus permanen dan tidak bisa dikembalikan.
                </span>
              </label>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    const current = deleteTarget;
                    setDeleteTarget(null);
                    setAuditPanelTarget(current);
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Kembali
                </button>
                <div className="flex flex-col-reverse sm:flex-row gap-2">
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
                    disabled={
                      isSubmitting ||
                      !deleteAcknowledged ||
                      deleteConfirmName.trim() !== deleteTarget.tenantName.trim()
                    }
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-50"
                  >
                    {isSubmitting ? 'Menghapus Permanen...' : 'Saya Mengerti, Hapus Permanen'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default DevMemberAuditTab;
