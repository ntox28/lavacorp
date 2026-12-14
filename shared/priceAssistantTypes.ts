export const PRICE_ASSISTANT_DAILY_LIMIT_DEFAULT = 30;
export const PRICE_ASSISTANT_PER_MINUTE_LIMIT = 5;
export const PRICE_ASSISTANT_CACHE_TTL_MS = 30 * 60 * 1000; // 30 menit
export const PRICE_ASSISTANT_MIN_SAFE_MARGIN_DEFAULT = 20; // 20%

export const NALA_SIM_REGISTERED_VALUE = '__NALA_AI_REGISTERED__';
export const NALA_SIM_NEW_CUSTOMER_VALUE = '__NALA_AI_NEW_CUSTOMER__';

export type PriceAssistantCustomerMode = 'registered' | 'new';

export type PriceAssistantCustomerLevel =
  | 'End Customer'
  | 'Retail'
  | 'Grosir'
  | 'Reseller'
  | 'Corporate';

export type PriceAssistantPaymentScore =
  | 'Lancar'
  | 'Perlu Perhatian'
  | 'Risiko Tinggi'
  | 'Pelanggan Baru';

export type PriceAssistantFeasibilityStatus = 'AMAN' | 'TIPIS' | 'RUGI';

export interface PriceAssistantFavoriteProduct {
  name: string;
  count: number;
  totalQty: number;
}

export interface PriceAssistantCustomerIntelligence {
  mode: PriceAssistantCustomerMode;
  customerName: string;
  customerLevel: PriceAssistantCustomerLevel;
  customerContact?: string;
  joinDate?: string;
  source: 'server_full' | 'local_memory' | 'new_customer';
  totalOrders: number;
  ordersLast90Days: number;
  totalSpend: number;
  avgOrderValue: number;
  lastOrderDate: string | null;
  favoriteProducts: PriceAssistantFavoriteProduct[];
  unpaidReceivablesCount: number;
  unpaidReceivablesTotal: number;
  overdueReceivablesCount: number;
  overdueReceivablesTotal: number;
  paidOrdersCount: number;
  onTimePaymentRatePct: number | null;
  avgInitialDpPct: number | null;
  paymentScore: PriceAssistantPaymentScore;
  paymentNotes: string[];
}

export interface PriceAssistantItemBreakdown {
  itemId: number;
  productId: number | null;
  productName: string;
  categoryName: string;
  isAreaBased: boolean;
  length: string;
  width: string;
  areaSqm: number;
  qty: number;
  finishing: string;
  description: string;
  masterMaterialUnitPrice: number;
  masterFinishingUnitPrice: number;
  masterLineTotal: number;
  hppMaterialUnit: number;
  hppMaterialSource: 'group' | 'manual' | 'none';
  hppMaterialTotal: number;
  hppFinishingUnit: number;
  hppFinishingTotal: number;
  subconCost: number;
  totalHpp: number;
  hasMissingHpp: boolean;
}

export interface PriceAssistantDeterministicSummary {
  items: PriceAssistantItemBreakdown[];
  totalQty: number;
  totalAreaSqm: number;
  masterRawTotal: number;
  masterTotal: number;
  proposedTotal: number | null;
  activePriceTotal: number;
  competitorPriceRef: number | null;
  competitorPosition: 'below_market' | 'competitive' | 'premium' | null;
  competitorDiffPct: number | null;
  totalHpp: number;
  totalMaterialHpp: number;
  totalFinishingHpp: number;
  totalSubconHpp: number;
  missingHppItemNames: string[];
  hasMissingHpp: boolean;
  grossProfit: number;
  grossMarginPct: number;
  markupPct: number;
  breakEvenTotal: number;
  targetSafeMarginPct: number;
  safeMinPrice: number;
  recommendedCounterPrice: number;
  feasibility: PriceAssistantFeasibilityStatus;
  feasibilityReason: string;
  canApproveAtActivePrice: boolean;
  minDpAmount: number;
  minDpPct: number;
  minDpReason: string;
  cashflowCoverageNote: string;
}

export interface PriceAssistantQuotaSnapshot {
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  perMinuteLimit: number;
  resetNote: string;
}

export interface PriceAssistantStatusResponse {
  ok: true;
  canUse: boolean;
  accessSource: 'enterprise_plan' | 'custom_granted' | 'locked';
  lockReason: string | null;
  lockMessage: string;
  branch: {
    id: string;
    name: string;
  };
  quota: PriceAssistantQuotaSnapshot;
  apiKeyConfigured: boolean;
}

export interface PriceAssistantCustomerIntelRequest {
  branchId?: string | null;
  customerName: string;
}

export interface PriceAssistantCustomerIntelResponse {
  ok: true;
  branch: {
    id: string;
    name: string;
  };
  intelligence: PriceAssistantCustomerIntelligence;
}

export interface PriceAssistantAnalyzeDigest {
  storeName: string;
  branchName: string;
  customerMode: PriceAssistantCustomerMode;
  customerDisplayName: string;
  customerLevel: PriceAssistantCustomerLevel;
  customerIntel: PriceAssistantCustomerIntelligence;
  itemsCompact: Array<{
    productName: string;
    categoryName: string;
    description: string;
    sizeLabel: string;
    qty: number;
    finishing: string;
    masterLineTotal: number;
    totalHpp: number;
    hasMissingHpp: boolean;
  }>;
  pricing: {
    masterTotal: number;
    proposedTotal: number | null;
    activePriceTotal: number;
    competitorPriceRef: number | null;
    competitorPosition: 'below_market' | 'competitive' | 'premium' | null;
    totalHpp: number;
    hasMissingHpp: boolean;
    grossProfit: number;
    grossMarginPct: number;
    breakEvenTotal: number;
    targetSafeMarginPct: number;
    safeMinPrice: number;
    recommendedCounterPrice: number;
    feasibility: PriceAssistantFeasibilityStatus;
    minDpAmount: number;
    minDpPct: number;
    minDpReason: string;
  };
}

export interface PriceAssistantAnalyzeRequest {
  branchId?: string | null;
  forceRefresh?: boolean;
  digest: PriceAssistantAnalyzeDigest;
}

export interface PriceAssistantAiReport {
  headline: string;
  pricingVerdict: string;
  customerStrategyNote: string;
  marginAndCashflowNote: string;
  negotiationTips: string[];
  waOfferMessage: string;
  waCounterOfferMessage: string;
  cautionNote?: string;
}

export interface PriceAssistantAnalyzeResponse {
  ok: true;
  branch: {
    id: string;
    name: string;
  };
  cached: boolean;
  generatedAt: string;
  cacheKeyFingerprint: string;
  report: PriceAssistantAiReport;
  quota: PriceAssistantQuotaSnapshot;
}
