import crypto from 'crypto';
import { GoogleGenAI, Type } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  evaluateEffectiveAiAccess,
  loadPlatformAiConfig,
  loadTenantAiAddonRecord,
  loadTenantAiEntitlement,
  loadTenantAiSettings,
  resolveEffectiveAiModel,
} from './branchChatAiService.js';
import { deriveTenantAiLabels } from '../../shared/tenantAiTypes.js';
import {
  OWNER_NALA_CACHE_TTL_MS,
  OWNER_NALA_DAILY_LIMIT_DEFAULT,
  OWNER_NALA_MAX_FOLLOW_UP_CHARS,
  OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION,
  OWNER_NALA_PER_MINUTE_LIMIT,
  type OwnerNalaActionPriorityItem,
  type OwnerNalaAnalyzeRequest,
  type OwnerNalaAnalyzeResponse,
  type OwnerNalaDeltaCompact,
  type OwnerNalaDigestPayload,
  type OwnerNalaFollowUpAnswer,
  type OwnerNalaQuotaSnapshot,
  type OwnerNalaScope,
  type OwnerNalaStatusResponse,
  type OwnerNalaStructuredReport,
  type OwnerNalaTrendPreset,
} from '../../shared/ownerNalaAnalystTypes.js';

const MAX_DIGEST_JSON_BYTES = 28 * 1024;
const MAX_CACHE_ENTRIES = 200;
const MAX_SESSION_TRACKER_ENTRIES = 300;
const SESSION_TRACKER_TTL_MS = 4 * 60 * 60 * 1000;
const PER_MINUTE_WINDOW_MS = 60 * 1000;

const VALID_SCOPES = new Set<OwnerNalaScope>([
  'selected_month',
  'selected_year',
  'custom_range',
  'all_time',
]);

const VALID_TREND_PRESETS = new Set<OwnerNalaTrendPreset>([
  'semester_1',
  'semester_2',
  'annual',
  'biennial',
]);

interface CachedInitialEntry {
  expiresAt: number;
  generatedAt: string;
  sessionId: string;
  report: OwnerNalaStructuredReport;
}

interface CachedFollowUpEntry {
  expiresAt: number;
  generatedAt: string;
  followUpAnswer: OwnerNalaFollowUpAnswer;
}

interface SessionFollowUpEntry {
  count: number;
  expiresAt: number;
}

const initialReportCache = new Map<string, CachedInitialEntry>();
const followUpAnswerCache = new Map<string, CachedFollowUpEntry>();
const tenantDailyUsageMap = new Map<string, number>(); // key: `${tenantId}::${utcYmd}`
const tenantMinuteBuckets = new Map<string, number[]>(); // key: tenantId -> timestamps ms
const sessionFollowUpCounter = new Map<string, SessionFollowUpEntry>(); // key: `${tenantId}::${branchId}::${sessionId}`

function getUtcBusinessYmd(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function getDailyLimitForOwnerNala(): number {
  const raw = Number(process.env.OWNER_NALA_DAILY_LIMIT || OWNER_NALA_DAILY_LIMIT_DEFAULT);
  if (!Number.isFinite(raw)) return OWNER_NALA_DAILY_LIMIT_DEFAULT;
  return Math.max(5, Math.min(30, Math.trunc(raw)));
}

function pruneOldDailyCounters(todayYmd: string) {
  if (tenantDailyUsageMap.size <= 300) return;
  for (const key of tenantDailyUsageMap.keys()) {
    if (!key.endsWith(`::${todayYmd}`)) {
      tenantDailyUsageMap.delete(key);
    }
  }
}

function getTenantDailyUsage(tenantId: string, todayYmd: string): number {
  return tenantDailyUsageMap.get(`${tenantId}::${todayYmd}`) || 0;
}

function incrementTenantDailyUsage(tenantId: string, todayYmd: string): number {
  pruneOldDailyCounters(todayYmd);
  const key = `${tenantId}::${todayYmd}`;
  const next = (tenantDailyUsageMap.get(key) || 0) + 1;
  tenantDailyUsageMap.set(key, next);
  return next;
}

function buildQuotaSnapshot(tenantId: string, todayYmd: string): OwnerNalaQuotaSnapshot {
  const dailyLimit = getDailyLimitForOwnerNala();
  const usedToday = getTenantDailyUsage(tenantId, todayYmd);
  return {
    dailyLimit,
    usedToday,
    remainingToday: Math.max(0, dailyLimit - usedToday),
    perMinuteLimit: OWNER_NALA_PER_MINUTE_LIMIT,
    maxFollowUpsPerSession: OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION,
    resetNote: 'Kuota evaluasi baru diperbarui setiap hari (cut-off 07:00 WIB). Hasil periode & angka sama memakai cache tanpa memotong kuota.',
  };
}

function checkAndRecordMinuteLimit(tenantId: string, nowMs: number): { ok: boolean; retryAfterSec: number } {
  const prev = tenantMinuteBuckets.get(tenantId) || [];
  const active = prev.filter((ts) => nowMs - ts < PER_MINUTE_WINDOW_MS);
  if (active.length >= OWNER_NALA_PER_MINUTE_LIMIT) {
    const oldest = active[0] || nowMs;
    const retryAfterSec = Math.max(5, Math.ceil((PER_MINUTE_WINDOW_MS - (nowMs - oldest)) / 1000));
    tenantMinuteBuckets.set(tenantId, active);
    return { ok: false, retryAfterSec };
  }
  active.push(nowMs);
  tenantMinuteBuckets.set(tenantId, active);
  return { ok: true, retryAfterSec: 0 };
}

function pruneMapBySizeAndExpiry<T extends { expiresAt: number }>(
  map: Map<string, T>,
  maxEntries: number,
  nowMs: number
) {
  for (const [k, v] of map.entries()) {
    if (v.expiresAt <= nowMs) {
      map.delete(k);
    }
  }
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    if (!oldestKey) break;
    map.delete(oldestKey);
  }
}

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(n * 100) / 100;
}

function safeNullableNum(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

function stripRawHtmlAndControlChars(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<\/?[a-z][a-z0-9]*(?:\s+[^<>]*)?\/?>/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeAiOutputText(raw: unknown, maxLen: number): string {
  const cleaned = String(raw ?? '')
    .replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6]|tr)\s*>/gi, '\n')
    .replace(/<\/?[a-z][a-z0-9]*(?:\s+[^<>]*)?\/?>/gi, '')
    .replace(/\b(gemini|supabase|postgresql|postgres|sql|api[_\s-]?key|json|rpc|system\s+prompt)\b/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned.slice(0, maxLen);
}

function normalizeDelta(raw: unknown): OwnerNalaDeltaCompact {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    current: safeNum(obj.current, 0),
    previous: safeNullableNum(obj.previous),
    diff: safeNullableNum(obj.diff),
    pct: safeNullableNum(obj.pct),
    available: Boolean(obj.available),
  };
}

