import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  computeOwnerBusinessAnalysis,
  formatMonthLongId,
  getBusinessCurrentMonth,
  type DeltaMetric,
  type OwnerAnalyticsInput,
} from './ownerAnalyticsUtils';
import { CheckCircleIcon, ExclamationTriangleIcon } from './Icons';
import { type WasteRecord } from '../types';

interface OwnerDashboardAnalysisTabProps {
  analyticsInput: OwnerAnalyticsInput;
  wasteRecords?: WasteRecord[];
  isDemoMode?: boolean;
  isFullHistoryLoaded?: boolean;
  loadedCutoffYmd?: string;
  onLoadFullHistory?: () => Promise<{ loadedCount: number; addedCount: number; fromCache: boolean; message: string }>;
}

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(val || 0));

const formatCompactAxis = (val: number) => {
  const abs = Math.abs(val);
  if (abs >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1)}M`;
  if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}jt`;
  if (abs >= 1_000) return `${(val / 1_000).toFixed(0)}rb`;
  return `${val}`;
};

const renderGrowthLine = (delta: DeltaMetric, labelPrefix: string) => {
  if (!delta.available || delta.pct === null) {
    return (
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>{labelPrefix}</span>
        <span>{delta.unavailableReason || 'Data pembanding belum tersedia'}</span>
      </div>
    );
  }
  const positive = (delta.diff || 0) >= 0;
  return (
    <div className="flex items-center justify-between text-xs tabular-nums">
      <span className="text-slate-600">{labelPrefix}</span>
      <span className={`font-semibold ${positive ? 'text-emerald-700' : 'text-rose-700'}`}>
        {positive ? '+' : ''}
        {delta.pct.toFixed(1)}% ({positive ? '+' : ''}
        {formatCurrency(delta.diff || 0)})
      </span>
    </div>
  );
};

