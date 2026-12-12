import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  type ActivityLogCategory,
  type ActivityLogItem,
  type ActivityLogQueryParams,
  type ActivityLogQueryResult,
  type ActivityLogTimeRange,
  type BranchItem,
} from '../types';
import { MagnifyingGlassIcon, ShieldCheckIcon, ExclamationTriangleIcon } from './Icons';

interface ActivityLogPanelProps {
  onFetchActivityLogs: (params: ActivityLogQueryParams) => Promise<ActivityLogQueryResult>;
  activeBranch?: BranchItem | null;
  branches?: BranchItem[];
  isTenantOwner?: boolean;
  isDemoMode?: boolean;
}

const PAGE_SIZE = 20;

const TIME_RANGE_OPTIONS: Array<{ key: ActivityLogTimeRange; label: string }> = [
  { key: '60m', label: '60 Menit Terakhir' },
  { key: '24h', label: '24 Jam Terakhir' },
  { key: '7d', label: '7 Hari Terakhir' },
];

const CATEGORY_OPTIONS: Array<{ key: ActivityLogCategory | 'all'; label: string }> = [
  { key: 'all', label: 'Semua' },
  { key: 'order', label: 'Order & Produksi' },
  { key: 'payment', label: 'Pembayaran & Piutang' },
  { key: 'product', label: 'Produk & Kategori' },
  { key: 'inventory', label: 'Stok & Opname' },
];

const CATEGORY_META: Record<ActivityLogCategory, { label: string; badgeClass: string }> = {
  order: { label: 'Order & Produksi', badgeClass: 'bg-sky-100 text-sky-800' },
  payment: { label: 'Pembayaran', badgeClass: 'bg-emerald-100 text-emerald-800' },
  product: { label: 'Produk & Kategori', badgeClass: 'bg-violet-100 text-violet-800' },
  inventory: { label: 'Stok & Opname', badgeClass: 'bg-amber-100 text-amber-800' },
  system: { label: 'Sistem', badgeClass: 'bg-slate-100 text-slate-700' },
};

const ROLE_BADGE_CLASS: Record<string, string> = {
  Owner: 'bg-pink-100 text-pink-800',
  Admin: 'bg-indigo-100 text-indigo-800',
  Kasir: 'bg-emerald-100 text-emerald-800',
  Office: 'bg-sky-100 text-sky-800',
  Produksi: 'bg-amber-100 text-amber-800',
};

const FIELD_LABEL_MAP: Record<string, string> = {
  customer: 'Pelanggan',
  totalPrice: 'Total Order',
  itemCount: 'Jumlah Item',
  productionStatus: 'Status Produksi',
  paymentStatus: 'Status Bayar',
  amount: 'Tagihan',
  totalPaid: 'Total Dibayar',
  paidAmount: 'Nominal Bayar',
  discount: 'Diskon',
  method: 'Metode',
  due: 'Jatuh Tempo',
  deliveryDate: 'Tgl Serah Terima',
  deliveryNote: 'Catatan Serah Terima',
  noteCount: 'Jumlah Nota',
  successCount: 'Berhasil',
  failedCount: 'Gagal',
  totalAmount: 'Total Nominal',
  paymentDate: 'Tgl Bayar',
  name: 'Nama',
  category: 'Kategori',
  unitType: 'Satuan',
  syncedProductsCount: 'Produk Tersinkron',
  targetCategory: 'Kategori Tujuan',
  movedCount: 'Jumlah Dipindah',
  sampleProducts: 'Contoh Produk',
  stock: 'Stok',
  physicalStock: 'Stok Fisik',
  diff: 'Selisih',
  used: 'Dipakai',
  unit: 'Satuan',
  usageDate: 'Tgl Pakai',
  condition: 'Kondisi',
  stockAdjusted: 'Stok Disesuaikan',
  checkedCount: 'Dicek',
  diffCount: 'Berselisih',
  adjustedCount: 'Disesuaikan',
  sampleDiffs: 'Ringkasan Selisih',
  orderDate: 'Tgl Order',
};