function normalizeDigest(
  raw: unknown,
  resolvedBranch: { id: string; name: string }
): { ok: true; digest: OwnerNalaDigestPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Ringkasan data analisis tidak ditemukan.' };
  }

  const rawSize = Buffer.byteLength(JSON.stringify(raw), 'utf8');
  if (rawSize > MAX_DIGEST_JSON_BYTES) {
    return {
      ok: false,
      error: 'Ukuran ringkasan data melebihi batas aman. Muat ulang halaman lalu coba lagi.',
    };
  }

  const obj = raw as Record<string, unknown>;
  const ctxRaw = (obj.context && typeof obj.context === 'object' ? obj.context : {}) as Record<string, unknown>;
  const covRaw = (obj.dataCoverageMeta && typeof obj.dataCoverageMeta === 'object'
    ? obj.dataCoverageMeta
    : {}) as Record<string, unknown>;
  const kpiRaw = (obj.executiveKpis && typeof obj.executiveKpis === 'object'
    ? obj.executiveKpis
    : {}) as Record<string, unknown>;
  const cashRaw = (obj.cashAndWorkingCapital && typeof obj.cashAndWorkingCapital === 'object'
    ? obj.cashAndWorkingCapital
    : {}) as Record<string, unknown>;
  const sigRaw = (obj.topOperationalSignals && typeof obj.topOperationalSignals === 'object'
    ? obj.topOperationalSignals
    : {}) as Record<string, unknown>;

  const scopeCandidate = String(ctxRaw.scope || 'selected_month') as OwnerNalaScope;
  const scope: OwnerNalaScope = VALID_SCOPES.has(scopeCandidate) ? scopeCandidate : 'selected_month';

  const rawWin = Number(ctxRaw.analysisWindowMonths);
  const analysisWindowMonths: 6 | 12 | 24 = rawWin === 6 || rawWin === 24 ? rawWin : 12;

  const presetCandidate = String(ctxRaw.trendPreset || 'annual') as OwnerNalaTrendPreset;
  const trendPreset: OwnerNalaTrendPreset = VALID_TREND_PRESETS.has(presetCandidate)
    ? presetCandidate
    : analysisWindowMonths === 24
    ? 'biennial'
    : analysisWindowMonths === 6
    ? 'semester_2'
    : 'annual';

  const trendRaw = Array.isArray(obj.crossPeriodTrendCompact) ? obj.crossPeriodTrendCompact : [];
  const crossPeriodTrendCompact = trendRaw.slice(-36).map((item) => {
    const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const rev = safeNum(r.totalRevenue, 0);
    const orders = Math.max(0, Math.trunc(safeNum(r.orderCount, 0)));
    const profit = safeNum(r.netProfit, 0);
    const cashFlow = safeNum(r.netCashFlow, 0);
    const isFutureMonth = Boolean(r.isFutureMonth);
    const hasData =
      r.hasData !== undefined
        ? Boolean(r.hasData) && !isFutureMonth
        : !isFutureMonth && (rev > 0 || orders > 0 || profit !== 0 || cashFlow !== 0);
    return {
      month: stripRawHtmlAndControlChars(r.month, 10),
      totalRevenue: rev,
      netProfit: profit,
      netMarginPct: safeNum(r.netMarginPct, 0),
      netCashFlow: cashFlow,
      orderCount: orders,
      isClosed: Boolean(r.isClosed),
      hasData,
      isPartialOngoingMonth: Boolean(r.isPartialOngoingMonth),
      isFutureMonth,
    };
  });

  const mapProducts = (list: unknown) =>
    (Array.isArray(list) ? list : []).slice(0, 5).map((item) => {
      const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      return {
        name: stripRawHtmlAndControlChars(r.name, 70) || 'Produk',
        revenue: safeNum(r.revenue, 0),
        marginPct: safeNum(r.marginPct, 0),
        sharePct: safeNum(r.sharePct, 0),
        hasMissingHpp: Boolean(r.hasMissingHpp),
      };
    });

  const topExpenseCategories = (Array.isArray(sigRaw.topExpenseCategories) ? sigRaw.topExpenseCategories : [])
    .slice(0, 5)
    .map((item) => {
      const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      return {
        category: stripRawHtmlAndControlChars(r.category, 70) || 'Biaya Operasional',
        amount: safeNum(r.amount, 0),
        shareOfCostPct: safeNum(r.shareOfCostPct, 0),
        momPct: safeNullableNum(r.momPct),
      };
    });

  const existingInsights = (Array.isArray(sigRaw.existingInsights) ? sigRaw.existingInsights : [])
    .slice(0, 6)
    .map((item) => {
      const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      return {
        severity: stripRawHtmlAndControlChars(r.severity, 20),
        title: stripRawHtmlAndControlChars(r.title, 100),
        observation: stripRawHtmlAndControlChars(r.observation, 180),
      };
    });

  const existingWarnings = (Array.isArray(sigRaw.existingWarnings) ? sigRaw.existingWarnings : [])
    .slice(0, 6)
    .map((item) => {
      const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      return {
        severity: stripRawHtmlAndControlChars(r.severity, 20),
        title: stripRawHtmlAndControlChars(r.title, 100),
      };
    });

  const activeTrendPoints = crossPeriodTrendCompact.filter((p) => p.hasData && !p.isFutureMonth);
  const completedActiveTrendPoints = activeTrendPoints.filter((p) => !p.isPartialOngoingMonth);
  const emptyTrendPoints = crossPeriodTrendCompact.filter((p) => !p.hasData && !p.isFutureMonth);
  const fallbackTodayYmd = stripRawHtmlAndControlChars(ctxRaw.todayYmd, 16) || getUtcBusinessYmd();
  const safeTrendYear =
    stripRawHtmlAndControlChars(ctxRaw.trendYear, 8) || fallbackTodayYmd.slice(0, 4);
  const safePeriodLabel =
    stripRawHtmlAndControlChars(ctxRaw.periodLabel, 90) || 'Periode Aktif';
  const safeTrendRangeLabel =
    stripRawHtmlAndControlChars(ctxRaw.trendRangeLabel, 90) || safePeriodLabel;

  const digest: OwnerNalaDigestPayload = {
    context: {
      branchId: resolvedBranch.id,
      branchName: stripRawHtmlAndControlChars(resolvedBranch.name || ctxRaw.branchName, 80) || 'Cabang Aktif',
      storeName: stripRawHtmlAndControlChars(ctxRaw.storeName, 80) || undefined,
      ownerName: stripRawHtmlAndControlChars(ctxRaw.ownerName, 60) || undefined,
      scope,
      periodKey: stripRawHtmlAndControlChars(ctxRaw.periodKey, 40) || `${trendPreset}_${safeTrendYear}`,
      periodLabel: safePeriodLabel,
      startYmd: stripRawHtmlAndControlChars(ctxRaw.startYmd, 16),
      endYmd: stripRawHtmlAndControlChars(ctxRaw.endYmd, 16),
      comparisonLabel: stripRawHtmlAndControlChars(ctxRaw.comparisonLabel, 60) || undefined,
      analysisWindowMonths,
      trendPreset,
      trendYear: safeTrendYear,
      trendRangeLabel: safeTrendRangeLabel,
      overviewFilterNote: stripRawHtmlAndControlChars(ctxRaw.overviewFilterNote, 180) || undefined,
      includeLegacy: Boolean(ctxRaw.includeLegacy),
      dataSourceLabel: stripRawHtmlAndControlChars(ctxRaw.dataSourceLabel, 80) || undefined,
      todayYmd: fallbackTodayYmd,
    },
    dataCoverageMeta: {
      isFullHistoryLoaded: Boolean(covRaw.isFullHistoryLoaded),
      loadedCutoffYmd: stripRawHtmlAndControlChars(covRaw.loadedCutoffYmd, 16) || undefined,
      isHppLimitedTo30Days: Boolean(covRaw.isHppLimitedTo30Days),
      isBreakdownLimitedTo30Days: Boolean(covRaw.isBreakdownLimitedTo30Days),
      hppSnapshotCoveragePct: safeNum(covRaw.hppSnapshotCoveragePct, 0),
      missingHppProductCount: Math.max(0, Math.trunc(safeNum(covRaw.missingHppProductCount, 0))),
      closedMonthsCount: Math.max(0, Math.trunc(safeNum(covRaw.closedMonthsCount, 0))),
      unclosedCompletedMonthsCount: Math.max(0, Math.trunc(safeNum(covRaw.unclosedCompletedMonthsCount, 0))),
      totalCoveredMonths: Math.max(0, Math.trunc(safeNum(covRaw.totalCoveredMonths, activeTrendPoints.length))),
      isUsingServerMonthlySummary: Boolean(covRaw.isUsingServerMonthlySummary),
      hasLegacyData: Boolean(covRaw.hasLegacyData),
      hasPartialRangeSkippedLegacy: Boolean(covRaw.hasPartialRangeSkippedLegacy),
      earliestActiveMonth: stripRawHtmlAndControlChars(covRaw.earliestActiveMonth, 10) || undefined,
      latestActiveMonth: stripRawHtmlAndControlChars(covRaw.latestActiveMonth, 10) || undefined,
      activeMonthsInRangeCount: Math.max(
        0,
        Math.trunc(safeNum(covRaw.activeMonthsInRangeCount, activeTrendPoints.length))
      ),
      completedActiveMonthsInRangeCount: Math.max(
        0,
        Math.trunc(safeNum(covRaw.completedActiveMonthsInRangeCount, completedActiveTrendPoints.length))
      ),
      emptyMonthsInRangeCount: Math.max(
        0,
        Math.trunc(safeNum(covRaw.emptyMonthsInRangeCount, emptyTrendPoints.length))
      ),
      partialOngoingMonth: stripRawHtmlAndControlChars(covRaw.partialOngoingMonth, 10) || undefined,
      partialOngoingCutoffYmd: stripRawHtmlAndControlChars(covRaw.partialOngoingCutoffYmd, 16) || undefined,
      isSelectedTrendPartial: Boolean(covRaw.isSelectedTrendPartial),
    },
    executiveKpis: {
      totalRevenue: safeNum(kpiRaw.totalRevenue, 0),
      systemRevenue: safeNum(kpiRaw.systemRevenue, 0),
      legacyRevenue: safeNum(kpiRaw.legacyRevenue, 0),
      orderCount: Math.max(0, Math.trunc(safeNum(kpiRaw.orderCount, 0))),
      revenueDelta: normalizeDelta(kpiRaw.revenueDelta),
      estimatedNetProfit: safeNum(kpiRaw.estimatedNetProfit, 0),
      netMarginPct: safeNum(kpiRaw.netMarginPct, 0),
      profitDelta: normalizeDelta(kpiRaw.profitDelta),
      totalCosts: safeNum(kpiRaw.totalCosts, 0),
      materialSpendTotal: safeNum(kpiRaw.materialSpendTotal, 0),
      systemHpp: safeNum(kpiRaw.systemHpp, 0),
      materialSpendVsHppDiff: safeNum(kpiRaw.materialSpendVsHppDiff, 0),
      hppNormalizedNetProfit: safeNum(kpiRaw.hppNormalizedNetProfit, 0),
      capexAssetPurchases: safeNum(kpiRaw.capexAssetPurchases, 0),
      monthlyProvisionTotal: safeNum(kpiRaw.monthlyProvisionTotal, 0),
      periodProvisionAmount: safeNum(kpiRaw.periodProvisionAmount, 0),
      profitAfterProvision: safeNum(kpiRaw.profitAfterProvision, 0),
    },
    cashAndWorkingCapital: {
      currentLiquidCash: safeNum(cashRaw.currentLiquidCash, 0),
      cashDrawerBalance: safeNum(cashRaw.cashDrawerBalance, 0),
      totalBankBalance: safeNum(cashRaw.totalBankBalance, 0),
      ownerHoldBalance: safeNum(cashRaw.ownerHoldBalance, 0),
      periodInflow: safeNum(cashRaw.periodInflow, 0),
      periodOutflow: safeNum(cashRaw.periodOutflow, 0),
      periodNetMutation: safeNum(cashRaw.periodNetMutation, 0),
      activeReceivables: safeNum(cashRaw.activeReceivables, 0),
      overdueReceivablesAmount: safeNum(cashRaw.overdueReceivablesAmount, 0),
      overdueReceivablesCount: Math.max(0, Math.trunc(safeNum(cashRaw.overdueReceivablesCount, 0))),
      unprocessedOrdersAmount: safeNum(cashRaw.unprocessedOrdersAmount, 0),
      unprocessedOrdersCount: Math.max(0, Math.trunc(safeNum(cashRaw.unprocessedOrdersCount, 0))),
      collectionRatePct: safeNum(cashRaw.collectionRatePct, 0),
      currentTotalDebts: safeNum(cashRaw.currentTotalDebts, 0),
      supplierDebt: safeNum(cashRaw.supplierDebt, 0),
      bankAndManualDebt: safeNum(cashRaw.bankAndManualDebt, 0),
      ownerObligations: safeNum(cashRaw.ownerObligations, 0),
      monthlyBankCommitment: safeNum(cashRaw.monthlyBankCommitment, 0),
      workingCapitalExclInventory: safeNum(cashRaw.workingCapitalExclInventory, 0),
      ...(cashRaw.netWorth !== undefined ? { netWorth: safeNum(cashRaw.netWorth, 0) } : {}),
      ...(cashRaw.totalAllAssets !== undefined ? { totalAllAssets: safeNum(cashRaw.totalAllAssets, 0) } : {}),
      ...(cashRaw.totalCapitalInjected !== undefined ? { totalCapitalInjected: safeNum(cashRaw.totalCapitalInjected, 0) } : {}),
      ...(cashRaw.totalOwnerBonusAndPrive !== undefined
        ? { totalOwnerBonusAndPrive: safeNum(cashRaw.totalOwnerBonusAndPrive, 0) }
        : {}),
    },
    crossPeriodTrendCompact,
    topOperationalSignals: {
      topProducts: mapProducts(sigRaw.topProducts),
      attentionProducts: mapProducts(sigRaw.attentionProducts),
      topExpenseCategories,
      ...(sigRaw.wasteCount30d !== undefined ? { wasteCount30d: Math.max(0, Math.trunc(safeNum(sigRaw.wasteCount30d, 0))) } : {}),
      ...(sigRaw.wasteValue30d !== undefined ? { wasteValue30d: safeNum(sigRaw.wasteValue30d, 0) } : {}),
      existingInsights,
      existingWarnings,
    },
  };

  return { ok: true, digest };
}

