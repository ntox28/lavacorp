import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeOwnerBusinessAnalysis,
  getBusinessCurrentMonth,
  getBusinessTodayYmd,
  type OwnerAnalyticsInput,
  type OwnerExecutiveSummaryResult,
  type SummaryPeriodScope,
} from './ownerAnalyticsUtils';
import type { OwnerCumulativeRecapData } from './OwnerDashboardOverviewTab';
import type { WasteRecord } from '../types';
import {
  OWNER_NALA_CACHE_TTL_MS,
  OWNER_NALA_MAX_FOLLOW_UP_CHARS,
  OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION,
  type OwnerNalaActionPriorityItem,
  type OwnerNalaAnalyzeRequest,
  type OwnerNalaAnalyzeResponse,
  type OwnerNalaDigestPayload,
  type OwnerNalaFollowUpAnswer,
  type OwnerNalaQuotaSnapshot,
  type OwnerNalaStatusResponse,
  type OwnerNalaStructuredReport,
} from '../shared/ownerNalaAnalystTypes';
import {
  CheckCircleIcon,
  ExclamationTriangleIcon,
  LockClosedIcon,
  PaperAirplaneIcon,
  ShieldCheckIcon,
  SparklesIcon,
  XMarkIcon,
} from './Icons';
import { supabase } from '../supabaseClient';

const SESSION_CACHE_PREFIX = 'nala_owner_analyst_cache_v1:';

interface ClientCachedAnalysisEntry {
  expiresAt: number;
  sessionId: string;
  generatedAt: string;
  cacheKeyFingerprint: string;
  report: OwnerNalaStructuredReport;
  followUps: OwnerNalaFollowUpAnswer[];
}

export interface OwnerNalaAnalystModalProps {
  isOpen: boolean;
  onClose: () => void;
  analyticsInput: OwnerAnalyticsInput;
  summary: OwnerExecutiveSummaryResult;
  scope: SummaryPeriodScope;
  selectedMonth: string;
  selectedYear: string;
  customStartDate: string;
  customEndDate: string;
  cumulativeRecap?: OwnerCumulativeRecapData;
  dataSourceLabel?: string;
  monthlyProvisionTotal: number;
  periodProvisionAmount: number;
  profitAfterProvision: number;
  wasteRecords?: WasteRecord[];
  activeBranchId?: string | null;
  activeBranchName?: string;
  storeName?: string;
  ownerName?: string;
  isTenantOwner?: boolean;
  isDemoMode?: boolean;
  isFullHistoryLoaded?: boolean;
  loadedCutoffYmd?: string;
  isHppLimitedTo30Days: boolean;
  onLoadFullHistory?: () => Promise<{ loadedCount: number; addedCount: number; fromCache: boolean; message: string }>;
  getAccessToken?: () => Promise<string | null>;
}

function safeFinite(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function safeRound(val: unknown, fallback = 0): number {
  return Math.round(safeFinite(val, fallback));
}

function safeOneDecimal(val: unknown, fallback = 0): number {
  return Math.round(safeFinite(val, fallback) * 10) / 10;
}

function safeNullableRound(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function safeNullableOneDecimal(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
}

function safeText(val: unknown, fallback = ''): string {
  if (typeof val === 'string') return val;
  if (val === null || val === undefined) return fallback;
  return String(val);
}

function normalizeClientReport(raw: unknown): OwnerNalaStructuredReport | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const strat =
    obj.strategyAndNumbers && typeof obj.strategyAndNumbers === 'object'
      ? (obj.strategyAndNumbers as Record<string, unknown>)
      : {};
  const mentor =
    obj.mentorAndMotivator && typeof obj.mentorAndMotivator === 'object'
      ? (obj.mentorAndMotivator as Record<string, unknown>)
      : {};

  const keyHighlights = Array.isArray(strat.keyHighlights)
    ? strat.keyHighlights.map((x) => safeText(x).trim()).filter(Boolean)
    : [];

  const priorityActions: OwnerNalaActionPriorityItem[] = Array.isArray(obj.priorityActions)
    ? obj.priorityActions.slice(0, 3).map((item, idx) => {
        const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
        const pr = (idx + 1) as 1 | 2 | 3;
        return {
          priority: pr,
          title: safeText(r.title, `Prioritas ${pr}`),
          rationale: safeText(r.rationale, ''),
          targetArea: safeText(r.targetArea, 'Operasional & Keuangan'),
          expectedImpact: safeText(r.expectedImpact, ''),
        };
      })
    : [];

  const suggestedFollowUps = Array.isArray(obj.suggestedFollowUps)
    ? obj.suggestedFollowUps.map((x) => safeText(x).trim()).filter(Boolean).slice(0, 3)
    : [];

  const headline = safeText(obj.headline).trim();
  const summaryText = safeText(strat.summary).trim();
  if (!headline && !summaryText) return null;

  return {
    headline: headline || 'Ringkasan Analisis Nala',
    dataCaveatNotice: safeText(
      obj.dataCaveatNotice,
      'Analisis disusun berdasarkan ringkasan angka yang tersedia pada periode aktif.'
    ),
    strategyAndNumbers: {
      summary: summaryText || 'Ringkasan strategi tersedia berdasarkan angka periode aktif.',
      keyHighlights,
      profitVsCashNote: safeText(
        strat.profitVsCashNote,
        'Pastikan estimasi laba akrual selaras dengan kas riil yang masuk ke laci dan rekening.'
      ),
    },
    priorityActions,
    mentorAndMotivator: {
      appreciation: safeText(mentor.appreciation, ''),
      mentorPerspective: safeText(mentor.mentorPerspective, ''),
      motivationNote: safeText(mentor.motivationNote, ''),
    },
    suggestedFollowUps,
  };
}

function normalizeClientFollowUp(raw: unknown): OwnerNalaFollowUpAnswer | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const answer = safeText(obj.answer).trim();
  if (!answer) return null;
  const keyPoints = Array.isArray(obj.keyPoints)
    ? obj.keyPoints.map((x) => safeText(x).trim()).filter(Boolean)
    : [];
  const cautionNote = safeText(obj.cautionNote).trim();
  return {
    question: safeText(obj.question, 'Pertanyaan lanjutan'),
    answer,
    keyPoints,
    ...(cautionNote ? { cautionNote } : {}),
  };
}

