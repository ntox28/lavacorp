import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  computeOwnerExecutiveSummary,
  formatMonthLongId,
  formatYmdId,
  getBusinessCurrentMonth,
  getBusinessTodayYmd,
  type ComparisonMode,
  type DeltaMetric,
  type OwnerAnalyticsInput,
  type SummaryPeriodScope,
} from './ownerAnalyticsUtils';
import {
  CalendarDaysIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  ChartBarIcon,
  SparklesIcon,
} from './Icons';
import type { WasteRecord } from '../types';
import OwnerNalaAnalystModal from './OwnerNalaAnalystModal';
import {
  TENANT_AI_SETTINGS_EVENT,
  fetchTenantAiSettings,
  getCachedTenantAiSettings,
  type EffectiveAiAccessStatus,
} from '../src/utils/branchChatAi';
import {
  deriveTenantAiLabels,
  normalizeTenantAiSettings,
  type TenantAiSettings,
} from '../shared/tenantAiTypes';

export type OwnerDashboardTabNavigateKey =
  | 'overview'
  | 'analytics'
  | 'summary'
  | 'closing'
  | 'assetsDebts'
  | 'transactions';

export interface OwnerCumulativeRecapData {
  totalCapitalInjected: number;
  totalOwnerBonusAndPrive: number;
  totalStoreLiquidCash: number;
  netWorth: number;
  totalAllAssets: number;
  totalAllDebts: number;
}

interface OwnerDashboardOverviewTabProps {
  analyticsInput: OwnerAnalyticsInput;
  selectedMonth: string;
  onChangeSelectedMonth: (ym: string) => void;
  accessibleTabKeys: OwnerDashboardTabNavigateKey[];
  onNavigateTab: (tab: OwnerDashboardTabNavigateKey) => void;
  onNavigateToCashFlow?: () => void;
  cumulativeRecap?: OwnerCumulativeRecapData;
  dataSourceLabel?: string;
  isLoadingServerSummary?: boolean;
  onRefreshServerSummary?: () => void;
  monthlyMachineDepreciation?: number;
  monthlyPrintheadReserve?: number;
  isDemoMode?: boolean;
  isTenantOwner?: boolean;
  activeBranchId?: string | null;
  activeBranchName?: string;
  storeName?: string;
  ownerName?: string;
  wasteRecords?: WasteRecord[];
  getAccessToken?: () => Promise<string | null>;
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

const renderDeltaBadge = (delta: DeltaMetric, compLabel: string) => {
  if (!delta.available) {
    return (
      <p className="text-xs text-slate-500 mt-2">
        {delta.unavailableReason || 'Data pembanding belum tersedia'}
      </p>
    );
  }
  if (delta.pct === null) {
    return (
      <p className="text-xs text-slate-500 mt-2 tabular-nums">
        {delta.unavailableReason || 'Data pembanding belum tersedia'} · vs {compLabel}
      </p>
    );
  }
  const isPositive = (delta.diff || 0) >= 0;
  const sign = isPositive ? '+' : '';
  return (
    <p
      className={`text-xs font-semibold mt-2 tabular-nums ${
        isPositive ? 'text-emerald-700' : 'text-rose-700'
      }`}
    >
      {sign}
      {delta.pct.toFixed(1)}% ({sign}
      {formatCurrency(delta.diff || 0)})
      <span className="font-normal text-slate-500 ml-1">vs {compLabel}</span>
    </p>
  );
};

const OwnerDashboardOverviewTab: React.FC<OwnerDashboardOverviewTabProps> = ({
  analyticsInput,
  selectedMonth,
  onChangeSelectedMonth,
  accessibleTabKeys,
  onNavigateTab,
  onNavigateToCashFlow,
  cumulativeRecap,
  dataSourceLabel,
  isLoadingServerSummary = false,
  onRefreshServerSummary,
  monthlyMachineDepreciation = 0,
  monthlyPrintheadReserve = 0,
  isDemoMode = false,
  isTenantOwner = false,
  activeBranchId = null,
  activeBranchName,
  storeName,
  ownerName,
  wasteRecords = [],
  getAccessToken,
  isFullHistoryLoaded = true,
  loadedCutoffYmd = '',
  onLoadFullHistory,
}) => {
  const todayYmd = useMemo(() => getBusinessTodayYmd(analyticsInput.now), [analyticsInput.now]);
  const defaultMonth = useMemo(() => getBusinessCurrentMonth(analyticsInput.now), [analyticsInput.now]);

  const [scope, setScope] = useState<SummaryPeriodScope>('selected_month');
  const [selectedYear, setSelectedYear] = useState<string>(() => todayYmd.slice(0, 4));
  const [customStartDate, setCustomStartDate] = useState<string>(() => `${todayYmd.slice(0, 7)}-01`);
  const [customEndDate, setCustomEndDate] = useState<string>(todayYmd);
  const [compareMode, setCompareMode] = useState<ComparisonMode>('mom');
  const [isNalaModalOpen, setIsNalaModalOpen] = useState(false);
  const [tenantAiSettings, setTenantAiSettings] = useState<TenantAiSettings>(() =>
    getCachedTenantAiSettings(isDemoMode)
  );
  const [tenantAiAccess, setTenantAiAccess] = useState<EffectiveAiAccessStatus | null>(null);

  useEffect(() => {
    setTenantAiSettings(getCachedTenantAiSettings(isDemoMode));
    let cancelled = false;

    if (isTenantOwner && !isDemoMode) {
      void fetchTenantAiSettings({ isDemoMode: false, getAccessToken }).then((res) => {
        if (cancelled) return;
        setTenantAiSettings(res.settings);
        setTenantAiAccess(res.access);
      });
    } else {
      setTenantAiAccess(null);
    }

    const handleTenantAiEvent = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (detail?.settings) {
        setTenantAiSettings(normalizeTenantAiSettings(detail.settings));
      }
      if (detail?.access) {
        setTenantAiAccess(detail.access);
      }
    };

    window.addEventListener(TENANT_AI_SETTINGS_EVENT, handleTenantAiEvent);
    return () => {
      cancelled = true;
      window.removeEventListener(TENANT_AI_SETTINGS_EVENT, handleTenantAiEvent);
    };
  }, [isTenantOwner, isDemoMode, getAccessToken]);