function computeDigestFingerprint(digest: OwnerNalaDigestPayload): string {
  const stableSubset = {
    scope: digest.context.scope,
    trendPreset: digest.context.trendPreset,
    trendYear: digest.context.trendYear,
    trendRangeLabel: digest.context.trendRangeLabel,
    periodKey: digest.context.periodKey,
    startYmd: digest.context.startYmd,
    endYmd: digest.context.endYmd,
    analysisWindowMonths: digest.context.analysisWindowMonths,
    includeLegacy: digest.context.includeLegacy,
    dataCoverageMeta: digest.dataCoverageMeta,
    executiveKpis: digest.executiveKpis,
    cashAndWorkingCapital: digest.cashAndWorkingCapital,
    crossPeriodTrendCompact: digest.crossPeriodTrendCompact,
    topOperationalSignals: digest.topOperationalSignals,
  };
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(stableSubset))
    .digest('hex')
    .slice(0, 20);
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildInitialSystemInstruction(analystTitle: string, assistantDisplayName: string): string {
  return [
    `Kamu adalah "${analystTitle}" (${assistantDisplayName}), ahli strategi bisnis, mentor, dan motivator khusus untuk Owner usaha percetakan digital.`,
    'Tulis dalam bahasa Indonesia yang natural, lugas, hangat, dan spesifik seperti konsultan bisnis senior yang sedang berdiskusi langsung dengan Owner—hindari kalimat klise/template yang berulang.',
    'ATURAN KEJUJURAN DATA MUTLAK:',
    '1. Hanya gunakan angka dan bulan yang benar-benar ada pada RINGKASAN_DATA. DILARANG KERAS mengarang angka, bulan, produk, atau penyebab yang tidak tercatat di data.',
    '2. Perhatikan flag per bulan di crossPeriodTrendCompact (`hasData`, `isPartialOngoingMonth`, `isFutureMonth`) serta `dataCoverageMeta` (`earliestActiveMonth`, `latestActiveMonth`, `activeMonthsInRangeCount`, `emptyMonthsInRangeCount`, `partialOngoingMonth`, `partialOngoingCutoffYmd`):',
    '   - Bulan dengan `hasData=false` atau `isFutureMonth=true` BUKAN bulan sepi/tutup—nyatakan jujur bahwa data belum tersedia sebelum `earliestActiveMonth` (atau periode belum terjadi), dan JANGAN masukkan ke rata-rata maupun perbandingan bulan sepi.',
    '   - Bulan dengan `isPartialOngoingMonth=true` (misalnya bulan berjalan s/d `partialOngoingCutoffYmd`) WAJIB DIKECUALIKAN dari predikat "bulan paling sepi" atau "penurunan tajam". Sebutkan terpisah sebagai progres berjalan sementara.',
    '   - Untuk memetakan BULAN RAMAI vs BULAN SEPI, bandingkan HANYA bulan-bulan penuh yang `hasData=true`, `isPartialOngoingMonth=false`, dan `isFutureMonth=false`.',
    '3. Bedakan dengan jelas tiga cakupan informasi: (a) performa rentang tren & tahun terpilih (`context.trendRangeLabel`, `executiveKpis`, `crossPeriodTrendCompact`), (b) posisi saldo kas likuid, piutang, dan hutang saat ini (`cashAndWorkingCapital` per `context.todayYmd`), serta (c) rincian produk/HPP/kategori biaya yang jika `isHppLimitedTo30Days=true` atau `isBreakdownLimitedTo30Days=true` HANYA mencakup ~30 hari terakhir (wajib disebutkan jujur di `dataCaveatNotice`).',
    '4. Bedakan estimasi laba akrual vs arus kas riil (piutang belum tertagih, belanja stok bahan, CapEx, dan cicilan/hutang).',
    'GAYA ANALISIS KONTEKSTUAL (ANTI-TEMPLATE):',
    '5. Fokus langsung menjawab pola pada tren & tahun yang dipilih (`context.trendRangeLabel`). Jika bulan aktif penuh >= 2 bulan, sebutkan secara konkret bulan puncak (ramai) vs bulan landai (sepi) beserta angkanya, lalu kaitkan ke kesiapan tim/shift operator, kapasitas mesin, stok bahan, dan strategi pemasaran/promo.',
    '6. Proporsional terhadap panjang data: jika Dwi Tahunan atau Tahunan belum penuh seluruh bulannya (mis. baru mulai `earliestActiveMonth`), akui cakupannya secara jujur dan jangan mengklaim siklus multi-tahun yang belum terbukti.',
    '7. Di blok `priorityActions` (maks 3 aksi), berikan langkah operasional percetakan yang konkret dan langsung menjawab temuan utama rentang tersebut (bukan nasihat generik). Di `suggestedFollowUps`, berikan 2-3 pertanyaan lanjutan spesifik terkait pola bulan ramai/sepi, kesiapan tim, margin, atau kas pada tren yang sedang dilihat.',
    'ATURAN HUMAN-IN-THE-LOOP MUTLAK:',
    '8. Kamu hanya memberi analisis dan rekomendasi untuk diputuskan Owner. DILARANG mengklaim telah mengubah data, membuat transaksi, atau mengeksekusi tindakan otomatis.',
    '9. DILARANG menyebut istilah teknis internal (nama model AI, database, tabel, kueri, token, kuota, atau format kode). Format Rupiah secara ringkas (mis. Rp 12,5 jt atau Rp 450 rb).',
  ].join('\n');
}

