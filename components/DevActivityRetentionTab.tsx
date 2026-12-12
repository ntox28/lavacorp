import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  type ActivityLogBranchRetentionItem,
  type ActivityLogPruneResponse,
  type ActivityLogRetentionOverviewResponse,
  type ActivityLogRetentionPolicy,
} from '../types';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  CircleStackIcon,
  ExclamationTriangleIcon,
  MagnifyingGlassIcon,
  PencilIcon,
  ShieldCheckIcon,
  TrashIcon,
  XMarkIcon,
} from './Icons';
import DevConfirmDialog, {
  type DevConfirmDetailItem,
  type DevConfirmTone,
} from './DevConfirmDialog';
import Pagination from './Pagination';

const BRANCH_PAGE_SIZE = 10;
const RETENTION_PRESETS = [3, 7, 14, 30, 90];
const MAX_CLIENT_PRUNE_ROUNDS = 20;

interface DevActivityRetentionTabProps {
  getAccessToken: () => Promise<string | null>;
  isActive?: boolean;
  refreshTrigger?: number;
  onChanged?: () => void;
}

const DEFAULT_POLICY: ActivityLogRetentionPolicy = {
  autoDeleteEnabled: true,
  defaultRetentionDays: 7,
  branchOverrides: {},
  updatedAt: null,
  updatedBy: null,
  lastPruneAt: null,
  lastPruneBy: null,
  lastPruneDeletedCount: 0,
  lastAutoPruneAt: null,
  lastAutoPruneDeletedCount: 0,
};