  const tenantAiLabels = useMemo(
    () => deriveTenantAiLabels(tenantAiSettings.baseName),
    [tenantAiSettings.baseName]
  );

  const canShowOwnerAnalyst = Boolean(
    isTenantOwner &&
      !isDemoMode &&
      tenantAiSettings.modules.ownerAnalyst &&
      !tenantAiAccess?.isForceDisabled
  );

  useEffect(() => {
    if (!canShowOwnerAnalyst && isNalaModalOpen) {
      setIsNalaModalOpen(false);
    }
  }, [canShowOwnerAnalyst, isNalaModalOpen]);

  const availableYears = useMemo(() => {
    const yrs = new Set<string>([todayYmd.slice(0, 4)]);
    analyticsInput.allOrders.forEach(o => {
      if (o.orderDate && /^\d{4}/.test(o.orderDate)) yrs.add(o.orderDate.slice(0, 4));
    });
    analyticsInput.legacyMonthlyIncomes.forEach(l => {
      if (l.month_date && /^\d{4}/.test(l.month_date)) yrs.add(l.month_date.slice(0, 4));
    });
    analyticsInput.legacyMonthlyExpenses.forEach(l => {
      if (l.month_date && /^\d{4}/.test(l.month_date)) yrs.add(l.month_date.slice(0, 4));
    });
    if (analyticsInput.serverMonthlySummary?.ok && Array.isArray(analyticsInput.serverMonthlySummary.months)) {
      analyticsInput.serverMonthlySummary.months.forEach(row => {
        if (!row || typeof row.month !== 'string' || !/^\d{4}-\d{2}$/.test(row.month)) return;
        const hasActivity =
          Number(row.systemRevenue || 0) > 0 ||
          Number(row.legacyRevenue || 0) > 0 ||
          Number(row.orderCount || 0) > 0 ||
          Number(row.otherOperationalExpenses || 0) > 0 ||
          Number(row.lunasMaterialPurchases || 0) > 0 ||
          Number(row.creditSupplierInvoices || 0) > 0 ||
          Number(row.legacyExpense || 0) > 0;
        if (hasActivity) yrs.add(row.month.slice(0, 4));
      });
    }
    return Array.from(yrs).sort((a, b) => b.localeCompare(a));
  }, [
    analyticsInput.allOrders,
    analyticsInput.legacyMonthlyIncomes,
    analyticsInput.legacyMonthlyExpenses,
    analyticsInput.serverMonthlySummary,
    todayYmd,
  ]);