const OwnerDashboardAnalysisTab: React.FC<OwnerDashboardAnalysisTabProps> = ({
  analyticsInput,
  wasteRecords = [],
  isDemoMode = false,
  isFullHistoryLoaded = true,
  loadedCutoffYmd = '',
  onLoadFullHistory,
}) => {
  const defaultMonth = useMemo(() => getBusinessCurrentMonth(analyticsInput.now), [analyticsInput.now]);

  const [windowMonths, setWindowMonths] = useState<6 | 12 | 24>(12);
  const [anchorMonth, setAnchorMonth] = useState<string>(defaultMonth);
  const [includeLegacy, setIncludeLegacy] = useState<boolean>(true);
  const [productView, setProductView] = useState<'top' | 'attention'>('top');
  const [isLoadingFullHistory, setIsLoadingFullHistory] = useState(false);

  const analysis = useMemo(
    () =>
      computeOwnerBusinessAnalysis(analyticsInput, {
        windowMonths,
        anchorMonth,
        includeLegacy,
      }),
    [analyticsInput, windowMonths, anchorMonth, includeLegacy]
  );

  const isBreakdownLimitedTo30Days = useMemo(() => {
    if (isDemoMode || isFullHistoryLoaded) return false;
    const firstSeriesMonth = analysis.monthlySeries[0]?.month;
    if (!firstSeriesMonth) return true;
    return !loadedCutoffYmd || `${firstSeriesMonth}-01` < loadedCutoffYmd;
  }, [isDemoMode, isFullHistoryLoaded, loadedCutoffYmd, analysis.monthlySeries]);

  const handleLoadFullHistoryClick = async () => {
    if (!onLoadFullHistory || isLoadingFullHistory) return;
    setIsLoadingFullHistory(true);
    try {
      await onLoadFullHistory();
    } finally {
      setIsLoadingFullHistory(false);
    }
  };

  const displayedProducts =
    productView === 'top' ? analysis.topProducts : analysis.lowMarginOrMissingHppProducts;

  return (
    <div id="owner-analysis-section" className="space-y-6">
      {/* Control Bar Analisis Bisnis */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Analisis Tren &amp; Margin ({analysis.windowMonths} Bulan s/d {formatMonthLongId(analysis.latestMonth)})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Gross Margin berbasis Est. HPP Nota · Net Margin &amp; Laba Bersih berbasis Belanja Bahan &amp; Beban Riil.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {([6, 12, 24] as const).map(w => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWindowMonths(w)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    windowMonths === w
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {w} Bulan
                </button>
              ))}
            </div>

            <input
              type="month"
              value={anchorMonth}
              onChange={e => setAnchorMonth(e.target.value)}
              aria-label="Bulan Acuan Analisis"
              className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white"
            />

            <label className="inline-flex items-center gap-2 px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                checked={includeLegacy}
                onChange={e => setIncludeLegacy(e.target.checked)}
                className="rounded border-slate-300 text-pink-600 focus:ring-pink-500"
              />
              <span>Gabungkan Data Legacy</span>
            </label>
          </div>
        </div>
      </div>

      {/* 4 Kartu Pertumbuhan, Margin & Order */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Pertumbuhan Omzet MoM & YoY */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
          <p className="text-xs font-semibold text-slate-500">
            Pertumbuhan Omzet ({formatMonthLongId(analysis.latestMonth)})
          </p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums">
            {formatCurrency(analysis.growth.latestMonthRevenue)}
          </p>
          <div className="space-y-1 pt-2 border-t border-slate-100">
            {renderGrowthLine(analysis.growth.momRevenue, 'MoM (vs bulan lalu)')}
            {renderGrowthLine(analysis.growth.yoyRevenue, 'YoY (vs tahun lalu)')}
          </div>
        </div>

        {/* Pertumbuhan Laba MoM & YoY */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
          <p className="text-xs font-semibold text-slate-500">
            Pertumbuhan Laba Bersih ({formatMonthLongId(analysis.latestMonth)})
          </p>
          <p
            className={`text-2xl font-bold tabular-nums ${
              analysis.growth.latestMonthProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {formatCurrency(analysis.growth.latestMonthProfit)}
          </p>
          <div className="space-y-1 pt-2 border-t border-slate-100">
            {renderGrowthLine(analysis.growth.momProfit, 'MoM (vs bulan lalu)')}
            {renderGrowthLine(analysis.growth.yoyProfit, 'YoY (vs tahun lalu)')}
          </div>
        </div>

        {/* Gross Margin & Net Margin */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
          <p className="text-xs font-semibold text-slate-500">
            Gross Margin (HPP) vs Net Margin ({analysis.windowMonths} Bln)
          </p>
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {analysis.margins.grossMarginPct.toFixed(1)}%
              </span>
              <span className="text-xs text-slate-500 ml-1.5">Gross (HPP)</span>
            </div>
            <div className="text-right">
              <span
                className={`text-lg font-bold tabular-nums ${
                  analysis.margins.netMarginCombinedPct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {analysis.margins.netMarginCombinedPct.toFixed(1)}%
              </span>
              <span className="text-xs text-slate-500 ml-1">Net (Riil)</span>
            </div>
          </div>
          <div className="space-y-1 pt-2 border-t border-slate-100 text-[11px] text-slate-600 tabular-nums">
            <div className="flex justify-between">
              <span>Basis HPP Snapshot Order</span>
              <span className="font-semibold text-slate-800">
                {analysis.margins.hppSnapshotCoveragePct.toFixed(0)}%
              </span>
            </div>
            <div className="flex justify-between">
              <span>Est. HPP Master Saat Ini</span>
              <span className="font-semibold text-amber-700">
                {analysis.margins.hppMasterFallbackCoveragePct.toFixed(0)}%
              </span>
            </div>
            <p className="text-[10px] text-slate-400">
              Estimasi Master HPP bukan HPP historis aktual; order baru otomatis merekam costSnapshot.
            </p>
          </div>
        </div>

        {/* Tren Order & AOV (Sistem Only) */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
          <p className="text-xs font-semibold text-slate-500">
            Order &amp; Rata-Rata Nilai Order (Sistem)
          </p>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-2xl font-bold text-slate-900 tabular-nums">
              {formatCurrency(analysis.growth.windowAov)}
            </p>
            <span className="text-xs font-semibold text-slate-600 tabular-nums">
              {analysis.growth.windowOrderCount.toLocaleString('id-ID')} order
            </span>
          </div>
          <div className="space-y-1 pt-2 border-t border-slate-100">
            {renderGrowthLine(analysis.growth.momAov, 'AOV Bln Ini (MoM)')}
            {analysis.growth.momOrderCount.available && analysis.growth.momOrderCount.pct !== null ? (
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="text-slate-600">Jumlah Order (MoM)</span>
                <span
                  className={`font-semibold ${
                    (analysis.growth.momOrderCount.diff || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {(analysis.growth.momOrderCount.diff || 0) >= 0 ? '+' : ''}
                  {analysis.growth.momOrderCount.pct.toFixed(1)}% ({analysis.growth.momOrderCount.current} nota)
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Jumlah Order (MoM)</span>
                <span>Data pembanding belum tersedia</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Rekonsiliasi Belanja Bahan Gelondongan vs HPP Bahan Terpakai (P1.1) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-slate-900">
              Rekonsiliasi Belanja Bahan Riil vs HPP Bahan Terpakai ({analysis.windowMonths} Bulan)
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Meredam distorsi &ldquo;rugi palsu&rdquo; saat beli roll/tinta gelondongan besar &amp; &ldquo;untung palsu&rdquo; saat memakai sisa stok bulan lalu.
            </p>
          </div>
          {isBreakdownLimitedTo30Days && (
            <div className="flex items-center gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
              <span>Belanja bahan memakai rekap penuh, sedangkan Est. HPP baru membaca data termuat (sejak {loadedCutoffYmd || '30 hr terakhir'}).</span>
              {onLoadFullHistory && (
                <button
                  type="button"
                  disabled={isLoadingFullHistory}
                  onClick={handleLoadFullHistoryClick}
                  className="font-semibold text-amber-950 underline hover:text-amber-700 disabled:opacity-50 whitespace-nowrap"
                >
                  {isLoadingFullHistory ? 'Memuat...' : 'Muat Riwayat Penuh'}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 text-xs tabular-nums">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
            <p className="text-slate-500 font-medium">Belanja Bahan Riil (Lunas + Faktur)</p>
            <p className="text-base font-bold text-slate-900 mt-1">
              {formatCurrency(analysis.margins.materialSpendTotal)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Lunas {formatCurrency(analysis.margins.lunasMaterialPurchases)} · Tempo {formatCurrency(analysis.margins.creditSupplierInvoices)}
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
            <div className="flex items-center justify-between gap-1.5">
              <p className="text-slate-500 font-medium">Est. HPP Bahan Terpakai (Order)</p>
              {isBreakdownLimitedTo30Days && (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold whitespace-nowrap">
                  Basis 30 hr
                </span>
              )}
            </div>
            <p className="text-base font-bold text-indigo-700 mt-1">
              {formatCurrency(analysis.margins.estimatedHpp)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Cakupan snapshot {analysis.margins.hppSnapshotCoveragePct.toFixed(0)}% · Master {analysis.margins.hppMasterFallbackCoveragePct.toFixed(0)}%
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
            <div className="flex items-center justify-between gap-1.5">
              <p className="text-slate-500 font-medium">Selisih Belanja vs HPP Terpakai</p>
              {isBreakdownLimitedTo30Days && (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold whitespace-nowrap">
                  Parsial
                </span>
              )}
            </div>
            <p
              className={`text-base font-bold mt-1 ${
                analysis.margins.materialSpendVsHppDiff >= 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {analysis.margins.materialSpendVsHppDiff >= 0 ? '+' : ''}
              {formatCurrency(analysis.margins.materialSpendVsHppDiff)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isBreakdownLimitedTo30Days
                ? `HPP baru terhitung sejak ${loadedCutoffYmd || '30 hr terakhir'}; muat riwayat penuh untuk bandingkan ${analysis.windowMonths} bln.`
                : analysis.margins.materialSpendVsHppDiff > 0
                ? 'Belanja > HPP: stok bertambah atau indikasi waste cetak'
                : analysis.margins.materialSpendVsHppDiff < 0
                ? 'Belanja < HPP: produksi memakai stok belanja sebelumnya'
                : 'Seimbang antara belanja bahan dan HPP terpakai'}
            </p>
          </div>

          <div className="bg-indigo-50/50 border border-indigo-200 rounded-lg p-3">
            <div className="flex items-center justify-between gap-1.5">
              <p className="text-indigo-900 font-medium">Laba Basis HPP vs Basis Belanja</p>
              {isBreakdownLimitedTo30Days && (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold whitespace-nowrap">
                  HPP 30 hr
                </span>
              )}
            </div>
            <p
              className={`text-base font-bold mt-1 ${
                analysis.margins.hppNormalizedCombinedProfit >= 0 ? 'text-indigo-700' : 'text-rose-700'
              }`}
            >
              {formatCurrency(analysis.margins.hppNormalizedCombinedProfit)}
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5">
              Basis Belanja Riil (Tutup Buku): <strong>{formatCurrency(analysis.margins.netProfitCombined)}</strong>
            </p>
          </div>
        </div>

        {(() => {
          const seriesMonths = new Set(analysis.monthlySeries.map(m => m.month));
          const inWindowWaste = wasteRecords.filter(w => seriesMonths.has((w.date || '').slice(0, 7)));
          if (inWindowWaste.length === 0) return null;
          const totalWasteLoss = inWindowWaste.reduce((sum, w) => sum + Number(w.estimatedLoss || 0), 0);
          return (
            <p className="text-[11px] text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5 tabular-nums">
              Log Waste / Reprint ({analysis.windowMonths} Bulan): <strong>{inWindowWaste.length} kejadian</strong> dengan estimasi rugi bahan <strong>{formatCurrency(totalWasteLoss)}</strong> (tercatat di Inventori &rarr; Waste / Reprint).
            </p>
          );
        })()}

        {analysis.margins.capexAssetPurchases > 0 && (
          <p className="text-[11px] text-sky-800 bg-sky-50 border border-sky-200 rounded-lg px-3 py-1.5 tabular-nums">
            Catatan CapEx: Pembelian aset mesin sebesar <strong>{formatCurrency(analysis.margins.capexAssetPurchases)}</strong> dalam periode ini tercatat sebagai investasi aset (memotong kas, tidak membebani laba operasional).
          </p>
        )}
      </div>

      {/* Grafik Utama 6–12/24 Bulan: Omzet & Laba + Tren Cash Flow */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Grafik Omzet (System vs Legacy) & Laba Bersih */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h4 className="text-sm font-bold text-slate-900">
              Tren Omzet &amp; Laba Bersih ({analysis.windowMonths} Bulan)
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Memisahkan omzet Transaksi Sistem vs Rekap Legacy dengan garis estimasi Laba Bersih bulanan.
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={analysis.monthlySeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                <YAxis tickFormatter={formatCompactAxis} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={52} />
                <Tooltip
                  formatter={(val: unknown, name: unknown) => [formatCurrency(Number(val || 0)), String(name || '')]}
                  contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="systemRevenue" name="Omzet Sistem" stackId="rev" fill="#db2777" radius={[3, 3, 0, 0]} />
                {analysis.includeLegacy && (
                  <Bar dataKey="legacyRevenue" name="Omzet Legacy" stackId="rev" fill="#94a3b8" radius={[3, 3, 0, 0]} />
                )}
                <Line type="monotone" dataKey="netProfit" name="Laba Bersih" stroke="#059669" strokeWidth={2.2} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Grafik Tren Cash Flow (Transaksi Sistem) */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h4 className="text-sm font-bold text-slate-900">
              Tren Cash Flow Bulanan (Transaksi Sistem)
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Kas masuk berdasarkan tanggal bayar riil (DP &amp; pelunasan) vs kas keluar (operasional, supplier, cicilan, tarik owner).
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={analysis.monthlySeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                <YAxis tickFormatter={formatCompactAxis} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={52} />
                <Tooltip
                  formatter={(val: unknown, name: unknown) => [formatCurrency(Number(val || 0)), String(name || '')]}
                  contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="cashInflow" name="Kas Masuk" fill="#10b981" radius={[3, 3, 0, 0]} />
                <Bar dataKey="cashOutflow" name="Kas Keluar" fill="#f43f5e" radius={[3, 3, 0, 0]} />
                <Line type="monotone" dataKey="netCashFlow" name="Net Cash Flow" stroke="#0f172a" strokeWidth={2} dot={{ r: 2.5 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Grafik Piutang/Utang + Tren Order/AOV */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h4 className="text-sm font-bold text-slate-900">
              Perkembangan Piutang Tertagih &amp; Beban Faktur Supplier
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Memantau seberapa cepat piutang periode tertagih vs penerbitan tagihan baru &amp; pembayaran hutang.
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analysis.monthlySeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                <YAxis tickFormatter={formatCompactAxis} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={52} />
                <Tooltip
                  formatter={(val: unknown, name: unknown) => [formatCurrency(Number(val || 0)), String(name || '')]}
                  contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="receivablesIssued" name="Tagihan Terbit" fill="#6366f1" radius={[3, 3, 0, 0]} />
                <Bar dataKey="receivablesCollected" name="Piutang Tertagih" fill="#0ea5e9" radius={[3, 3, 0, 0]} />
                <Bar dataKey="supplierBillsIssued" name="Faktur Supplier" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                <Bar dataKey="debtPaymentsOut" name="Bayar Utang" fill="#475569" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h4 className="text-sm font-bold text-slate-900">
              Tren Jumlah Order &amp; Average Order Value (Sistem)
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Mengukur apakah pertumbuhan omzet berasal dari jumlah transaksi atau nilai belanja per nota.
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={analysis.monthlySeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={38} />
                <YAxis yAxisId="right" orientation="right" tickFormatter={formatCompactAxis} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={52} />
                <Tooltip
                  formatter={(val: unknown, name: unknown) => {
                    const n = String(name || '');
                    return n.includes('AOV') ? [formatCurrency(Number(val || 0)), n] : [`${Number(val || 0)} order`, n];
                  }}
                  contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar yAxisId="left" dataKey="orderCount" name="Jumlah Order" fill="#ec4899" radius={[3, 3, 0, 0]} maxBarSize={28} />
                <Line yAxisId="right" type="monotone" dataKey="aov" name="AOV (Rata-rata Nota)" stroke="#1d4ed8" strokeWidth={2.2} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Working Capital (Tanpa Persediaan) & Posisi Piutang/Utang */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                Working Capital (Tanpa Nilai Persediaan)
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Aset Lancar (Kas + Piutang Aktif) dikurangi Kewajiban Jangka Pendek (Utang Pemasok + Hak Owner).
              </p>
            </div>
            <p
              className={`text-xl font-bold tabular-nums whitespace-nowrap ${
                analysis.workingCapital.workingCapitalExclInventory >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatCurrency(analysis.workingCapital.workingCapitalExclInventory)}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs tabular-nums">
            <div className="space-y-1.5">
              <p className="font-semibold text-slate-700">Aset Lancar Terhitung</p>
              <div className="flex justify-between text-slate-600">
                <span>Kas Likuid Toko</span>
                <span className="font-semibold text-slate-900">{formatCurrency(analysis.workingCapital.liquidCash)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Piutang Aktif</span>
                <span className="font-semibold text-slate-900">{formatCurrency(analysis.workingCapital.activeReceivables)}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-100 font-bold text-slate-900">
                <span>Subtotal</span>
                <span>{formatCurrency(analysis.workingCapital.currentAssetsExclInventory)}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="font-semibold text-slate-700">Kewajiban Lancar</p>
              <div className="flex justify-between text-slate-600">
                <span>Utang Pemasok</span>
                <span className="font-semibold text-slate-900">{formatCurrency(analysis.workingCapital.supplierDebt)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Gaji/Bonus Owner</span>
                <span className="font-semibold text-slate-900">{formatCurrency(analysis.workingCapital.ownerObligations)}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-100 font-bold text-slate-900">
                <span>Subtotal</span>
                <span>{formatCurrency(analysis.workingCapital.shortTermLiabilities)}</span>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            {analysis.workingCapital.note}
          </p>
        </div>

        <div className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="border-b border-slate-200 pb-3">
            <h4 className="text-sm font-bold text-slate-900">Kesehatan Kolektibilitas Piutang &amp; Utang</h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Ringkasan posisi saldo piutang dan komposisi kewajiban usaha saat ini.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs tabular-nums">
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Kolektibilitas ({analysis.windowMonths} Bln)</p>
              <p className="text-lg font-bold text-slate-900 mt-1">
                {analysis.receivablesAndDebts.collectionRatePct.toFixed(1)}%
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Piutang Jatuh Tempo</p>
              <p
                className={`text-lg font-bold mt-1 ${
                  analysis.receivablesAndDebts.overdueReceivables > 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {formatCurrency(analysis.receivablesAndDebts.overdueReceivables)}
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Rasio Kas : Total Utang</p>
              <p className="text-lg font-bold text-slate-900 mt-1">
                {analysis.receivablesAndDebts.cashToDebtRatio !== null
                  ? `${analysis.receivablesAndDebts.cashToDebtRatio.toFixed(2)}x`
                  : 'Bebas Utang'}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums pt-1">
            <div>
              <p className="text-slate-500">Utang Pemasok</p>
              <p className="font-semibold text-slate-800">{formatCurrency(analysis.receivablesAndDebts.activeSupplierDebt)}</p>
            </div>
            <div>
              <p className="text-slate-500">Pinjaman Bank</p>
              <p className="font-semibold text-slate-800">{formatCurrency(analysis.receivablesAndDebts.activeBankLoans)}</p>
            </div>
            <div>
              <p className="text-slate-500">Hutang Manual Lain</p>
              <p className="font-semibold text-slate-800">{formatCurrency(analysis.receivablesAndDebts.manualOtherDebts)}</p>
            </div>
            <div>
              <p className="text-slate-500">Order Antrian</p>
              <p className="font-semibold text-amber-700">{formatCurrency(analysis.receivablesAndDebts.unprocessedOrdersAmount)}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Analisis Produk & Analisis Biaya */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Tabel Analisis Produk */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900">Analisis Produk (Transaksi Sistem)</h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Menggunakan costSnapshot per item bila tersedia, atau estimasi HPP Data Master saat ini.
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setProductView('top')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap ${
                  productView === 'top' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Omzet Tertinggi ({analysis.topProducts.length})
              </button>
              <button
                type="button"
                onClick={() => setProductView('attention')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap ${
                  productView === 'attention' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Perlu Cek HPP/Margin ({analysis.lowMarginOrMissingHppProducts.length})
              </button>
            </div>
          </div>

          {isBreakdownLimitedTo30Days && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              <span>
                Rincian item membaca data 30 hari termuat{loadedCutoffYmd ? ` (sejak ${loadedCutoffYmd})` : ''}; tren &amp; total bulanan di atas sudah memakai rekap server penuh.
              </span>
              {onLoadFullHistory && (
                <button
                  type="button"
                  disabled={isLoadingFullHistory}
                  onClick={handleLoadFullHistoryClick}
                  className="font-semibold underline hover:text-amber-950 disabled:opacity-50 whitespace-nowrap"
                >
                  {isLoadingFullHistory ? 'Memuat...' : 'Muat Riwayat Penuh'}
                </button>
              )}
            </div>
          )}

          {displayedProducts.length === 0 ? (
            <div className="border border-dashed border-slate-200 rounded-lg py-8 text-center text-xs text-slate-500">
              {productView === 'top'
                ? 'Belum ada data produk sistem dalam rentang periode ini.'
                : 'Semua produk terjual sudah memiliki HPP dan margin sehat (>= 25%).'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-slate-600 text-left">
                    <th className="py-2 px-2.5 font-semibold">Produk</th>
                    <th className="py-2 px-2.5 font-semibold text-right">Order</th>
                    <th className="py-2 px-2.5 font-semibold text-right">Omzet</th>
                    <th className="py-2 px-2.5 font-semibold text-right">Est. HPP</th>
                    <th className="py-2 px-2.5 font-semibold text-right">Margin</th>
                    <th className="py-2 px-2.5 font-semibold">Sumber HPP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 tabular-nums">
                  {displayedProducts.map(p => (
                    <tr key={`${p.productId ?? 'u'}-${p.productName}`} className="hover:bg-slate-50">
                      <td className="py-2 px-2.5">
                        <p className="font-semibold text-slate-800">{p.productName}</p>
                        <p className="text-[11px] text-slate-500">
                          {p.categoryName} · {p.revenueSharePct.toFixed(1)}% omzet
                        </p>
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-700">{p.orderCount}</td>
                      <td className="py-2 px-2.5 text-right font-semibold text-slate-900">
                        {formatCurrency(p.netRevenue)}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-600">
                        {p.hasMissingHpp && p.estimatedCost === 0 ? (
                          <span className="text-amber-700 font-semibold">Belum diset</span>
                        ) : (
                          formatCurrency(p.estimatedCost)
                        )}
                      </td>
                      <td
                        className={`py-2 px-2.5 text-right font-semibold ${
                          p.hasMissingHpp
                            ? 'text-amber-700'
                            : p.marginPct >= 30
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {p.marginPct.toFixed(1)}%
                      </td>
                      <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">
                        {p.snapshotItemCount > 0 && p.masterFallbackItemCount === 0
                          ? 'Snapshot'
                          : p.snapshotItemCount > 0
                          ? `Mix (${p.snapshotItemCount}S/${p.masterFallbackItemCount}M)`
                          : 'Master Est.'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Tabel Analisis Biaya */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900">Analisis Struktur Biaya</h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Total beban periode: <strong className="tabular-nums text-slate-800">{formatCurrency(analysis.totalPeriodCosts)}</strong>
              </p>
            </div>
          </div>

          {isBreakdownLimitedTo30Days && (
            <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              Rincian kategori biaya membaca transaksi 30 hari termuat{loadedCutoffYmd ? ` (sejak ${loadedCutoffYmd})` : ''}.
            </p>
          )}

          {analysis.expenseBreakdown.length === 0 ? (
            <div className="border border-dashed border-slate-200 rounded-lg py-8 text-center text-xs text-slate-500">
              Belum ada catatan beban dalam rentang periode ini.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-96">
              <table className="min-w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-slate-600 text-left">
                    <th className="py-2 px-2.5 font-semibold">Kategori Biaya</th>
                    <th className="py-2 px-2.5 font-semibold text-right">Nominal</th>
                    <th className="py-2 px-2.5 font-semibold text-right">% Biaya</th>
                    <th className="py-2 px-2.5 font-semibold text-right">MoM</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 tabular-nums">
                  {analysis.expenseBreakdown.map(row => (
                    <tr key={row.category} className="hover:bg-slate-50">
                      <td className="py-2 px-2.5">
                        <p className="font-semibold text-slate-800">{row.category}</p>
                        <p className="text-[11px] text-slate-500">
                          {row.sourceLabel} · {row.shareOfRevenuePct.toFixed(1)}% omzet
                        </p>
                      </td>
                      <td className="py-2 px-2.5 text-right font-semibold text-slate-900">
                        {formatCurrency(row.amount)}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-600">
                        {row.shareOfTotalCostPct.toFixed(1)}%
                      </td>
                      <td
                        className={`py-2 px-2.5 text-right font-semibold ${
                          row.momPct === null
                            ? 'text-slate-400 font-normal'
                            : row.momPct > 15
                            ? 'text-rose-700'
                            : row.momPct < 0
                            ? 'text-emerald-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {row.momPct === null
                          ? '—'
                          : `${row.momPct >= 0 ? '+' : ''}${row.momPct.toFixed(0)}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Insight & Rekomendasi Tindakan Bisnis */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div>
          <h4 className="text-sm font-bold text-slate-900">Insight &amp; Peringatan Bisnis</h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Kesimpulan otomatis berbasis perbandingan omzet, arus kas, piutang, kelengkapan HPP, dan lonjakan beban.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {analysis.insights.map(item => {
            const tone =
              item.severity === 'critical'
                ? 'bg-rose-50 border-rose-200 text-rose-950'
                : item.severity === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : item.severity === 'positive'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-slate-50 border-slate-200 text-slate-900';
            return (
              <div key={item.id} className={`border rounded-xl p-4 space-y-1.5 ${tone}`}>
                <div className="flex items-start gap-2">
                  {item.severity === 'positive' ? (
                    <CheckCircleIcon className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <ExclamationTriangleIcon className="h-4 w-4 shrink-0 mt-0.5" />
                  )}
                  <p className="text-xs font-bold">{item.title}</p>
                </div>
                <p className="text-xs opacity-90 pl-6">{item.observation}</p>
                <p className="text-xs font-semibold pl-6 pt-0.5">
                  Rekomendasi: <span className="font-normal">{item.action}</span>
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default OwnerDashboardAnalysisTab;