const formatDateTimeID = (iso?: string): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatDiffValue = (key: string, val: unknown): string => {
  if (val === null || val === undefined || val === '') return '-';
  if (typeof val === 'boolean') return val ? 'Ya' : 'Tidak';
  if (Array.isArray(val)) return val.map(v => String(v)).join('; ');
  if (
    typeof val === 'number' &&
    ['totalPrice', 'amount', 'totalPaid', 'paidAmount', 'discount', 'totalAmount'].includes(key)
  ) {
    return `Rp${Math.round(val).toLocaleString('id-ID')}`;
  }
  return String(val);
};

const renderSnapshotEntries = (data?: Record<string, unknown> | null) => {
  if (!data || typeof data !== 'object') return null;
  const entries = Object.entries(data).filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {entries.map(([k, v]) => (
        <span
          key={k}
          className="inline-flex items-center px-2 py-0.5 rounded bg-white border border-gray-200 text-[11px] text-gray-700"
        >
          <span className="font-semibold text-gray-500 mr-1">{FIELD_LABEL_MAP[k] || k}:</span>
          <span className="font-medium text-gray-900 break-all">{formatDiffValue(k, v)}</span>
        </span>
      ))}
    </div>
  );
};

const ActivityLogPanel: React.FC<ActivityLogPanelProps> = ({
  onFetchActivityLogs,
  activeBranch = null,
  branches = [],
  isTenantOwner = false,
  isDemoMode = false,
}) => {
  const [category, setCategory] = useState<ActivityLogCategory | 'all'>('all');
  const [timeRange, setTimeRange] = useState<ActivityLogTimeRange>('7d');
  const [actorInput, setActorInput] = useState<string>('');
  const [searchInput, setSearchInput] = useState<string>('');
  const [appliedActor, setAppliedActor] = useState<string>('');
  const [appliedSearch, setAppliedSearch] = useState<string>('');
  const [branchScope, setBranchScope] = useState<'active' | 'all'>('active');
  const [page, setPage] = useState<number>(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [rows, setRows] = useState<ActivityLogItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [migrationMissing, setMigrationMissing] = useState<boolean>(false);
  const [permissionDenied, setPermissionDenied] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const canSwitchBranchScope = Boolean(isTenantOwner && !isDemoMode && branches.length > 1);

  // Debounce pencarian & aktor agar tidak menembak query di setiap ketikan
  useEffect(() => {
    const nextSearch = searchInput.trim();
    const nextActor = actorInput.trim();
    if (nextSearch === appliedSearch && nextActor === appliedActor) return;
    const timer = window.setTimeout(() => {
      setAppliedSearch(nextSearch);
      setAppliedActor(nextActor);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, actorInput, appliedSearch, appliedActor]);

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg('');
    const result = await onFetchActivityLogs({
      page,
      pageSize: PAGE_SIZE,
      category,
      timeRange,
      actorQuery: appliedActor || undefined,
      searchQuery: appliedSearch || undefined,
      branchScope: canSwitchBranchScope ? branchScope : 'active',
    });

    setRows(result.rows || []);
    setTotalCount(result.totalCount || 0);
    setHasMore(Boolean(result.hasMore));
    setMigrationMissing(Boolean(result.migrationMissing));
    setPermissionDenied(Boolean(result.permissionDenied));
    setErrorMsg(result.error || '');
    setIsLoading(false);
  }, [
    onFetchActivityLogs,
    page,
    category,
    timeRange,
    appliedActor,
    appliedSearch,
    branchScope,
    canSwitchBranchScope,
  ]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const totalPages = useMemo(() => Math.max(1, Math.ceil(totalCount / PAGE_SIZE)), [totalCount]);
  const hasActiveFilters = Boolean(
    category !== 'all' || timeRange !== '7d' || searchInput.trim() || actorInput.trim()
  );
  const activeTimeRangeLabel =
    TIME_RANGE_OPTIONS.find(opt => opt.key === timeRange)?.label || '7 Hari Terakhir';

  const handleResetFilters = () => {
    setCategory('all');
    setTimeRange('7d');
    setActorInput('');
    setSearchInput('');
    setAppliedActor('');
    setAppliedSearch('');
    setPage(1);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-200">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheckIcon className="h-5 w-5 text-pink-600 flex-shrink-0" />
            <h3 className="text-lg font-bold text-gray-800">Log Aktivitas &amp; Jejak Perubahan Penting</h3>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700">
              Audit Append-Only
            </span>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Mencatat perubahan status order, pembayaran/DP/pelunasan/jatuh tempo, pemindahan kategori/produk, serta penyesuaian &amp; opname stok. Khusus Owner &amp; Admin Cabang.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canSwitchBranchScope ? (
            <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setBranchScope('active');
                  setPage(1);
                }}
                className={`px-2.5 py-1.5 rounded-md transition-colors ${
                  branchScope === 'active' ? 'bg-white text-pink-700 shadow-sm' : 'text-gray-600 hover:text-gray-800'
                }`}
              >
                Cabang Aktif
              </button>
              <button
                type="button"
                onClick={() => {
                  setBranchScope('all');
                  setPage(1);
                }}
                className={`px-2.5 py-1.5 rounded-md transition-colors ${
                  branchScope === 'all' ? 'bg-white text-pink-700 shadow-sm' : 'text-gray-600 hover:text-gray-800'
                }`}
              >
                Semua Cabang
              </button>
            </div>
          ) : activeBranch ? (
            <span className="px-2.5 py-1 rounded-lg bg-gray-100 text-gray-700 text-xs font-semibold">
              Cabang: {activeBranch.name}
            </span>
          ) : null}

          <button
            type="button"
            onClick={() => void loadLogs()}
            disabled={isLoading}
            className="px-3 py-1.5 rounded-lg bg-white border border-gray-300 text-gray-700 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50"
          >
            {isLoading ? 'Memuat...' : 'Muat Ulang'}
          </button>
        </div>
      </div>

      {/* Fallback ramah jika migrasi tabel belum dijalankan */}
      {migrationMissing && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 space-y-2">
          <div className="flex items-start gap-2.5">
            <ExclamationTriangleIcon className="h-5 w-5 text-amber-600 mt-0.5 flex-shrink-0" />
            <div className="text-xs sm:text-sm">
              <p className="font-bold">Tabel Log Aktivitas Belum Diaktifkan di Database</p>
              <p className="mt-1 text-amber-800">
                Operasional aplikasi tetap berjalan normal tanpa gangguan. Untuk mulai merekam dan menampilkan jejak audit di database produksi, jalankan file migrasi{' '}
                <code className="px-1.5 py-0.5 rounded bg-amber-100 font-mono text-[11px]">
                  supabase_stage3_18_operational_activity_logs.sql
                </code>{' '}
                pada <b>Supabase Dashboard → SQL Editor</b>, lalu klik <b>Muat Ulang</b>.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Fallback jika role tidak berwenang */}
      {permissionDenied && !migrationMissing && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
          Akses ditolak. Log aktivitas operasional hanya dapat dilihat oleh <b>Owner</b> dan <b>Admin Cabang</b>.
        </div>
      )}

      {/* Error umum */}
      {errorMsg && !migrationMissing && !permissionDenied && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm">
          {errorMsg}
        </div>
      )}

      {/* Filter Bar */}
      {!migrationMissing && !permissionDenied && (
        <>
          {/* Kontrol Rentang Waktu Cepat (Gaya Owner Dashboard) + Chip Kategori */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
            <div
              role="group"
              aria-label="Filter rentang waktu log aktivitas"
              className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-full border border-slate-200/80 w-fit max-w-full"
            >
              {TIME_RANGE_OPTIONS.map(opt => {
                const isActive = timeRange === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      setTimeRange(opt.key);
                      setPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-white text-pink-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-0.5">
              {CATEGORY_OPTIONS.map(opt => {
                const isActive = category === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setCategory(opt.key);
                      setPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                      isActive
                        ? 'bg-pink-600 text-white border-pink-600'
                        : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Filter Pencarian & Pelaku (Tanpa Rentang Tanggal Manual) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-gray-50 p-3 rounded-xl border border-gray-200">
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <MagnifyingGlassIcon className="h-4 w-4 text-gray-400" />
              </div>
              <input
                type="text"
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                placeholder="Cari nota, barang, ringkasan..."
                className="w-full pl-9 pr-3 py-2 border rounded-lg bg-white text-xs sm:text-sm focus:ring-pink-500 focus:border-pink-500"
              />
            </div>

            <div>
              <input
                type="text"
                value={actorInput}
                onChange={e => setActorInput(e.target.value)}
                placeholder="Filter nama pelaku / staf..."
                className="w-full px-3 py-2 border rounded-lg bg-white text-xs sm:text-sm focus:ring-pink-500 focus:border-pink-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
            <span>
              Menampilkan <b>{rows.length}</b> dari <b>{totalCount}</b> log aktivitas ({activeTimeRangeLabel})
              {isDemoMode ? ' (sesi Mode Demo lokal)' : ''}.
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-pink-600 font-semibold hover:underline"
              >
                Reset semua filter
              </button>
            )}
          </div>

          {/* Loading State */}
          {isLoading ? (
            <div className="py-12 text-center text-sm text-gray-500">
              Memuat log aktivitas operasional...
            </div>
          ) : rows.length === 0 ? (
            <div className="py-12 text-center bg-gray-50 rounded-xl border border-dashed border-gray-300 px-4">
              <p className="text-sm font-semibold text-gray-700">
                {hasActiveFilters
                  ? 'Tidak ada log aktivitas yang cocok dengan filter saat ini.'
                  : 'Belum ada aktivitas operasional yang tercatat.'}
              </p>
              <p className="text-xs text-gray-500 mt-1">
                Perubahan status order, pembayaran/DP/pelunasan, pemindahan kategori/produk, serta penyesuaian/opname stok akan otomatis terekam di sini.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto border border-gray-200 rounded-xl">
                <table className="min-w-full bg-white text-xs">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className="py-2.5 px-3 text-left font-semibold text-gray-600 uppercase whitespace-nowrap">Waktu</th>
                      <th className="py-2.5 px-3 text-left font-semibold text-gray-600 uppercase whitespace-nowrap">Pelaku</th>
                      <th className="py-2.5 px-3 text-left font-semibold text-gray-600 uppercase whitespace-nowrap">Kategori</th>
                      <th className="py-2.5 px-3 text-left font-semibold text-gray-600 uppercase whitespace-nowrap">Entitas / Nota</th>
                      <th className="py-2.5 px-3 text-left font-semibold text-gray-600 uppercase">Ringkasan Perubahan</th>
                      <th className="py-2.5 px-3 text-center font-semibold text-gray-600 uppercase whitespace-nowrap">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {rows.map(log => {
                      const catInfo = CATEGORY_META[log.category] || CATEGORY_META.system;
                      const roleBadge = ROLE_BADGE_CLASS[log.actor_role] || 'bg-gray-100 text-gray-700';
                      const hasSnapshot = Boolean(
                        (log.before_data && Object.keys(log.before_data).length > 0) ||
                        (log.after_data && Object.keys(log.after_data).length > 0)
                      );
                      const isExpanded = expandedId === log.id;

                      return (
                        <React.Fragment key={log.id}>
                          <tr className="hover:bg-gray-50 align-top">
                            <td className="py-2.5 px-3 whitespace-nowrap text-gray-600">
                              {formatDateTimeID(log.created_at)}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <p className="font-semibold text-gray-800">{log.actor_name}</p>
                              <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${roleBadge}`}>
                                  {log.actor_role}
                                </span>
                                {branchScope === 'all' && log.branch_name && (
                                  <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 text-[10px] font-medium">
                                    {log.branch_name}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${catInfo.badgeClass}`}>
                                {catInfo.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="font-mono text-[11px] bg-gray-100 text-gray-800 px-1.5 py-0.5 rounded">
                                {log.entity_id}
                              </span>
                              {log.entity_label && (
                                <p className="text-[11px] text-gray-500 mt-0.5 truncate max-w-[160px]" title={log.entity_label}>
                                  {log.entity_label}
                                </p>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-gray-800 leading-relaxed">
                              {log.summary}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap text-center">
                              {hasSnapshot ? (
                                <button
                                  type="button"
                                  onClick={() => setExpandedId(isExpanded ? null : log.id)}
                                  className="px-2 py-1 rounded bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-semibold"
                                >
                                  {isExpanded ? 'Tutup' : 'Lihat'}
                                </button>
                              ) : (
                                <span className="text-gray-400">-</span>
                              )}
                            </td>
                          </tr>
                          {isExpanded && hasSnapshot && (
                            <tr className="bg-slate-50/80">
                              <td colSpan={6} className="px-4 py-3">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                  <div>
                                    <p className="text-[11px] font-bold uppercase text-gray-500 mb-1">Sebelum</p>
                                    {renderSnapshotEntries(log.before_data) || (
                                      <span className="text-[11px] text-gray-400">Tidak ada data sebelumnya</span>
                                    )}
                                  </div>
                                  <div>
                                    <p className="text-[11px] font-bold uppercase text-gray-500 mb-1">Sesudah</p>
                                    {renderSnapshotEntries(log.after_data) || (
                                      <span className="text-[11px] text-gray-400">Tidak ada data sesudah</span>
                                    )}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile / PWA Cards */}
              <div className="md:hidden space-y-2.5">
                {rows.map(log => {
                  const catInfo = CATEGORY_META[log.category] || CATEGORY_META.system;
                  const roleBadge = ROLE_BADGE_CLASS[log.actor_role] || 'bg-gray-100 text-gray-700';
                  const hasSnapshot = Boolean(
                    (log.before_data && Object.keys(log.before_data).length > 0) ||
                    (log.after_data && Object.keys(log.after_data).length > 0)
                  );
                  const isExpanded = expandedId === log.id;

                  return (
                    <div key={log.id} className="p-3.5 rounded-xl bg-white border border-gray-200 shadow-sm space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${catInfo.badgeClass}`}>
                          {catInfo.label}
                        </span>
                        <span className="text-[11px] text-gray-500">{formatDateTimeID(log.created_at)}</span>
                      </div>

                      <p className="text-xs font-medium text-gray-900 leading-relaxed">{log.summary}</p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-gray-100 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-gray-700">{log.actor_name}</span>
                          <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${roleBadge}`}>
                            {log.actor_role}
                          </span>
                          <span className="font-mono bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded text-[10px]">
                            {log.entity_id}
                          </span>
                        </div>
                        {hasSnapshot && (
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : log.id)}
                            className="text-pink-600 font-semibold"
                          >
                            {isExpanded ? 'Tutup Detail' : 'Detail'}
                          </button>
                        )}
                      </div>

                      {isExpanded && hasSnapshot && (
                        <div className="pt-2 border-t border-gray-100 space-y-2 bg-slate-50 -mx-3.5 -mb-3.5 p-3 rounded-b-xl">
                          <div>
                            <p className="text-[10px] font-bold uppercase text-gray-500 mb-1">Sebelum</p>
                            {renderSnapshotEntries(log.before_data) || (
                              <span className="text-[11px] text-gray-400">-</span>
                            )}
                          </div>
                          <div>
                            <p className="text-[10px] font-bold uppercase text-gray-500 mb-1">Sesudah</p>
                            {renderSnapshotEntries(log.after_data) || (
                              <span className="text-[11px] text-gray-400">-</span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Pagination */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <span className="text-xs text-gray-500">
                  Halaman <b>{page}</b> dari <b>{totalPages}</b>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || isLoading}
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={(!hasMore && page >= totalPages) || isLoading}
                    onClick={() => setPage(p => p + 1)}
                    className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};

export default ActivityLogPanel;