const formatDateTimeId = (iso?: string | null): string => {
  if (!iso) return '-';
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

const DevActivityRetentionTab: React.FC<DevActivityRetentionTabProps> = ({
  getAccessToken,
  isActive = true,
  refreshTrigger = 0,
  onChanged,
}) => {
  const [policy, setPolicy] = useState<ActivityLogRetentionPolicy>(DEFAULT_POLICY);
  const [summary, setSummary] = useState({
    totalBranches: 0,
    customBranchCount: 0,
    globalTotalLogs: 0,
    globalExpiredEstimate: 0,
  });
  const [branches, setBranches] = useState<ActivityLogBranchRetentionItem[]>([]);
  const [tableMissing, setTableMissing] = useState(false);

  const [page, setPage] = useState(1);
  const [totalBranchesFiltered, setTotalBranchesFiltered] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [onlyCustom, setOnlyCustom] = useState(false);

  const [defaultDaysInput, setDefaultDaysInput] = useState('7');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSavingDefault, setIsSavingDefault] = useState(false);
  const [isTogglingAutoDelete, setIsTogglingAutoDelete] = useState(false);
  const [isPruning, setIsPruning] = useState(false);
  const [pruneProgressMsg, setPruneProgressMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Modal edit retensi per cabang
  const [editingBranch, setEditingBranch] = useState<ActivityLogBranchRetentionItem | null>(null);
  const [branchDaysInput, setBranchDaysInput] = useState('7');

  // Dialog konfirmasi eksplisit Developer
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    details: DevConfirmDetailItem[];
    tone: DevConfirmTone;
    confirmLabel: string;
    requireDoubleConfirm?: boolean;
    doubleConfirmLabel?: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [isConfirmBusy, setIsConfirmBusy] = useState(false);

  const reqSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const prevActiveRef = useRef(isActive);
  const prevRefreshTriggerRef = useRef(refreshTrigger);
  const abortPruneRef = useRef(false);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedSearch) return;
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedSearch]);

  const loadRetentionOverview = useCallback(
    async (silent = false) => {
      const seq = ++reqSeqRef.current;
      if (!hasLoadedOnceRef.current && !silent) {
        setIsLoading(true);
      } else {
        setIsRefreshing(true);
      }
      if (!silent) setErrorMsg('');

      try {
        const token = await getAccessToken();
        if (!token) {
          throw new Error('Sesi login tidak ditemukan.');
        }

        const params = new URLSearchParams({
          page: String(page),
          limit: String(BRANCH_PAGE_SIZE),
        });
        if (debouncedSearch) params.set('search', debouncedSearch);
        if (onlyCustom) params.set('onlyCustom', 'true');

        const res = await fetch(`/api/super-admin/activity-logs/retention?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = (await res.json().catch(() => ({}))) as Partial<ActivityLogRetentionOverviewResponse> & {
          error?: string;
        };

        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat pengaturan retensi log (HTTP ${res.status}).`);
        }
        if (seq !== reqSeqRef.current) return;

        hasLoadedOnceRef.current = true;
        const rawPolicy = json.policy || DEFAULT_POLICY;
        const nextPolicy: ActivityLogRetentionPolicy = {
          ...DEFAULT_POLICY,
          ...rawPolicy,
          autoDeleteEnabled: rawPolicy.autoDeleteEnabled !== false,
        };
        setPolicy(nextPolicy);
        setDefaultDaysInput(String(nextPolicy.defaultRetentionDays || 7));
        setTableMissing(Boolean(json.tableMissing));
        if (json.summary) {
          setSummary(json.summary);
        }
        if (Array.isArray(json.branches)) {
          setBranches(json.branches);
        }
        if (json.pagination && typeof json.pagination.total === 'number') {
          setTotalBranchesFiltered(json.pagination.total);
        }
      } catch (err: unknown) {
        if (seq === reqSeqRef.current) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat pengaturan retensi log.');
        }
      } finally {
        if (seq === reqSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [getAccessToken, page, debouncedSearch, onlyCustom]
  );

  useEffect(() => {
    if (isActive) {
      void loadRetentionOverview(false);
    }
  }, [isActive, loadRetentionOverview]);

  useEffect(() => {
    const justActivated = !prevActiveRef.current && isActive;
    const refreshBumped = prevRefreshTriggerRef.current !== refreshTrigger;
    prevActiveRef.current = isActive;
    prevRefreshTriggerRef.current = refreshTrigger;

    if ((justActivated || refreshBumped) && isActive && hasLoadedOnceRef.current) {
      void loadRetentionOverview(true);
    }
  }, [isActive, refreshTrigger, loadRetentionOverview]);

  const executeConfirmDialog = async () => {
    if (!confirmDialog || isConfirmBusy) return;
    setIsConfirmBusy(true);
    try {
      await confirmDialog.onConfirm();
      setConfirmDialog(null);
    } finally {
      setIsConfirmBusy(false);
    }
  };

  const executeSaveDefaultRetention = async (nextDays: number) => {
    setErrorMsg('');
    setSuccessMsg('');
    setIsSavingDefault(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/activity-logs/retention', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmed: true,
          defaultRetentionDays: nextDays,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menyimpan aturan retensi default (HTTP ${res.status}).`);
      }

      setSuccessMsg(
        `Aturan retensi default berhasil diubah menjadi ${nextDays} hari per cabang.`
      );
      await loadRetentionOverview(true);
      onChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan aturan retensi default.');
    } finally {
      setIsSavingDefault(false);
    }
  };

  const executeToggleAutoDelete = async (nextEnabled: boolean) => {
    setErrorMsg('');
    setSuccessMsg('');
    setIsTogglingAutoDelete(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/activity-logs/retention', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmed: true,
          autoDeleteEnabled: nextEnabled,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal memperbarui mode auto-delete (HTTP ${res.status}).`);
      }

      setSuccessMsg(
        nextEnabled
          ? 'Auto-delete log aktivitas diaktifkan. Log yang melewati batas hari per cabang akan dihapus otomatis secara bertahap.'
          : 'Auto-delete log aktivitas dinonaktifkan. Log lama tidak akan terhapus otomatis hingga Anda mengaktifkannya kembali atau membersihkan secara manual.'
      );
      await loadRetentionOverview(true);
      onChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui mode auto-delete.');
    } finally {
      setIsTogglingAutoDelete(false);
    }
  };

  const handleRequestToggleAutoDelete = (nextEnabled: boolean) => {
    setErrorMsg('');
    if (!nextEnabled) {
      setConfirmDialog({
        title: 'Nonaktifkan Auto-Delete Log Aktivitas?',
        description:
          'Secara bawaan, log aktivitas yang melewati masa simpan per cabang terhapus otomatis secara bertahap. Jika dinonaktifkan, seluruh log lama akan tetap disimpan di database hingga Anda membersihkannya secara manual atau mengaktifkan auto-delete kembali.',
        details: [
          { label: 'Mode Saat Ini', value: 'Auto-Delete Aktif (Otomatis)' },
          { label: 'Mode Baru', value: 'Nonaktif (Simpan Terus / Manual)' },
          { label: 'Aturan Default', value: `${policy.defaultRetentionDays} hari / cabang` },
          {
            label: 'Log Melewati Batas',
            value: `${summary.globalExpiredEstimate.toLocaleString('id-ID')} baris saat ini`,
          },
        ],
        tone: 'warning',
        confirmLabel: 'Ya, Nonaktifkan Auto-Delete',
        requireDoubleConfirm: true,
        doubleConfirmLabel:
          'Saya menyetujui penonaktifan auto-delete dan memahami log aktivitas lama akan tetap tersimpan hingga dibersihkan manual.',
        onConfirm: () => executeToggleAutoDelete(false),
      });
      return;
    }

    setConfirmDialog({
      title: 'Aktifkan Auto-Delete Log Aktivitas?',
      description:
        'Log operasional (activity_logs) yang usianya melewati masa simpan masing-masing cabang akan otomatis dihapus bertahap per batch di latar belakang tanpa membebani database.',
      details: [
        { label: 'Mode Saat Ini', value: 'Nonaktif (Manual)' },
        { label: 'Mode Baru', value: 'Auto-Delete Aktif (Otomatis)' },
        { label: 'Aturan Default', value: `${policy.defaultRetentionDays} hari / cabang` },
        {
          label: 'Perkiraan Siap Dibersihkan',
          value: `${summary.globalExpiredEstimate.toLocaleString('id-ID')} baris log`,
        },
      ],
      tone: 'warning',
      confirmLabel: 'Ya, Aktifkan Auto-Delete',
      requireDoubleConfirm: true,
      doubleConfirmLabel:
        'Saya menyetujui pengaktifan auto-delete bertahap untuk log yang melewati batas retensi per cabang.',
      onConfirm: () => executeToggleAutoDelete(true),
    });
  };

  const handleRequestSaveDefault = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const parsed = Number(defaultDaysInput);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
      setErrorMsg('Durasi retensi default harus berupa angka bulat antara 1 hingga 365 hari.');
      return;
    }

    setConfirmDialog({
      title: 'Konfirmasi Perubahan Retensi Default',
      description: policy.autoDeleteEnabled
        ? 'Aturan masa simpan bawaan activity_logs untuk seluruh cabang tanpa aturan khusus akan diperbarui. Karena Auto-Delete aktif, log yang melewati batas hari baru akan ikut dibersihkan otomatis secara bertahap.'
        : 'Aturan masa simpan bawaan activity_logs untuk seluruh cabang tanpa aturan khusus akan diperbarui. Karena Auto-Delete sedang nonaktif, log lama tidak terhapus otomatis sampai pembersihan manual dijalankan.',
      details: [
        { label: 'Durasi Default Saat Ini', value: `${policy.defaultRetentionDays} hari / cabang` },
        { label: 'Durasi Default Baru', value: `${parsed} hari / cabang` },
        {
          label: 'Mode Auto-Delete',
          value: policy.autoDeleteEnabled ? 'Aktif (Hapus Otomatis)' : 'Nonaktif (Manual)',
        },
        { label: 'Cabang Aturan Khusus', value: `${summary.customBranchCount} cabang tetap pakai durasi kustom` },
      ],
      tone: policy.autoDeleteEnabled && parsed < policy.defaultRetentionDays ? 'warning' : 'primary',
      confirmLabel: 'Ya, Simpan Aturan Default',
      requireDoubleConfirm: policy.autoDeleteEnabled && parsed < policy.defaultRetentionDays,
      doubleConfirmLabel:
        'Saya memahami percepatan masa simpan dengan Auto-Delete aktif akan membersihkan log yang lebih tua dari batas baru secara otomatis bertahap.',
      onConfirm: () => executeSaveDefaultRetention(parsed),
    });
  };

  const executeSaveBranchRetention = async (
    branch: ActivityLogBranchRetentionItem,
    nextDays: number | null
  ) => {
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/activity-logs/retention', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmed: true,
          branchId: branch.branchId,
          retentionDays: nextDays,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal memperbarui retensi cabang (HTTP ${res.status}).`);
      }

      setEditingBranch(null);
      setSuccessMsg(
        nextDays === null
          ? `Retensi cabang "${branch.branchName}" (${branch.tenantName}) dikembalikan ke default ${policy.defaultRetentionDays} hari.`
          : `Retensi cabang "${branch.branchName}" (${branch.tenantName}) berhasil diatur menjadi ${nextDays} hari.`
      );
      await loadRetentionOverview(true);
      onChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui retensi cabang.');
    }
  };

  const handleRequestSaveBranchOverride = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBranch) return;
    setErrorMsg('');
    const parsed = Number(branchDaysInput);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
      setErrorMsg('Durasi retensi cabang harus berupa angka bulat antara 1 hingga 365 hari.');
      return;
    }

    const targetBranch = editingBranch;
    setConfirmDialog({
      title: 'Konfirmasi Retensi Khusus Cabang',
      description:
        'Perubahan masa simpan log aktivitas untuk cabang ini akan diterapkan setelah Anda menyetujui konfirmasi ini.',
      details: [
        { label: 'Toko / Tenant', value: targetBranch.tenantName },
        { label: 'Cabang', value: `${targetBranch.branchName} (${targetBranch.branchCode})` },
        {
          label: 'Masa Simpan Lama',
          value: `${targetBranch.retentionDays} hari (${targetBranch.isCustomOverride ? 'Kustom' : 'Default'})`,
        },
        {
          label: 'Masa Simpan Baru',
          value:
            parsed === policy.defaultRetentionDays
              ? `${parsed} hari (Sama dengan Default)`
              : `${parsed} hari (Aturan Khusus)`,
        },
      ],
      tone: 'primary',
      confirmLabel: 'Ya, Terapkan ke Cabang',
      onConfirm: () => executeSaveBranchRetention(targetBranch, parsed),
    });
  };

  const handleRequestResetBranchOverride = (branch: ActivityLogBranchRetentionItem) => {
    setConfirmDialog({
      title: 'Kembalikan ke Aturan Default?',
      description:
        'Aturan khusus cabang ini akan dihapus sehingga kembali mengikuti masa simpan default platform.',
      details: [
        { label: 'Toko / Tenant', value: branch.tenantName },
        { label: 'Cabang', value: `${branch.branchName} (${branch.branchCode})` },
        { label: 'Aturan Saat Ini', value: `${branch.retentionDays} hari (Kustom)` },
        { label: 'Aturan Default', value: `${policy.defaultRetentionDays} hari` },
      ],
      tone: 'warning',
      confirmLabel: 'Ya, Reset ke Default',
      onConfirm: () => executeSaveBranchRetention(branch, null),
    });
  };

  const executePruneLogs = async (targetBranch?: ActivityLogBranchRetentionItem) => {
    setErrorMsg('');
    setSuccessMsg('');
    setIsPruning(true);
    abortPruneRef.current = false;

    let cumulativeDeleted = 0;
    let cumulativeBatches = 0;
    let lastRemaining = 0;
    let round = 0;

    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      while (round < MAX_CLIENT_PRUNE_ROUNDS && !abortPruneRef.current) {
        round += 1;
        setPruneProgressMsg(
          `Memproses putaran batch ke-${round}${cumulativeDeleted > 0 ? ` (${cumulativeDeleted.toLocaleString('id-ID')} log sudah terhapus)...` : '...'}`
        );

        const res = await fetch('/api/super-admin/activity-logs/prune', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            confirmed: true,
            ...(targetBranch ? { branchId: targetBranch.branchId } : {}),
          }),
        });
        const json = (await res.json().catch(() => ({}))) as Partial<ActivityLogPruneResponse> & {
          error?: string;
        };

        if (!res.ok) {
          throw new Error(json?.error || `Gagal membersihkan log aktivitas lama (HTTP ${res.status}).`);
        }

        const roundDeleted = Number(json.deletedCount ?? 0);
        const roundBatches = Number(json.batchesExecuted ?? 0);
        cumulativeDeleted += roundDeleted;
        cumulativeBatches += roundBatches;
        lastRemaining = Number(json.remainingExpiredCount ?? 0);

        if (!json.hasMore || roundDeleted === 0) {
          break;
        }
      }

      const scopeLabel = targetBranch
        ? `cabang "${targetBranch.branchName}" (${targetBranch.tenantName})`
        : 'seluruh cabang';

      if (cumulativeDeleted > 0) {
        setSuccessMsg(
          abortPruneRef.current
            ? `Pembersihan dihentikan sementara: ${cumulativeDeleted.toLocaleString('id-ID')} log lama pada ${scopeLabel} telah dihapus dalam ${cumulativeBatches} batch (tersisa ~${lastRemaining.toLocaleString('id-ID')} log kedaluwarsa).`
            : lastRemaining > 0
              ? `${cumulativeDeleted.toLocaleString('id-ID')} log lama pada ${scopeLabel} berhasil dihapus bertahap (${cumulativeBatches} batch). Masih tersisa ~${lastRemaining.toLocaleString('id-ID')} log kedaluwarsa — klik bersihkan lagi untuk melanjutkan.`
              : `Pembersihan selesai: ${cumulativeDeleted.toLocaleString('id-ID')} log lama pada ${scopeLabel} berhasil dihapus bertahap dalam ${cumulativeBatches} batch.`
        );
      } else {
        setSuccessMsg(`Tidak ada log aktivitas kedaluwarsa yang perlu dihapus pada ${scopeLabel}.`);
      }

      await loadRetentionOverview(true);
      onChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membersihkan log aktivitas lama.');
    } finally {
      setPruneProgressMsg('');
      setIsPruning(false);
    }
  };

  const handleRequestPruneAll = () => {
    setConfirmDialog({
      title: 'Bersihkan Log Aktivitas Lama (Semua Cabang)?',
      description:
        'Log operasional (activity_logs) yang usianya melewati masa retensi masing-masing cabang akan dihapus permanen secara bertahap per batch agar beban database tetap ringan.',
      details: [
        { label: 'Aturan Default', value: `${policy.defaultRetentionDays} hari per cabang` },
        { label: 'Cabang Aturan Khusus', value: `${summary.customBranchCount} cabang` },
        {
          label: 'Perkiraan Log Kedaluwarsa',
          value: `${summary.globalExpiredEstimate.toLocaleString('id-ID')} baris log`,
        },
        { label: 'Metode Penghapusan', value: 'Bertahap per batch (100 baris/chunk)' },
      ],
      tone: 'warning',
      confirmLabel: 'Ya, Bersihkan Bertahap',
      requireDoubleConfirm: true,
      doubleConfirmLabel:
        'Saya menyetujui penghapusan permanen log aktivitas yang melewati masa simpan pada seluruh cabang.',
      onConfirm: () => executePruneLogs(),
    });
  };

  const handleRequestPruneBranch = (branch: ActivityLogBranchRetentionItem) => {
    setConfirmDialog({
      title: 'Bersihkan Log Lama Cabang Ini?',
      description:
        'Hanya log aktivitas pada cabang terpilih yang usianya melebihi masa simpan yang akan dihapus bertahap per batch.',
      details: [
        { label: 'Toko / Tenant', value: branch.tenantName },
        { label: 'Cabang', value: `${branch.branchName} (${branch.branchCode})` },
        { label: 'Masa Simpan Aktif', value: `${branch.retentionDays} hari` },
        {
          label: 'Log Kedaluwarsa',
          value: `${branch.expiredLogs.toLocaleString('id-ID')} dari ${branch.totalLogs.toLocaleString('id-ID')} log`,
        },
        { label: 'Metode Penghapusan', value: 'Bertahap per batch (100 baris/chunk)' },
      ],
      tone: 'warning',
      confirmLabel: 'Ya, Bersihkan Cabang Ini',
      requireDoubleConfirm: true,
      doubleConfirmLabel: `Saya menyetujui penghapusan log cabang "${branch.branchName}" yang berusia > ${branch.retentionDays} hari.`,
      onConfirm: () => executePruneLogs(branch),
    });
  };

  return (
    <div className="space-y-5">
      {/* Header & Ringkasan KPI */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheckIcon className="h-5 w-5 text-pink-600 shrink-0" />
              <h2 className="text-base sm:text-lg font-bold text-gray-900">
                Retensi &amp; Pembersihan Log Aktivitas Cabang
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-pink-50 text-pink-700 border border-pink-200">
                Default {policy.defaultRetentionDays} Hari / Cabang
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                  policy.autoDeleteEnabled
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {policy.autoDeleteEnabled ? 'Auto-Delete: Aktif' : 'Auto-Delete: Nonaktif (Manual)'}
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-1">
              Secara bawaan, log operasional <code className="font-mono bg-gray-100 px-1 rounded">activity_logs</code> yang melewati <strong>{policy.defaultRetentionDays} hari per cabang</strong> dihapus otomatis bertahap per batch. Penonaktifan auto-delete, perubahan durasi, maupun pembersihan manual wajib persetujuan eksplisit Developer.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadRetentionOverview(false)}
            disabled={isLoading || isRefreshing || isPruning}
            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 shrink-0"
          >
            <ArrowPathIcon className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-pink-600' : ''}`} />
            <span>{isRefreshing ? 'Menyegarkan...' : 'Segarkan'}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-gray-200 bg-slate-50/70 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Default Retensi
            </p>
            <p className="text-lg sm:text-xl font-extrabold text-gray-900 mt-1 tabular-nums">
              {policy.defaultRetentionDays} Hari
            </p>
            <p
              className={`text-[11px] font-semibold mt-0.5 ${
                policy.autoDeleteEnabled ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              Auto-Delete: {policy.autoDeleteEnabled ? 'Aktif (Otomatis)' : 'Nonaktif (Manual)'}
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 bg-slate-50/70 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Total Log Aktivitas
            </p>
            <p className="text-lg sm:text-xl font-extrabold text-gray-900 mt-1 tabular-nums">
              {summary.globalTotalLogs.toLocaleString('id-ID')}
            </p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Tersebar di {summary.totalBranches} cabang
            </p>
          </div>

          <div
            className={`rounded-xl border p-3.5 ${
              summary.globalExpiredEstimate > 0
                ? 'border-amber-200 bg-amber-50/70'
                : 'border-gray-200 bg-slate-50/70'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Melewati Batas Simpan
            </p>
            <p
              className={`text-lg sm:text-xl font-extrabold mt-1 tabular-nums ${
                summary.globalExpiredEstimate > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {summary.globalExpiredEstimate.toLocaleString('id-ID')}
            </p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              {policy.autoDeleteEnabled ? 'Dibersihkan otomatis bertahap' : 'Menunggu bersih manual'}
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 bg-slate-50/70 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Aturan Khusus Cabang
            </p>
            <p className="text-lg sm:text-xl font-extrabold text-indigo-700 mt-1 tabular-nums">
              {summary.customBranchCount}
            </p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              {policy.lastAutoPruneAt
                ? `Auto-prune: ${formatDateTimeId(policy.lastAutoPruneAt)}`
                : `Manual: ${formatDateTimeId(policy.lastPruneAt)}`}
            </p>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {tableMissing && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
          <ExclamationTriangleIcon className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Tabel activity_logs Belum Aktif di Database</p>
            <p className="mt-0.5 text-amber-800">
              Anda tetap dapat mengatur kebijakan retensi default per cabang sekarang. Pembersihan log akan aktif setelah migrasi{' '}
              <code className="px-1.5 py-0.5 rounded bg-amber-100 font-mono text-[11px]">
                supabase_stage3_18_operational_activity_logs.sql
              </code>{' '}
              dijalankan.
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs sm:text-sm text-red-800 flex items-start gap-2">
          <ExclamationTriangleIcon className="h-5 w-5 text-red-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs sm:text-sm text-emerald-900 flex items-start gap-2">
          <CheckCircleIcon className="h-5 w-5 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {isPruning && pruneProgressMsg && (
        <div className="rounded-xl border border-pink-200 bg-pink-50 p-3.5 text-xs sm:text-sm text-pink-900 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ArrowPathIcon className="h-4 w-4 text-pink-600 animate-spin shrink-0" />
            <span className="font-medium">{pruneProgressMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              abortPruneRef.current = true;
            }}
            className="px-3 py-1 rounded-lg border border-pink-300 bg-white text-xs font-semibold text-pink-700 hover:bg-pink-100"
          >
            Hentikan Setelah Batch Ini
          </button>
        </div>
      )}

      {/* Kontrol Aturan Global & Tombol Pembersihan Batch */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Pengaturan Durasi Default & Auto-Delete */}
        <form
          onSubmit={handleRequestSaveDefault}
          className="bg-white rounded-xl border border-gray-200 p-4 sm:p-5 space-y-3.5"
        >
          <div>
            <h3 className="text-sm sm:text-base font-bold text-gray-900">
              Aturan Masa Simpan &amp; Auto-Delete (Per Cabang)
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Berlaku untuk seluruh cabang tanpa aturan khusus. Nilai bawaan adalah <strong>7 hari</strong> dengan <strong>Auto-Delete Aktif</strong>.
            </p>
          </div>

          <div
            className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              policy.autoDeleteEnabled
                ? 'border-emerald-200 bg-emerald-50/70'
                : 'border-amber-200 bg-amber-50/70'
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-gray-900">
                  Penghapusan Otomatis (Auto-Delete)
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    policy.autoDeleteEnabled
                      ? 'bg-emerald-600 text-white'
                      : 'bg-amber-600 text-white'
                  }`}
                >
                  {policy.autoDeleteEnabled ? 'Aktif' : 'Nonaktif'}
                </span>
              </div>
              <p className="text-[11px] text-gray-600 mt-1 leading-relaxed">
                {policy.autoDeleteEnabled
                  ? 'Log yang melewati masa simpan cabang otomatis terhapus bertahap di latar belakang tanpa tombol manual.'
                  : 'Mode simpan manual aktif: log lama tidak dihapus otomatis hingga Anda mengubah pengaturan atau menekan bersih batch.'}
              </p>
            </div>
            <button
              type="button"
              disabled={isTogglingAutoDelete || isSavingDefault || isPruning}
              onClick={() => handleRequestToggleAutoDelete(!policy.autoDeleteEnabled)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                policy.autoDeleteEnabled
                  ? 'border-amber-300 bg-white text-amber-800 hover:bg-amber-100'
                  : 'border-emerald-700 bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              {isTogglingAutoDelete
                ? 'Memproses...'
                : policy.autoDeleteEnabled
                  ? 'Matikan Auto-Delete'
                  : 'Aktifkan Auto-Delete'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {RETENTION_PRESETS.map((days) => {
              const isSelected = Number(defaultDaysInput) === days;
              return (
                <button
                  key={days}
                  type="button"
                  onClick={() => setDefaultDaysInput(String(days))}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                    isSelected
                      ? 'bg-pink-600 text-white border-pink-600'
                      : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  {days} Hari{days === 7 ? ' (Default)' : ''}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
            <div className="flex-1">
              <label
                htmlFor="dev-default-retention-days"
                className="block text-xs font-semibold text-gray-700 mb-1"
              >
                Durasi Simpan (1 – 365 Hari)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="dev-default-retention-days"
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  required
                  value={defaultDaysInput}
                  onChange={(e) => setDefaultDaysInput(e.target.value)}
                  className="w-28 px-3 py-2 border border-gray-300 rounded-lg text-sm font-semibold text-gray-900 focus:ring-pink-500 focus:border-pink-500"
                />
                <span className="text-xs text-gray-600">hari per cabang</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSavingDefault || isTogglingAutoDelete || isPruning}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {isSavingDefault ? 'Menyimpan...' : 'Simpan Aturan Default'}
            </button>
          </div>

          {policy.updatedAt && (
            <p className="text-[11px] text-gray-400">
              Terakhir diperbarui: {formatDateTimeId(policy.updatedAt)}
              {policy.updatedBy ? ` oleh ${policy.updatedBy}` : ''}
            </p>
          )}
        </form>

        {/* Pembersihan Batch Seluruh Cabang */}
        <div className="bg-white rounded-xl border border-gray-200 p-4 sm:p-5 flex flex-col justify-between space-y-3.5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <CircleStackIcon className="h-4 w-4 text-amber-600 shrink-0" />
              <h3 className="text-sm sm:text-base font-bold text-gray-900">
                Pembersihan Log Lama Bertahap (Batch)
              </h3>
            </div>
            <p className="text-xs text-gray-500 leading-relaxed">
              Selain auto-delete otomatis di latar belakang, Developer tetap dapat memicu pembersihan <code className="font-mono bg-gray-100 px-1 rounded">activity_logs</code> kedaluwarsa secara manual dalam potongan kecil (500 ID per seleksi, 100 baris per hapus) agar database tetap ringan.
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-500">Perkiraan baris siap dibersihkan:</span>
              <span className="font-bold text-gray-900 tabular-nums">
                {summary.globalExpiredEstimate.toLocaleString('id-ID')} baris
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-500">Auto-delete terakhir:</span>
              <span className="font-medium text-gray-700">
                {policy.lastAutoPruneAt
                  ? `${formatDateTimeId(policy.lastAutoPruneAt)} (${(policy.lastAutoPruneDeletedCount || 0).toLocaleString('id-ID')} dihapus)`
                  : 'Menunggu jadwal otomatis / aktivitas cabang'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-500">Pembersihan manual terakhir:</span>
              <span className="font-medium text-gray-700">
                {policy.lastPruneAt
                  ? `${formatDateTimeId(policy.lastPruneAt)} (${(policy.lastPruneDeletedCount || 0).toLocaleString('id-ID')} dihapus)`
                  : 'Belum pernah dijalankan'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-gray-500">
              Wajib konfirmasi ganda sebelum eksekusi.
            </span>
            <button
              type="button"
              disabled={tableMissing || isPruning || summary.globalExpiredEstimate <= 0}
              onClick={handleRequestPruneAll}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <TrashIcon className="h-4 w-4" />
              <span>
                {isPruning ? 'Membersihkan Batch...' : 'Bersihkan Log Lama (Semua Cabang)'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Daftar Cabang & Retensi */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-gray-900">
              Daftar Retensi Log per Cabang
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Anda dapat menyesuaikan masa simpan khusus atau membersihkan log kedaluwarsa untuk cabang tertentu.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <MagnifyingGlassIcon className="h-4 w-4 text-gray-400" />
              </div>
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari toko / cabang..."
                className="w-full sm:w-56 pl-9 pr-3 py-1.5 border border-gray-300 rounded-lg text-xs focus:ring-pink-500 focus:border-pink-500"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setOnlyCustom((prev) => !prev);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                onlyCustom
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              {onlyCustom ? 'Hanya Aturan Khusus ✓' : 'Hanya Aturan Khusus'}
            </button>
          </div>
        </div>

        {isLoading && branches.length === 0 ? (
          <div className="p-10 text-center text-sm text-gray-500">
            Memuat data retensi log per cabang...
          </div>
        ) : branches.length === 0 ? (
          <div className="p-10 text-center text-sm text-gray-500">
            Tidak ada cabang yang cocok dengan pencarian/filter saat ini.
          </div>
        ) : (
          <div className={isRefreshing ? 'opacity-65 transition-opacity' : ''}>
            {/* Mobile Cards */}
            <div className="divide-y divide-gray-200 md:hidden">
              {branches.map((branch) => (
                <div key={branch.branchId} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-gray-900 truncate">{branch.tenantName}</p>
                      <p className="text-gray-600 mt-0.5">
                        {branch.branchName}{' '}
                        <span className="font-mono text-[11px] text-gray-400">({branch.branchCode})</span>
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                        branch.isCustomOverride
                          ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {branch.retentionDays} Hari {branch.isCustomOverride ? '(Kustom)' : '(Default)'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-gray-50 p-2.5 text-[11px]">
                    <div>
                      <span className="text-gray-500 block">Total Log</span>
                      <span className="font-bold text-gray-900 tabular-nums">
                        {branch.totalLogs.toLocaleString('id-ID')}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-500 block">Kedaluwarsa</span>
                      <span
                        className={`font-bold tabular-nums ${
                          branch.expiredLogs > 0 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {branch.expiredLogs.toLocaleString('id-ID')}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-500 block">Log Tertua</span>
                      <span className="font-medium text-gray-700">
                        {branch.oldestLogAt ? formatDateTimeId(branch.oldestLogAt) : '-'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isPruning}
                      onClick={() => {
                        setEditingBranch(branch);
                        setBranchDaysInput(String(branch.retentionDays));
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 font-semibold hover:bg-gray-50 disabled:opacity-50"
                    >
                      Atur Durasi
                    </button>
                    {branch.isCustomOverride && (
                      <button
                        type="button"
                        disabled={isPruning}
                        onClick={() => handleRequestResetBranchOverride(branch)}
                        className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 font-semibold hover:bg-indigo-100 disabled:opacity-50"
                      >
                        Reset Default
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={tableMissing || isPruning || branch.expiredLogs <= 0}
                      onClick={() => handleRequestPruneBranch(branch)}
                      className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 font-semibold hover:bg-red-100 disabled:opacity-40"
                    >
                      Bersihkan
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-xs">
                <thead className="bg-gray-50 text-gray-600 uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Toko &amp; Cabang</th>
                    <th className="px-4 py-3 text-left">Masa Simpan</th>
                    <th className="px-4 py-3 text-right">Total Log</th>
                    <th className="px-4 py-3 text-right">Kedaluwarsa</th>
                    <th className="px-4 py-3 text-left">Log Tertua</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {branches.map((branch) => (
                    <tr key={branch.branchId} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <p className="font-bold text-gray-900">{branch.tenantName}</p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-gray-700 font-medium">{branch.branchName}</span>
                          <span className="font-mono text-[11px] bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded">
                            {branch.branchCode}
                          </span>
                          {!branch.isBranchActive && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-200 text-gray-600 font-semibold">
                              Nonaktif
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                            branch.isCustomOverride
                              ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {branch.retentionDays} Hari · {branch.isCustomOverride ? 'Kustom' : 'Default'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-gray-900 tabular-nums whitespace-nowrap">
                        {branch.totalLogs.toLocaleString('id-ID')}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            branch.expiredLogs > 0 ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {branch.expiredLogs.toLocaleString('id-ID')}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-600 whitespace-nowrap tabular-nums">
                        {branch.oldestLogAt ? formatDateTimeId(branch.oldestLogAt) : '-'}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isPruning}
                            onClick={() => {
                              setEditingBranch(branch);
                              setBranchDaysInput(String(branch.retentionDays));
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 font-semibold hover:bg-gray-50 disabled:opacity-50"
                          >
                            <PencilIcon className="h-3.5 w-3.5" />
                            <span>Atur</span>
                          </button>
                          {branch.isCustomOverride && (
                            <button
                              type="button"
                              disabled={isPruning}
                              onClick={() => handleRequestResetBranchOverride(branch)}
                              className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 font-semibold hover:bg-indigo-100 disabled:opacity-50"
                            >
                              Default
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={tableMissing || isPruning || branch.expiredLogs <= 0}
                            onClick={() => handleRequestPruneBranch(branch)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 font-semibold hover:bg-red-100 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <TrashIcon className="h-3.5 w-3.5" />
                            <span>Bersihkan</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-gray-200 bg-gray-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <p className="text-xs text-gray-600 tabular-nums">
                Menampilkan{' '}
                <span className="font-semibold text-gray-900">
                  {(page - 1) * BRANCH_PAGE_SIZE + 1}–
                  {Math.min((page - 1) * BRANCH_PAGE_SIZE + branches.length, totalBranchesFiltered)}
                </span>{' '}
                dari <span className="font-semibold text-gray-900">{totalBranchesFiltered}</span> cabang
              </p>
              <div className="[&>nav]:mt-0">
                <Pagination
                  totalItems={totalBranchesFiltered}
                  itemsPerPage={BRANCH_PAGE_SIZE}
                  currentPage={page}
                  onPageChange={setPage}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal Ubah Retensi Cabang Tertentu */}
      {editingBranch && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setEditingBranch(null)}
        >
          <div
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-gray-900">Atur Masa Simpan Cabang</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {editingBranch.tenantName} · {editingBranch.branchName} ({editingBranch.branchCode})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingBranch(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
                aria-label="Tutup modal"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleRequestSaveBranchOverride} className="p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {RETENTION_PRESETS.map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setBranchDaysInput(String(days))}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                      Number(branchDaysInput) === days
                        ? 'bg-pink-600 text-white border-pink-600'
                        : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                    }`}
                  >
                    {days} Hari
                  </button>
                ))}
              </div>

              <div>
                <label
                  htmlFor="dev-branch-retention-days"
                  className="block text-xs font-semibold text-gray-700 mb-1"
                >
                  Durasi Simpan Cabang (1 – 365 Hari)
                </label>
                <input
                  id="dev-branch-retention-days"
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  required
                  value={branchDaysInput}
                  onChange={(e) => setBranchDaysInput(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-semibold text-gray-900 focus:ring-pink-500 focus:border-pink-500"
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  Default saat ini adalah {policy.defaultRetentionDays} hari per cabang.
                </p>
              </div>

              <div className="pt-2 border-t border-gray-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingBranch(null)}
                  className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold"
                >
                  Lanjut Konfirmasi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dialog Konfirmasi Eksplisit Developer */}
      <DevConfirmDialog
        isOpen={Boolean(confirmDialog)}
        title={confirmDialog?.title || ''}
        description={confirmDialog?.description || ''}
        details={confirmDialog?.details || []}
        tone={confirmDialog?.tone || 'primary'}
        confirmLabel={confirmDialog?.confirmLabel || 'Ya, Lanjutkan'}
        isBusy={isConfirmBusy}
        requireDoubleConfirm={confirmDialog?.requireDoubleConfirm}
        doubleConfirmLabel={confirmDialog?.doubleConfirmLabel}
        onCancel={() => {
          if (!isConfirmBusy) setConfirmDialog(null);
        }}
        onConfirm={() => void executeConfirmDialog()}
      />
    </div>
  );
};

export default DevActivityRetentionTab;