function buildFollowUpSystemInstruction(analystTitle: string, assistantDisplayName: string): string {
  return [
    `Kamu adalah "${analystTitle}" (${assistantDisplayName}), ahli strategi dan mentor bisnis percetakan digital untuk Owner.`,
    'Jawab pertanyaan lanjutan Owner secara langsung, natural, membumi, dan benar-benar mengacu pada tren & tahun yang sedang aktif (`context.trendRangeLabel`) beserta fakta angka di RINGKASAN_DATA.',
    'ATURAN WAJIB:',
    '1. DILARANG mengarang angka atau fakta. Patuhi `hasData`, `isPartialOngoingMonth`, dan `earliestActiveMonth`: jangan menyebut bulan kosong sebagai bulan sepi, dan jangan menyebut bulan berjalan parsial (`partialOngoingMonth` s/d `partialOngoingCutoffYmd`) sebagai bulan tersepi.',
    '2. Jika pertanyaan menyentuh detail produk/HPP/biaya >30 hari sementara `isBreakdownLimitedTo30Days=true` atau `isHppLimitedTo30Days=true`, nyatakan dengan jujur bahwa detail tersebut masih mencakup ~30 hari terakhir dan Owner bisa klik Muat Riwayat Penuh bila perlu.',
    '3. Prinsip human-in-the-loop: beri pertimbangan strategis/operasional praktis (termasuk kesiapan tim, produksi, stok, atau kas sesuai pertanyaan), jangan mengklaim melakukan perubahan data otomatis.',
    '4. Gaya lugas dan tidak kaku: maksimal 2 paragraf pendek + maksimal 3 poin kunci praktis yang spesifik.',
    '5. DILARANG menyebut istilah teknis internal (nama model AI, database, token, kuota, kode).',
  ].join('\n');
}

