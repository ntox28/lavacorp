export const OWNER_NALA_DAILY_LIMIT_DEFAULT = 12;
export const OWNER_NALA_PER_MINUTE_LIMIT = 3;
export const OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION = 2;
export const OWNER_NALA_MAX_FOLLOW_UP_CHARS = 250;
export const OWNER_NALA_CACHE_TTL_MS = 60 * 60 * 1000; // 60 menit

export type OwnerNalaScope =
  | 'selected_month'
  | 'selected_year'
  | 'custom_range'
  | 'all_time';

export type OwnerNalaTrendPreset =
  | 'semester_1'
  | 'semester_2'
  | 'annual'
  | 'biennial';

export interface OwnerNalaDeltaCompact {
  current: number;
  previous: number | null;
  diff: number | null;
  pct: number | null;
  available: boolean;
}

export interface OwnerNalaTrendPointCompact {
  month: string; // YYYY-MM
  totalRevenue: number;
  netProfit: number;
  netMarginPct: number;
  netCashFlow: number;
  orderCount: number;
  isClosed: boolean;
  hasData: boolean;
  isPartialOngoingMonth: boolean;
  isFutureMonth: boolean;
}

export interface OwnerNalaProductSignalCompact {
  name: string;
  revenue: number;
  marginPct: number;
  sharePct: number;
  hasMissingHpp: boolean;
}

export interface OwnerNalaExpenseSignalCompact {
  category: string;
  amount: number;
  shareOfCostPct: number;
  momPct: number | null;
}

export interface OwnerNalaInsightSignalCompact {
  severity: string;
  title: string;
  observation: string;
}

export interface OwnerNalaWarningSignalCompact {
  severity: string;
  title: string;
}

export interface OwnerNalaDigestPayload {
  context: {
    branchId?: string | null;
    branchName: string;
    storeName?: string;
    ownerName?: string;
    scope: OwnerNalaScope;
    periodKey: string;
    periodLabel: string;
    startYmd: string;
    endYmd: string;
    comparisonLabel?: string;
    analysisWindowMonths: 6 | 12 | 24;
    trendPreset: OwnerNalaTrendPreset;
    trendYear: string;
    trendRangeLabel: string;
    overviewFilterNote?: string;
    includeLegacy: boolean;
    dataSourceLabel?: string;
    todayYmd: string;
  };
  dataCoverageMeta: {
    isFullHistoryLoaded: boolean;
    loadedCutoffYmd?: string;
    isHppLimitedTo30Days: boolean;
    isBreakdownLimitedTo30Days: boolean;
    hppSnapshotCoveragePct: number;
    missingHppProductCount: number;
    closedMonthsCount: number;
    unclosedCompletedMonthsCount: number;
    totalCoveredMonths: number;
    isUsingServerMonthlySummary: boolean;
    hasLegacyData: boolean;
    hasPartialRangeSkippedLegacy: boolean;
    earliestActiveMonth?: string;
    latestActiveMonth?: string;
    activeMonthsInRangeCount: number;
    completedActiveMonthsInRangeCount: number;
    emptyMonthsInRangeCount: number;
    partialOngoingMonth?: string;
    partialOngoingCutoffYmd?: string;
    isSelectedTrendPartial: boolean;
  };
  executiveKpis: {
    totalRevenue: number;
    systemRevenue: number;
    legacyRevenue: number;
    orderCount: number;
    revenueDelta: OwnerNalaDeltaCompact;
    estimatedNetProfit: number;
    netMarginPct: number;
    profitDelta: OwnerNalaDeltaCompact;
    totalCosts: number;
    materialSpendTotal: number;
    systemHpp: number;
    materialSpendVsHppDiff: number;
    hppNormalizedNetProfit: number;
    capexAssetPurchases: number;
    monthlyProvisionTotal: number;
    periodProvisionAmount: number;
    profitAfterProvision: number;
  };
  cashAndWorkingCapital: {
    currentLiquidCash: number;
    cashDrawerBalance: number;
    totalBankBalance: number;
    ownerHoldBalance: number;
    periodInflow: number;
    periodOutflow: number;
    periodNetMutation: number;
    activeReceivables: number;
    overdueReceivablesAmount: number;
    overdueReceivablesCount: number;
    unprocessedOrdersAmount: number;
    unprocessedOrdersCount: number;
    collectionRatePct: number;
    currentTotalDebts: number;
    supplierDebt: number;
    bankAndManualDebt: number;
    ownerObligations: number;
    monthlyBankCommitment: number;
    workingCapitalExclInventory: number;
    netWorth?: number;
    totalAllAssets?: number;
    totalCapitalInjected?: number;
    totalOwnerBonusAndPrive?: number;
  };
  crossPeriodTrendCompact: OwnerNalaTrendPointCompact[];
  topOperationalSignals: {
    topProducts: OwnerNalaProductSignalCompact[];
    attentionProducts: OwnerNalaProductSignalCompact[];
    topExpenseCategories: OwnerNalaExpenseSignalCompact[];
    wasteCount30d?: number;
    wasteValue30d?: number;
    existingInsights: OwnerNalaInsightSignalCompact[];
    existingWarnings: OwnerNalaWarningSignalCompact[];
  };
}

export interface OwnerNalaActionPriorityItem {
  priority: 1 | 2 | 3;
  title: string;
  rationale: string;
  targetArea: string;
  expectedImpact: string;
}

export interface OwnerNalaStructuredReport {
  headline: string;
  dataCaveatNotice: string;
  strategyAndNumbers: {
    summary: string;
    keyHighlights: string[];
    profitVsCashNote: string;
  };
  priorityActions: OwnerNalaActionPriorityItem[];
  mentorAndMotivator: {
    appreciation: string;
    mentorPerspective: string;
    motivationNote: string;
  };
  suggestedFollowUps: string[];
}

export interface OwnerNalaFollowUpAnswer {
  question: string;
  answer: string;
  keyPoints: string[];
  cautionNote?: string;
}

export interface OwnerNalaQuotaSnapshot {
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  perMinuteLimit: number;
  maxFollowUpsPerSession: number;
  resetNote: string;
}

export interface OwnerNalaStatusResponse {
  ok: true;
  canUse: boolean;
  accessSource: 'enterprise_plan' | 'custom_granted' | 'locked';
  lockReason: string | null;
  lockMessage: string;
  branch: {
    id: string;
    name: string;
  };
  quota: OwnerNalaQuotaSnapshot;
  apiKeyConfigured: boolean;
}

export interface OwnerNalaAnalyzeRequest {
  branchId?: string | null;
  mode: 'initial' | 'follow_up';
  forceRefresh?: boolean;
  digest: OwnerNalaDigestPayload;
  followUp?: {
    sessionId: string;
    question: string;
    previousHeadline?: string;
    previousSummary?: string;
    turnIndex?: number;
  };
}

export interface OwnerNalaAnalyzeResponse {
  ok: true;
  mode: 'initial' | 'follow_up';
  sessionId: string;
  branch: {
    id: string;
    name: string;
  };
  cached: boolean;
  generatedAt: string;
  cacheKeyFingerprint: string;
  report?: OwnerNalaStructuredReport;
  followUpAnswer?: OwnerNalaFollowUpAnswer;
  quota: OwnerNalaQuotaSnapshot;
}
