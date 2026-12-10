import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowPathIcon,
  BuildingStorefrontIcon,
  ChartBarIcon,
  ExclamationTriangleIcon,
  EyeIcon,
} from './Icons';

interface BranchSummaryRow {
  branchId: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  isDefault: boolean;
  isActive: boolean;
  teamCount: number;
  customerCount: number;
  productCount: number;
  totalOrders: number;
  totalSales: number;
  totalPaid: number;
  totalReceivables: number;
  totalExpenses: number;
  netProfit: number;
  totalCashBalance?: number | null;
  supplierDebt?: number;
  manualBankDebt?: number;
  totalDebt?: number;
  unprocessedCount: number;
  inProductionCount: number;
  completedCount: number;
}

interface RecentCrossBranchOrder {
  id: string;
  branchId: string;
  branchName: string;
  customer: string;
  orderDate: string;
  totalPrice: number;
  paymentStatus: string;
  productionStatus: string;
}

interface ConsolidatedReportResponse {
  ok: boolean;
  tenantName: string;
  period: {
    startDate: string | null;
    endDate: string | null;
  };
  grandTotals: {
    totalBranches: number;
    activeBranches: number;
    teamCount: number;
    customerCount: number;
    productCount: number;
    totalOrders: number;
    totalSales: number;
    totalPaid: number;
    totalReceivables: number;
    totalExpenses: number;
    netProfit: number;
    totalCashBalance?: number | null;
    supplierDebt?: number;
    manualBankDebt?: number;
    totalDebt?: number;
    unprocessedCount: number;
    inProductionCount: number;
    completedCount: number;
  };
  branches: BranchSummaryRow[];
  recentOrders: RecentCrossBranchOrder[];
  meta?: {
    engine?: 'rpc' | 'fallback';
    cached?: boolean;
    truncated?: boolean;
  };
}

interface AllBranchesReportProps {
  getAccessToken: () => Promise<string | null>;
  activeBranchId: string | null;
  onSwitchBranch?: (branchId: string) => void;
  isSwitchingBranch?: boolean;
  isDemoMode?: boolean;
}

const formatRupiah = (val: number): string =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number.isFinite(val) ? val : 0);

// Selaras dengan standar cut-off hari bisnis 07:00 WIB (UTC)
const getMonthRange = (): { start: string; end: string } => {
  const now = new Date();
  const y = now.getUTCFullYear();
  const mNum = now.getUTCMonth() + 1;
  const m = String(mNum).padStart(2, '0');
  const lastDay = new Date(Date.UTC(y, mNum, 0)).getUTCDate();
  return {
    start: `${y}-${m}-01`,
    end: `${y}-${m}-${String(lastDay).padStart(2, '0')}`,
  };
};

const getYearRange = (): { start: string; end: string } => {
  const y = new Date().getUTCFullYear();
  return { start: `${y}-01-01`, end: `${y}-12-31` };
};

