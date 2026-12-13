import crypto from 'crypto';
import { GoogleGenAI, Type } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  evaluateEffectiveAiAccess,
  loadPlatformAiConfig,
  loadTenantAiEntitlement,
  resolveEffectiveAiModel,
} from './branchChatAiService.js';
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

  const trendRaw = Array.isArray(obj.crossPeriodTrendCompact) ? obj.crossPeriodTrendCompact : [];
  const crossPeriodTrendCompact = trendRaw.slice(-12).map((item) => {
    const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    return {
      month: stripRawHtmlAndControlChars(r.month, 10),
      totalRevenue: safeNum(r.totalRevenue, 0),
      netProfit: safeNum(r.netProfit, 0),
      netMarginPct: safeNum(r.netMarginPct, 0),
      netCashFlow: safeNum(r.netCashFlow, 0),
      orderCount: Math.max(0, Math.trunc(safeNum(r.orderCount, 0))),
      isClosed: Boolean(r.isClosed),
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

  const digest: OwnerNalaDigestPayload = {
    context: {
      branchId: resolvedBranch.id,
      branchName: stripRawHtmlAndControlChars(resolvedBranch.name || ctxRaw.branchName, 80) || 'Cabang Aktif',
      storeName: stripRawHtmlAndControlChars(ctxRaw.storeName, 80) || undefined,
      ownerName: stripRawHtmlAndControlChars(ctxRaw.ownerName, 60) || undefined,
      scope,
      periodKey: stripRawHtmlAndControlChars(ctxRaw.periodKey, 40) || scope,
      periodLabel: stripRawHtmlAndControlChars(ctxRaw.periodLabel, 80) || 'Periode Aktif',
      startYmd: stripRawHtmlAndControlChars(ctxRaw.startYmd, 16),
      endYmd: stripRawHtmlAndControlChars(ctxRaw.endYmd, 16),
      comparisonLabel: stripRawHtmlAndControlChars(ctxRaw.comparisonLabel, 60) || undefined,
      analysisWindowMonths,
      includeLegacy: Boolean(ctxRaw.includeLegacy),
      dataSourceLabel: stripRawHtmlAndControlChars(ctxRaw.dataSourceLabel, 80) || undefined,
      todayYmd: stripRawHtmlAndControlChars(ctxRaw.todayYmd, 16) || getUtcBusinessYmd(),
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
      totalCoveredMonths: Math.max(0, Math.trunc(safeNum(covRaw.totalCoveredMonths, 0))),
      isUsingServerMonthlySummary: Boolean(covRaw.isUsingServerMonthlySummary),
      hasLegacyData: Boolean(covRaw.hasLegacyData),
      hasPartialRangeSkippedLegacy: Boolean(covRaw.hasPartialRangeSkippedLegacy),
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

function buildInitialSystemInstruction(): string {
  return [
    'Kamu adalah "Nala", asisten analis bisnis, ahli strategi, mentor, dan motivator khusus untuk Owner usaha percetakan digital.',
    'Gunakan bahasa Indonesia yang hangat, tajam, membumi, ringkas, dan profesional seperti konsultan bisnis senior sekaligus partner diskusi Owner.',
    'ATURAN KEJUJURAN DATA MUTLAK:',
    '1. Hanya gunakan angka yang ada di ringkasan data yang diberikan. DILARANG mengarang angka, nama produk, atau fakta yang tidak ada di data.',
    '2. Perhatikan field dataCoverageMeta: jika isHppLimitedTo30Days=true atau isBreakdownLimitedTo30Days=true, WAJIB jelaskan dengan jujur di dataCaveatNotice bahwa total bulanan/kumulatif & kas sudah lintas periode, tetapi rincian HPP produk & kategori biaya baru mencakup ~30 hari terakhir (karena mode hemat belum memuat riwayat penuh).',
    '3. Bedakan dengan jelas antara estimasi laba akrual (omzet - biaya periode) vs arus kas riil (kas masuk/keluar, piutang belum tertagih, belanja bahan, dan CapEx).',
    'ATURAN HUMAN-IN-THE-LOOP MUTLAK:',
    '4. Kamu hanya memberikan analisis dan rekomendasi untuk dipertimbangkan Owner. DILARANG mengklaim telah mengubah data, membuat transaksi, mengirim tagihan, atau mengeksekusi tindakan apa pun.',
    '5. DILARANG menyebut istilah teknis internal seperti nama model AI, database, tabel, kueri, token, kuota, atau format kode.',
    '6. Format semua angka Rupiah secara ringkas dan mudah dibaca (mis. Rp 12,5 jt atau Rp 450 rb).',
    '7. Berikan maksimal 3 saran aksi prioritas yang konkret dan relevan dengan operasional percetakan digital.',
  ].join('\n');
}

function buildFollowUpSystemInstruction(): string {
  return [
    'Kamu adalah "Nala", ahli strategi dan mentor bisnis percetakan digital khusus untuk Owner.',
    'Jawab pertanyaan lanjutan singkat Owner secara langsung, tajam, empatik, dan berbasis data ringkasan yang diberikan.',
    'ATURAN WAJIB:',
    '1. Jangan mengarang angka di luar data. Jika pertanyaan meminta rincian yang belum tersedia (mis. data produk >30 hari saat isBreakdownLimitedTo30Days=true), nyatakan secara jujur dan sarankan Owner klik Muat Riwayat Penuh bila ingin melihat detail historisnya.',
    '2. Prinsip human-in-the-loop: hanya beri saran langkah taktis, jangan mengklaim melakukan perubahan data otomatis.',
    '3. Jawaban ringkas maksimal 2 paragraf pendek + maksimal 3 poin kunci praktis.',
    '4. DILARANG menyebut istilah teknis internal (nama model AI, database, token, kuota, kode).',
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

  const defaultCaveat =
    digest.dataCoverageMeta.isHppLimitedTo30Days || digest.dataCoverageMeta.isBreakdownLimitedTo30Days
      ? 'Rekap bulanan, tren lintas periode, dan saldo kas sudah membaca data lintas periode dari ringkasan server; namun rincian HPP produk dan kategori biaya masih mengikuti jendela 30 hari terakhir (Mode Hemat) sampai riwayat penuh dimuat.'
      : digest.dataCoverageMeta.missingHppProductCount > 0
      ? `Seluruh periode utama terbaca, namun terdapat ${digest.dataCoverageMeta.missingHppProductCount} produk yang belum memiliki data HPP lengkap.`
      : 'Ringkasan angka periode, tren lintas bulan, dan posisi kas terbaca utuh sesuai cakupan yang dipilih.';

  const rawHighlights = Array.isArray(strat.keyHighlights) ? strat.keyHighlights : [];
  const keyHighlights = rawHighlights
    .map((x) => sanitizeAiOutputText(x, 220))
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
        rationale: sanitizeAiOutputText(r.rationale, 240) || 'Perlu peninjauan langsung dari data periode berjalan.',
        targetArea: sanitizeAiOutputText(r.targetArea, 60) || 'Operasional & Keuangan',
        expectedImpact: sanitizeAiOutputText(r.expectedImpact, 160) || 'Menjaga kesehatan arus kas dan margin bersih.',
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
      `Evaluasi ${digest.context.periodLabel} untuk ${digest.context.branchName}.`,
    dataCaveatNotice: sanitizeAiOutputText(obj.dataCaveatNotice, 360) || defaultCaveat,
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

function mapGeminiErrorToUserMessage(err: unknown): { status: number; code: string; error: string } {
  const msg = String(err instanceof Error ? err.message : err || '').toLowerCase();
  if (msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('rate') || msg.includes('quota')) {
    return {
      status: 429,
      code: 'AI_PROVIDER_BUSY',
      error: 'Layanan Nala sedang menerima banyak permintaan. Tunggu 1 menit lalu coba klik lagi.',
    };
  }
  if (msg.includes('api key') || msg.includes('401') || msg.includes('403') || msg.includes('permission')) {
    return {
      status: 503,
      code: 'AI_NOT_CONFIGURED',
      error: 'Layanan Nala AI Analyst belum siap di server. Hubungi pengembang untuk memeriksa konfigurasi.',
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
  branch: { id: string; name: string };
}): Promise<OwnerNalaStatusResponse> {
  const [platformConfig, entitlement] = await Promise.all([
    loadPlatformAiConfig(params.adminClient),
    loadTenantAiEntitlement(params.adminClient, params.tenantId),
  ]);

  const access = evaluateEffectiveAiAccess({
    tenantPlan: params.tenantPlan,
    platformConfig,
    entitlement,
  });

  const todayYmd = getUtcBusinessYmd();
  const quota = buildQuotaSnapshot(params.tenantId, todayYmd);
  const apiKeyConfigured = Boolean((process.env.GEMINI_API_KEY || '').trim());

  let lockMessage = access.lockMessage;
  if (!access.canUseInteractiveAi && access.lockReason === 'ENTERPRISE_REQUIRED') {
    lockMessage =
      'Nala AI Analyst eksklusif untuk Paket Enterprise atau dapat diaktifkan melalui izin khusus pengembang.';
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
      ? 'Layanan Nala AI Analyst belum aktif di konfigurasi server.'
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
  branch: { id: string; name: string };
  requestBody: OwnerNalaAnalyzeRequest;
}): Promise<
  | OwnerNalaAnalyzeResponse
  | { ok: false; status: number; code: string; error: string; quota?: OwnerNalaQuotaSnapshot }
> {
  const [platformConfig, entitlement] = await Promise.all([
    loadPlatformAiConfig(params.adminClient),
    loadTenantAiEntitlement(params.adminClient, params.tenantId),
  ]);

  const access = evaluateEffectiveAiAccess({
    tenantPlan: params.tenantPlan,
    platformConfig,
    entitlement,
  });

  const now = new Date();
  const nowMs = now.getTime();
  const todayYmd = getUtcBusinessYmd(now);

  if (!access.canUseInteractiveAi) {
    const lockMsg =
      access.lockReason === 'ENTERPRISE_REQUIRED'
        ? 'Nala AI Analyst eksklusif untuk Paket Enterprise atau izin khusus pengembang.'
        : access.lockMessage || 'Akses Nala AI Analyst sedang dinonaktifkan.';
    return {
      ok: false,
      status: 403,
      code: access.lockReason || 'AI_ACCESS_LOCKED',
      error: lockMsg,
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
    const cacheKey = `${params.tenantId}::${params.branch.id}::initial::${digest.context.scope}::${digest.context.periodKey}::${fingerprint}`;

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
        error: `Batas ${quotaBefore.dailyLimit} evaluasi baru Nala hari ini telah tercapai. Anda masih dapat melihat hasil cache periode yang sudah dianalisis hari ini, atau coba lagi besok.`,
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
        error: 'Layanan Nala AI Analyst belum dikonfigurasi di server.',
        quota: quotaBefore,
      };
    }

    const modelName = resolveEffectiveAiModel({ platformConfig, entitlement });

    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: [
          'Analisis ringkasan performa cabang berikut dan berikan 3 blok output terstruktur (Strategi & Angka, Saran Aksi Prioritas, Mentor & Motivator) serta 2-3 saran pertanyaan lanjutan singkat.',
          `RINGKASAN_DATA:\n${JSON.stringify(digest)}`,
        ].join('\n\n'),
        config: {
          systemInstruction: buildInitialSystemInstruction(),
          temperature: 0.45,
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
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        const firstBrace = rawText.indexOf('{');
        const lastBrace = rawText.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          parsed = JSON.parse(rawText.slice(firstBrace, lastBrace + 1));
        }
      }

      if (!parsed || typeof parsed !== 'object') {
        return {
          ok: false,
          status: 502,
          code: 'AI_INVALID_FORMAT',
          error: 'Format respons Nala tidak terbaca dengan baik. Silakan coba klik analisis ulang.',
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
      error: 'Jalankan analisis utama Nala terlebih dahulu sebelum mengajukan pertanyaan lanjutan.',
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
      error: `Batas ${quotaBefore.dailyLimit} evaluasi Nala hari ini telah tercapai. Coba lagi besok.`,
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
      error: 'Layanan Nala AI Analyst belum dikonfigurasi di server.',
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
        prevHeadline || prevSummary
          ? `KONTEKS_ANALISIS_SEBELUMNYA:\nHeadline: ${prevHeadline}\nRingkasan: ${prevSummary}`
          : '',
        `RINGKASAN_DATA:\n${JSON.stringify(digest)}`,
        `PERTANYAAN_LANJUTAN_OWNER:\n${question}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
      config: {
        systemInstruction: buildFollowUpSystemInstruction(),
        temperature: 0.4,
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
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const firstBrace = rawText.indexOf('{');
      const lastBrace = rawText.lastIndexOf('}');
      if (firstBrace >= 0 && lastBrace > firstBrace) {
        parsed = JSON.parse(rawText.slice(firstBrace, lastBrace + 1));
      }
    }

    if (!parsed || typeof parsed !== 'object') {
      return {
        ok: false,
        status: 502,
        code: 'AI_INVALID_FORMAT',
        error: 'Format jawaban lanjutan Nala belum terbaca. Silakan coba kirim ulang.',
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
    return {
      ok: false,
      ...mapped,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  }
}