function normalizeClientQuota(raw: unknown): OwnerNalaQuotaSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const dailyLimit = safeRound(obj.dailyLimit, 0);
  if (dailyLimit <= 0) return null;
  return {
    dailyLimit,
    usedToday: Math.max(0, safeRound(obj.usedToday, 0)),
    remainingToday: Math.max(0, safeRound(obj.remainingToday, 0)),
    perMinuteLimit: Math.max(1, safeRound(obj.perMinuteLimit, 3)),
    maxFollowUpsPerSession: Math.max(1, safeRound(obj.maxFollowUpsPerSession, OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION)),
    resetNote: safeText(obj.resetNote, ''),
  };
}

function buildStableClientHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function readClientSessionCache(cacheKey: string): ClientCachedAnalysisEntry | null {
  try {
    const raw = sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${cacheKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClientCachedAnalysisEntry>;
    const cleanReport = normalizeClientReport(parsed?.report);
    if (!parsed || typeof parsed !== 'object' || !cleanReport || safeFinite(parsed.expiresAt, 0) <= Date.now()) {
      sessionStorage.removeItem(`${SESSION_CACHE_PREFIX}${cacheKey}`);
      return null;
    }
    const cleanFollowUps = Array.isArray(parsed.followUps)
      ? parsed.followUps
          .map((item) => normalizeClientFollowUp(item))
          .filter((item): item is OwnerNalaFollowUpAnswer => Boolean(item))
      : [];
    return {
      expiresAt: safeFinite(parsed.expiresAt, Date.now()),
      sessionId: safeText(parsed.sessionId, ''),
      generatedAt: safeText(parsed.generatedAt, ''),
      cacheKeyFingerprint: safeText(parsed.cacheKeyFingerprint, ''),
      report: cleanReport,
      followUps: cleanFollowUps,
    };
  } catch {
    return null;
  }
}

function writeClientSessionCache(cacheKey: string, entry: ClientCachedAnalysisEntry) {
  try {
    const fullKey = `${SESSION_CACHE_PREFIX}${cacheKey}`;
    const existingKeys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(SESSION_CACHE_PREFIX)) {
        existingKeys.push(k);
      }
    }
    if (existingKeys.length >= 12) {
      for (const oldKey of existingKeys.slice(0, existingKeys.length - 10)) {
        if (oldKey !== fullKey) {
          sessionStorage.removeItem(oldKey);
        }
      }
    }
    sessionStorage.setItem(fullKey, JSON.stringify(entry));
  } catch {
    // Abaikan jika storage penuh/dibatasi browser
  }
}

function formatTimeWib(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    });
  } catch {
    return '';
  }
}

// ============================================================================
// ERROR BOUNDARY LOKAL KHUSUS PANEL NALA (MENCEGAH LAYAR BLANK PUTIH GLOBAL)
// ============================================================================
interface OwnerNalaErrorBoundaryProps {
  isOpen: boolean;
  onClose: () => void;
  children?: React.ReactNode;
}

interface OwnerNalaErrorBoundaryState {
  hasError: boolean;
}

export class OwnerNalaErrorBoundary extends React.Component<
  OwnerNalaErrorBoundaryProps,
  OwnerNalaErrorBoundaryState