function normalizeStructuredReport(
  rawObj: unknown,
  digest: OwnerNalaDigestPayload
): OwnerNalaStructuredReport {
  const obj = rawObj && typeof rawObj === 'object' ? (rawObj as Record<string, unknown>) : {};
  const strat =
    obj.strategyAndNumbers && typeof obj.strategyAndNumbers === 'object'
      ? (obj.strategyAndNumbers as Record<string, unknown>)
      : {};
  const mentor =
    obj.mentorAndMotivator && typeof obj.mentorAndMotivator === 'object'
      ? (obj.mentorAndMotivator as Record<string, unknown>)
      : {};

  const caveatPieces: string[] = [];
  if (digest.dataCoverageMeta.isSelectedTrendPartial) {
    const startInfo = digest.dataCoverageMeta.earliestActiveMonth
      ? `data tercatat mulai ${digest.dataCoverageMeta.earliestActiveMonth}`
      : `${digest.dataCoverageMeta.activeMonthsInRangeCount} bulan aktif`;
    caveatPieces.push(
      `Rentang ${digest.context.trendRangeLabel} terisi sebagian (${startInfo}); bulan tanpa data tidak dihitung sebagai bulan sepi.`
    );
  }
  if (digest.dataCoverageMeta.partialOngoingMonth) {
    caveatPieces.push(
      `Bulan ${digest.dataCoverageMeta.partialOngoingMonth} masih berjalan (s/d ${digest.dataCoverageMeta.partialOngoingCutoffYmd || digest.context.todayYmd}) sehingga dikecualikan dari perbandingan bulan tersepi.`
    );
  }
  if (digest.dataCoverageMeta.isHppLimitedTo30Days || digest.dataCoverageMeta.isBreakdownLimitedTo30Days) {
    caveatPieces.push(
      'Rekap bulanan & saldo kas live sudah lintas periode, sedangkan rincian HPP produk dan kategori biaya masih mencakup ~30 hari terakhir (Mode Hemat).'
    );
  } else if (digest.dataCoverageMeta.missingHppProductCount > 0) {
    caveatPieces.push(
      `Terdapat ${digest.dataCoverageMeta.missingHppProductCount} produk yang belum memiliki data HPP lengkap.`
    );
  }
  const defaultCaveat =
    caveatPieces.join(' ') ||
    `Ringkasan angka ${digest.context.trendRangeLabel} dan posisi kas live terbaca utuh sesuai data yang tersedia.`;

  const rawHighlights = Array.isArray(strat.keyHighlights) ? strat.keyHighlights : [];
  const keyHighlights = rawHighlights
    .map((x) => sanitizeAiOutputText(x, 240))
    .filter(Boolean)
    .slice(0, 4);

  const rawActions = Array.isArray(obj.priorityActions) ? obj.priorityActions : [];
  const priorityActions: OwnerNalaActionPriorityItem[] = rawActions
    .slice(0, 3)
    .map((item, idx) => {
      const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const pr = (idx + 1) as 1 | 2 | 3;
      return {
        priority: pr,
        title: sanitizeAiOutputText(r.title, 110) || `Prioritas ${pr}`,
        rationale: sanitizeAiOutputText(r.rationale, 260) || 'Perlu peninjauan langsung dari data rentang terpilih.',
        targetArea: sanitizeAiOutputText(r.targetArea, 60) || 'Operasional & Keuangan',
        expectedImpact: sanitizeAiOutputText(r.expectedImpact, 180) || 'Menjaga kesehatan arus kas dan margin bersih.',
      };
    });

  const rawSuggested = Array.isArray(obj.suggestedFollowUps) ? obj.suggestedFollowUps : [];
  const suggestedFollowUps = rawSuggested
    .map((x) => sanitizeAiOutputText(x, 120))
    .filter(Boolean)
    .slice(0, 3);

  return {
    headline:
      sanitizeAiOutputText(obj.headline, 180) ||
      `Evaluasi ${digest.context.trendRangeLabel} untuk ${digest.context.branchName}.`,
    dataCaveatNotice: sanitizeAiOutputText(obj.dataCaveatNotice, 420) || defaultCaveat,
    strategyAndNumbers: {
      summary:
        sanitizeAiOutputText(strat.summary, 700) ||
        'Ringkasan strategi sedang disusun berdasarkan metrik omzet, laba, dan kas cabang aktif.',
      keyHighlights:
        keyHighlights.length > 0
          ? keyHighlights
          : ['Pantau konsistensi margin bersih dan kecepatan penagihan piutang pelanggan.'],
      profitVsCashNote:
        sanitizeAiOutputText(strat.profitVsCashNote, 360) ||
        'Pastikan estimasi laba akrual selalu selaras dengan kas riil yang masuk ke laci maupun rekening usaha.',
    },
    priorityActions:
      priorityActions.length > 0
        ? priorityActions
        : [
            {
              priority: 1,
              title: 'Tinjau Piutang & Arus Kas Periode Berjalan',
              rationale: 'Menjaga rasio penagihan agar kas likuid tetap sehat untuk kebutuhan bahan dan operasional.',
              targetArea: 'Piutang & Kas',
              expectedImpact: 'Mempercepat perputaran kas toko.',
            },
          ],
    mentorAndMotivator: {
      appreciation:
        sanitizeAiOutputText(mentor.appreciation, 320) ||
        'Konsistensi Anda memantau angka bisnis secara rutin adalah fondasi penting untuk membawa percetakan naik kelas.',
      mentorPerspective:
        sanitizeAiOutputText(mentor.mentorPerspective, 420) ||
        'Di bisnis percetakan digital, kestabilan kas dan disiplin mengecek HPP jauh lebih menentukan ketahanan jangka panjang dibanding sekadar mengejar omzet tinggi.',
      motivationNote:
        sanitizeAiOutputText(mentor.motivationNote, 280) ||
        'Fokus pada satu hingga dua perbaikan paling berdampak pekan ini—langkah kecil yang konsisten akan terasa besar di tutup buku berikutnya.',
    },
    suggestedFollowUps:
      suggestedFollowUps.length > 0
        ? suggestedFollowUps
        : [
            'Bagian biaya mana yang paling aman diefisienkan bulan ini?',
            'Bagaimana strategi tercepat menekan piutang tertunggak?',
          ],
  };
}

function normalizeFollowUpAnswer(rawObj: unknown, question: string): OwnerNalaFollowUpAnswer {
  const obj = rawObj && typeof rawObj === 'object' ? (rawObj as Record<string, unknown>) : {};
  const keyPoints = (Array.isArray(obj.keyPoints) ? obj.keyPoints : [])
    .map((x) => sanitizeAiOutputText(x, 200))
    .filter(Boolean)
    .slice(0, 3);
  const cautionNote = sanitizeAiOutputText(obj.cautionNote, 240);

  return {
    question,
    answer:
      sanitizeAiOutputText(obj.answer, 800) ||
      'Berdasarkan ringkasan angka saat ini, disarankan meninjau pos biaya terbesar dan mempercepat penagihan piutang aktif.',
    keyPoints,
    ...(cautionNote ? { cautionNote } : {}),
  };
}

function sanitizeServerErrorSnippet(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/key=[A-Za-z0-9._-]+/gi, 'key=[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function logNalaServerError(meta: {
  mode: 'initial' | 'follow_up';
  tenantId: string;
  branchId: string;
  modelName: string;
  trendPreset: string;
  trendYear: string;
  code: string;
  status: number;
  finishReason?: string;
  rawTextLength?: number;
  detail?: string;
}) {
  console.error('[OwnerNalaAnalyst]', {
    mode: meta.mode,
    tenantId: meta.tenantId,
    branchId: meta.branchId,
    modelName: meta.modelName,
    trendPreset: meta.trendPreset,
    trendYear: meta.trendYear,
    code: meta.code,
    status: meta.status,
    ...(meta.finishReason ? { finishReason: meta.finishReason } : {}),
    ...(meta.rawTextLength !== undefined ? { rawTextLength: meta.rawTextLength } : {}),
    ...(meta.detail ? { detail: meta.detail } : {}),
  });
}