  const summary = useMemo(
    () =>
      computeOwnerExecutiveSummary(analyticsInput, {
        scope,
        selectedMonth: selectedMonth || defaultMonth,
        selectedYear,
        customStartDate,
        customEndDate,
        compareMode:
          scope === 'selected_year' && compareMode === 'mom'
            ? 'yoy'
            : scope === 'custom_range' && compareMode === 'mom'
            ? 'prev_period'
            : compareMode,
      }),
    [analyticsInput, scope, selectedMonth, defaultMonth, selectedYear, customStartDate, customEndDate, compareMode]
  );

  const canGoAnalytics = accessibleTabKeys.includes('analytics');
  const canGoClosing = accessibleTabKeys.includes('closing');

  const [isLoadingFullHistory, setIsLoadingFullHistory] = useState(false);

  const isHppLimitedTo30Days = useMemo(() => {
    if (isDemoMode || isFullHistoryLoaded) return false;
    const startYmd = summary.period.startYmd;
    return !loadedCutoffYmd || (Boolean(startYmd) && startYmd < loadedCutoffYmd);
  }, [isDemoMode, isFullHistoryLoaded, loadedCutoffYmd, summary.period.startYmd]);

  const handleLoadFullHistoryClick = async () => {
    if (!onLoadFullHistory || isLoadingFullHistory) return;
    setIsLoadingFullHistory(true);
    try {
      await onLoadFullHistory();
    } finally {
      setIsLoadingFullHistory(false);
    }
  };

  const monthlyProvisionTotal = Math.max(0, Number(monthlyMachineDepreciation || 0)) + Math.max(0, Number(monthlyPrintheadReserve || 0));
  const periodProvisionMonths =
    scope === 'selected_month'
      ? 1
      : Math.max(1, summary.period.fullCoveredMonths.size || 1);
  const periodProvisionAmount = monthlyProvisionTotal * periodProvisionMonths;
  const profitAfterProvision = summary.profit.estimatedNetProfit - periodProvisionAmount;