const AllBranchesReport: React.FC<AllBranchesReportProps> = ({
  getAccessToken,
  activeBranchId,
  onSwitchBranch,
  isSwitchingBranch = false,
  isDemoMode = false,
}) => {
  const initialMonth = getMonthRange();
  const [periodMode, setPeriodMode] = useState<'month' | 'year' | 'all' | 'custom'>('month');
  const [startDate, setStartDate] = useState<string>(initialMonth.start);
  const [endDate, setEndDate] = useState<string>(initialMonth.end);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [report, setReport] = useState<ConsolidatedReportResponse | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const loadReport = useCallback(
    async (nextStart: string, nextEnd: string, options?: { forceRefresh?: boolean }) => {
      if (isDemoMode) {
        setError('Laporan gabungan lintas cabang hanya tersedia pada akun produksi multi-cabang.');
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoading(true);
      setError('');
      try {
        const token = await getAccessToken();
        if (controller.signal.aborted) return;
        if (!token) {
          setError('Sesi login tidak ditemukan. Silakan masuk ulang.');
          return;
        }
        const params = new URLSearchParams();
        if (nextStart) params.set('startDate', nextStart);
        if (nextEnd) params.set('endDate', nextEnd);
        if (options?.forceRefresh) params.set('refresh', '1');
        const query = params.toString() ? `?${params.toString()}` : '';
        const res = await fetch(`/api/owner/consolidated-report${query}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const body = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setError(body?.error || 'Gagal memuat laporan semua cabang.');
          return;
        }
        setReport(body as ConsolidatedReportResponse);
      } catch (err: unknown) {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        setError(err instanceof Error ? err.message : 'Gagal terhubung ke server laporan.');
      } finally {
        if (abortControllerRef.current === controller) {
          setLoading(false);
        }
      }
    },
    [getAccessToken, isDemoMode]
  );

  useEffect(() => {
    if (periodMode === 'all') {
      void loadReport('', '');
    } else {
      void loadReport(startDate, endDate);
    }
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [periodMode, startDate, endDate, loadReport]);

  const handleSelectPreset = (preset: 'month' | 'year' | 'all') => {
    setPeriodMode(preset);
    if (preset === 'month') {
      const r = getMonthRange();
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === 'year') {
      const r = getYearRange();
      setStartDate(r.start);
      setEndDate(r.end);
    } else {
      setStartDate('');
      setEndDate('');
    }
  };

  const totals = report?.grandTotals;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ChartBarIcon className="h-6 w-6 text-pink-600" />
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900">
                Laporan Semua Cabang
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                <EyeIcon className="h-3.5 w-3.5" />
                Khusus Owner • Read-Only
              </span>
            </div>
            <p className="text-sm text-gray-600">
              Rekap gabungan kinerja seluruh cabang secara baca-saja. Untuk input order atau perubahan data, masuk ke masing-masing cabang melalui pemilih cabang di bagian atas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleSelectPreset('month')}
              title="Atur rentang tanggal laporan gabungan secara cepat"
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                periodMode === 'month'
                  ? 'bg-pink-600 text-white border-pink-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              Bulan Ini
            </button>
            <button
              type="button"
              onClick={() => handleSelectPreset('year')}
              title="Atur rentang tanggal laporan gabungan secara cepat"
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                periodMode === 'year'
                  ? 'bg-pink-600 text-white border-pink-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              Tahun Ini
            </button>
            <button
              type="button"
              onClick={() => handleSelectPreset('all')}
              title="Atur rentang tanggal laporan gabungan secara cepat"
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                periodMode === 'all'
                  ? 'bg-pink-600 text-white border-pink-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              Semua Waktu
            </button>
            <button
              type="button"
              onClick={() =>
                void loadReport(
                  periodMode === 'all' ? '' : startDate,
                  periodMode === 'all' ? '' : endDate,
                  { forceRefresh: true }
                )
              }
              disabled={loading}
              title="Muat ulang data rekapitulasi terbaru dari seluruh cabang"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-800 border border-gray-300 disabled:opacity-50"
            >
              <ArrowPathIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Memuat...' : 'Muat Ulang'}
            </button>
          </div>
        </div>

        {/* Custom Date Range */}
        <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Dari Tanggal</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setPeriodMode('custom');
                setStartDate(e.target.value);
              }}
              className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Sampai Tanggal</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setPeriodMode('custom');
                setEndDate(e.target.value);
              }}
              className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3 text-sm text-red-700">
          <ExclamationTriangleIcon className="h-5 w-5 flex-shrink-0 mt-0.5 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {loading && !report && (
        <div className="space-y-4" role="status" aria-live="polite" aria-busy="true">
          <div className="bg-white rounded-xl border border-gray-200 p-6 text-center space-y-2">
            <div className="w-8 h-8 rounded-full border-2 border-gray-200 border-t-pink-600 animate-spin mx-auto" />
            <p className="text-sm font-semibold text-gray-800">Memuat rekap gabungan seluruh cabang...</p>
            <p className="text-xs text-gray-500">Menghitung ringkasan penjualan, pembayaran, dan pengeluaran lintas cabang.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="bg-white rounded-xl border border-gray-200 p-4 space-y-2.5 shadow-sm">
                <div className="h-3 w-28 bg-gray-200 rounded animate-pulse" />
                <div className="h-6 w-36 bg-gray-200 rounded animate-pulse" />
                <div className="h-2.5 w-24 bg-gray-100 rounded animate-pulse" />
              </div>
            ))}
          </div>
        </div>
      )}

      {loading && report && (
        <div
          role="status"
          aria-live="polite"
          className="bg-pink-50 border border-pink-200 rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-xs sm:text-sm font-medium text-pink-800"
        >
          <ArrowPathIcon className="h-4 w-4 animate-spin text-pink-600 flex-shrink-0" />
          <span>Memperbarui rekap gabungan cabang untuk periode terpilih...</span>
        </div>
      )}

      {!loading && report?.meta?.truncated && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm text-amber-800">
          <ExclamationTriangleIcon className="h-5 w-5 flex-shrink-0 mt-0.5 text-amber-600" />
          <span>
            Periode ini melebihi batas mode cadangan (50.000 data). Persempit rentang tanggal atau jalankan skrip optimasi laporan konsolidasi di Supabase SQL Editor agar perhitungan skala penuh selalu akurat tanpa batas baris.
          </span>
        </div>
      )}

      {totals && report && (
        <>
          {/* Grand Total KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div
              title="Akumulasi nilai order dari seluruh cabang pada rentang tanggal terpilih"
              className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Total Omzet Gabungan
              </p>
              <p className="mt-1 text-xl font-extrabold text-gray-900 tabular-nums">
                {formatRupiah(totals.totalSales)}
              </p>
              <p className="mt-1 text-xs text-gray-500">
                {totals.totalOrders.toLocaleString('id-ID')} order dari {totals.totalBranches} cabang
              </p>
            </div>

            <div
              title="Akumulasi dana pembayaran yang telah diterima dari seluruh cabang"
              className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Total Uang Masuk (Terbayar)
              </p>
              <p className="mt-1 text-xl font-extrabold text-emerald-700 tabular-nums">
                {formatRupiah(totals.totalPaid)}
              </p>
              <p className="mt-1 text-xs text-amber-700">
                Piutang berjalan: {formatRupiah(totals.totalReceivables)}
              </p>
            </div>

            <div
              title="Akumulasi biaya pengeluaran dari seluruh cabang pada periode terpilih"
              className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Total Pengeluaran
              </p>
              <p className="mt-1 text-xl font-extrabold text-rose-700 tabular-nums">
                {formatRupiah(totals.totalExpenses)}
              </p>
              <p className="mt-1 text-xs text-gray-500">
                Akumulasi biaya operasional seluruh cabang
              </p>
            </div>

            <div
              title="Omzet dikurangi pengeluaran operasional seluruh cabang (belum termasuk tagihan kredit pemasok & cicilan bank)"
              className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Laba Operasional (Est.)
              </p>
              <p
                className={`mt-1 text-xl font-extrabold tabular-nums ${
                  totals.netProfit >= 0 ? 'text-blue-700' : 'text-red-700'
                }`}
              >
                {formatRupiah(totals.netProfit)}
              </p>
              <p className="mt-1 text-xs text-gray-500">
                Omzet − pengeluaran opr · {totals.teamCount} tim • {totals.customerCount} pelanggan
              </p>
            </div>
          </div>

          {/* P2.4: Konsolidasi Saldo Kas Riil & Total Hutang Lintas Cabang */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div
              title="Akumulasi saldo kas riil saat ini (Kas Laci + Bank/QRIS + Titipan Owner) dari seluruh cabang"
              className="bg-emerald-50/70 rounded-xl border border-emerald-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
                  Total Kas Riil Lintas Cabang (Saat Ini)
                </p>
                <p className="mt-1 text-xl font-extrabold text-emerald-900 tabular-nums">
                  {typeof totals.totalCashBalance === 'number' ? formatRupiah(totals.totalCashBalance) : '—'}
                </p>
                <p className="mt-0.5 text-xs text-emerald-700">
                  {typeof totals.totalCashBalance === 'number'
                    ? 'Saldo riil Laci + Bank/QRIS + Titipan Owner seluruh cabang'
                    : 'Saldo kas riil memerlukan RPC saldo kas per cabang aktif'}
                </p>
              </div>
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-white/80 text-emerald-800 border border-emerald-200">
                Posisi Terkini
              </span>
            </div>

            <div
              title="Akumulasi sisa tagihan pemasok dan hutang bank/manual aktif di seluruh cabang"
              className="bg-rose-50/70 rounded-xl border border-rose-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-rose-800">
                  Total Kewajiban / Hutang Lintas Cabang
                </p>
                <p className="mt-1 text-xl font-extrabold text-rose-900 tabular-nums">
                  {formatRupiah(totals.totalDebt || 0)}
                </p>
                <p className="mt-0.5 text-xs text-rose-700">
                  Tagihan Pemasok: <strong>{formatRupiah(totals.supplierDebt || 0)}</strong> • Bank/Manual:{' '}
                  <strong>{formatRupiah(totals.manualBankDebt || 0)}</strong>
                </p>
              </div>
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-white/80 text-rose-800 border border-rose-200">
                Hutang Aktif
              </span>
            </div>
          </div>

          {/* Per-Branch Comparison Table */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-gray-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BuildingStorefrontIcon className="h-5 w-5 text-pink-600" />
                <h2 className="text-base font-bold text-gray-900">Perbandingan Kinerja per Cabang</h2>
              </div>
              <span className="text-xs text-gray-500">
                {report.branches.length} cabang terdaftar
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-sm">
                <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold">Cabang</th>
                    <th className="px-4 py-3 text-right font-semibold">Order</th>
                    <th className="px-4 py-3 text-right font-semibold">Omzet</th>
                    <th className="px-4 py-3 text-right font-semibold">Terbayar</th>
                    <th className="px-4 py-3 text-right font-semibold">Piutang</th>
                    <th className="px-4 py-3 text-right font-semibold">Pengeluaran</th>
                    <th className="px-4 py-3 text-right font-semibold">Laba Opr. (Est.)</th>
                    <th className="px-4 py-3 text-right font-semibold">Kas Riil</th>
                    <th className="px-4 py-3 text-right font-semibold">Total Hutang</th>
                    <th className="px-4 py-3 text-center font-semibold">Tim / Produk</th>
                    <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {report.branches.map((branch) => {
                    const isCurrent = activeBranchId === branch.branchId;
                    return (
                      <tr key={branch.branchId} className={isCurrent ? 'bg-pink-50/40' : 'hover:bg-gray-50'}>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-gray-900">{branch.name}</span>
                            {branch.isDefault && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-pink-100 text-pink-700">
                                PUSAT
                              </span>
                            )}
                            {!branch.isActive && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-gray-200 text-gray-600">
                                NONAKTIF
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500 mt-0.5">
                            Kode: {branch.code}
                            {branch.phone ? ` • WA: ${branch.phone}` : ''}
                          </p>
                          {branch.address && (
                            <p className="text-[11px] text-gray-400 truncate max-w-xs">{branch.address}</p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-gray-800 tabular-nums">
                          {branch.totalOrders.toLocaleString('id-ID')}
                          <div className="text-[11px] font-normal text-gray-400">
                            {branch.inProductionCount} proses
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-gray-900 tabular-nums">
                          {formatRupiah(branch.totalSales)}
                        </td>
                        <td className="px-4 py-3 text-right text-emerald-700 font-medium tabular-nums">
                          {formatRupiah(branch.totalPaid)}
                        </td>
                        <td className="px-4 py-3 text-right text-amber-700 font-medium tabular-nums">
                          {formatRupiah(branch.totalReceivables)}
                        </td>
                        <td className="px-4 py-3 text-right text-rose-700 font-medium tabular-nums">
                          {formatRupiah(branch.totalExpenses)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-bold tabular-nums ${
                            branch.netProfit >= 0 ? 'text-blue-700' : 'text-red-700'
                          }`}
                        >
                          {formatRupiah(branch.netProfit)}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-emerald-700 tabular-nums">
                          {typeof branch.totalCashBalance === 'number' ? formatRupiah(branch.totalCashBalance) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-rose-700 tabular-nums">
                          <div>{formatRupiah(branch.totalDebt || 0)}</div>
                          {(branch.totalDebt || 0) > 0 && (
                            <div className="text-[10px] font-normal text-gray-500">
                              Sup {formatRupiah(branch.supplierDebt || 0)} · Lain {formatRupiah(branch.manualBankDebt || 0)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center text-xs text-gray-600 tabular-nums">
                          {branch.teamCount} tim / {branch.productCount} produk
                        </td>
                        <td className="px-4 py-3 text-right">
                          {onSwitchBranch && (
                            <button
                              type="button"
                              disabled={isSwitchingBranch || isCurrent}
                              onClick={() => onSwitchBranch(branch.branchId)}
                              title="Tandai cabang yang sedang aktif atau beralih ke cabang tersebut untuk mengelola data"
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-60 ${
                                isCurrent
                                  ? 'bg-pink-600 text-white border-pink-600'
                                  : 'bg-white text-gray-700 border-gray-300 hover:bg-pink-50 hover:text-pink-700 hover:border-pink-300'
                              }`}
                            >
                              {isCurrent ? 'Cabang Aktif' : isSwitchingBranch ? 'Memuat...' : 'Masuk Cabang'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent Cross-Branch Orders (Read-Only) */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-gray-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-gray-900">
                20 Transaksi Terbaru Lintas Cabang (Read-Only)
              </h2>
              <span className="text-xs text-gray-500">Hanya pantauan</span>
            </div>
            {report.recentOrders.length === 0 ? (
              <div className="p-8 text-center text-sm text-gray-500">
                Belum ada transaksi pada periode yang dipilih.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                  <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold">No. Nota</th>
                      <th className="px-4 py-3 text-left font-semibold">Cabang</th>
                      <th className="px-4 py-3 text-left font-semibold">Tanggal</th>
                      <th className="px-4 py-3 text-left font-semibold">Pelanggan</th>
                      <th className="px-4 py-3 text-right font-semibold">Total</th>
                      <th className="px-4 py-3 text-center font-semibold">Pembayaran</th>
                      <th className="px-4 py-3 text-center font-semibold">Produksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {report.recentOrders.map((ord) => (
                      <tr key={`${ord.branchId}-${ord.id}`} className="hover:bg-gray-50">
                        <td className="px-4 py-2.5 font-mono font-semibold text-gray-900">{ord.id}</td>
                        <td className="px-4 py-2.5">
                          <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-semibold">
                            {ord.branchName}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-gray-600 tabular-nums">{ord.orderDate || '-'}</td>
                        <td className="px-4 py-2.5 text-gray-800">{ord.customer}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-gray-900 tabular-nums">
                          {formatRupiah(ord.totalPrice)}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-xs font-semibold ${
                              ord.paymentStatus === 'Lunas'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {ord.paymentStatus}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-center text-xs text-gray-700">
                          {ord.productionStatus}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default AllBranchesReport;