> {
  props!: OwnerNalaErrorBoundaryProps;
  state: OwnerNalaErrorBoundaryState = { hasError: false };
  setState!: (
    updater:
      | Partial<OwnerNalaErrorBoundaryState>
      | ((prev: OwnerNalaErrorBoundaryState) => Partial<OwnerNalaErrorBoundaryState>)
  ) => void;

  constructor(props: OwnerNalaErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): OwnerNalaErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[OwnerNalaAnalystModal] Terjadi error render lokal:', error);
  }

  componentDidUpdate(prevProps: OwnerNalaErrorBoundaryProps) {
    if (prevProps.isOpen && !this.props.isOpen && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (!this.props.isOpen) return null;

    if (this.state.hasError) {
      return (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) this.props.onClose();
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <ExclamationTriangleIcon className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Panel Nala Sementara Terganggu</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Terjadi kendala saat menyiapkan tampilan Nala AI Analyst. Seluruh data keuangan dan laporan Anda tetap aman dan tidak berubah.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={this.props.onClose}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Tutup panel Nala"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false })}
                className="px-3 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold"
              >
                Coba Buka Lagi
              </button>
              <button
                type="button"
                onClick={this.props.onClose}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-white hover:bg-slate-900 text-xs font-semibold"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const OwnerNalaAnalystModalInner = ({
  isOpen,
  onClose,
  analyticsInput,
  summary,
  scope,
  selectedMonth,
  selectedYear,
  customStartDate,
  customEndDate,
  cumulativeRecap,
  dataSourceLabel,
  monthlyProvisionTotal,
  periodProvisionAmount,
  profitAfterProvision,
  wasteRecords = [],
  activeBranchId = null,
  activeBranchName = 'Cabang Aktif',
  storeName,
  ownerName,
  isTenantOwner = false,
  isDemoMode = false,
  isFullHistoryLoaded = true,
  loadedCutoffYmd = '',
  isHppLimitedTo30Days,
  onLoadFullHistory,
  getAccessToken,
}: OwnerNalaAnalystModalProps) => {
  const [trendWindowMonths, setTrendWindowMonths] = useState<6 | 12 | 24>(12);
  const [statusInfo, setStatusInfo] = useState<OwnerNalaStatusResponse | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [statusError, setStatusError] = useState('');

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [report, setReport] = useState<OwnerNalaStructuredReport | null>(null);
  const [isFromCache, setIsFromCache] = useState(false);
  const [generatedAt, setGeneratedAt] = useState('');
  const [quota, setQuota] = useState<OwnerNalaQuotaSnapshot | null>(null);

  const [followUps, setFollowUps] = useState<OwnerNalaFollowUpAnswer[]>([]);
  const [followUpInput, setFollowUpInput] = useState('');
  const [isSubmittingFollowUp, setIsSubmittingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState('');

  const [isLoadingFullHistory, setIsLoadingFullHistory] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const safeTodayYmd = useMemo(() => {
    const raw = typeof summary?.todayYmd === 'string' ? summary.todayYmd.trim() : '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    return getBusinessTodayYmd(analyticsInput?.now);
  }, [summary?.todayYmd, analyticsInput?.now]);

  const anchorMonth = useMemo(() => {
    if (scope === 'selected_month' && typeof selectedMonth === 'string' && /^\d{4}-\d{2}$/.test(selectedMonth)) {
      return selectedMonth;
    }
    return getBusinessCurrentMonth(analyticsInput?.now);
  }, [scope, selectedMonth, analyticsInput?.now]);

  const periodKey = useMemo(() => {
    if (scope === 'selected_month') return selectedMonth || anchorMonth;
    if (scope === 'selected_year') return selectedYear || safeTodayYmd.slice(0, 4);
    if (scope === 'custom_range') return `${customStartDate || ''}_${customEndDate || ''}`;
    return 'all_time';
  }, [scope, selectedMonth, anchorMonth, selectedYear, safeTodayYmd, customStartDate, customEndDate]);

  // Hitung ringkasan digest kompak HANYA ketika modal terbuka, dengan proteksi null/undefined penuh
  const { digest, clientCacheKey, isBreakdownLimitedTo30Days, digestBuildError } = useMemo(() => {
    if (!isOpen || !analyticsInput || !summary) {
      return {
        digest: null as OwnerNalaDigestPayload | null,
        clientCacheKey: '',
        isBreakdownLimitedTo30Days: false,
        digestBuildError: '',
      };
    }

    try {
      const analysis = computeOwnerBusinessAnalysis(analyticsInput, {
        windowMonths: trendWindowMonths,
        anchorMonth,
        includeLegacy: true,
      });

      const monthlySeries = Array.isArray(analysis?.monthlySeries) ? analysis.monthlySeries : [];
      const firstSeriesMonth = monthlySeries[0]?.month;
      const breakdownLimited =
        !isDemoMode &&
        !isFullHistoryLoaded &&
        (!firstSeriesMonth || !loadedCutoffYmd || `${firstSeriesMonth}-01` < loadedCutoffYmd);

      // Perbaikan utama: properti resmi pada OwnerAnalyticsInput adalah `ownerMonthlyClosings`
      const closingsList = Array.isArray(analyticsInput.ownerMonthlyClosings)
        ? analyticsInput.ownerMonthlyClosings
        : [];
      const closedMonthsSet = new Set(
        closingsList
          .map((c) => (c && typeof c.month === 'string' ? c.month : ''))
          .filter(Boolean)
      );

      const trendSlice = monthlySeries.slice(-12).map((m) => ({
        month: safeText(m?.month, ''),
        totalRevenue: safeRound(m?.totalRevenue, 0),
        netProfit: safeRound(m?.netProfit, 0),
        netMarginPct: safeOneDecimal(m?.netMarginPct, 0),
        netCashFlow: safeRound(m?.netCashFlow, 0),
        orderCount: Math.max(0, Math.trunc(safeFinite(m?.orderCount, 0))),
        isClosed: closedMonthsSet.has(safeText(m?.month, '')),
      }));

      // Hitung ringkasan waste 30 hari terakhir secara aman (anti Invalid Date / non-array)
      const parsedToday = new Date(`${safeTodayYmd}T00:00:00.000Z`);
      const safeTodayMs = Number.isNaN(parsedToday.getTime()) ? Date.now() : parsedToday.getTime();
      const cutoff30 = new Date(safeTodayMs - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const safeWasteList = Array.isArray(wasteRecords) ? wasteRecords : [];
      let wasteCount30d = 0;
      let wasteValue30d = 0;
      for (const w of safeWasteList) {
        if (w && typeof w.date === 'string' && w.date >= cutoff30) {
          wasteCount30d += 1;
          wasteValue30d += Math.max(0, safeFinite(w.estimatedLoss, 0));
        }
      }

      const fullCoveredMonthsCount =
        summary.period?.fullCoveredMonths instanceof Set
          ? summary.period.fullCoveredMonths.size
          : 0;
      const unclosedCompletedMonthsCount = Array.isArray(summary.closingStatus?.unclosedCompletedMonths)
        ? summary.closingStatus.unclosedCompletedMonths.length
        : 0;

      const topProducts = Array.isArray(analysis?.topProducts) ? analysis.topProducts : [];
      const attentionProducts = Array.isArray(analysis?.lowMarginOrMissingHppProducts)
        ? analysis.lowMarginOrMissingHppProducts
        : [];
      const expenseBreakdown = Array.isArray(analysis?.expenseBreakdown) ? analysis.expenseBreakdown : [];
      const insights = Array.isArray(analysis?.insights) ? analysis.insights : [];
      const warnings = Array.isArray(summary.warnings) ? summary.warnings : [];

      const revDelta = summary.revenue?.delta;
      const profDelta = summary.profit?.delta;

      const payload: OwnerNalaDigestPayload = {
        context: {
          branchId: activeBranchId || null,
          branchName: safeText(activeBranchName, 'Cabang Aktif') || 'Cabang Aktif',
          storeName: storeName || undefined,
          ownerName: ownerName || undefined,
          scope,
          periodKey,
          periodLabel: safeText(summary.period?.label, 'Periode Aktif'),
          startYmd: safeText(summary.period?.startYmd, ''),
          endYmd: safeText(summary.period?.endYmd, ''),
          comparisonLabel: summary.period?.comparisonRange?.available
            ? safeText(summary.period.comparisonRange.label, '') || undefined
            : undefined,
          analysisWindowMonths: trendWindowMonths,
          includeLegacy: true,
          dataSourceLabel: dataSourceLabel || undefined,
          todayYmd: safeTodayYmd,
        },
        dataCoverageMeta: {
          isFullHistoryLoaded: Boolean(isFullHistoryLoaded),
          loadedCutoffYmd: loadedCutoffYmd || undefined,
          isHppLimitedTo30Days: Boolean(isHppLimitedTo30Days),
          isBreakdownLimitedTo30Days: breakdownLimited,
          hppSnapshotCoveragePct: safeOneDecimal(summary.dataSources?.hppSnapshotCoveragePct, 0),
          missingHppProductCount: Math.max(0, Math.trunc(safeFinite(summary.dataSources?.missingHppProductCount, 0))),
          closedMonthsCount: closingsList.length,
          unclosedCompletedMonthsCount,
          totalCoveredMonths: fullCoveredMonthsCount,
          isUsingServerMonthlySummary: Boolean(
            Array.isArray(analyticsInput.serverMonthlySummary?.months) &&
              analyticsInput.serverMonthlySummary.months.length > 0
          ),
          hasLegacyData: Boolean(summary.dataSources?.hasLegacyData),
          hasPartialRangeSkippedLegacy: Boolean(summary.dataSources?.hasPartialRangeSkippedLegacy),
        },
        executiveKpis: {
          totalRevenue: safeRound(summary.revenue?.total, 0),
          systemRevenue: safeRound(summary.revenue?.system, 0),
          legacyRevenue: safeRound(summary.revenue?.legacy, 0),
          orderCount: Math.max(0, Math.trunc(safeFinite(summary.revenue?.orderCount, 0))),
          revenueDelta: {
            current: safeRound(revDelta?.current, 0),
            previous: safeNullableRound(revDelta?.previous),
            diff: safeNullableRound(revDelta?.diff),
            pct: safeNullableOneDecimal(revDelta?.pct),
            available: Boolean(revDelta?.available),
          },
          estimatedNetProfit: safeRound(summary.profit?.estimatedNetProfit, 0),
          netMarginPct: safeOneDecimal(summary.profit?.netMarginPct, 0),
          profitDelta: {
            current: safeRound(profDelta?.current, 0),
            previous: safeNullableRound(profDelta?.previous),
            diff: safeNullableRound(profDelta?.diff),
            pct: safeNullableOneDecimal(profDelta?.pct),
            available: Boolean(profDelta?.available),
          },
          totalCosts: safeRound(summary.profit?.totalCosts, 0),
          materialSpendTotal: safeRound(summary.profit?.materialSpendTotal, 0),
          systemHpp: safeRound(summary.profit?.systemHpp, 0),
          materialSpendVsHppDiff: safeRound(summary.profit?.materialSpendVsHppDiff, 0),
          hppNormalizedNetProfit: safeRound(summary.profit?.hppNormalizedNetProfit, 0),
          capexAssetPurchases: safeRound(summary.profit?.capexAssetPurchases, 0),
          monthlyProvisionTotal: safeRound(monthlyProvisionTotal, 0),
          periodProvisionAmount: safeRound(periodProvisionAmount, 0),
          profitAfterProvision: safeRound(profitAfterProvision, 0),
        },
        cashAndWorkingCapital: {
          currentLiquidCash: safeRound(summary.cash?.currentLiquidCash, 0),
          cashDrawerBalance: safeRound(summary.cash?.cashDrawerBalance, 0),
          totalBankBalance: safeRound(summary.cash?.totalBankBalance, 0),
          ownerHoldBalance: safeRound(summary.cash?.ownerHoldBalance, 0),
          periodInflow: safeRound(summary.cash?.periodInflow, 0),
          periodOutflow: safeRound(summary.cash?.periodOutflow, 0),
          periodNetMutation: safeRound(summary.cash?.periodNetMutation, 0),
          activeReceivables: safeRound(summary.receivables?.currentActiveReceivables, 0),
          overdueReceivablesAmount: safeRound(summary.receivables?.overdueAmount, 0),
          overdueReceivablesCount: Math.max(0, Math.trunc(safeFinite(summary.receivables?.overdueCount, 0))),
          unprocessedOrdersAmount: safeRound(summary.receivables?.unprocessedOrdersAmount, 0),
          unprocessedOrdersCount: Math.max(0, Math.trunc(safeFinite(summary.receivables?.unprocessedOrdersCount, 0))),
          collectionRatePct: safeOneDecimal(analysis?.receivablesAndDebts?.collectionRatePct, 0),
          currentTotalDebts: safeRound(summary.debts?.currentTotalDebts, 0),
          supplierDebt: safeRound(summary.debts?.supplierDebt, 0),
          bankAndManualDebt: safeRound(summary.debts?.bankAndManualDebt, 0),
          ownerObligations: safeRound(summary.debts?.ownerObligations, 0),
          monthlyBankCommitment: safeRound(summary.debts?.monthlyBankCommitment, 0),
          workingCapitalExclInventory: safeRound(analysis?.workingCapital?.workingCapitalExclInventory, 0),
          ...(cumulativeRecap
            ? {
                netWorth: safeRound(cumulativeRecap.netWorth, 0),
                totalAllAssets: safeRound(cumulativeRecap.totalAllAssets, 0),
                totalCapitalInjected: safeRound(cumulativeRecap.totalCapitalInjected, 0),
                totalOwnerBonusAndPrive: safeRound(cumulativeRecap.totalOwnerBonusAndPrive, 0),
              }
            : {}),
        },
        crossPeriodTrendCompact: trendSlice,
        topOperationalSignals: {
          topProducts: topProducts.slice(0, 5).map((p) => ({
            name: safeText(p?.productName, 'Produk'),
            revenue: safeRound(p?.netRevenue, 0),
            marginPct: safeOneDecimal(p?.marginPct, 0),
            sharePct: safeOneDecimal(p?.revenueSharePct, 0),
            hasMissingHpp: Boolean(p?.hasMissingHpp),
          })),
          attentionProducts: attentionProducts.slice(0, 5).map((p) => ({
            name: safeText(p?.productName, 'Produk'),
            revenue: safeRound(p?.netRevenue, 0),
            marginPct: safeOneDecimal(p?.marginPct, 0),
            sharePct: safeOneDecimal(p?.revenueSharePct, 0),
            hasMissingHpp: Boolean(p?.hasMissingHpp),
          })),
          topExpenseCategories: expenseBreakdown.slice(0, 5).map((e) => ({
            category: safeText(e?.category, 'Biaya Operasional'),
            amount: safeRound(e?.amount, 0),
            shareOfCostPct: safeOneDecimal(e?.shareOfTotalCostPct, 0),
            momPct: safeNullableOneDecimal(e?.momPct),
          })),
          ...(wasteCount30d > 0 ? { wasteCount30d, wasteValue30d: safeRound(wasteValue30d, 0) } : {}),
          existingInsights: insights.slice(0, 5).map((ins) => ({
            severity: safeText(ins?.severity, 'info'),
            title: safeText(ins?.title, ''),
            observation: safeText(ins?.observation, '').slice(0, 160),
          })),
          existingWarnings: warnings.slice(0, 5).map((w) => ({
            severity: safeText(w?.severity, 'info'),
            title: safeText(w?.title, ''),
          })),
        },
      };

      const digestHash = buildStableClientHash(JSON.stringify(payload));
      const key = `${activeBranchId || 'default'}:${scope}:${periodKey}:${trendWindowMonths}:${digestHash}`;
      return {
        digest: payload,
        clientCacheKey: key,
        isBreakdownLimitedTo30Days: breakdownLimited,
        digestBuildError: '',
      };
    } catch (err: unknown) {
      console.error('[OwnerNalaAnalystModal] Gagal merangkum digest:', err);
      return {
        digest: null as OwnerNalaDigestPayload | null,
        clientCacheKey: '',
        isBreakdownLimitedTo30Days: false,
        digestBuildError:
          'Ringkasan angka periode ini belum siap dibaca oleh Nala. Coba segarkan rekap lalu buka lagi.',
      };
    }
  }, [
    isOpen,
    analyticsInput,
    trendWindowMonths,
    anchorMonth,
    isDemoMode,
    isFullHistoryLoaded,
    loadedCutoffYmd,
    summary,
    safeTodayYmd,
    wasteRecords,
    activeBranchId,
    activeBranchName,
    storeName,
    ownerName,
    scope,
    periodKey,
    dataSourceLabel,
    isHppLimitedTo30Days,
    monthlyProvisionTotal,
    periodProvisionAmount,
    profitAfterProvision,
    cumulativeRecap,
  ]);

  const resolveBearerToken = async (): Promise<string | null> => {
    if (isDemoMode) return null;
    if (getAccessToken) {
      return await getAccessToken();
    }
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || null;
  };

  // Saat modal dibuka: cek cache sesi lokal + status kuota/entitlement ringan (TANPA memanggil Gemini)
  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      return;
    }

    setAnalyzeError('');
    setFollowUpError('');

    if (clientCacheKey) {
      const localCached = readClientSessionCache(clientCacheKey);
      if (localCached) {
        setReport(localCached.report);
        setSessionId(localCached.sessionId);
        setGeneratedAt(localCached.generatedAt);
        setFollowUps(localCached.followUps || []);
        setIsFromCache(true);
      } else {
        setReport(null);
        setSessionId('');
        setGeneratedAt('');
        setFollowUps([]);
        setIsFromCache(false);
      }
    }

    if (isDemoMode || !isTenantOwner) {
      setStatusInfo(null);
      setStatusError('');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    const loadStatus = async () => {
      setIsLoadingStatus(true);
      setStatusError('');
      try {
        const token = await resolveBearerToken();
        if (controller.signal.aborted) return;
        if (!token) {
          setStatusError('Sesi login tidak ditemukan. Silakan masuk ulang.');
          return;
        }
        const query = activeBranchId ? `?branchId=${encodeURIComponent(activeBranchId)}` : '';
        const res = await fetch(`/api/owner/ai-analyst/status${query}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const body = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setStatusError(safeText(body?.error, 'Tidak dapat memeriksa status akses Nala.'));
          return;
        }
        const typed = body as OwnerNalaStatusResponse;
        setStatusInfo(typed);
        const cleanQuota = normalizeClientQuota(typed?.quota);
        if (cleanQuota) setQuota(cleanQuota);
      } catch (err: unknown) {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        setStatusError(err instanceof Error ? err.message : 'Gagal terhubung ke server.');
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingStatus(false);
        }
      }
    };

    void loadStatus();
    return () => {
      controller.abort();
    };
  }, [isOpen, clientCacheKey, isDemoMode, isTenantOwner, activeBranchId]);

  if (!isOpen) return null;

  const canRunAnalyze =
    !isDemoMode &&
    isTenantOwner &&
    Boolean(digest) &&
    !digestBuildError &&
    !isAnalyzing &&
    !isSubmittingFollowUp &&
    (statusInfo ? Boolean(statusInfo.canUse) : !isLoadingStatus && !statusError);

  const safeFollowUps = Array.isArray(followUps) ? followUps : [];
  const remainingFollowUps = Math.max(0, OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION - safeFollowUps.length);

  const handleRunAnalysis = async (forceRefresh = false) => {
    if (isDemoMode || !isTenantOwner || !digest || isAnalyzing) return;

    if (!forceRefresh && clientCacheKey) {
      const localCached = readClientSessionCache(clientCacheKey);
      if (localCached) {
        setReport(localCached.report);
        setSessionId(localCached.sessionId);
        setGeneratedAt(localCached.generatedAt);
        setFollowUps(localCached.followUps || []);
        setIsFromCache(true);
        setAnalyzeError('');
        return;
      }
    }

    setIsAnalyzing(true);
    setAnalyzeError('');
    setFollowUpError('');

    try {
      const token = await resolveBearerToken();
      if (!token) {
        setAnalyzeError('Sesi login tidak ditemukan. Silakan masuk ulang.');
        return;
      }

      const reqBody: OwnerNalaAnalyzeRequest = {
        branchId: activeBranchId || null,
        mode: 'initial',
        forceRefresh,
        digest,
      };

      const res = await fetch('/api/owner/ai-analyst/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(reqBody),
      });

      const body = await res.json().catch(() => ({}));
      const cleanQuota = normalizeClientQuota(body?.quota);
      if (cleanQuota) {
        setQuota(cleanQuota);
      }

      const cleanReport = normalizeClientReport(body?.report);
      if (!res.ok || !body?.ok || !cleanReport) {
        setAnalyzeError(safeText(body?.error, 'Nala belum dapat menyusun analisis saat ini.'));
        return;
      }

      const typed = body as OwnerNalaAnalyzeResponse;
      const nextSessionId = safeText(typed.sessionId, `nala-${Date.now()}`);
      const nextGeneratedAt = safeText(typed.generatedAt, new Date().toISOString());

      setReport(cleanReport);
      setSessionId(nextSessionId);
      setGeneratedAt(nextGeneratedAt);
      setIsFromCache(Boolean(typed.cached));
      setFollowUps([]);
      setFollowUpInput('');

      if (clientCacheKey) {
        writeClientSessionCache(clientCacheKey, {
          expiresAt: Date.now() + OWNER_NALA_CACHE_TTL_MS,
          sessionId: nextSessionId,
          generatedAt: nextGeneratedAt,
          cacheKeyFingerprint: safeText(typed.cacheKeyFingerprint, ''),
          report: cleanReport,
          followUps: [],
        });
      }
    } catch (err: unknown) {
      setAnalyzeError(err instanceof Error ? err.message : 'Gagal menghubungi server Nala AI Analyst.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSubmitFollowUp = async (customQuestion?: string) => {
    if (isDemoMode || !isTenantOwner || !digest || !report || !sessionId || isSubmittingFollowUp) return;
    if (remainingFollowUps <= 0) return;

    const cleanQuestion = safeText(customQuestion ?? followUpInput, '')
      .trim()
      .slice(0, OWNER_NALA_MAX_FOLLOW_UP_CHARS);
    if (cleanQuestion.length < 3) {
      setFollowUpError('Tuliskan pertanyaan singkat minimal 3 karakter.');
      return;
    }

    setIsSubmittingFollowUp(true);
    setFollowUpError('');

    try {
      const token = await resolveBearerToken();
      if (!token) {
        setFollowUpError('Sesi login tidak ditemukan. Silakan masuk ulang.');
        return;
      }

      const reqBody: OwnerNalaAnalyzeRequest = {
        branchId: activeBranchId || null,
        mode: 'follow_up',
        digest,
        followUp: {
          sessionId,
          question: cleanQuestion,
          previousHeadline: safeText(report.headline, ''),
          previousSummary: safeText(report.strategyAndNumbers?.summary, '').slice(0, 450),
          turnIndex: safeFollowUps.length + 1,
        },
      };

      const res = await fetch('/api/owner/ai-analyst/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(reqBody),
      });

      const body = await res.json().catch(() => ({}));
      const cleanQuota = normalizeClientQuota(body?.quota);
      if (cleanQuota) {
        setQuota(cleanQuota);
      }

      const cleanFollowUp = normalizeClientFollowUp(body?.followUpAnswer);
      if (!res.ok || !body?.ok || !cleanFollowUp) {
        setFollowUpError(safeText(body?.error, 'Nala belum dapat menjawab pertanyaan lanjutan saat ini.'));
        return;
      }

      const typed = body as OwnerNalaAnalyzeResponse;
      const nextFollowUps = [...safeFollowUps, cleanFollowUp];
      setFollowUps(nextFollowUps);
      setFollowUpInput('');

      if (clientCacheKey) {
        writeClientSessionCache(clientCacheKey, {
          expiresAt: Date.now() + OWNER_NALA_CACHE_TTL_MS,
          sessionId,
          generatedAt: generatedAt || safeText(typed.generatedAt, new Date().toISOString()),
          cacheKeyFingerprint: safeText(typed.cacheKeyFingerprint, ''),
          report,
          followUps: nextFollowUps,
        });
      }
    } catch (err: unknown) {
      setFollowUpError(err instanceof Error ? err.message : 'Gagal mengirim pertanyaan lanjutan.');
    } finally {
      setIsSubmittingFollowUp(false);
    }
  };

  const handleLoadFullHistoryInsideModal = async () => {
    if (!onLoadFullHistory || isLoadingFullHistory) return;
    setIsLoadingFullHistory(true);
    try {
      await onLoadFullHistory();
    } finally {
      setIsLoadingFullHistory(false);
    }
  };

  const has30DayLimitation = Boolean(isHppLimitedTo30Days || isBreakdownLimitedTo30Days);
  const periodLabelDisplay = safeText(summary?.period?.label, 'Periode Aktif');

  const safeHighlights = Array.isArray(report?.strategyAndNumbers?.keyHighlights)
    ? report.strategyAndNumbers.keyHighlights
    : [];
  const safePriorityActions = Array.isArray(report?.priorityActions) ? report.priorityActions : [];
  const safeSuggestedFollowUps = Array.isArray(report?.suggestedFollowUps) ? report.suggestedFollowUps : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nala-owner-analyst-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-indigo-50 via-white to-pink-50 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <SparklesIcon className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 id="nala-owner-analyst-title" className="text-base font-bold text-slate-900">
                  Nala · AI Analyst untuk Owner
                </h3>
                <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[11px] font-semibold">
                  On-Demand · Read-Only
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                Ahli strategi, mentor &amp; motivator bisnis · Cabang{' '}
                <strong className="text-slate-800">{activeBranchName || 'Aktif'}</strong> · Periode{' '}
                <strong className="text-slate-800">{periodLabelDisplay}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label="Tutup panel Nala AI Analyst"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        {/* Body scrollable */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Guardrail Mode Demo */}
          {isDemoMode ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
              <LockClosedIcon className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 space-y-1">
                <p className="font-bold text-sm">Mode Demo Terisolasi</p>
                <p className="leading-relaxed">
                  Nala AI Analyst dinonaktifkan pada Mode Demo agar sesi simulasi tetap terisolasi penuh dan tidak memakai kuota layanan produksi.
                </p>
              </div>
            </div>
          ) : !isTenantOwner ? (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-start gap-3">
              <LockClosedIcon className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="text-xs text-rose-900 space-y-1">
                <p className="font-bold text-sm">Khusus Akun Owner Utama</p>
                <p className="leading-relaxed">
                  Fitur Nala AI Analyst hanya dapat dijalankan oleh akun Owner utama toko karena membaca ringkasan laba bersih, kas likuid, dan strategi keuangan menyeluruh.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Bar Kontrol Rentang Tren, Status Kuota, & Tombol Aksi */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-600">Tren lintas periode:</span>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                      {([6, 12, 24] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          disabled={isAnalyzing}
                          onClick={() => setTrendWindowMonths(m)}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                            trendWindowMonths === m
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {m} Bln
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {quota && (
                      <span
                        className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 tabular-nums"
                        title={quota.resetNote}
                      >
                        Sisa kuota hari ini: {quota.remainingToday}/{quota.dailyLimit}
                      </span>
                    )}
                    {report ? (
                      <button
                        type="button"
                        disabled={!canRunAnalyze}
                        onClick={() => void handleRunAnalysis(true)}
                        className="px-3 py-1.5 rounded-lg border border-indigo-300 bg-white text-indigo-700 hover:bg-indigo-50 text-xs font-semibold disabled:opacity-50 transition-colors"
                      >
                        {isAnalyzing ? 'Menganalisis...' : 'Analisis Ulang'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canRunAnalyze}
                        onClick={() => void handleRunAnalysis(false)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors"
                      >
                        <SparklesIcon className="h-3.5 w-3.5" />
                        <span>{isAnalyzing ? 'Nala sedang menganalisis...' : 'Analisis Sekarang'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Strip Kejujuran Cakupan Data */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 pt-2 border-t border-slate-200/80">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ShieldCheckIcon className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>
                      {has30DayLimitation
                        ? 'Rekap bulanan & saldo kas sudah lintas periode; rincian produk/HPP & kategori biaya mencakup ~30 hari terakhir (Mode Hemat).'
                        : 'Rekap lintas periode, kas, dan rincian produk/biaya terbaca sesuai filter aktif.'}
                    </span>
                  </div>
                  {has30DayLimitation && onLoadFullHistory && (
                    <button
                      type="button"
                      disabled={isLoadingFullHistory || isAnalyzing}
                      onClick={handleLoadFullHistoryInsideModal}
                      className="text-indigo-700 hover:text-indigo-900 font-semibold underline whitespace-nowrap disabled:opacity-50"
                    >
                      {isLoadingFullHistory ? 'Memuat riwayat...' : 'Muat Riwayat Penuh'}
                    </button>
                  )}
                </div>
              </div>

              {digestBuildError && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
                  <ExclamationTriangleIcon className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{digestBuildError}</span>
                </div>
              )}

              {/* Status Akses Terkunci (Kill-Switch / Entitlement) */}
              {isLoadingStatus && !statusInfo && (
                <div className="text-xs text-slate-500 px-1">Memeriksa akses &amp; kuota layanan Nala...</div>
              )}

              {statusError && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-xs text-rose-800 flex items-start gap-2.5">
                  <ExclamationTriangleIcon className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{statusError}</span>
                </div>
              )}

              {statusInfo && !statusInfo.canUse && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
                  <LockClosedIcon className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-900 space-y-1">
                    <p className="font-bold text-sm">Akses Nala AI Analyst Belum Aktif</p>
                    <p className="leading-relaxed">{statusInfo.lockMessage}</p>
                  </div>
                </div>
              )}

              {analyzeError && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-xs text-rose-800 flex items-start gap-2.5">
                  <ExclamationTriangleIcon className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{analyzeError}</span>
                </div>
              )}

              {/* Empty State Sebelum Klik Analisis */}
              {!report && !isAnalyzing && !digestBuildError && (!statusInfo || statusInfo.canUse) && (
                <div className="border border-dashed border-slate-300 rounded-xl p-6 text-center space-y-2.5 bg-white">
                  <div className="mx-auto h-11 w-11 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center">
                    <SparklesIcon className="h-6 w-6" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Siap Membaca Ringkasan {periodLabelDisplay}
                  </h4>
                  <p className="text-xs text-slate-600 max-w-lg mx-auto leading-relaxed">
                    Nala hanya bekerja saat Anda klik <strong>Analisis Sekarang</strong>. Hanya ringkasan angka terhitung yang dibaca (hemat kuota, otomatis disimpan di cache sesi), dan Nala tidak pernah mengubah data atau transaksi secara otomatis.
                  </p>
                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={!canRunAnalyze}
                      onClick={() => void handleRunAnalysis(false)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors"
                    >
                      <SparklesIcon className="h-4 w-4" />
                      <span>Analisis Sekarang</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Loading Skeleton saat Analisis Berjalan */}
              {isAnalyzing && (
                <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-5 space-y-3 animate-pulse">
                  <div className="flex items-center gap-2 text-xs font-semibold text-indigo-800">
                    <SparklesIcon className="h-4 w-4" />
                    <span>Nala sedang menyusun evaluasi strategi, prioritas aksi, dan catatan mentor...</span>
                  </div>
                  <div className="h-3 bg-indigo-200/70 rounded w-3/4" />
                  <div className="h-3 bg-indigo-200/60 rounded w-full" />
                  <div className="h-3 bg-indigo-200/50 rounded w-5/6" />
                </div>
              )}

              {/* Hasil 3 Blok Terstruktur Nala */}
              {report && !isAnalyzing && (
                <div className="space-y-4">
                  {/* Headline & Status Cache */}
                  <div className="bg-slate-900 text-white rounded-xl p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-indigo-300 uppercase tracking-wide">
                        Ringkasan Utama Nala
                      </span>
                      <div className="flex items-center gap-2">
                        {isFromCache && (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-semibold">
                            Dari Cache · Hemat Kuota
                          </span>
                        )}
                        {generatedAt && formatTimeWib(generatedAt) && (
                          <span className="text-slate-300">
                            Diperbarui {formatTimeWib(generatedAt)} WIB
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-sm sm:text-base font-bold leading-snug">{report.headline}</p>
                    <p className="text-[11px] text-slate-300 leading-relaxed border-t border-slate-700/80 pt-2">
                      Catatan cakupan data: {report.dataCaveatNotice}
                    </p>
                  </div>

                  {/* BLOK 1: STRATEGI & ANGKA */}
                  <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900">1. Strategi &amp; Angka</h4>
                      <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">
                        Tren {trendWindowMonths} Bln + Periode Aktif
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {report.strategyAndNumbers?.summary || ''}
                    </p>
                    {safeHighlights.length > 0 && (
                      <ul className="space-y-1.5 text-xs text-slate-700">
                        {safeHighlights.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <CheckCircleIcon className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
                            <span className="leading-relaxed">{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {report.strategyAndNumbers?.profitVsCashNote && (
                      <div className="bg-cyan-50/70 border border-cyan-200 rounded-lg p-3 text-xs text-cyan-950">
                        <span className="font-bold">Laba Akrual vs Kas Riil: </span>
                        <span className="leading-relaxed">{report.strategyAndNumbers.profitVsCashNote}</span>
                      </div>
                    )}
                  </section>

                  {/* BLOK 2: SARAN AKSI PRIORITAS */}
                  <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900">2. Saran Aksi Prioritas</h4>
                      <span className="text-[11px] text-slate-500">
                        Keputusan penuh di tangan Owner (tanpa auto-eksekusi)
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {safePriorityActions.map((act, idx) => (
                        <div
                          key={`${act.priority}-${idx}`}
                          className="border border-slate-200 rounded-lg p-3 bg-slate-50/60 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="h-5 w-5 rounded-md bg-pink-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                                {act.priority || idx + 1}
                              </span>
                              <p className="text-xs sm:text-sm font-bold text-slate-900">{act.title}</p>
                            </div>
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                              {act.targetArea}
                            </span>
                          </div>
                          {act.rationale && (
                            <p className="text-xs text-slate-700 leading-relaxed pl-7">{act.rationale}</p>
                          )}
                          {act.expectedImpact && (
                            <p className="text-[11px] text-emerald-800 font-medium pl-7">
                              Dampak yang diharapkan: {act.expectedImpact}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* BLOK 3: MENTOR & MOTIVATOR */}
                  <section className="bg-gradient-to-br from-amber-50/80 via-white to-pink-50/70 border border-amber-200 rounded-xl p-4 space-y-2.5">
                    <h4 className="text-sm font-bold text-slate-900">3. Mentor &amp; Motivator</h4>
                    <div className="space-y-2 text-xs text-slate-700 leading-relaxed">
                      {report.mentorAndMotivator?.appreciation && (
                        <p>
                          <strong className="text-slate-900">Apresiasi: </strong>
                          {report.mentorAndMotivator.appreciation}
                        </p>
                      )}
                      {report.mentorAndMotivator?.mentorPerspective && (
                        <p>
                          <strong className="text-slate-900">Sudut Pandang Mentor: </strong>
                          {report.mentorAndMotivator.mentorPerspective}
                        </p>
                      )}
                      {report.mentorAndMotivator?.motivationNote && (
                        <div className="bg-white/90 border border-amber-200/90 rounded-lg p-3 text-slate-800 font-medium italic">
                          &ldquo;{report.mentorAndMotivator.motivationNote}&rdquo;
                        </div>
                      )}
                    </div>
                  </section>

                  {/* OPSI TANYA LANJUTAN SINGKAT */}
                  <section className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                        Tanya Lanjutan Singkat
                      </h4>
                      <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                        Sisa {remainingFollowUps}/{OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION} sesi ini
                      </span>
                    </div>

                    {/* Jawaban Lanjutan Sebelumnya */}
                    {safeFollowUps.length > 0 && (
                      <div className="space-y-2.5">
                        {safeFollowUps.map((fu, idx) => {
                          const safeKeyPoints = Array.isArray(fu?.keyPoints) ? fu.keyPoints : [];
                          return (
                            <div key={idx} className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
                              <p className="text-xs font-bold text-indigo-800">Q: {fu.question}</p>
                              <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                                {fu.answer}
                              </p>
                              {safeKeyPoints.length > 0 && (
                                <ul className="space-y-1 text-xs text-slate-700 pl-1">
                                  {safeKeyPoints.map((kp, kIdx) => (
                                    <li key={kIdx} className="flex items-start gap-1.5">
                                      <span className="text-indigo-600 font-bold">•</span>
                                      <span>{kp}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                              {fu.cautionNote && (
                                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                                  {fu.cautionNote}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {remainingFollowUps > 0 ? (
                      <>
                        {/* Pilihan Pertanyaan Cepat */}
                        {safeSuggestedFollowUps.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {safeSuggestedFollowUps.map((sug, idx) => (
                              <button
                                key={idx}
                                type="button"
                                disabled={isSubmittingFollowUp}
                                onClick={() => setFollowUpInput(safeText(sug, '').slice(0, OWNER_NALA_MAX_FOLLOW_UP_CHARS))}
                                className="text-left px-2.5 py-1 rounded-md border border-indigo-200 bg-white hover:bg-indigo-50 text-[11px] text-indigo-800 font-medium transition-colors disabled:opacity-50"
                              >
                                {sug}
                              </button>
                            ))}
                          </div>
                        )}

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleSubmitFollowUp();
                          }}
                          className="space-y-1.5"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={followUpInput}
                              onChange={(e) => setFollowUpInput(e.target.value.slice(0, OWNER_NALA_MAX_FOLLOW_UP_CHARS))}
                              maxLength={OWNER_NALA_MAX_FOLLOW_UP_CHARS}
                              disabled={isSubmittingFollowUp}
                              placeholder="Tanyakan tindak lanjut singkat dari angka di atas..."
                              className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 disabled:bg-slate-100"
                            />
                            <button
                              type="submit"
                              disabled={isSubmittingFollowUp || followUpInput.trim().length < 3}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 transition-colors shrink-0"
                            >
                              <PaperAirplaneIcon className="h-3.5 w-3.5" />
                              <span>{isSubmittingFollowUp ? 'Mengirim...' : 'Tanya'}</span>
                            </button>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>
                              {followUpError ? (
                                <span className="text-rose-600">{followUpError}</span>
                              ) : (
                                'Gunakan pertanyaan singkat terkait hasil analisis di atas.'
                              )}
                            </span>
                            <span className="tabular-nums">
                              {followUpInput.length}/{OWNER_NALA_MAX_FOLLOW_UP_CHARS}
                            </span>
                          </div>
                        </form>
                      </>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Batas {OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION} tanya lanjutan untuk sesi ini telah terpakai. Tutup atau jalankan analisis pada periode lain bila perlu.
                      </p>
                    )}
                  </section>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>Nala hanya memberikan rekomendasi berbasis ringkasan angka — tidak mengubah data toko.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-xs font-semibold"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};

const OwnerNalaAnalystModal = (props: OwnerNalaAnalystModalProps) => {
  if (!props.isOpen) return null;
  return (
    <OwnerNalaErrorBoundary isOpen={props.isOpen} onClose={props.onClose}>
      <OwnerNalaAnalystModalInner {...props} />
    </OwnerNalaErrorBoundary>
  );
};

export default OwnerNalaAnalystModal;