  return (
    <div className="space-y-6">
      {/* Filter Periode & Pembanding */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Ringkasan &amp; Rekap Eksekutif
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Periode: <strong className="text-slate-700">{summary.period.label}</strong>
              {summary.period.comparisonRange.available && (
                <> · Pembanding: {summary.period.comparisonRange.label}</>
              )}
              {' · '}Cut-off 07:00 WIB (UTC)
              {dataSourceLabel ? ` · ${dataSourceLabel}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canShowOwnerAnalyst && (
              <button
                type="button"
                onClick={() => setIsNalaModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 text-xs font-semibold shadow-sm whitespace-nowrap transition-colors"
                title={`Buka ${tenantAiLabels.ownerAnalystTitle} untuk membaca ringkasan strategi, prioritas aksi & mentor bisnis`}
              >
                <SparklesIcon className="h-3.5 w-3.5" />
                <span>{tenantAiLabels.ownerAnalystTitle}</span>
              </button>
            )}
            {onRefreshServerSummary && (
              <button
                type="button"
                disabled={isLoadingServerSummary}
                onClick={onRefreshServerSummary}
                className="px-2.5 py-1.5 border border-slate-300 bg-white text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                title="Muat ulang ringkasan bulanan & kumulatif ringan dari server"
              >
                {isLoadingServerSummary ? 'Menyegarkan...' : 'Segarkan Rekap'}
              </button>
            )}
            {onNavigateToCashFlow && (
              <button
                type="button"
                onClick={onNavigateToCashFlow}
                className="px-3 py-1.5 border border-cyan-300 bg-cyan-50 text-cyan-800 rounded-lg text-xs font-semibold hover:bg-cyan-100 whitespace-nowrap"
              >
                Buka Buku Kas (Arus Kas) →
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          {/* Scope Selector */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'selected_month', label: 'Bulan Dipilih' },
                  { id: 'selected_year', label: 'Tahun' },
                  { id: 'custom_range', label: 'Rentang Tanggal' },
                  { id: 'all_time', label: 'Semua Periode' },
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setScope(opt.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    scope === opt.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {scope === 'selected_month' && (
              <input
                type="month"
                value={selectedMonth}
                onChange={e => onChangeSelectedMonth(e.target.value)}
                aria-label="Pilih Bulan Ringkasan"
                className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:ring-2 focus:ring-pink-500"
              />
            )}

            {scope === 'selected_year' && (
              <select
                value={selectedYear}
                onChange={e => setSelectedYear(e.target.value)}
                aria-label="Pilih Tahun Ringkasan"
                className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:ring-2 focus:ring-pink-500"
              >
                {availableYears.map(yr => (
                  <option key={yr} value={yr}>
                    Tahun {yr}
                  </option>
                ))}
              </select>
            )}

            {scope === 'custom_range' && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={customStartDate}
                  onChange={e => setCustomStartDate(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-800"
                />
                <span className="text-slate-400">s/d</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={e => setCustomEndDate(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-800"
                />
              </div>
            )}
          </div>

          {/* Comparison Selector */}
          {scope !== 'all_time' && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500 whitespace-nowrap">Bandingkan ke:</span>
              <select
                value={compareMode}
                onChange={e => setCompareMode(e.target.value as ComparisonMode)}
                aria-label="Mode Pembanding"
                className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:ring-2 focus:ring-pink-500"
              >
                {scope === 'selected_month' && <option value="mom">Bulan Sebelumnya (MoM)</option>}
                {scope === 'custom_range' && (
                  <option value="prev_period">Durasi Sama Sebelumnya</option>
                )}
                <option value="yoy">Tahun Lalu (YoY)</option>
                <option value="none">Tanpa Pembanding</option>
              </select>
            </div>
          )}
        </div>

        {/* Catatan sumber data & range parsial */}
        {(summary.dataSources.hasLegacyData || summary.dataSources.hasPartialRangeSkippedLegacy) && (
          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <span>
              {summary.dataSources.hasLegacyData
                ? 'Menampilkan data gabungan Transaksi Sistem dan Rekap Bulanan Legacy (tanpa double counting nota legacy terkonversi).'
                : 'Rentang tanggal parsial membatasi rekap bulanan Legacy karena data Legacy bersifat total bulanan.'}
            </span>
            {canGoAnalytics && (
              <button
                type="button"
                onClick={() => onNavigateTab('analytics')}
                className="text-pink-700 font-semibold hover:underline whitespace-nowrap"
              >
                Buka Analisis Mendalam →
              </button>
            )}
          </div>
        )}
      </div>

      {/* 5 KPI Cards Utama */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
        {/* 1. Omzet Periode */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500">Omzet Periode</p>
            <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
              {formatCurrency(summary.revenue.total)}
            </p>
            {renderDeltaBadge(summary.revenue.delta, summary.period.comparisonRange.label)}
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-slate-600 space-y-0.5 tabular-nums">
            <div className="flex justify-between">
              <span>Transaksi Sistem ({summary.revenue.orderCount} order)</span>
              <span className="font-semibold text-slate-800">{formatCurrency(summary.revenue.system)}</span>
            </div>
            {summary.revenue.legacy > 0 && (
              <div className="flex justify-between">
                <span>Data Legacy Bulanan</span>
                <span className="font-semibold text-slate-800">{formatCurrency(summary.revenue.legacy)}</span>
              </div>
            )}
          </div>
        </div>

        {/* 2. Estimasi Laba Bersih */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-500">Laba Bersih (Stlh Belanja &amp; Beban)</p>
              <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                Margin {summary.profit.netMarginPct.toFixed(1)}%
              </span>
            </div>
            <p
              className={`text-2xl font-bold mt-1.5 tabular-nums ${
                summary.profit.estimatedNetProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatCurrency(summary.profit.estimatedNetProfit)}
            </p>
            {renderDeltaBadge(summary.profit.delta, summary.period.comparisonRange.label)}
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-slate-500 space-y-1 tabular-nums">
            <div className="flex justify-between text-slate-600">
              <span>Total Beban Usaha</span>
              <span className="font-semibold text-slate-800">{formatCurrency(summary.profit.totalCosts)}</span>
            </div>
            {(summary.profit.systemHpp > 0 || summary.profit.materialSpendTotal > 0) && (
              <div className="space-y-0.5">
                <div
                  className="flex justify-between gap-2 text-indigo-700"
                  title={`Belanja Bahan Riil: ${formatCurrency(summary.profit.materialSpendTotal)} vs Est. HPP Terpakai: ${formatCurrency(summary.profit.systemHpp)} (Selisih: ${summary.profit.materialSpendVsHppDiff >= 0 ? '+' : ''}${formatCurrency(summary.profit.materialSpendVsHppDiff)})`}
                >
                  <span className="flex items-center gap-1">
                    <span>Est. Laba Basis HPP</span>
                    {isHppLimitedTo30Days && (
                      <span className="px-1 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-semibold whitespace-nowrap">
                        HPP 30 hr
                      </span>
                    )}
                  </span>
                  <span className="font-semibold">{formatCurrency(summary.profit.hppNormalizedNetProfit)}</span>
                </div>
                {isHppLimitedTo30Days && onLoadFullHistory && (
                  <p className="text-[10px] text-amber-800 leading-snug">
                    HPP membaca 30 hr termuat{loadedCutoffYmd ? ` (sejak ${loadedCutoffYmd})` : ''}.{' '}
                    <button
                      type="button"
                      disabled={isLoadingFullHistory}
                      onClick={handleLoadFullHistoryClick}
                      className="font-semibold underline hover:text-amber-950 disabled:opacity-50"
                    >
                      {isLoadingFullHistory ? 'Memuat...' : 'Muat riwayat penuh'}
                    </button>
                  </p>
                )}
              </div>
            )}
            {periodProvisionAmount > 0 && (
              <div
                className="flex justify-between text-amber-800"
                title={`Indikator manajerial (non-kas): Penyusutan Mesin ${formatCurrency(monthlyMachineDepreciation)}/bln + Cadangan Printhead ${formatCurrency(monthlyPrintheadReserve)}/bln × ${periodProvisionMonths} bln`}
              >
                <span>Laba Stlh Penyisihan</span>
                <span className="font-semibold">{formatCurrency(profitAfterProvision)}</span>
              </div>
            )}
            {summary.profit.capexAssetPurchases > 0 && (
              <div className="flex justify-between text-sky-700">
                <span>Beli Aset CapEx (non-P&amp;L)</span>
                <span className="font-semibold">{formatCurrency(summary.profit.capexAssetPurchases)}</span>
              </div>
            )}
            <p className="leading-snug">{summary.profit.costBreakdownNote}</p>
          </div>
        </div>

        {/* 3. Kas Aktif + Mutasi Periode */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500">Kas Aktif Saat Ini</p>
            <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
              {formatCurrency(summary.cash.currentLiquidCash)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Laci {formatCurrency(summary.cash.cashDrawerBalance)} · Bank {formatCurrency(summary.cash.totalBankBalance)}
            </p>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-slate-600 space-y-0.5 tabular-nums">
            <div className="flex justify-between">
              <span>Mutasi Masuk / Keluar</span>
              <span
                className={`font-semibold ${
                  summary.cash.periodNetMutation >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {summary.cash.periodNetMutation >= 0 ? '+' : ''}
                {formatCurrency(summary.cash.periodNetMutation)}
              </span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>+{formatCurrency(summary.cash.periodInflow)}</span>
              <span>-{formatCurrency(summary.cash.periodOutflow)}</span>
            </div>
            <p className="text-[10px] text-slate-400 pt-0.5">
              Saldo kas aktif saat ini · histori saldo harian belum tersedia
            </p>
          </div>
        </div>

        {/* 4. Piutang Aktif + Mutasi Periode */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500">Piutang Aktif Saat Ini</p>
            <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
              {formatCurrency(summary.receivables.currentActiveReceivables)}
            </p>
            {summary.receivables.overdueCount > 0 ? (
              <p className="text-xs font-semibold text-rose-700 mt-1.5 tabular-nums">
                {summary.receivables.overdueCount} nota jatuh tempo ({formatCurrency(summary.receivables.overdueAmount)})
              </p>
            ) : (
              <p className="text-xs text-emerald-700 mt-1.5">Tidak ada piutang jatuh tempo</p>
            )}
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-slate-600 space-y-0.5 tabular-nums">
            <div className="flex justify-between">
              <span>Periode: Terbit / Tertagih</span>
              <span className="font-semibold text-slate-800">
                {formatCurrency(summary.receivables.periodCollected)}
              </span>
            </div>
            {summary.receivables.unprocessedOrdersCount > 0 && (
              <p className="text-amber-700">
                +{summary.receivables.unprocessedOrdersCount} order antrian ({formatCurrency(summary.receivables.unprocessedOrdersAmount)})
              </p>
            )}
            <p className="text-[10px] text-slate-400 pt-0.5">
              Saldo piutang aktif saat ini · histori saldo belum tersedia
            </p>
          </div>
        </div>

        {/* 5. Utang & Kewajiban Aktif + Mutasi Periode */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500">Utang &amp; Kewajiban Aktif</p>
            <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
              {formatCurrency(summary.debts.currentTotalDebts)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Supplier {formatCurrency(summary.debts.supplierDebt)} · Bank/Lain {formatCurrency(summary.debts.bankAndManualDebt)}
            </p>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-slate-600 space-y-0.5 tabular-nums">
            <div className="flex justify-between">
              <span>Faktur Baru / Dibayar Periode</span>
              <span className="font-semibold text-slate-800">
                {formatCurrency(summary.debts.periodNewSupplierBills)} / {formatCurrency(summary.debts.periodDebtPaid)}
              </span>
            </div>
            {summary.debts.monthlyBankCommitment > 0 && (
              <div className="flex justify-between text-indigo-700 font-medium">
                <span>Acuan Cicilan Bank / Bln</span>
                <span>{formatCurrency(summary.debts.monthlyBankCommitment)}</span>
              </div>
            )}
            {summary.debts.ownerObligations > 0 && (
              <div className="flex justify-between text-slate-500">
                <span>Hak Gaji/Bonus Owner</span>
                <span>{formatCurrency(summary.debts.ownerObligations)}</span>
              </div>
            )}
            <p className="text-[10px] text-slate-400 pt-0.5">
              Saldo utang aktif saat ini · histori saldo belum tersedia
            </p>
          </div>
        </div>
      </div>

      {/* Rekap Kumulatif Usaha (Pengganti Final Rekapitulasi) */}
      {cumulativeRecap && (
        <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
              Rekap Kumulatif Usaha (Akumulasi Keseluruhan)
            </h4>
            <span className="text-[11px] text-slate-500">
              Hari bisnis s/d {formatYmdId(summary.todayYmd)} · Suntik Modal adalah pendanaan (bukan omzet)
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 tabular-nums">
            <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-slate-500">Kas Likuid Riil (Semua Dompet)</p>
              <p className="text-base font-bold text-slate-900 mt-0.5">{formatCurrency(cumulativeRecap.totalStoreLiquidCash)}</p>
            </div>
            <div className="bg-white border border-sky-200 rounded-lg px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-sky-800">Total Suntik Modal Owner</p>
              <p className="text-base font-bold text-sky-700 mt-0.5">{formatCurrency(cumulativeRecap.totalCapitalInjected)}</p>
            </div>
            <div className="bg-white border border-pink-200 rounded-lg px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-pink-800">Total Prive / Tarik Bonus Owner</p>
              <p className="text-base font-bold text-pink-700 mt-0.5">{formatCurrency(cumulativeRecap.totalOwnerBonusAndPrive)}</p>
            </div>
            <div className="bg-white border border-emerald-200 rounded-lg px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-emerald-800">Kekayaan Bersih Usaha (Net Worth)</p>
              <p className={`text-base font-bold mt-0.5 ${cumulativeRecap.netWorth >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {formatCurrency(cumulativeRecap.netWorth)}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Grafik Mini Omzet & Estimasi Laba + Peringatan Penting & Status Closing */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Grafik Mini Omzet */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                Grafik Mini Omzet &amp; Estimasi Laba ({summary.period.label})
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                {summary.miniChart.granularity === 'daily'
                  ? 'Agregasi harian mengikuti tanggal bisnis (cut-off 07:00 WIB / 00:00 UTC)'
                  : 'Agregasi bulanan (menggabungkan Transaksi Sistem & Rekap Legacy)'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const el = document.getElementById('owner-analysis-section');
                if (el) {
                  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                } else if (canGoAnalytics) {
                  onNavigateTab('analytics');
                }
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-pink-700 hover:underline whitespace-nowrap"
            >
              <ChartBarIcon className="h-4 w-4" />
              Lihat Tren 6–24 Bulan ↓
            </button>
          </div>

          {summary.miniChart.points.length === 0 ? (
            <div className="h-64 flex items-center justify-center border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
              Belum ada data omzet pada periode ini.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={summary.miniChart.points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                    minTickGap={16}
                  />
                  <YAxis
                    tickFormatter={formatCompactAxis}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatCurrency(Number(value || 0)),
                      String(name || ''),
                    ]}
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="systemRevenue"
                    name="Omzet Sistem"
                    stackId="rev"
                    fill="#db2777"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={32}
                  />
                  {summary.dataSources.hasLegacyData && (
                    <Bar
                      dataKey="legacyRevenue"
                      name="Omzet Legacy"
                      stackId="rev"
                      fill="#94a3b8"
                      radius={[3, 3, 0, 0]}
                      maxBarSize={32}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="estimatedProfit"
                    name="Est. Laba"
                    stroke="#059669"
                    strokeWidth={2}
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Kolom Kanan: Peringatan Penting + Status Closing Terakhir */}
        <div className="xl:col-span-5 space-y-4">
          {/* Status Closing Terakhir */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarDaysIcon className="h-4 w-4 text-slate-600" />
                <h4 className="text-sm font-bold text-slate-900">Status Closing Terakhir</h4>
              </div>
              {canGoClosing && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('closing')}
                  className="text-xs font-semibold text-pink-700 hover:underline whitespace-nowrap"
                >
                  Kelola Tutup Buku →
                </button>
              )}
            </div>

            {summary.closingStatus.latestClosing ? (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">
                    {formatMonthLongId(summary.closingStatus.latestClosing.month)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircleIcon className="h-4 w-4" />
                    Terkunci
                  </span>
                </div>
                <p className="text-xs text-slate-600 tabular-nums">
                  Laba Dibagi: <strong>{formatCurrency(summary.closingStatus.latestClosing.distributableProfit)}</strong>
                </p>
                <p className="text-[11px] text-slate-500">
                  Ditutup pada {summary.closingStatus.latestClosingTimeWib} oleh{' '}
                  {summary.closingStatus.latestClosing.closedBy || 'Owner'}
                </p>
              </div>
            ) : (
              <div className="border border-dashed border-slate-300 rounded-lg p-3.5 text-xs text-slate-600">
                Belum ada arsip tutup buku bulanan yang dikunci.
              </div>
            )}

            {summary.closingStatus.unclosedCompletedMonths.length > 0 && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                {summary.closingStatus.unclosedCompletedMonths.length} bulan selesai belum ditutup:{' '}
                <strong>
                  {summary.closingStatus.unclosedCompletedMonths
                    .slice(0, 3)
                    .map(m => formatMonthLongId(m))
                    .join(', ')}
                </strong>
                .
              </p>
            )}
          </div>

          {/* Peringatan Penting */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h4 className="text-sm font-bold text-slate-900">Peringatan Penting</h4>
            {summary.warnings.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                <CheckCircleIcon className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>Tidak ada peringatan mendesak untuk periode {summary.period.label}.</span>
              </div>
            ) : (
              <div className="space-y-2.5">
                {summary.warnings.map(w => {
                  const boxTone =
                    w.severity === 'critical'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : w.severity === 'warning'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-slate-50 border-slate-200 text-slate-800';
                  const canNav = w.targetTab && accessibleTabKeys.includes(w.targetTab);
                  return (
                    <div key={w.id} className={`border rounded-lg p-3 text-xs space-y-1 ${boxTone}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2">
                          <ExclamationTriangleIcon className="h-4 w-4 shrink-0 mt-0.5" />
                          <p className="font-semibold">{w.title}</p>
                        </div>
                        {canNav && w.ctaLabel && (
                          <button
                            type="button"
                            onClick={() => onNavigateTab(w.targetTab!)}
                            className="font-semibold underline whitespace-nowrap shrink-0"
                          >
                            {w.ctaLabel}
                          </button>
                        )}
                      </div>
                      <p className="pl-6 opacity-90 leading-relaxed">{w.detail}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal On-Demand AI Analyst (100% hanya aktif saat tombol diklik & terisolasi Error Boundary lokal) */}
      {isNalaModalOpen && canShowOwnerAnalyst && (
        <OwnerNalaAnalystModal
          isOpen={isNalaModalOpen}
          onClose={() => setIsNalaModalOpen(false)}
          analyticsInput={analyticsInput}
          summary={summary}
          scope={scope}
          selectedMonth={selectedMonth || defaultMonth}
          selectedYear={selectedYear}
          customStartDate={customStartDate}
          customEndDate={customEndDate}
          cumulativeRecap={cumulativeRecap}
          dataSourceLabel={dataSourceLabel}
          monthlyProvisionTotal={monthlyProvisionTotal}
          periodProvisionAmount={periodProvisionAmount}
          profitAfterProvision={profitAfterProvision}
          wasteRecords={wasteRecords}
          activeBranchId={activeBranchId}
          activeBranchName={activeBranchName}
          storeName={storeName}
          ownerName={ownerName}
          isTenantOwner={isTenantOwner}
          isDemoMode={isDemoMode}
          isFullHistoryLoaded={isFullHistoryLoaded}
          loadedCutoffYmd={loadedCutoffYmd}
          isHppLimitedTo30Days={isHppLimitedTo30Days}
          onLoadFullHistory={onLoadFullHistory}
          getAccessToken={getAccessToken}
          aiBaseName={tenantAiSettings.baseName}
        />
      )}
    </div>
  );
};

export default OwnerDashboardOverviewTab;