function parseAiJsonText(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  try {
    const direct = JSON.parse(trimmed);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // Lanjut coba ekstraksi blok kurung kurawal secara aman
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      const extracted = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      if (extracted && typeof extracted === 'object' && !Array.isArray(extracted)) {
        return extracted as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function extractFinishReason(response: unknown): string {
  try {
    const candidates = (response as { candidates?: Array<{ finishReason?: unknown }> })?.candidates;
    if (Array.isArray(candidates) && candidates.length > 0) {
      return String(candidates[0]?.finishReason || '').trim().toUpperCase();
    }
  } catch {
    // Abaikan jika struktur kandidat tidak ada
  }
  return '';
}

function mapInvalidAiFormatResult(
  finishReason: string,
  mode: 'initial' | 'follow_up'
): { status: number; code: string; error: string } {
  const retryText = mode === 'follow_up' ? 'coba kirim ulang' : 'coba Analisis Ulang';
  if (finishReason === 'MAX_TOKENS') {
    return {
      status: 502,
      code: 'AI_RESPONSE_TRUNCATED',
      error: `Tanggapan Nala terpotong sebelum selesai. Silakan ${retryText} sebentar lagi.`,
    };
  }
  if (finishReason === 'SAFETY' || finishReason === 'RECITATION' || finishReason === 'BLOCKLIST') {
    return {
      status: 502,
      code: 'AI_SAFETY_BLOCKED',
      error: `Tanggapan Nala tertahan oleh pemeriksaan keamanan layanan. Silakan ${retryText} atau ubah pertanyaan Anda.`,
    };
  }
  return {
    status: 502,
    code: 'AI_INVALID_FORMAT',
    error: `Hasil analisis Nala belum terbaca secara utuh saat ini. Silakan ${retryText} sebentar lagi.`,
  };
}

function mapGeminiErrorToUserMessage(err: unknown): { status: number; code: string; error: string } {
  const msg = String(err instanceof Error ? err.message : err || '').toLowerCase();
  if (msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('rate') || msg.includes('quota')) {
    return {
      status: 429,
      code: 'AI_PROVIDER_BUSY',
      error: 'Layanan Nala sedang menerima banyak permintaan saat ini. Tunggu 1 menit lalu silakan coba lagi.',
    };
  }
  if (
    msg.includes('api key') ||
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('permission') ||
    msg.includes('unauthenticated')
  ) {
    return {
      status: 503,
      code: 'AI_NOT_CONFIGURED',
      error: 'Layanan Nala sedang belum siap digunakan saat ini. Silakan hubungi tim pengelola.',
    };
  }
  if (
    msg.includes('404') ||
    msg.includes('not_found') ||
    (msg.includes('model') &&
      (msg.includes('not found') || msg.includes('unavailable') || msg.includes('unsupported') || msg.includes('does not exist')))
  ) {
    return {
      status: 502,
      code: 'AI_MODEL_UNAVAILABLE',
      error: 'Layanan analisis Nala sedang tidak tersedia sementara. Silakan coba lagi nanti atau hubungi tim pengelola.',
    };
  }
  if (
    msg.includes('400') ||
    msg.includes('invalid_argument') ||
    msg.includes('context length') ||
    msg.includes('too many tokens')
  ) {
    return {
      status: 400,
      code: 'AI_REQUEST_REJECTED',
      error: 'Permintaan analisis belum dapat diproses untuk rentang yang dipilih. Coba pilih rentang waktu lain lalu ulangi.',
    };
  }
  if (
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('etimedout') ||
    msg.includes('econnreset') ||
    msg.includes('enotfound') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('abort') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('504')
  ) {
    return {
      status: 504,
      code: 'AI_UPSTREAM_TIMEOUT',
      error: 'Layanan Nala membutuhkan waktu terlalu lama untuk merespons. Data keuangan Anda tetap aman—tunggu beberapa detik lalu coba Analisis Ulang.',
    };
  }
  return {
    status: 502,
    code: 'AI_GENERATION_FAILED',
    error: 'Nala belum berhasil menyusun analisis saat ini. Data keuangan Anda tetap aman, silakan coba lagi sebentar lagi.',
  };
}

export async function getOwnerNalaAnalystStatus(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  tenantPlan: string;
  tenantStatus?: string | null;
  tenantTrialEndsAt?: string | null;
  tenantCurrentPeriodEnd?: string | null;
  menuOverrides?: Record<string, unknown> | null;
  branch: { id: string; name: string };
}): Promise<OwnerNalaStatusResponse> {
  const [platformConfig, entitlement, tenantAiSettings, aiAddonRecord] = await Promise.all([
    loadPlatformAiConfig(params.adminClient),
    loadTenantAiEntitlement(params.adminClient, params.tenantId),
    loadTenantAiSettings(params.adminClient, params.tenantId),
    loadTenantAiAddonRecord(params.adminClient, params.tenantId),
  ]);

  const labels = deriveTenantAiLabels(tenantAiSettings.baseName);
  const access = evaluateEffectiveAiAccess({
    tenantPlan: params.tenantPlan,
    tenantStatus: params.tenantStatus,
    tenantTrialEndsAt: params.tenantTrialEndsAt,
    tenantCurrentPeriodEnd: params.tenantCurrentPeriodEnd,
    platformConfig,
    entitlement,
    addonRecord: aiAddonRecord,
    menuOverrides: params.menuOverrides,
  });

  const todayYmd = getUtcBusinessYmd();
  const quota = buildQuotaSnapshot(params.tenantId, todayYmd);
  const apiKeyConfigured = Boolean((process.env.GEMINI_API_KEY || '').trim());

  let lockMessage = access.lockMessage;
  if (!access.canUseInteractiveAi && access.lockReason === 'ENTERPRISE_REQUIRED') {
    lockMessage = `${labels.ownerAnalystTitle} eksklusif untuk Paket Enterprise atau dapat diaktifkan melalui izin khusus pengembang.`;
  }

  if (access.canUseInteractiveAi && !tenantAiSettings.modules.ownerAnalyst) {
    return {
      ok: true,
      canUse: false,
      accessSource: 'locked',
      lockReason: 'MODULE_DISABLED_BY_OWNER',
      lockMessage: `${labels.ownerAnalystTitle} sedang dinonaktifkan oleh Owner melalui pengaturan Notifikasi -> Tenant Artificial Intelligence Assistant.`,
      branch: params.branch,
      quota,
      apiKeyConfigured,
    };
  }

  return {
    ok: true,
    canUse: access.canUseInteractiveAi && apiKeyConfigured,
    accessSource: access.accessSource,
    lockReason: !access.canUseInteractiveAi
      ? access.lockReason
      : !apiKeyConfigured
      ? 'AI_NOT_CONFIGURED'
      : null,
    lockMessage: !access.canUseInteractiveAi
      ? lockMessage
      : !apiKeyConfigured
      ? `Layanan ${labels.ownerAnalystTitle} sedang belum siap digunakan saat ini. Silakan hubungi tim pengelola.`
      : '',
    branch: params.branch,
    quota,
    apiKeyConfigured,
  };
}

export async function runOwnerNalaAnalyst(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  tenantPlan: string;
  tenantStatus?: string | null;
  tenantTrialEndsAt?: string | null;
  tenantCurrentPeriodEnd?: string | null;
  menuOverrides?: Record<string, unknown> | null;
  branch: { id: string; name: string };
  requestBody: OwnerNalaAnalyzeRequest;
}): Promise<
  | OwnerNalaAnalyzeResponse
  | { ok: false; status: number; code: string; error: string; quota?: OwnerNalaQuotaSnapshot }
> {
  const [platformConfig, entitlement, tenantAiSettings, aiAddonRecord] = await Promise.all([
    loadPlatformAiConfig(params.adminClient),
    loadTenantAiEntitlement(params.adminClient, params.tenantId),
    loadTenantAiSettings(params.adminClient, params.tenantId),
    loadTenantAiAddonRecord(params.adminClient, params.tenantId),
  ]);

  const labels = deriveTenantAiLabels(tenantAiSettings.baseName);
  const access = evaluateEffectiveAiAccess({
    tenantPlan: params.tenantPlan,
    tenantStatus: params.tenantStatus,
    tenantTrialEndsAt: params.tenantTrialEndsAt,
    tenantCurrentPeriodEnd: params.tenantCurrentPeriodEnd,
    platformConfig,
    entitlement,
    addonRecord: aiAddonRecord,
    menuOverrides: params.menuOverrides,
  });

  const now = new Date();
  const nowMs = now.getTime();
  const todayYmd = getUtcBusinessYmd(now);

  if (!access.canUseInteractiveAi) {
    const lockMsg =
      access.lockReason === 'ENTERPRISE_REQUIRED'
        ? `${labels.ownerAnalystTitle} eksklusif untuk Paket Enterprise atau izin khusus pengembang.`
        : access.lockMessage || `Akses ${labels.ownerAnalystTitle} sedang dinonaktifkan.`;
    return {
      ok: false,
      status: 403,
      code: access.lockReason || 'AI_ACCESS_LOCKED',
      error: lockMsg,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  }

  if (!tenantAiSettings.modules.ownerAnalyst) {
    return {
      ok: false,
      status: 403,
      code: 'MODULE_DISABLED_BY_OWNER',
      error: `${labels.ownerAnalystTitle} sedang dinonaktifkan oleh Owner.`,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  }

  const mode = params.requestBody?.mode === 'follow_up' ? 'follow_up' : 'initial';
  const forceRefresh = Boolean(params.requestBody?.forceRefresh);

  const normalizedRes = normalizeDigest(params.requestBody?.digest, params.branch);
  if (normalizedRes.ok === false) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_DIGEST',
      error: normalizedRes.error,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  }
  const digest = normalizedRes.digest;
  const fingerprint = computeDigestFingerprint(digest);

  // Prune expired cache entries opportunistically
  pruneMapBySizeAndExpiry(initialReportCache, MAX_CACHE_ENTRIES, nowMs);
  pruneMapBySizeAndExpiry(followUpAnswerCache, MAX_CACHE_ENTRIES, nowMs);
  pruneMapBySizeAndExpiry(sessionFollowUpCounter, MAX_SESSION_TRACKER_ENTRIES, nowMs);

  // --------------------------------------------------------------------------
  // MODE 1: INITIAL ANALYSIS (3 BLOK)
  // --------------------------------------------------------------------------
  if (mode === 'initial') {
    if (digest.dataCoverageMeta.activeMonthsInRangeCount <= 0) {
      return {
        ok: false,
        status: 400,
        code: 'NO_DATA_IN_RANGE',
        error: `Belum ada data transaksi pada rentang ${digest.context.trendRangeLabel}. Pilih tren atau tahun lain yang memiliki data.`,
        quota: buildQuotaSnapshot(params.tenantId, todayYmd),
      };
    }

    const cacheKey = `${params.tenantId}::${params.branch.id}::initial::${digest.context.trendPreset}::${digest.context.trendYear}::${digest.context.periodKey}::${fingerprint}`;

    if (!forceRefresh) {
      const cached = initialReportCache.get(cacheKey);
      if (cached && cached.expiresAt > nowMs) {
        return {
          ok: true,
          mode: 'initial',
          sessionId: cached.sessionId,
          branch: params.branch,
          cached: true,
          generatedAt: cached.generatedAt,
          cacheKeyFingerprint: fingerprint,
          report: cached.report,
          quota: buildQuotaSnapshot(params.tenantId, todayYmd),
        };
      }
    }

    const quotaBefore = buildQuotaSnapshot(params.tenantId, todayYmd);
    if (quotaBefore.remainingToday <= 0) {
      return {
        ok: false,
        status: 429,
        code: 'DAILY_QUOTA_EXCEEDED',
        error: `Batas ${quotaBefore.dailyLimit} evaluasi baru ${labels.ownerAnalystTitle} hari ini telah tercapai. Anda masih dapat melihat hasil analisis periode yang sudah tersimpan hari ini, atau coba lagi besok.`,
        quota: quotaBefore,
      };
    }

    const minuteCheck = checkAndRecordMinuteLimit(params.tenantId, nowMs);
    if (!minuteCheck.ok) {
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMITED_MINUTE',
        error: `Permintaan terlalu cepat (maks. ${OWNER_NALA_PER_MINUTE_LIMIT} kali/menit). Tunggu sekitar ${minuteCheck.retryAfterSec} detik lalu coba lagi.`,
        quota: quotaBefore,
      };
    }

    const ai = getGeminiClient();
    if (!ai) {
      return {
        ok: false,
        status: 503,
        code: 'AI_NOT_CONFIGURED',
        error: `Layanan ${labels.ownerAnalystTitle} sedang belum siap digunakan saat ini. Silakan hubungi tim pengelola.`,
        quota: quotaBefore,
      };
    }

    const modelName = resolveEffectiveAiModel({ platformConfig, entitlement });

    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: [
          `Susun evaluasi strategis ${labels.ownerAnalystTitle} khusus untuk rentang terpilih: ${digest.context.trendRangeLabel} (Cabang: ${digest.context.branchName}).`,
          'Pastikan analisis: (1) memetakan bulan ramai vs bulan sepi HANYA dari bulan penuh yang hasData=true dan bukan bulan berjalan parsial, (2) tidak mengarang data bulan kosong, (3) memberi saran kesiapan tim/produksi, kas, & margin dalam 3 blok terstruktur dengan bahasa konsultatif yang natural dan tidak kaku, serta (4) 2-3 saran pertanyaan lanjutan yang relevan dengan rentang ini.',
          `RINGKASAN_DATA:\n${JSON.stringify(digest)}`,
        ].join('\n\n'),
        config: {
          systemInstruction: buildInitialSystemInstruction(
            labels.ownerAnalystTitle,
            labels.assistantDisplayName
          ),
          temperature: 0.55,
          maxOutputTokens: 1400,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              dataCaveatNotice: { type: Type.STRING },
              strategyAndNumbers: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  keyHighlights: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  profitVsCashNote: { type: Type.STRING },
                },
                required: ['summary', 'keyHighlights', 'profitVsCashNote'],
              },
              priorityActions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    priority: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                    targetArea: { type: Type.STRING },
                    expectedImpact: { type: Type.STRING },
                  },
                  required: ['priority', 'title', 'rationale', 'targetArea', 'expectedImpact'],
                },
              },
              mentorAndMotivator: {
                type: Type.OBJECT,
                properties: {
                  appreciation: { type: Type.STRING },
                  mentorPerspective: { type: Type.STRING },
                  motivationNote: { type: Type.STRING },
                },
                required: ['appreciation', 'mentorPerspective', 'motivationNote'],
              },
              suggestedFollowUps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'headline',
              'dataCaveatNotice',
              'strategyAndNumbers',
              'priorityActions',
              'mentorAndMotivator',
              'suggestedFollowUps',
            ],
          },
        },
      });

      const rawText = (response.text || '').trim();
      const finishReason = extractFinishReason(response);
      const parsed = parseAiJsonText(rawText);

      if (!parsed) {
        const formatErr = mapInvalidAiFormatResult(finishReason, 'initial');
        logNalaServerError({
          mode: 'initial',
          tenantId: params.tenantId,
          branchId: params.branch.id,
          modelName,
          trendPreset: digest.context.trendPreset,
          trendYear: digest.context.trendYear,
          code: formatErr.code,
          status: formatErr.status,
          finishReason: finishReason || 'UNKNOWN',
          rawTextLength: rawText.length,
        });
        return {
          ok: false,
          ...formatErr,
          quota: buildQuotaSnapshot(params.tenantId, todayYmd),
        };
      }

      const report = normalizeStructuredReport(parsed, digest);
      incrementTenantDailyUsage(params.tenantId, todayYmd);

      const sessionId = crypto.randomUUID();
      const generatedAt = new Date().toISOString();

      initialReportCache.set(cacheKey, {
        expiresAt: nowMs + OWNER_NALA_CACHE_TTL_MS,
        generatedAt,
        sessionId,
        report,
      });

      return {
        ok: true,
        mode: 'initial',
        sessionId,
        branch: params.branch,
        cached: false,
        generatedAt,
        cacheKeyFingerprint: fingerprint,
        report,
        quota: buildQuotaSnapshot(params.tenantId, todayYmd),
      };
    } catch (err: unknown) {
      const mapped = mapGeminiErrorToUserMessage(err);
      logNalaServerError({
        mode: 'initial',
        tenantId: params.tenantId,
        branchId: params.branch.id,
        modelName,
        trendPreset: digest.context.trendPreset,
        trendYear: digest.context.trendYear,
        code: mapped.code,
        status: mapped.status,
        detail: sanitizeServerErrorSnippet(err),
      });
      return {
        ok: false,
        ...mapped,
        quota: buildQuotaSnapshot(params.tenantId, todayYmd),
      };
    }
  }

  // --------------------------------------------------------------------------
  // MODE 2: SHORT FOLLOW-UP (MAKS 2 PER SESI, MAKS 250 KARAKTER)
  // --------------------------------------------------------------------------
  const rawFollowUp = params.requestBody?.followUp;
  const sessionId = stripRawHtmlAndControlChars(rawFollowUp?.sessionId, 80);
  const question = stripRawHtmlAndControlChars(rawFollowUp?.question, OWNER_NALA_MAX_FOLLOW_UP_CHARS);

  if (!sessionId) {
    return {
      ok: false,
      status: 400,
      code: 'MISSING_SESSION',
      error: `Jalankan analisis utama ${labels.ownerAnalystTitle} terlebih dahulu sebelum mengajukan pertanyaan lanjutan.`,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  }

  if (question.length < 3) {
    return {
      ok: false,
      status: 400,
      code: 'QUESTION_TOO_SHORT',
      error: 'Tuliskan pertanyaan lanjutan singkat minimal 3 karakter (maks. 250 karakter).',
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  }

  const normalizedQuestionKey = question.toLowerCase().replace(/\s+/g, ' ').trim();
  const followUpCacheKey = `${params.tenantId}::${params.branch.id}::followup::${fingerprint}::${crypto
    .createHash('sha256')
    .update(normalizedQuestionKey)
    .digest('hex')
    .slice(0, 16)}`;

  const cachedFollowUp = followUpAnswerCache.get(followUpCacheKey);
  if (cachedFollowUp && cachedFollowUp.expiresAt > nowMs) {
    return {
      ok: true,
      mode: 'follow_up',
      sessionId,
      branch: params.branch,
      cached: true,
      generatedAt: cachedFollowUp.generatedAt,
      cacheKeyFingerprint: fingerprint,
      followUpAnswer: cachedFollowUp.followUpAnswer,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  }

  const sessionKey = `${params.tenantId}::${params.branch.id}::${sessionId}`;
  const existingSession = sessionFollowUpCounter.get(sessionKey);
  const usedTurns = existingSession && existingSession.expiresAt > nowMs ? existingSession.count : 0;

  if (usedTurns >= OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION) {
    return {
      ok: false,
      status: 429,
      code: 'SESSION_FOLLOWUP_LIMIT',
      error: `Batas maksimal ${OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION} pertanyaan lanjutan untuk sesi analisis ini sudah tercapai.`,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  }

  const quotaBefore = buildQuotaSnapshot(params.tenantId, todayYmd);
  if (quotaBefore.remainingToday <= 0) {
    return {
      ok: false,
      status: 429,
      code: 'DAILY_QUOTA_EXCEEDED',
      error: `Batas ${quotaBefore.dailyLimit} evaluasi ${labels.ownerAnalystTitle} hari ini telah tercapai. Coba lagi besok.`,
      quota: quotaBefore,
    };
  }

  const minuteCheck = checkAndRecordMinuteLimit(params.tenantId, nowMs);
  if (!minuteCheck.ok) {
    return {
      ok: false,
      status: 429,
      code: 'RATE_LIMITED_MINUTE',
      error: `Permintaan terlalu cepat (maks. ${OWNER_NALA_PER_MINUTE_LIMIT} kali/menit). Tunggu sekitar ${minuteCheck.retryAfterSec} detik lalu coba lagi.`,
      quota: quotaBefore,
    };
  }

  const ai = getGeminiClient();
  if (!ai) {
    return {
      ok: false,
      status: 503,
      code: 'AI_NOT_CONFIGURED',
      error: `Layanan ${labels.ownerAnalystTitle} sedang belum siap digunakan saat ini. Silakan hubungi tim pengelola.`,
      quota: quotaBefore,
    };
  }

  const modelName = resolveEffectiveAiModel({ platformConfig, entitlement });
  const prevHeadline = stripRawHtmlAndControlChars(rawFollowUp?.previousHeadline, 200);
  const prevSummary = stripRawHtmlAndControlChars(rawFollowUp?.previousSummary, 500);

  try {
    const response = await ai.models.generateContent({
      model: modelName,
      contents: [
        `FOKUS_RENTANG_AKTIF: ${digest.context.trendRangeLabel} (Cabang: ${digest.context.branchName})`,
        prevHeadline || prevSummary
          ? `KONTEKS_ANALISIS_SEBELUMNYA:\nHeadline: ${prevHeadline}\nRingkasan: ${prevSummary}`
          : '',
        `RINGKASAN_DATA:\n${JSON.stringify(digest)}`,
        `PERTANYAAN_LANJUTAN_OWNER:\n${question}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
      config: {
        systemInstruction: buildFollowUpSystemInstruction(
          labels.ownerAnalystTitle,
          labels.assistantDisplayName
        ),
        temperature: 0.45,
        maxOutputTokens: 700,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: { type: Type.STRING },
            keyPoints: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            cautionNote: { type: Type.STRING },
          },
          required: ['answer', 'keyPoints'],
        },
      },
    });

    const rawText = (response.text || '').trim();
    const finishReason = extractFinishReason(response);
    const parsed = parseAiJsonText(rawText);

    if (!parsed) {
      const formatErr = mapInvalidAiFormatResult(finishReason, 'follow_up');
      logNalaServerError({
        mode: 'follow_up',
        tenantId: params.tenantId,
        branchId: params.branch.id,
        modelName,
        trendPreset: digest.context.trendPreset,
        trendYear: digest.context.trendYear,
        code: formatErr.code,
        status: formatErr.status,
        finishReason: finishReason || 'UNKNOWN',
        rawTextLength: rawText.length,
      });
      return {
        ok: false,
        ...formatErr,
        quota: buildQuotaSnapshot(params.tenantId, todayYmd),
      };
    }

    const followUpAnswer = normalizeFollowUpAnswer(parsed, question);
    incrementTenantDailyUsage(params.tenantId, todayYmd);
    sessionFollowUpCounter.set(sessionKey, {
      count: usedTurns + 1,
      expiresAt: nowMs + SESSION_TRACKER_TTL_MS,
    });

    const generatedAt = new Date().toISOString();
    followUpAnswerCache.set(followUpCacheKey, {
      expiresAt: nowMs + OWNER_NALA_CACHE_TTL_MS,
      generatedAt,
      followUpAnswer,
    });

    return {
      ok: true,
      mode: 'follow_up',
      sessionId,
      branch: params.branch,
      cached: false,
      generatedAt,
      cacheKeyFingerprint: fingerprint,
      followUpAnswer,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  } catch (err: unknown) {
    const mapped = mapGeminiErrorToUserMessage(err);
    logNalaServerError({
      mode: 'follow_up',
      tenantId: params.tenantId,
      branchId: params.branch.id,
      modelName,
      trendPreset: digest.context.trendPreset,
      trendYear: digest.context.trendYear,
      code: mapped.code,
      status: mapped.status,
      detail: sanitizeServerErrorSnippet(err),
    });
    return {
      ok: false,
      ...mapped,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  }
}
