import {
  type SavedOrder,
  type ReceivableItem,
  type ExpenseItem,
  type ExpenseMetadata,
  type PurchaseRecord,
  type SupplierBill,
  type BankInstallment,
  type PrivateExpenseItem,
  type ProductData,
  type CategoryData,
  type FinishingData,
  type CustomerData,
  type ProductCostMeta,
  type ProductCostGroup,
  type FinishingCostMeta,
  type LegacyMonthlyIncome,
  type LegacyMonthlyExpense,
  type LegacyReceivable,
  type AssetItem,
  type DebtItem,
  type OwnerTransaction,
  type OwnerMonthlyClosing,
  type PaymentMethod,
  type CashDrawerState,
  type CashDrawerLog,
  type CashTransferRecord,
  type AccountBalanceMeta,
  type ServerCashBalancesPayload,
  type OwnerServerMonthlySummaryPayload,
  type OwnerServerMonthlySummaryRow,
} from '../types';
import {
  computeStoreCashSnapshot,
  mergeServerCashSnapshot,
  isCapexExpense,
  isManualMaterialExpense,
  getPaymentGatewayFee,
  type StoreCashSnapshot,
} from './cashFlowUtils';
import {
  resolveLockedOrderItemTotals,
  resolveOrderItemUnitCost,
  resolveOrderItemAdditionalCosts,
} from './reportUtils';
import { computeBankMonthlyCommitmentSummary } from './bankInstallmentUtils';

export type SummaryPeriodScope = 'selected_month' | 'selected_year' | 'custom_range' | 'all_time';
export type ComparisonMode = 'mom' | 'yoy' | 'prev_period' | 'none';

export interface BusinessPeriodRange {
  scope: SummaryPeriodScope;
  startYmd: string;
  endYmd: string;
  label: string;
  /** Rentang efektif untuk perbandingan durasi sama (mis. MTD saat bulan masih berjalan) */
  comparableStartYmd: string;
  comparableEndYmd: string;
  comparableLabel: string;
  comparisonMode: ComparisonMode;
  comparisonRange: {
    startYmd: string;
    endYmd: string;
    label: string;
    available: boolean;
    unavailableReason?: string;
    durationDays: number;
  };
  isPartialCurrentPeriod: boolean;
  fullCoveredMonths: Set<string>;
  hasSkippedPartialLegacy: boolean;
}

export interface DeltaMetric {
  current: number;
  previous: number | null;
  diff: number | null;
  pct: number | null;
  available: boolean;
  unavailableReason?: string;
}

export interface ImportantWarningItem {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
  targetTab?: 'overview' | 'analytics' | 'summary' | 'closing' | 'assetsDebts' | 'transactions';
  ctaLabel?: string;
}

export interface MiniChartPoint {
  key: string;
  label: string;
  systemRevenue: number;
  legacyRevenue: number;
  totalRevenue: number;
  estimatedProfit: number;
  orderCount: number;
}

export interface OwnerExecutiveSummaryResult {
  period: BusinessPeriodRange;
  todayYmd: string;
  revenue: {
    total: number;
    system: number;
    legacy: number;
    orderCount: number;
    delta: DeltaMetric;
  };
  profit: {
    estimatedNetProfit: number;
    systemEstimatedProfit: number;
    legacyNetProfit: number;
    netMarginPct: number;
    totalCosts: number;
    delta: DeltaMetric;
    costBreakdownNote: string;
    // P1.1: Rekonsiliasi Belanja Bahan Riil vs HPP Bahan Terpakai
    materialSpendTotal: number;
    systemHpp: number;
    materialSpendVsHppDiff: number;
    hppNormalizedNetProfit: number;
    hppNormalizedSystemProfit: number;
    capexAssetPurchases: number;
  };
  cash: {
    currentLiquidCash: number;
    cashDrawerBalance: number;
    totalBankBalance: number;
    ownerHoldBalance: number;
    periodInflow: number;
    periodOutflow: number;
    periodNetMutation: number;
  };
  receivables: {
    currentActiveReceivables: number;
    processedUnpaid: number;
    legacyUnpaid: number;
    unprocessedOrdersAmount: number;
    unprocessedOrdersCount: number;
    overdueCount: number;
    overdueAmount: number;
    periodIssued: number;
    periodCollected: number;
    periodNetMutation: number;
  };
  debts: {
    currentTotalDebts: number;
    supplierDebt: number;
    bankAndManualDebt: number;
    ownerObligations: number;
    dueSoonSupplierBills: number;
    monthlyBankCommitment: number;
    periodNewSupplierBills: number;
    periodDebtPaid: number;
    periodNetMutation: number;
  };
  miniChart: {
    granularity: 'daily' | 'monthly';
    points: MiniChartPoint[];
  };
  warnings: ImportantWarningItem[];
  closingStatus: {
    latestClosing: OwnerMonthlyClosing | null;
    latestClosingTimeWib: string;
    unclosedCompletedMonths: string[];
    isCurrentMonthClosed: boolean;
  };
  dataSources: {
    hasSystemData: boolean;
    hasLegacyData: boolean;
    hasPartialRangeSkippedLegacy: boolean;
    hppSnapshotCoveragePct: number;
    missingHppProductCount: number;
  };
}

export interface MonthlyBusinessSeriesPoint {
  month: string;
  label: string;
  systemRevenue: number;
  legacyRevenue: number;
  totalRevenue: number;
  systemHpp: number;
  materialSpendTotal: number;
  materialSpendVsHppDiff: number;
  hppNormalizedNetProfit: number;
  capexAssetPurchases: number;
  systemOpCost: number;
  legacyExpense: number;
  totalCosts: number;
  grossProfit: number;
  grossMarginPct: number;
  netProfit: number;
  netMarginPct: number;
  cashInflow: number;
  cashOutflow: number;
  netCashFlow: number;
  orderCount: number;
  itemCount: number;
  aov: number;
  receivablesIssued: number;
  receivablesCollected: number;
  supplierBillsIssued: number;
  debtPaymentsOut: number;
  snapshotHppRevenueSharePct: number;
}

export interface ProductAnalyticsRow {
  productId: number | null;
  productName: string;
  categoryName: string;
  orderCount: number;
  totalQty: number;
  totalAreaM2: number;
  netRevenue: number;
  estimatedCost: number;
  grossProfit: number;
  marginPct: number;
  revenueSharePct: number;
  snapshotItemCount: number;
  masterFallbackItemCount: number;
  hasMissingHpp: boolean;
}

export interface ExpenseCategoryAnalysisRow {
  category: string;
  sourceLabel: string;
  amount: number;
  prevMonthAmount: number;
  momPct: number | null;
  shareOfRevenuePct: number;
  shareOfTotalCostPct: number;
}

export interface BusinessInsightItem {
  id: string;
  severity: 'positive' | 'warning' | 'critical' | 'info';
  title: string;
  observation: string;
  action: string;
}

export interface OwnerBusinessAnalysisResult {
  windowMonths: number;
  includeLegacy: boolean;
  latestMonth: string;
  todayYmd: string;
  growth: {
    latestMonthRevenue: number;
    momRevenue: DeltaMetric;
    yoyRevenue: DeltaMetric;
    latestMonthProfit: number;
    momProfit: DeltaMetric;
    yoyProfit: DeltaMetric;
    windowTotalRevenue: number;
    windowTotalProfit: number;
    windowOrderCount: number;
    windowAov: number;
    momAov: DeltaMetric;
    momOrderCount: DeltaMetric;
  };
  margins: {
    systemRevenue: number;
    estimatedHpp: number;
    grossProfit: number;
    grossMarginPct: number;
    netProfitSystemOnly: number;
    netMarginSystemPct: number;
    netProfitCombined: number;
    netMarginCombinedPct: number;
    hppSnapshotCoveragePct: number;
    hppMasterFallbackCoveragePct: number;
    missingHppProductNames: string[];
    // P1.1: Rekonsiliasi Belanja Bahan vs HPP Terpakai
    materialSpendTotal: number;
    lunasMaterialPurchases: number;
    creditSupplierInvoices: number;
    materialSpendVsHppDiff: number;
    hppNormalizedSystemProfit: number;
    hppNormalizedCombinedProfit: number;
    capexAssetPurchases: number;
  };
  workingCapital: {
    liquidCash: number;
    activeReceivables: number;
    currentAssetsExclInventory: number;
    supplierDebt: number;
    ownerObligations: number;
    shortTermLiabilities: number;
    workingCapitalExclInventory: number;
    totalAllDebts: number;
    note: string;
  };
  receivablesAndDebts: {
    activeReceivables: number;
    unprocessedOrdersAmount: number;
    overdueReceivables: number;
    collectionRatePct: number;
    activeSupplierDebt: number;
    activeBankLoans: number;
    manualOtherDebts: number;
    ownerObligations: number;
    cashToDebtRatio: number | null;
  };
  monthlySeries: MonthlyBusinessSeriesPoint[];
  topProducts: ProductAnalyticsRow[];
  lowMarginOrMissingHppProducts: ProductAnalyticsRow[];
  expenseBreakdown: ExpenseCategoryAnalysisRow[];
  totalPeriodCosts: number;
  insights: BusinessInsightItem[];
}

export interface OwnerAnalyticsInput {
  allOrders: SavedOrder[];
  unprocessedOrders?: SavedOrder[];
  receivables: ReceivableItem[];
  expenses: ExpenseItem[];
  expenseMetadata: Record<number, ExpenseMetadata>;
  purchases: PurchaseRecord[];
  supplierBills: SupplierBill[];
  bankInstallments: BankInstallment[];
  privateExpenses: PrivateExpenseItem[];
  paymentMethods: PaymentMethod[];
  cashDrawerState: CashDrawerState;
  cashDrawerLogs: CashDrawerLog[];
  cashTransfers: CashTransferRecord[];
  accountBalancesMeta: Record<string, AccountBalanceMeta>;
  serverCashBalances?: ServerCashBalancesPayload | null;
  serverMonthlySummary?: OwnerServerMonthlySummaryPayload | null;
  assets: AssetItem[];
  debts: DebtItem[];
  ownerTransactions: OwnerTransaction[];
  ownerMonthlyClosings: OwnerMonthlyClosing[];
  targetMonthlyOwnerSalary: number;
  products: ProductData[];
  categories: CategoryData[];
  finishings: FinishingData[];
  customers: CustomerData[];
  productCostMetadata: Record<number, ProductCostMeta>;
  productCostGroups: ProductCostGroup[];
  finishingCostMetadata?: Record<number, FinishingCostMeta>;
  legacyMonthlyIncomes: LegacyMonthlyIncome[];
  legacyMonthlyExpenses: LegacyMonthlyExpense[];
  legacyReceivables: LegacyReceivable[];
  now?: Date;
}

// ============================================================================
// 1. TIMEZONE & BUSINESS DATE HELPERS (07:00 WIB / 00:00 UTC CUT-OFF)
// ============================================================================

/**
 * Sesuai konfigurasi operasional standar toko:
 * Cut-off hari bisnis adalah 07:00 WIB (= 00:00 UTC), sinkron 100% dengan
 * pembuatan `orderDate` di form Penjualan (`toISOString().substring(0, 10)`).
 */
export const getBusinessTodayYmd = (now: Date = new Date()): string => {
  return now.toISOString().slice(0, 10);
};

export const getBusinessCurrentMonth = (now: Date = new Date()): string => {
  return getBusinessTodayYmd(now).slice(0, 7);
};

/**
 * Mengekstrak YYYY-MM-DD secara aman tanpa pergeseran hari oleh timezone browser:
 * - String date-only ('YYYY-MM-DD') dipertahankan apa adanya sebagai tanggal hari bisnis.
 * - String ISO UTC penuh ('YYYY-MM-DDTHH:mm:ssZ') dipetakan ke hari bisnis UTC-0 (= cut-off 07:00 WIB).
 */
export const extractBusinessYmd = (raw?: string | null): string => {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
    return trimmed.slice(0, 10);
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return '';
};

export const formatWibTimestamp = (iso?: string | null): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  return `${formatted} WIB`;
};

export const formatYmdId = (ymd?: string | null): string => {
  const clean = extractBusinessYmd(ymd);
  if (!clean) return '-';
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return clean;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
};

export const formatMonthShortId = (ym?: string | null): string => {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '-';
  const [y, m] = ym.split('-').map(Number);
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    month: 'short',
    year: '2-digit',
  }).format(new Date(Date.UTC(y, m - 1, 15, 12, 0, 0)));
};

export const formatMonthLongId = (ym?: string | null): string => {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '-';
  const [y, m] = ym.split('-').map(Number);
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, 15, 12, 0, 0)));
};

export const addDaysToYmd = (ymd: string, deltaDays: number): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
};

export const diffDaysInclusive = (startYmd: string, endYmd: string): number => {
  const [sy, sm, sd] = startYmd.split('-').map(Number);
  const [ey, em, ed] = endYmd.split('-').map(Number);
  const sMs = Date.UTC(sy, sm - 1, sd);
  const eMs = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((eMs - sMs) / 86400000) + 1);
};

export const getMonthLastDayNum = (ym: string): number => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

export const getMonthLastYmd = (ym: string): string => {
  const lastDay = String(getMonthLastDayNum(ym)).padStart(2, '0');
  return `${ym}-${lastDay}`;
};

export const shiftYm = (ym: string, deltaMonths: number): string => {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 15, 12, 0, 0));
  return dt.toISOString().slice(0, 7);
};

export const listMonthsInclusive = (startYm: string, endYm: string): string[] => {
  if (!startYm || !endYm || startYm > endYm) return [];
  const res: string[] = [];
  let cur = startYm;
  let guard = 0;
  while (cur <= endYm && guard < 240) {
    res.push(cur);
    cur = shiftYm(cur, 1);
    guard++;
  }
  return res;
};

// ============================================================================
// 2. ORDER CANCELLATION, REFUND & LEGACY DEDUPLICATION HELPERS
// ============================================================================

type DefensiveOrder = SavedOrder & {
  status?: string;
  isCancelled?: boolean;
  cancelledAt?: string;
  refundAmount?: number;
};

type DefensiveReceivable = ReceivableItem & {
  status?: string;
  isCancelled?: boolean;
  cancelledAt?: string;
  refundAmount?: number;
};

export const isCancelledOrderOrReceivable = (
  order?: DefensiveOrder,
  receivable?: DefensiveReceivable
): boolean => {
  if (order?.isCancelled || order?.cancelledAt) return true;
  if (receivable?.isCancelled || receivable?.cancelledAt) return true;
  const oStatus = String(order?.status || '').toLowerCase();
  const rStatus = String(receivable?.status || '').toLowerCase();
  const cancelWords = ['dibatalkan', 'cancelled', 'canceled', 'void', 'batal'];
  return cancelWords.includes(oStatus) || cancelWords.includes(rStatus);
};

export const isLegacyConvertedOrderId = (orderId?: string): boolean => {
  return Boolean(orderId && orderId.startsWith('Nota-'));
};

export const isRefundExpense = (exp: ExpenseItem): boolean => {
  const cat = String(exp.category || '').toLowerCase();
  const nm = String(exp.name || '').toLowerCase();
  return cat.includes('refund') || cat.includes('retur') || nm.includes('refund') || nm.includes('pengembalian dana');
};

export const computeOrderFinancials = (
  order: DefensiveOrder,
  receivable?: DefensiveReceivable
): {
  cancelled: boolean;
  grossTotal: number;
  discount: number;
  explicitRefund: number;
  netSales: number;
  cashInflowsByDate: Array<{ date: string; amount: number }>;
  cashRefundsByDate: Array<{ date: string; amount: number }>;
  totalPositivePaid: number;
  totalNegativeRefundPaid: number;
} => {
  if (isCancelledOrderOrReceivable(order, receivable)) {
    return {
      cancelled: true,
      grossTotal: 0,
      discount: 0,
      explicitRefund: 0,
      netSales: 0,
      cashInflowsByDate: [],
      cashRefundsByDate: [],
      totalPositivePaid: 0,
      totalNegativeRefundPaid: 0,
    };
  }

  const grossTotal = Number(order.totalPrice || 0);
  const discount = Math.max(0, Number(receivable?.discount || 0));
  const cashInflowsByDate: Array<{ date: string; amount: number }> = [];
  const cashRefundsByDate: Array<{ date: string; amount: number }> = [];
  let totalPositivePaid = 0;
  let totalNegativeRefundPaid = 0;

  (receivable?.payments || []).forEach(p => {
    const amt = Number(p.amount || 0);
    const pDate = extractBusinessYmd(p.date);
    if (!pDate || amt === 0) return;
    if (amt > 0) {
      totalPositivePaid += amt;
      cashInflowsByDate.push({ date: pDate, amount: amt });
    } else {
      const refAbs = Math.abs(amt);
      totalNegativeRefundPaid += refAbs;
      cashRefundsByDate.push({ date: pDate, amount: refAbs });
    }
  });

  const explicitOrderRefund = Math.max(
    Number(order.refundAmount || 0),
    Number(receivable?.refundAmount || 0)
  );
  // Hindari double count jika refund dicatat sekaligus di refundAmount dan payment negatif
  const effectiveRefund = Math.max(explicitOrderRefund, totalNegativeRefundPaid);
  if (explicitOrderRefund > totalNegativeRefundPaid && totalNegativeRefundPaid === 0) {
    const refundDate = extractBusinessYmd(order.orderDate);
    if (refundDate) {
      cashRefundsByDate.push({ date: refundDate, amount: explicitOrderRefund });
    }
  }

  const netSales = Math.max(0, grossTotal - discount - effectiveRefund);

  return {
    cancelled: false,
    grossTotal,
    discount,
    explicitRefund: effectiveRefund,
    netSales,
    cashInflowsByDate,
    cashRefundsByDate,
    totalPositivePaid,
    totalNegativeRefundPaid,
  };
};

// ============================================================================
// 3. PERIOD RESOLUTION & COMPARATOR ENGINE
// ============================================================================

export const findEarliestActivityYmd = (input: {
  allOrders: SavedOrder[];
  expenses: ExpenseItem[];
  legacyMonthlyIncomes: LegacyMonthlyIncome[];
  legacyMonthlyExpenses: LegacyMonthlyExpense[];
  receivables: ReceivableItem[];
}): string | null => {
  let earliest: string | null = null;
  const check = (raw?: string) => {
    const ymd = extractBusinessYmd(raw);
    if (ymd && (!earliest || ymd < earliest)) {
      earliest = ymd;
    }
  };
  input.allOrders.forEach(o => check(o.orderDate));
  input.expenses.forEach(e => check(e.date));
  input.legacyMonthlyIncomes.forEach(l => check(l.month_date));
  input.legacyMonthlyExpenses.forEach(l => check(l.month_date));
  input.receivables.forEach(r => r.payments?.forEach(p => check(p.date)));
  return earliest;
};

export const getFullCoveredMonths = (startYmd: string, endYmd: string): Set<string> => {
  const set = new Set<string>();
  if (!startYmd || !endYmd || startYmd > endYmd) return set;
  const months = listMonthsInclusive(startYmd.slice(0, 7), endYmd.slice(0, 7));
  months.forEach(ym => {
    const mStart = `${ym}-01`;
    const mEnd = getMonthLastYmd(ym);
    if (startYmd <= mStart && endYmd >= mEnd) {
      set.add(ym);
    }
  });
  return set;
};

export const resolveBusinessPeriodRange = ({
  scope,
  selectedMonth,
  selectedYear,
  customStartDate,
  customEndDate,
  compareMode,
  todayYmd,
  earliestActivityYmd,
}: {
  scope: SummaryPeriodScope;
  selectedMonth: string;
  selectedYear: string;
  customStartDate: string;
  customEndDate: string;
  compareMode: ComparisonMode;
  todayYmd: string;
  earliestActivityYmd: string | null;
}): BusinessPeriodRange => {
  const currentYm = todayYmd.slice(0, 7);
  const currentYear = todayYmd.slice(0, 4);
  const safeMonth = /^\d{4}-\d{2}$/.test(selectedMonth) ? selectedMonth : currentYm;
  const safeYear = /^\d{4}$/.test(selectedYear) ? selectedYear : currentYear;

  let startYmd = `${safeMonth}-01`;
  let endYmd = getMonthLastYmd(safeMonth);
  let label = `Bulan ${formatMonthLongId(safeMonth)}`;
  let comparableStartYmd = startYmd;
  let comparableEndYmd = endYmd;
  let comparableLabel = label;
  let isPartialCurrentPeriod = false;

  if (scope === 'selected_month') {
    if (safeMonth === currentYm) {
      isPartialCurrentPeriod = true;
      endYmd = todayYmd;
      comparableEndYmd = todayYmd;
      const dayNum = Number(todayYmd.slice(8, 10));
      label = `Bulan ${formatMonthLongId(safeMonth)} (1–${dayNum})`;
      comparableLabel = `1–${dayNum} ${formatMonthShortId(safeMonth)}`;
    }
  } else if (scope === 'selected_year') {
    startYmd = `${safeYear}-01-01`;
    if (safeYear === currentYear) {
      isPartialCurrentPeriod = true;
      endYmd = todayYmd;
      label = `Tahun ${safeYear} (1 Jan – ${formatYmdId(todayYmd)})`;
    } else {
      endYmd = `${safeYear}-12-31`;
      label = `Tahun ${safeYear}`;
    }
    comparableStartYmd = startYmd;
    comparableEndYmd = endYmd;
    comparableLabel = label;
  } else if (scope === 'custom_range') {
    const s = extractBusinessYmd(customStartDate) || `${currentYm}-01`;
    const e = extractBusinessYmd(customEndDate) || todayYmd;
    startYmd = s <= e ? s : e;
    endYmd = s <= e ? e : s;
    comparableStartYmd = startYmd;
    comparableEndYmd = endYmd;
    label = `${formatYmdId(startYmd)} s/d ${formatYmdId(endYmd)}`;
    comparableLabel = label;
  } else {
    // all_time
    startYmd = earliestActivityYmd || `${currentYm}-01`;
    endYmd = todayYmd;
    comparableStartYmd = startYmd;
    comparableEndYmd = endYmd;
    label = 'Semua Periode';
    comparableLabel = label;
  }

  // Hitung covered months untuk data Legacy bulanan
  let fullCoveredMonths = getFullCoveredMonths(startYmd, endYmd);
  // Untuk bulan berjalan / tahun berjalan / all_time, masukkan bulan berjalan jika penuh atau jika memang selected_month === currentYm
  if (scope === 'selected_month') {
    fullCoveredMonths = new Set([safeMonth]);
  } else if (scope === 'selected_year') {
    const endMonth = endYmd.slice(0, 7);
    fullCoveredMonths = new Set(listMonthsInclusive(`${safeYear}-01`, endMonth));
  } else if (scope === 'all_time') {
    fullCoveredMonths = new Set(listMonthsInclusive(startYmd.slice(0, 7), endYmd.slice(0, 7)));
  }

  // Deteksi apakah ada bulan parsial di custom_range yang memiliki potensi legacy
  const spannedMonths = listMonthsInclusive(startYmd.slice(0, 7), endYmd.slice(0, 7));
  const hasSkippedPartialLegacy =
    scope === 'custom_range' && spannedMonths.some(ym => !fullCoveredMonths.has(ym));

  // Tentukan rentang pembanding dengan durasi yang sama
  let compStart = '';
  let compEnd = '';
  let compLabel = '';
  let available = true;
  let unavailableReason: string | undefined;

  if (scope === 'all_time' || compareMode === 'none') {
    available = false;
    unavailableReason =
      scope === 'all_time' ? 'Pembanding tidak berlaku untuk Semua Periode' : 'Pembanding dimatikan';
  } else if (scope === 'selected_month') {
    const dayLimit = Number(comparableEndYmd.slice(8, 10));
    if (compareMode === 'yoy') {
      const targetYm = shiftYm(safeMonth, -12);
      const lastDay = getMonthLastDayNum(targetYm);
      const cappedDay = isPartialCurrentPeriod ? Math.min(dayLimit, lastDay) : lastDay;
      compStart = `${targetYm}-01`;
      compEnd = `${targetYm}-${String(cappedDay).padStart(2, '0')}`;
      compLabel = isPartialCurrentPeriod
        ? `1–${cappedDay} ${formatMonthShortId(targetYm)} (YoY)`
        : `${formatMonthLongId(targetYm)} (YoY)`;
    } else {
      const targetYm = shiftYm(safeMonth, -1);
      const lastDay = getMonthLastDayNum(targetYm);
      const cappedDay = isPartialCurrentPeriod ? Math.min(dayLimit, lastDay) : lastDay;
      compStart = `${targetYm}-01`;
      compEnd = `${targetYm}-${String(cappedDay).padStart(2, '0')}`;
      compLabel = isPartialCurrentPeriod
        ? `1–${cappedDay} ${formatMonthShortId(targetYm)} (MoM)`
        : `${formatMonthLongId(targetYm)} (MoM)`;
    }
  } else if (scope === 'selected_year') {
    const prevYear = String(Number(safeYear) - 1);
    compStart = `${prevYear}-01-01`;
    if (isPartialCurrentPeriod) {
      const mm = comparableEndYmd.slice(5, 7);
      const dd = Number(comparableEndYmd.slice(8, 10));
      const maxD = getMonthLastDayNum(`${prevYear}-${mm}`);
      compEnd = `${prevYear}-${mm}-${String(Math.min(dd, maxD)).padStart(2, '0')}`;
      compLabel = `1 Jan – ${formatYmdId(compEnd)} (YoY)`;
    } else {
      compEnd = `${prevYear}-12-31`;
      compLabel = `Tahun ${prevYear} (YoY)`;
    }
  } else {
    // custom_range -> gunakan jumlah hari yang persis sama
    const duration = diffDaysInclusive(startYmd, endYmd);
    if (compareMode === 'yoy') {
      const sy = Number(startYmd.slice(0, 4)) - 1;
      const sm = startYmd.slice(5, 7);
      const sd = Math.min(Number(startYmd.slice(8, 10)), getMonthLastDayNum(`${sy}-${sm}`));
      compStart = `${sy}-${sm}-${String(sd).padStart(2, '0')}`;
      compEnd = addDaysToYmd(compStart, duration - 1);
      compLabel = `${formatYmdId(compStart)} s/d ${formatYmdId(compEnd)} (${duration} hr, YoY)`;
    } else {
      compEnd = addDaysToYmd(startYmd, -1);
      compStart = addDaysToYmd(startYmd, -duration);
      compLabel = `${formatYmdId(compStart)} s/d ${formatYmdId(compEnd)} (${duration} hr sebelum)`;
    }
  }

  if (available && earliestActivityYmd && compEnd < earliestActivityYmd) {
    available = false;
    unavailableReason = 'Data pembanding belum tersedia';
  }
  if (available && !earliestActivityYmd) {
    available = false;
    unavailableReason = 'Data pembanding belum tersedia';
  }

  return {
    scope,
    startYmd,
    endYmd,
    label,
    comparableStartYmd,
    comparableEndYmd,
    comparableLabel,
    comparisonMode: compareMode,
    comparisonRange: {
      startYmd: compStart,
      endYmd: compEnd,
      label: compLabel,
      available,
      unavailableReason,
      durationDays: compStart && compEnd ? diffDaysInclusive(compStart, compEnd) : 0,
    },
    isPartialCurrentPeriod,
    fullCoveredMonths,
    hasSkippedPartialLegacy,
  };
};

// ============================================================================
// 4. SHARED SINGLE-RANGE AGGREGATION HELPERS
// ============================================================================

const isStoreOutflowSource = (src?: string): boolean =>
  src === 'Kas Laci' || src === 'Transfer Bank' || src === 'Kas Dipegang Owner';

const buildDeltaMetric = (
  current: number,
  previous: number | null,
  available: boolean,
  unavailableReason?: string
): DeltaMetric => {
  if (!available || previous === null) {
    return {
      current,
      previous: null,
      diff: null,
      pct: null,
      available: false,
      unavailableReason: unavailableReason || 'Data pembanding belum tersedia',
    };
  }
  const diff = current - previous;
  const pct =
    previous !== 0
      ? ((current - previous) / Math.abs(previous)) * 100
      : current === 0
      ? 0
      : null;
  return {
    current,
    previous,
    diff,
    pct,
    available: true,
    unavailableReason: previous === 0 && current !== 0 ? 'Basis pembanding Rp 0' : undefined,
  };
};

interface RangePerfMetrics {
  systemRevenue: number;
  legacyRevenue: number;
  totalRevenue: number;
  orderCount: number;
  itemCount: number;
  systemHpp: number;
  lunasMaterialPurchases: number;
  creditSupplierInvoices: number;
  materialSpendTotal: number;
  materialSpendVsHppDiff: number;
  otherOperationalExpenses: number;
  capexAssetPurchases: number;
  ownerSalaryCost: number;
  bankInterestCost: number;
  privateStoreExpenses: number;
  refundExpenses: number;
  legacyExpense: number;
  totalSystemCosts: number;
  totalCosts: number;
  systemEstimatedProfit: number;
  legacyNetProfit: number;
  estimatedNetProfit: number;
  hppNormalizedSystemProfit: number;
  hppNormalizedNetProfit: number;
  cashInflow: number;
  cashOutflow: number;
  netCashMutation: number;
  receivablesIssued: number;
  receivablesCollected: number;
  debtPaidOut: number;
  hasAnyActivity: boolean;
  snapshotHppRevenue: number;
  masterFallbackHppRevenue: number;
  missingHppProducts: Set<string>;
}

const computeMetricsForDateRange = (
  input: OwnerAnalyticsInput,
  startYmd: string,
  endYmd: string,
  coveredLegacyMonths: Set<string>,
  maps: {
    receivablesMap: Map<string, ReceivableItem>;
    productsMap: Map<number, ProductData>;
    categoriesMap: Map<string, CategoryData>;
    customersMap: Map<string, CustomerData>;
    finishingsMap: Map<string, FinishingData>;
    costGroupsMap: Map<string, ProductCostGroup>;
    purchaseExpenseIds: Set<number>;
    legacyIncomeMonths: Set<string>;
    salaryMonthsByMonth: Map<string, { paid: number; accrued: number }>;
    linkedOwnerSalaryExpenseIds: Set<number>;
  }
): RangePerfMetrics => {
  const inRange = (ymd?: string) => Boolean(ymd && ymd >= startYmd && ymd <= endYmd);

  let systemRevenue = 0;
  let orderCount = 0;
  let itemCount = 0;
  let systemHpp = 0;
  let receivablesIssued = 0;
  let snapshotHppRevenue = 0;
  let masterFallbackHppRevenue = 0;
  const missingHppProducts = new Set<string>();

  let cashInflow = 0;
  let cashRefundsFromOrders = 0;
  let gatewayFeeOut = 0;
  let receivablesCollected = 0;
  const orderIdsWithRefundDeduction = new Set<string>();
  const processedReceivableIds = new Set<string>();

  // 1. Evaluasi Orders (Transaksi Sistem)
  input.allOrders.forEach(order => {
    const oYmd = extractBusinessYmd(order.orderDate);
    const rec = maps.receivablesMap.get(order.id);
    if (rec) processedReceivableIds.add(rec.id);
    const fin = computeOrderFinancials(order as DefensiveOrder, rec as DefensiveReceivable | undefined);
    if (fin.cancelled) return;

    // Pembayaran & Refund arus kas dihitung berdasarkan TANGGAL BAYAR (p.date), bukan orderDate
    fin.cashInflowsByDate.forEach(cf => {
      if (inRange(cf.date)) {
        cashInflow += cf.amount;
        receivablesCollected += cf.amount;
      }
    });
    fin.cashRefundsByDate.forEach(rf => {
      if (inRange(rf.date)) {
        cashRefundsFromOrders += rf.amount;
      }
    });
    rec?.payments?.forEach(p => {
      if (inRange(extractBusinessYmd(p.date))) {
        gatewayFeeOut += getPaymentGatewayFee(p);
      }
    });

    if (!inRange(oYmd)) return;

    const orderYm = oYmd.slice(0, 7);
    const isConvertedLegacyDoubleCount =
      isLegacyConvertedOrderId(order.id) && maps.legacyIncomeMonths.has(orderYm);

    if (isConvertedLegacyDoubleCount) {
      // Omzet nota legacy sudah masuk di legacy_data bulan tersebut -> jangan double-count akrual
      return;
    }

    orderCount += 1;
    systemRevenue += fin.netSales;
    receivablesIssued += fin.netSales;

    if (fin.explicitRefund > 0) {
      orderIdsWithRefundDeduction.add(order.id);
    }

    const { itemTotals } = resolveLockedOrderItemTotals(
      order.orderItems,
      order.totalPrice,
      order.customer,
      maps.productsMap,
      maps.categoriesMap,
      maps.customersMap,
      maps.finishingsMap
    );
    const netFactor = fin.grossTotal > 0 ? Math.max(0, fin.netSales / fin.grossTotal) : 1;

    order.orderItems.forEach((item, idx) => {
      itemCount += Number(item.qty || 0);
      const product = item.productId ? maps.productsMap.get(item.productId) : undefined;
      const category = product ? maps.categoriesMap.get(product.category) : undefined;
      const isAreaBased = category?.unitType === 'Per Luas';
      const qty = Number(item.qty || 0);
      const area = isAreaBased ? (parseFloat(item.length) || 0) * (parseFloat(item.width) || 0) : 1;
      const itemNetRev = (itemTotals[idx] ?? 0) * netFactor;

      const resolvedCost = resolveOrderItemUnitCost(item, input.productCostMetadata, maps.costGroupsMap);
      const additionalCosts = resolveOrderItemAdditionalCosts(item, maps.finishingsMap, input.finishingCostMetadata);
      const itemHpp = resolvedCost.unitCost * area * qty + additionalCosts.totalAdditionalCost;
      systemHpp += itemHpp;

      if (resolvedCost.isSnapshot) {
        snapshotHppRevenue += itemNetRev;
      } else {
        masterFallbackHppRevenue += itemNetRev;
      }

      if (resolvedCost.unitCost <= 0 && product) {
        missingHppProducts.add(product.name);
      }
    });
  });

  // Tangkap potongan fee gateway pada piutang yang tidak ikut di slice allOrders (mis. jendela 30 hari)
  input.receivables.forEach(rec => {
    if (processedReceivableIds.has(rec.id)) return;
    if ((rec.productionStatus as string) === 'Dibatalkan') return;
    rec.payments?.forEach(p => {
      if (inRange(extractBusinessYmd(p.date))) {
        gatewayFeeOut += getPaymentGatewayFee(p);
      }
    });
  });

  // 2. Suntik Modal tidak masuk Omzet, tetapi masuk Kas Masuk Arus Kas
  input.cashTransfers.forEach(t => {
    const tYmd = extractBusinessYmd(t.date);
    if (!inRange(tYmd)) return;
    if (t.transferType === 'Suntik Modal') {
      cashInflow += Number(t.netAmount ?? t.amount ?? 0);
    }
  });

  // 3. Pengeluaran Operasional (expenses)
  let lunasMaterialPurchases = 0;
  let ownerSalaryUnlinkedInExpenses = 0;
  let otherOperationalExpenses = 0;
  let capexAssetPurchases = 0;
  let refundExpenses = 0;
  let cashExpensesOut = 0;

  input.expenses.forEach(exp => {
    const eYmd = extractBusinessYmd(exp.date);
    if (!inRange(eYmd)) return;
    const amt = Number(exp.amount || 0);
    const meta = input.expenseMetadata[exp.id];
    const isLunasPurchase = Boolean(
      meta?.purchaseId || maps.purchaseExpenseIds.has(exp.id) || isManualMaterialExpense(exp)
    );

    cashExpensesOut += amt;

    if (isLunasPurchase) {
      lunasMaterialPurchases += amt;
    } else if (exp.category === 'Gaji Owner') {
      const isLinkedToOwnerTx = Boolean(meta?.ownerTxId || maps.linkedOwnerSalaryExpenseIds.has(exp.id));
      if (!isLinkedToOwnerTx) {
        ownerSalaryUnlinkedInExpenses += amt;
      }
    } else if (isCapexExpense(exp)) {
      capexAssetPurchases += amt;
    } else if (isRefundExpense(exp)) {
      refundExpenses += amt;
    } else {
      otherOperationalExpenses += amt;
    }
  });

  // 4. Pembelian Bahan Kredit / Tagihan Pemasok (SupplierBills)
  // Akrual: dihitung dari total faktur pada bill.date (tidak double count dgn pembayaran/DP)
  // Arus Kas: dihitung dari bill.payments[] yang memakai kas toko (DP + pelunasan pada p.date)
  let creditSupplierInvoices = 0;
  let supplierCashOut = 0;
  input.supplierBills.forEach(bill => {
    const bYmd = extractBusinessYmd(bill.date);
    if (inRange(bYmd)) {
      creditSupplierInvoices += Number(bill.totalAmount || 0);
    }
    bill.payments.forEach(p => {
      const pYmd = extractBusinessYmd(p.date);
      if (inRange(pYmd) && isStoreOutflowSource(p.fundingSource)) {
        supplierCashOut += Number(p.amount || 0);
      }
    });
  });

  // 5. Cicilan Bank (Pokok = bayar utang / cash outflow saja; Bunga = biaya di Laba/Rugi)
  let bankInterestCost = 0;
  let bankPrincipalPaid = 0;
  let bankCashOut = 0;
  input.bankInstallments.forEach(inst => {
    inst.payments.forEach(p => {
      const pYmd = extractBusinessYmd(p.date);
      if (!inRange(pYmd)) return;
      bankInterestCost += Number(p.interestPaid || 0);
      bankPrincipalPaid += Number(p.principalPaid || 0);
      if (isStoreOutflowSource(p.fundingSource)) {
        bankCashOut += Number(p.totalPaid || 0);
      }
    });
  });

  // 6. Biaya Pribadi / Non-Operasional yang dibayar dari Kas Toko + Tarik Owner / Admin
  let privateStoreExpenses = 0;
  input.privateExpenses.forEach(pe => {
    const peYmd = extractBusinessYmd(pe.date);
    if (!inRange(peYmd)) return;
    if (pe.fundingSource !== 'Uang Pribadi Owner') {
      privateStoreExpenses += Number(pe.amount || 0);
    }
  });

  let ownerDrawCashOut = 0;
  input.cashDrawerLogs.forEach(log => {
    if (log.type !== 'Setor') return;
    const isPriveOut =
      log.depositMode === 'owner_prive' ||
      (log.depositMode !== 'owner_hold' && log.depositMode !== 'bank_account' && !log.depositToAccountId);
    if (!isPriveOut) return;
    const logYmd = extractBusinessYmd(log.timestamp || log.periodEndDate);
    if (inRange(logYmd)) {
      ownerDrawCashOut += Number(log.depositAmount || 0);
    }
  });

  input.cashTransfers.forEach(t => {
    const tYmd = extractBusinessYmd(t.date);
    if (!inRange(tYmd)) return;
    if (t.transferType === 'Tarik Owner') {
      ownerDrawCashOut += Number(t.amount || 0);
    } else if (t.transferType === 'Pindah Akun') {
      ownerDrawCashOut += Number(t.adminFee || 0);
    }
  });

  // 7. Atribusi Akrual Gaji Owner berdasarkan bulan hak (owner_transactions.month)
  // Pelunasan gaji terhutang lintas bulan tetap tercatat di cashExpensesOut pada tanggal bayar,
  // namun di Laba/Rugi akrual hanya diakui pada bulan haknya agar tidak double-counting.
  const todayYmdForSalary = getBusinessTodayYmd(input.now);
  const currentYmForSalary = todayYmdForSalary.slice(0, 7);
  let ownerSalaryFromOwnerTx = 0;
  const rangeMonths = listMonthsInclusive(startYmd.slice(0, 7), endYmd.slice(0, 7));
  const fullOrMtdMonths = new Set<string>();
  rangeMonths.forEach(ym => {
    const mStart = `${ym}-01`;
    const mEnd = getMonthLastYmd(ym);
    const isFullMonth = startYmd <= mStart && endYmd >= mEnd;
    const isCurrentMtd = ym === currentYmForSalary && startYmd <= mStart && endYmd >= todayYmdForSalary;
    if (isFullMonth || isCurrentMtd) {
      fullOrMtdMonths.add(ym);
      const rec = maps.salaryMonthsByMonth.get(ym);
      if (rec) {
        ownerSalaryFromOwnerTx += Math.max(rec.paid, rec.accrued);
      }
    }
  });
  // Untuk irisan rentang parsial (mis. tgl 1–10 bulan pembanding), akui hanya salary_paid
  // yang bulan haknya = bulan irisan dan tanggal bayarnya jatuh di dalam rentang.
  input.ownerTransactions.forEach(tx => {
    if (tx.type !== 'salary_paid') return;
    if (fullOrMtdMonths.has(tx.month)) return;
    const txYmd = extractBusinessYmd(tx.date);
    if (inRange(txYmd) && tx.month === txYmd.slice(0, 7)) {
      ownerSalaryFromOwnerTx += Number(tx.amount || 0);
    }
  });
  const ownerSalaryCost = ownerSalaryFromOwnerTx + ownerSalaryUnlinkedInExpenses;

  // 8. Legacy Data Bulanan (hanya untuk bulan yang tercakup)
  let legacyRevenue = 0;
  let legacyExpense = 0;
  input.legacyMonthlyIncomes.forEach(inc => {
    const ym = extractBusinessYmd(inc.month_date).slice(0, 7);
    if (ym && coveredLegacyMonths.has(ym)) {
      legacyRevenue += Number(inc.amount || 0);
    }
  });
  input.legacyMonthlyExpenses.forEach(exp => {
    const ym = extractBusinessYmd(exp.month_date).slice(0, 7);
    if (ym && coveredLegacyMonths.has(ym)) {
      legacyExpense += Number(exp.amount || 0);
    }
  });

  const totalRevenue = systemRevenue + legacyRevenue;
  // Beban akrual usaha (konsisten dengan computeMonthlyAccrualPerformance: biaya pembelian bahan lunas + kredit + op lain + gaji owner + bunga bank + refund expense)
  // HPP produk ditampilkan di Analisis Gross Margin dan TIDAK dijumlahkan lagi di atas pembelian bahan lunas/kredit agar tidak double-count bahan!
  const materialSpendTotal = lunasMaterialPurchases + creditSupplierInvoices;
  const materialSpendVsHppDiff = materialSpendTotal - systemHpp;
  const totalSystemCosts =
    materialSpendTotal +
    otherOperationalExpenses +
    ownerSalaryCost +
    bankInterestCost +
    refundExpenses;
  const totalCosts = totalSystemCosts + legacyExpense;
  const systemEstimatedProfit = systemRevenue - totalSystemCosts;
  const legacyNetProfit = legacyRevenue - legacyExpense;
  const estimatedNetProfit = totalRevenue - totalCosts;

  const hppNormalizedSystemCosts =
    systemHpp +
    otherOperationalExpenses +
    ownerSalaryCost +
    bankInterestCost +
    refundExpenses;
  const hppNormalizedSystemProfit = systemRevenue - hppNormalizedSystemCosts;
  const hppNormalizedNetProfit = hppNormalizedSystemProfit + legacyNetProfit;

  const cashOutflow =
    cashExpensesOut +
    supplierCashOut +
    bankCashOut +
    privateStoreExpenses +
    ownerDrawCashOut +
    cashRefundsFromOrders +
    gatewayFeeOut;

  const hasAnyActivity =
    orderCount > 0 ||
    legacyRevenue > 0 ||
    legacyExpense > 0 ||
    cashInflow > 0 ||
    cashOutflow > 0 ||
    totalCosts > 0;

  return {
    systemRevenue,
    legacyRevenue,
    totalRevenue,
    orderCount,
    itemCount,
    systemHpp,
    lunasMaterialPurchases,
    creditSupplierInvoices,
    materialSpendTotal,
    materialSpendVsHppDiff,
    otherOperationalExpenses,
    capexAssetPurchases,
    ownerSalaryCost,
    bankInterestCost,
    privateStoreExpenses,
    refundExpenses,
    legacyExpense,
    totalSystemCosts,
    totalCosts,
    systemEstimatedProfit,
    legacyNetProfit,
    estimatedNetProfit,
    hppNormalizedSystemProfit,
    hppNormalizedNetProfit,
    cashInflow,
    cashOutflow,
    netCashMutation: cashInflow - cashOutflow,
    receivablesIssued,
    receivablesCollected,
    debtPaidOut: supplierCashOut + bankPrincipalPaid,
    hasAnyActivity,
    snapshotHppRevenue,
    masterFallbackHppRevenue,
    missingHppProducts,
  };
};

// Helper pembuat lookup maps sekali per perhitungan
const buildAnalyticsMaps = (input: OwnerAnalyticsInput) => {
  const receivablesMap = new Map<string, ReceivableItem>();
  input.receivables.forEach(r => receivablesMap.set(r.id, r));

  const productsMap = new Map<number, ProductData>();
  input.products.forEach(p => productsMap.set(p.id, p));

  const categoriesMap = new Map<string, CategoryData>();
  input.categories.forEach(c => categoriesMap.set(c.name, c));

  const customersMap = new Map<string, CustomerData>();
  input.customers.forEach(c => customersMap.set(c.name, c));

  const finishingsMap = new Map<string, FinishingData>();
  input.finishings.forEach(f => finishingsMap.set(f.name, f));

  const costGroupsMap = new Map<string, ProductCostGroup>();
  input.productCostGroups.forEach(g => costGroupsMap.set(g.id, g));

  const purchaseExpenseIds = new Set<number>();
  input.purchases.forEach(p => {
    if (p.expenseId) purchaseExpenseIds.add(p.expenseId);
  });

  const legacyIncomeMonths = new Set<string>();
  input.legacyMonthlyIncomes.forEach(l => {
    if (Number(l.amount || 0) > 0) {
      const ym = extractBusinessYmd(l.month_date).slice(0, 7);
      if (ym) legacyIncomeMonths.add(ym);
    }
  });

  const salaryMonthsByMonth = new Map<string, { paid: number; accrued: number }>();
  const linkedOwnerSalaryExpenseIds = new Set<number>();
  input.ownerTransactions.forEach(tx => {
    if (tx.type !== 'salary_paid' && tx.type !== 'salary_accrual') return;
    const cur = salaryMonthsByMonth.get(tx.month) || { paid: 0, accrued: 0 };
    if (tx.type === 'salary_paid') {
      cur.paid += Number(tx.amount || 0);
      if (tx.linkedExpenseId) linkedOwnerSalaryExpenseIds.add(tx.linkedExpenseId);
    }
    if (tx.type === 'salary_accrual') cur.accrued += Number(tx.amount || 0);
    salaryMonthsByMonth.set(tx.month, cur);
  });

  return {
    receivablesMap,
    productsMap,
    categoriesMap,
    customersMap,
    finishingsMap,
    costGroupsMap,
    purchaseExpenseIds,
    legacyIncomeMonths,
    salaryMonthsByMonth,
    linkedOwnerSalaryExpenseIds,
  };
};

// ============================================================================
// 5. CURRENT BALANCE SNAPSHOTS (KAS, PIUTANG, UTANG - TIDAK DIKLAIM HISTORIS)
// ============================================================================

export const computeCurrentBalancesSummary = (
  input: OwnerAnalyticsInput,
  todayYmd: string
): {
  cashSnapshot: StoreCashSnapshot;
  processedUnpaidReceivables: number;
  legacyUnpaidReceivables: number;
  totalActiveReceivables: number;
  unprocessedOrdersAmount: number;
  unprocessedOrdersCount: number;
  overdueReceivablesCount: number;
  overdueReceivablesAmount: number;
  supplierDebt: number;
  bankAndManualDebt: number;
  activeBankLoans: number;
  manualOtherDebts: number;
  ownerObligations: number;
  totalAllDebts: number;
} => {
  const cashSnapshot = mergeServerCashSnapshot(
    computeStoreCashSnapshot({
      paymentMethods: input.paymentMethods,
      cashDrawerState: input.cashDrawerState,
      cashDrawerLogs: input.cashDrawerLogs,
      cashTransfers: input.cashTransfers,
      accountBalancesMeta: input.accountBalancesMeta,
      receivables: input.receivables,
      expenses: input.expenses,
      expenseMetadata: input.expenseMetadata,
      supplierBills: input.supplierBills,
      bankInstallments: input.bankInstallments,
      privateExpenses: input.privateExpenses,
    }),
    input.serverCashBalances
  );

  const ordersMap = new Map<string, SavedOrder>();
  input.allOrders.forEach(o => ordersMap.set(o.id, o));

  let processedUnpaidReceivables = 0;
  let overdueReceivablesCount = 0;
  let overdueReceivablesAmount = 0;
  input.receivables.forEach(r => {
    const order = ordersMap.get(r.id);
    if (isCancelledOrderOrReceivable(order as DefensiveOrder, r as DefensiveReceivable)) return;
    if (r.paymentStatus === 'Lunas') return;
    const paid = r.payments?.reduce((ps, p) => ps + Number(p.amount || 0), 0) || 0;
    const rem = Math.max(0, Number(r.amount || 0) - Number(r.discount || 0) - paid);
    if (rem > 0) {
      processedUnpaidReceivables += rem;
      const dueYmd = extractBusinessYmd(r.due);
      if (dueYmd && dueYmd < todayYmd) {
        overdueReceivablesCount += 1;
        overdueReceivablesAmount += rem;
      }
    }
  });

  const legacyUnpaidReceivables = input.legacyReceivables.reduce(
    (s, r) => s + Math.max(0, Number(r.amount || 0)),
    0
  );

  // Order belum diproses ke receivables (tetap ditampilkan terpisah sebagai catatan informatif)
  const receivableIdSet = new Set(
    input.receivables.filter(r => r.productionStatus !== 'Dalam Antrian').map(r => r.id)
  );
  const allReceivableIdSet = new Set(input.receivables.map(r => r.id));
  const unprocessedList = (input.unprocessedOrders ||
    input.allOrders.filter(o => !receivableIdSet.has(o.id))
  ).filter(o => !allReceivableIdSet.has(o.id) && !isCancelledOrderOrReceivable(o as DefensiveOrder));

  const unprocessedOrdersCount = unprocessedList.length;
  const unprocessedOrdersAmount = unprocessedList.reduce(
    (s, o) => s + Math.max(0, Number(o.totalPrice || 0)),
    0
  );

  let supplierDebt = 0;
  input.supplierBills.forEach(b => {
    if (b.status === 'Lunas') return;
    const paid = b.payments.reduce((ps, p) => ps + Number(p.amount || 0), 0);
    supplierDebt += Math.max(0, Number(b.totalAmount || 0) - paid);
  });

  const bankAndManualDebt = input.debts.reduce((s, d) => s + Math.max(0, Number(d.value || 0)), 0);
  const activeBankLoans = input.bankInstallments
    .filter(b => b.status === 'Aktif')
    .reduce((s, b) => s + Math.max(0, Number(b.remainingPrincipal || 0)), 0);
  const linkedDebtIds = new Set(input.bankInstallments.map(b => b.debtId).filter(Boolean));
  const manualOtherDebts = input.debts
    .filter(d => !linkedDebtIds.has(d.id))
    .reduce((s, d) => s + Math.max(0, Number(d.value || 0)), 0);

  // Kewajiban ke Owner (gaji terhutang + saldo bonus siap cair) sesuai OwnerAssetsDebtsPanel
  const salByMonth = new Map<string, { paid: number; accrued: number }>();
  let bonusInflow = 0;
  let bonusUsed = 0;
  input.ownerMonthlyClosings.forEach(c => {
    bonusInflow += Number(c.allocations?.bonus || 0);
  });
  input.ownerTransactions.forEach(tx => {
    const amt = Number(tx.amount || 0);
    if (tx.type === 'salary_paid' || tx.type === 'salary_accrual') {
      const cur = salByMonth.get(tx.month) || { paid: 0, accrued: 0 };
      if (tx.type === 'salary_paid') cur.paid += amt;
      else cur.accrued += amt;
      salByMonth.set(tx.month, cur);
    } else if (tx.type === 'bonus_payout') {
      bonusUsed += amt;
    }
  });
  let pendingAccruedSalary = 0;
  salByMonth.forEach(v => {
    pendingAccruedSalary += Math.max(0, v.accrued - v.paid);
  });
  const bonusPayable = Math.max(0, bonusInflow - bonusUsed);
  const ownerObligations = pendingAccruedSalary + bonusPayable;

  // Konsisten dengan OwnerAssetsDebtsPanel (`totalAllDebts`)
  const totalAllDebts = supplierDebt + bankAndManualDebt + ownerObligations;

  return {
    cashSnapshot: {
      ...cashSnapshot,
      unpaidCustomerReceivables: processedUnpaidReceivables,
    },
    processedUnpaidReceivables,
    legacyUnpaidReceivables,
    totalActiveReceivables: processedUnpaidReceivables + legacyUnpaidReceivables,
    unprocessedOrdersAmount,
    unprocessedOrdersCount,
    overdueReceivablesCount,
    overdueReceivablesAmount,
    supplierDebt,
    bankAndManualDebt,
    activeBankLoans,
    manualOtherDebts,
    ownerObligations,
    totalAllDebts,
  };
};

// ============================================================================
// 6. TAB 1: RINGKASAN (EXECUTIVE OVERVIEW)
// ============================================================================

export const computeOwnerExecutiveSummary = (
  input: OwnerAnalyticsInput,
  options: {
    scope: SummaryPeriodScope;
    selectedMonth: string;
    selectedYear: string;
    customStartDate: string;
    customEndDate: string;
    compareMode: ComparisonMode;
  }
): OwnerExecutiveSummaryResult => {
  const now = input.now || new Date();
  const todayYmd = getBusinessTodayYmd(now);
  const serverMonthMap = new Map<string, OwnerServerMonthlySummaryRow>();
  if (input.serverMonthlySummary?.ok && Array.isArray(input.serverMonthlySummary.months)) {
    input.serverMonthlySummary.months.forEach(row => {
      if (row && typeof row.month === 'string' && /^\d{4}-\d{2}$/.test(row.month)) {
        serverMonthMap.set(row.month, row);
      }
    });
  }

  let earliestActivityYmd = findEarliestActivityYmd({
    allOrders: input.allOrders,
    expenses: input.expenses,
    legacyMonthlyIncomes: input.legacyMonthlyIncomes,
    legacyMonthlyExpenses: input.legacyMonthlyExpenses,
    receivables: input.receivables,
  });
  if (serverMonthMap.size > 0) {
    serverMonthMap.forEach((row, ym) => {
      const hasRowAct =
        Number(row.systemRevenue || 0) > 0 ||
        Number(row.legacyRevenue || 0) > 0 ||
        Number(row.otherOperationalExpenses || 0) > 0 ||
        Number(row.lunasMaterialPurchases || 0) > 0 ||
        Number(row.legacyExpense || 0) > 0;
      if (!hasRowAct) return;
      const cand = `${ym}-01`;
      if (!earliestActivityYmd || cand < earliestActivityYmd) {
        earliestActivityYmd = cand;
      }
    });
  }

  const period = resolveBusinessPeriodRange({
    ...options,
    todayYmd,
    earliestActivityYmd,
  });

  const maps = buildAnalyticsMaps(input);

  const buildRangeFromServerMonths = (
    monthsList: string[],
    includeLegacy: boolean
  ): RangePerfMetrics | null => {
    if (serverMonthMap.size === 0 || monthsList.length === 0) return null;
    let matchedAny = false;
    let systemRevenue = 0;
    let legacyRevenue = 0;
    let orderCount = 0;
    let lunasMaterialPurchases = 0;
    let creditSupplierInvoices = 0;
    let otherOperationalExpenses = 0;
    let capexAssetPurchases = 0;
    let recognizedOwnerSalary = 0;
    let bankInterest = 0;
    let legacyExpense = 0;
    let privateStoreExpenses = 0;
    let refundExpenses = 0;
    let cashInflow = 0;
    let cashOutflow = 0;
    let receivablesCollected = 0;
    let debtPaidOut = 0;

    monthsList.forEach(ym => {
      const row = serverMonthMap.get(ym);
      if (!row) return;
      matchedAny = true;
      const sRev = Number(row.systemRevenue || 0);
      const lRev = includeLegacy ? Number(row.legacyRevenue || 0) : 0;
      const lunasMat = Number(row.lunasMaterialPurchases || 0);
      const creditSup = Number(row.creditSupplierInvoices || 0);
      const otherOp = Number(row.otherOperationalExpenses || 0);
      const capex = Number(row.capexAssetPurchases || 0);
      const paidSalCash = Number(row.ownerSalaryExpenses || 0);
      const salMeta = maps.salaryMonthsByMonth.get(ym) || { paid: 0, accrued: 0 };
      const salPaidForMonth = Math.max(salMeta.paid, Number(row.ownerSalaryPaidForMonth || 0));
      const salAccruedForMonth = Math.max(salMeta.accrued, Number(row.ownerSalaryAccruedForMonth || 0));
      const unlinkedSal =
        row.ownerSalaryUnlinkedExpenses !== undefined
          ? Number(row.ownerSalaryUnlinkedExpenses || 0)
          : salPaidForMonth === 0 && salAccruedForMonth === 0
          ? paidSalCash
          : 0;
      const recSal = Math.max(salPaidForMonth, salAccruedForMonth) + unlinkedSal;
      const bInt = Number(row.bankInterest || 0);
      const bPrin = Number(row.bankPrincipal || 0);
      const bCashOut = row.bankCashOut !== undefined ? Number(row.bankCashOut || 0) : bInt + bPrin;
      const supPaid = Number(row.supplierPayments || 0);
      const privStore = Number(row.privateStoreExpenses || 0);
      const refExp = Number(row.refundExpense || 0);
      const lExp = includeLegacy ? Number(row.legacyExpense || 0) : 0;
      const cashPay = Number(row.cashOrderPayments || 0);
      const cashRef = Number(row.cashOrderRefunds || 0);
      const suntik = Number(row.suntikModal || 0);
      const tarik = Number(row.ownerTarik || 0);
      const setorPriv = Number(row.setorPrive || 0);
      const trfAdmin = Number(row.transferAdminFee || 0);
      const gwFee = Number(row.gatewayFee || 0);

      systemRevenue += sRev;
      legacyRevenue += lRev;
      orderCount += Number(row.orderCount || 0);
      lunasMaterialPurchases += lunasMat;
      creditSupplierInvoices += creditSup;
      otherOperationalExpenses += otherOp;
      capexAssetPurchases += capex;
      recognizedOwnerSalary += recSal;
      bankInterest += bInt;
      privateStoreExpenses += privStore;
      refundExpenses += refExp;
      legacyExpense += lExp;
      cashInflow += cashPay + suntik;
      cashOutflow +=
        lunasMat +
        otherOp +
        capex +
        paidSalCash +
        refExp +
        supPaid +
        bCashOut +
        privStore +
        tarik +
        setorPriv +
        trfAdmin +
        gwFee +
        cashRef;
      receivablesCollected += cashPay;
      debtPaidOut += supPaid + bPrin;
    });

    if (!matchedAny) return null;

    const totalRevenue = systemRevenue + legacyRevenue;
    const materialSpendTotal = lunasMaterialPurchases + creditSupplierInvoices;
    const totalSystemCosts =
      materialSpendTotal +
      otherOperationalExpenses +
      recognizedOwnerSalary +
      bankInterest +
      refundExpenses;
    const totalCosts = totalSystemCosts + legacyExpense;
    const systemEstimatedProfit = systemRevenue - totalSystemCosts;
    const legacyNetProfit = legacyRevenue - legacyExpense;
    const estimatedNetProfit = totalRevenue - totalCosts;

    return {
      systemRevenue,
      legacyRevenue,
      totalRevenue,
      orderCount,
      itemCount: 0,
      systemHpp: 0,
      lunasMaterialPurchases,
      creditSupplierInvoices,
      materialSpendTotal,
      materialSpendVsHppDiff: materialSpendTotal,
      otherOperationalExpenses,
      capexAssetPurchases,
      ownerSalaryCost: recognizedOwnerSalary,
      bankInterestCost: bankInterest,
      privateStoreExpenses,
      refundExpenses,
      legacyExpense,
      totalSystemCosts,
      totalCosts,
      systemEstimatedProfit,
      legacyNetProfit,
      estimatedNetProfit,
      hppNormalizedSystemProfit: systemEstimatedProfit,
      hppNormalizedNetProfit: estimatedNetProfit,
      cashInflow,
      cashOutflow,
      netCashMutation: cashInflow - cashOutflow,
      receivablesIssued: systemRevenue,
      receivablesCollected,
      debtPaidOut,
      hasAnyActivity: totalRevenue > 0 || totalCosts > 0 || cashInflow > 0 || cashOutflow > 0,
      snapshotHppRevenue: 0,
      masterFallbackHppRevenue: 0,
      missingHppProducts: new Set<string>(),
    };
  };

  // Metrik utama periode dipilih
  const clientPrimary = computeMetricsForDateRange(
    input,
    period.startYmd,
    period.endYmd,
    period.fullCoveredMonths,
    maps
  );
  const canUseServerForRange = (scope: SummaryPeriodScope, startYmd: string, endYmd: string) => {
    if (serverMonthMap.size === 0) return false;
    if (scope === 'selected_month' || scope === 'selected_year' || scope === 'all_time') {
      return startYmd.endsWith('-01') && (endYmd === todayYmd || endYmd === getMonthLastYmd(endYmd.slice(0, 7)));
    }
    return false;
  };
  const serverPrimary = canUseServerForRange(period.scope, period.startYmd, period.endYmd)
    ? buildRangeFromServerMonths(
        listMonthsInclusive(period.startYmd.slice(0, 7), period.endYmd.slice(0, 7)),
        true
      )
    : null;
  const primary: RangePerfMetrics = serverPrimary
    ? (() => {
        const mergedHpp = clientPrimary.systemHpp;
        const hppSysProfit =
          serverPrimary.systemRevenue -
          (mergedHpp +
            serverPrimary.otherOperationalExpenses +
            serverPrimary.ownerSalaryCost +
            serverPrimary.bankInterestCost +
            serverPrimary.refundExpenses);
        return {
          ...serverPrimary,
          systemHpp: mergedHpp,
          materialSpendVsHppDiff: serverPrimary.materialSpendTotal - mergedHpp,
          hppNormalizedSystemProfit: hppSysProfit,
          hppNormalizedNetProfit: hppSysProfit + serverPrimary.legacyNetProfit,
          itemCount: clientPrimary.itemCount,
          snapshotHppRevenue: clientPrimary.snapshotHppRevenue,
          masterFallbackHppRevenue: clientPrimary.masterFallbackHppRevenue,
          missingHppProducts: clientPrimary.missingHppProducts,
        };
      })()
    : clientPrimary;

  // Metrik pembanding dengan durasi yang sama
  let compMetrics: RangePerfMetrics | null = null;
  let comparablePrimary: RangePerfMetrics = primary;

  if (period.comparisonRange.available) {
    if (
      period.comparableStartYmd !== period.startYmd ||
      period.comparableEndYmd !== period.endYmd
    ) {
      comparablePrimary = computeMetricsForDateRange(
        input,
        period.comparableStartYmd,
        period.comparableEndYmd,
        period.fullCoveredMonths,
        maps
      );
    }
    const compLegacyMonths = getFullCoveredMonths(
      period.comparisonRange.startYmd,
      period.comparisonRange.endYmd
    );
    if (period.scope === 'selected_month') {
      compLegacyMonths.add(period.comparisonRange.startYmd.slice(0, 7));
    } else if (period.scope === 'selected_year') {
      listMonthsInclusive(
        period.comparisonRange.startYmd.slice(0, 7),
        period.comparisonRange.endYmd.slice(0, 7)
      ).forEach(m => compLegacyMonths.add(m));
    }
    const compMonthsList = listMonthsInclusive(
      period.comparisonRange.startYmd.slice(0, 7),
      period.comparisonRange.endYmd.slice(0, 7)
    );
    const compIsFullMonth =
      period.comparisonRange.startYmd.endsWith('-01') &&
      period.comparisonRange.endYmd === getMonthLastYmd(period.comparisonRange.endYmd.slice(0, 7));
    const serverComp =
      serverMonthMap.size > 0 && compIsFullMonth
        ? buildRangeFromServerMonths(compMonthsList, true)
        : null;
    compMetrics =
      serverComp ||
      computeMetricsForDateRange(
        input,
        period.comparisonRange.startYmd,
        period.comparisonRange.endYmd,
        compLegacyMonths,
        maps
      );
  }

  const hasValidComp = Boolean(
    period.comparisonRange.available && compMetrics && compMetrics.hasAnyActivity
  );
  const compUnavailableReason = !period.comparisonRange.available
    ? period.comparisonRange.unavailableReason
    : !hasValidComp
    ? 'Data pembanding belum tersedia'
    : undefined;

  const revenueDelta = buildDeltaMetric(
    comparablePrimary.totalRevenue,
    hasValidComp && compMetrics ? compMetrics.totalRevenue : null,
    hasValidComp,
    compUnavailableReason
  );
  const profitDelta = buildDeltaMetric(
    comparablePrimary.estimatedNetProfit,
    hasValidComp && compMetrics ? compMetrics.estimatedNetProfit : null,
    hasValidComp,
    compUnavailableReason
  );

  // Saldo aktif saat ini (bukan saldo historis)
  const balances = computeCurrentBalancesSummary(input, todayYmd);

  // Grafik mini omzet
  const daysSpan = diffDaysInclusive(period.startYmd, period.endYmd);
  const miniGranularity: 'daily' | 'monthly' = daysSpan <= 45 ? 'daily' : 'monthly';
  const miniPointsMap = new Map<string, MiniChartPoint>();

  if (miniGranularity === 'daily') {
    for (let i = 0; i < daysSpan; i++) {
      const d = addDaysToYmd(period.startYmd, i);
      miniPointsMap.set(d, {
        key: d,
        label: d.slice(8, 10) + '/' + d.slice(5, 7),
        systemRevenue: 0,
        legacyRevenue: 0,
        totalRevenue: 0,
        estimatedProfit: 0,
        orderCount: 0,
      });
    }
  } else {
    const months = listMonthsInclusive(period.startYmd.slice(0, 7), period.endYmd.slice(0, 7));
    months.forEach(ym => {
      miniPointsMap.set(ym, {
        key: ym,
        label: formatMonthShortId(ym),
        systemRevenue: 0,
        legacyRevenue: 0,
        totalRevenue: 0,
        estimatedProfit: 0,
        orderCount: 0,
      });
    });
  }

  if (miniGranularity === 'monthly' && serverMonthMap.size > 0) {
    miniPointsMap.forEach((pt, ym) => {
      const row = serverMonthMap.get(ym);
      if (!row) return;
      const mPerf = buildRangeFromServerMonths([ym], period.fullCoveredMonths.has(ym));
      if (!mPerf) return;
      pt.systemRevenue = mPerf.systemRevenue;
      pt.legacyRevenue = mPerf.legacyRevenue;
      pt.totalRevenue = mPerf.totalRevenue;
      pt.estimatedProfit = mPerf.estimatedNetProfit;
      pt.orderCount = mPerf.orderCount;
    });
  } else {
    input.allOrders.forEach(order => {
      const oYmd = extractBusinessYmd(order.orderDate);
      if (!oYmd || oYmd < period.startYmd || oYmd > period.endYmd) return;
      const rec = maps.receivablesMap.get(order.id);
      const fin = computeOrderFinancials(order as DefensiveOrder, rec as DefensiveReceivable | undefined);
      if (fin.cancelled) return;
      const ym = oYmd.slice(0, 7);
      if (isLegacyConvertedOrderId(order.id) && maps.legacyIncomeMonths.has(ym)) return;

      const bucketKey = miniGranularity === 'daily' ? oYmd : ym;
      const pt = miniPointsMap.get(bucketKey);
      if (pt) {
        pt.systemRevenue += fin.netSales;
        pt.totalRevenue += fin.netSales;
        pt.estimatedProfit += fin.netSales;
        pt.orderCount += 1;
      }
    });

    if (miniGranularity === 'monthly') {
      input.legacyMonthlyIncomes.forEach(inc => {
        const ym = extractBusinessYmd(inc.month_date).slice(0, 7);
        if (!ym || !period.fullCoveredMonths.has(ym)) return;
        const pt = miniPointsMap.get(ym);
        if (pt) {
          const amt = Number(inc.amount || 0);
          pt.legacyRevenue += amt;
          pt.totalRevenue += amt;
          pt.estimatedProfit += amt;
        }
      });
      input.expenses.forEach(e => {
        if (isCapexExpense(e)) return;
        const ymd = extractBusinessYmd(e.date);
        if (!ymd || ymd < period.startYmd || ymd > period.endYmd) return;
        const pt = miniPointsMap.get(ymd.slice(0, 7));
        if (pt) pt.estimatedProfit -= Number(e.amount || 0);
      });
      input.supplierBills.forEach(b => {
        const ymd = extractBusinessYmd(b.date);
        if (!ymd || ymd < period.startYmd || ymd > period.endYmd) return;
        const pt = miniPointsMap.get(ymd.slice(0, 7));
        if (pt) pt.estimatedProfit -= Number(b.totalAmount || 0);
      });
      input.legacyMonthlyExpenses.forEach(e => {
        const ym = extractBusinessYmd(e.month_date).slice(0, 7);
        if (!ym || !period.fullCoveredMonths.has(ym)) return;
        const pt = miniPointsMap.get(ym);
        if (pt) pt.estimatedProfit -= Number(e.amount || 0);
      });
    } else {
      input.expenses.forEach(e => {
        if (isCapexExpense(e)) return;
        const ymd = extractBusinessYmd(e.date);
        if (!ymd || ymd < period.startYmd || ymd > period.endYmd) return;
        const pt = miniPointsMap.get(ymd);
        if (pt) pt.estimatedProfit -= Number(e.amount || 0);
      });
      input.supplierBills.forEach(b => {
        const ymd = extractBusinessYmd(b.date);
        if (!ymd || ymd < period.startYmd || ymd > period.endYmd) return;
        const pt = miniPointsMap.get(ymd);
        if (pt) pt.estimatedProfit -= Number(b.totalAmount || 0);
      });
    }
  }

  // Status Closing Terakhir
  const sortedClosings = [...input.ownerMonthlyClosings].sort((a, b) =>
    b.month.localeCompare(a.month)
  );
  const latestClosing = sortedClosings[0] || null;
  const closedMonthSet = new Set(input.ownerMonthlyClosings.map(c => c.month));
  const currentBusinessMonth = todayYmd.slice(0, 7);
  const activeMonthsSet = new Set<string>();
  input.allOrders.forEach(o => {
    const ym = extractBusinessYmd(o.orderDate).slice(0, 7);
    if (ym && ym < currentBusinessMonth) activeMonthsSet.add(ym);
  });
  serverMonthMap.forEach((row, ym) => {
    if (ym < currentBusinessMonth && (Number(row.systemRevenue || 0) > 0 || Number(row.orderCount || 0) > 0)) {
      activeMonthsSet.add(ym);
    }
  });
  const unclosedCompletedMonths = Array.from(activeMonthsSet)
    .filter(ym => !closedMonthSet.has(ym))
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 6);

  // Peringatan Penting
  const warnings: ImportantWarningItem[] = [];
  const bankCommitment = computeBankMonthlyCommitmentSummary(input.bankInstallments, todayYmd);

  if (bankCommitment.overdueInstallments.length > 0) {
    const firstOverdue = bankCommitment.overdueInstallments[0];
    const extraCount = bankCommitment.overdueInstallments.length - 1;
    const summaryLabel =
      extraCount > 0
        ? `${firstOverdue.installment.name} (+${extraCount} lainnya)`
        : firstOverdue.installment.name;
    const missedMonthsSample = firstOverdue.missedMonthLabels.slice(0, 3).join(', ');
    warnings.push({
      id: 'overdue-bank-installments',
      severity: 'critical',
      title: `${bankCommitment.overdueInstallments.length} Cicilan Bank Belum Tercatat / Lewat Jatuh Tempo`,
      detail: `${summaryLabel} (${missedMonthsSample})${
        bankCommitment.totalOverdueEstimatedAmount > 0
          ? ` dengan estimasi kewajiban Rp ${Math.round(bankCommitment.totalOverdueEstimatedAmount).toLocaleString('id-ID')}`
          : ''
      }. Catat di Pengeluaran → Cicilan Bank jika sudah terbayar.`,
      targetTab: 'assetsDebts',
      ctaLabel: 'Cek Hutang & Cicilan',
    });
  } else if (bankCommitment.dueSoonInstallments.length > 0) {
    const firstSoon = bankCommitment.dueSoonInstallments[0];
    warnings.push({
      id: 'due-soon-bank-installments',
      severity: 'warning',
      title: `${bankCommitment.dueSoonInstallments.length} Cicilan Bank Jatuh Tempo Dalam 14 Hari`,
      detail: `Terdekat: ${firstSoon.installment.name} (${firstSoon.dueDate})${
        firstSoon.estimatedAmount > 0
          ? ` — estimasi Rp ${Math.round(firstSoon.estimatedAmount).toLocaleString('id-ID')}`
          : ''
      }.`,
      targetTab: 'assetsDebts',
      ctaLabel: 'Lihat Daftar Hutang',
    });
  }

  if (balances.overdueReceivablesCount > 0) {
    warnings.push({
      id: 'overdue-receivables',
      severity: 'critical',
      title: `${balances.overdueReceivablesCount} Nota Piutang Lewat Jatuh Tempo`,
      detail: `Total tagihan jatuh tempo sebesar Rp ${Math.round(balances.overdueReceivablesAmount).toLocaleString('id-ID')}. Segera lakukan penagihan agar arus kas tidak tersendat.`,
    });
  }
  if (balances.cashSnapshot.dueSoonSupplierBills > 0) {
    warnings.push({
      id: 'due-soon-supplier',
      severity: 'warning',
      title: 'Tagihan Pemasok Jatuh Tempo Dalam 14 Hari',
      detail: `Siapkan likuiditas sebesar Rp ${Math.round(balances.cashSnapshot.dueSoonSupplierBills).toLocaleString('id-ID')} untuk tagihan supplier terdekat.`,
    });
  }
  if (primary.netCashMutation < 0 && primary.hasAnyActivity) {
    warnings.push({
      id: 'negative-cash-period',
      severity: 'warning',
      title: 'Mutasi Kas Bersih Periode Ini Negatif',
      detail: `Kas keluar melebihi kas masuk sebesar Rp ${Math.round(Math.abs(primary.netCashMutation)).toLocaleString('id-ID')} pada periode ${period.label}.`,
      targetTab: 'analytics',
      ctaLabel: 'Lihat Tren Cash Flow',
    });
  }
  if (unclosedCompletedMonths.length > 0) {
    warnings.push({
      id: 'unclosed-months',
      severity: 'info',
      title: `${unclosedCompletedMonths.length} Bulan Selesai Belum Tutup Buku`,
      detail: `Bulan terbaru yang belum ditutup: ${formatMonthLongId(unclosedCompletedMonths[0])}. Tutup buku mengunci alokasi cadangan & bonus.`,
      targetTab: 'closing',
      ctaLabel: 'Buka Tutup Buku',
    });
  }
  if (primary.missingHppProducts.size > 0) {
    warnings.push({
      id: 'missing-hpp',
      severity: 'info',
      title: `${primary.missingHppProducts.size} Produk Terjual Belum Memiliki Modal/HPP`,
      detail: 'Isi HPP pada Data Master → Produk & Layanan agar analisis Gross Margin makin akurat.',
      targetTab: 'analytics',
      ctaLabel: 'Cek Analisis Produk',
    });
  }

  const totalRevEvaluated = primary.snapshotHppRevenue + primary.masterFallbackHppRevenue;
  const hppSnapshotCoveragePct =
    totalRevEvaluated > 0 ? (primary.snapshotHppRevenue / totalRevEvaluated) * 100 : 0;
  const netMarginPct =
    primary.totalRevenue > 0 ? (primary.estimatedNetProfit / primary.totalRevenue) * 100 : 0;

  return {
    period,
    todayYmd,
    revenue: {
      total: primary.totalRevenue,
      system: primary.systemRevenue,
      legacy: primary.legacyRevenue,
      orderCount: primary.orderCount,
      delta: revenueDelta,
    },
    profit: {
      estimatedNetProfit: primary.estimatedNetProfit,
      systemEstimatedProfit: primary.systemEstimatedProfit,
      legacyNetProfit: primary.legacyNetProfit,
      netMarginPct,
      totalCosts: primary.totalCosts,
      delta: profitDelta,
      costBreakdownNote:
        primary.legacyExpense > 0
          ? 'Omzet gabungan dikurangi beban pembelian bahan (lunas & faktur tempo), operasional, gaji owner, bunga bank, & beban legacy (di luar pembelian aset CapEx).'
          : 'Omzet dikurangi beban pembelian bahan (lunas & faktur tempo), operasional, gaji owner, & bunga bank (di luar pembelian aset CapEx).',
      materialSpendTotal: primary.materialSpendTotal,
      systemHpp: primary.systemHpp,
      materialSpendVsHppDiff: primary.materialSpendVsHppDiff,
      hppNormalizedNetProfit: primary.hppNormalizedNetProfit,
      hppNormalizedSystemProfit: primary.hppNormalizedSystemProfit,
      capexAssetPurchases: primary.capexAssetPurchases,
    },
    cash: {
      currentLiquidCash: balances.cashSnapshot.totalStoreLiquidCash,
      cashDrawerBalance: balances.cashSnapshot.cashDrawerBalance,
      totalBankBalance: balances.cashSnapshot.totalBankBalance,
      ownerHoldBalance: balances.cashSnapshot.ownerHoldBalance,
      periodInflow: primary.cashInflow,
      periodOutflow: primary.cashOutflow,
      periodNetMutation: primary.netCashMutation,
    },
    receivables: {
      currentActiveReceivables: balances.totalActiveReceivables,
      processedUnpaid: balances.processedUnpaidReceivables,
      legacyUnpaid: balances.legacyUnpaidReceivables,
      unprocessedOrdersAmount: balances.unprocessedOrdersAmount,
      unprocessedOrdersCount: balances.unprocessedOrdersCount,
      overdueCount: balances.overdueReceivablesCount,
      overdueAmount: balances.overdueReceivablesAmount,
      periodIssued: primary.receivablesIssued,
      periodCollected: primary.receivablesCollected,
      periodNetMutation: primary.receivablesIssued - primary.receivablesCollected,
    },
    debts: {
      currentTotalDebts: balances.totalAllDebts,
      supplierDebt: balances.supplierDebt,
      bankAndManualDebt: balances.bankAndManualDebt,
      ownerObligations: balances.ownerObligations,
      dueSoonSupplierBills: balances.cashSnapshot.dueSoonSupplierBills,
      monthlyBankCommitment: bankCommitment.totalMonthlyCommitment,
      periodNewSupplierBills: primary.creditSupplierInvoices,
      periodDebtPaid: primary.debtPaidOut,
      periodNetMutation: primary.creditSupplierInvoices - primary.debtPaidOut,
    },
    miniChart: {
      granularity: miniGranularity,
      points: Array.from(miniPointsMap.values()),
    },
    warnings,
    closingStatus: {
      latestClosing,
      latestClosingTimeWib: latestClosing ? formatWibTimestamp(latestClosing.closedAt) : '-',
      unclosedCompletedMonths,
      isCurrentMonthClosed: closedMonthSet.has(currentBusinessMonth),
    },
    dataSources: {
      hasSystemData: primary.systemRevenue > 0 || primary.totalSystemCosts > 0,
      hasLegacyData: primary.legacyRevenue > 0 || primary.legacyExpense > 0,
      hasPartialRangeSkippedLegacy: period.hasSkippedPartialLegacy,
      hppSnapshotCoveragePct,
      missingHppProductCount: primary.missingHppProducts.size,
    },
  };
};

// ============================================================================
// 7. TAB 2: ANALISIS BISNIS (DEEP ANALYTICS 6–12 BULAN & INSIGHTS)
// ============================================================================

export const computeOwnerBusinessAnalysis = (
  input: OwnerAnalyticsInput,
  options: {
    windowMonths: 6 | 12 | 24;
    anchorMonth?: string;
    includeLegacy: boolean;
  }
): OwnerBusinessAnalysisResult => {
  const now = input.now || new Date();
  const todayYmd = getBusinessTodayYmd(now);
  const currentYm = todayYmd.slice(0, 7);
  const anchorMonth =
    options.anchorMonth && /^\d{4}-\d{2}$/.test(options.anchorMonth)
      ? options.anchorMonth
      : currentYm;
  const startMonth = shiftYm(anchorMonth, -(options.windowMonths - 1));
  const windowMonthList = listMonthsInclusive(startMonth, anchorMonth);

  const serverMonthMap = new Map<string, OwnerServerMonthlySummaryRow>();
  if (input.serverMonthlySummary?.ok && Array.isArray(input.serverMonthlySummary.months)) {
    input.serverMonthlySummary.months.forEach(row => {
      if (row && typeof row.month === 'string' && /^\d{4}-\d{2}$/.test(row.month)) {
        serverMonthMap.set(row.month, row);
      }
    });
  }

  let earliestActivityYmd = findEarliestActivityYmd({
    allOrders: input.allOrders,
    expenses: input.expenses,
    legacyMonthlyIncomes: input.legacyMonthlyIncomes,
    legacyMonthlyExpenses: input.legacyMonthlyExpenses,
    receivables: input.receivables,
  });
  if (serverMonthMap.size > 0) {
    serverMonthMap.forEach((row, ym) => {
      const hasRowAct =
        Number(row.systemRevenue || 0) > 0 ||
        Number(row.legacyRevenue || 0) > 0 ||
        Number(row.otherOperationalExpenses || 0) > 0 ||
        Number(row.lunasMaterialPurchases || 0) > 0 ||
        Number(row.legacyExpense || 0) > 0;
      if (!hasRowAct) return;
      const cand = `${ym}-01`;
      if (!earliestActivityYmd || cand < earliestActivityYmd) {
        earliestActivityYmd = cand;
      }
    });
  }

  const maps = buildAnalyticsMaps(input);
  const balances = computeCurrentBalancesSummary(input, todayYmd);

  const computeMonthPerfHydrated = (ym: string, mStart: string, mEnd: string): RangePerfMetrics => {
    const legacySet = options.includeLegacy ? new Set([ym]) : new Set<string>();
    const clientPerf = computeMetricsForDateRange(input, mStart, mEnd, legacySet, maps);
    const row = serverMonthMap.get(ym);
    const isFullMonthCoverage = mStart.endsWith('-01') && (mEnd === todayYmd || mEnd === getMonthLastYmd(ym));
    if (!row || !isFullMonthCoverage) {
      return clientPerf;
    }

    const sRev = Number(row.systemRevenue || 0);
    const lRev = options.includeLegacy ? Number(row.legacyRevenue || 0) : 0;
    const lunasMat = Number(row.lunasMaterialPurchases || 0);
    const creditSup = Number(row.creditSupplierInvoices || 0);
    const otherOp = Number(row.otherOperationalExpenses || 0);
    const capex = Number(row.capexAssetPurchases || 0);
    const paidSalCash = Number(row.ownerSalaryExpenses || 0);
    const salMeta = maps.salaryMonthsByMonth.get(ym) || { paid: 0, accrued: 0 };
    const salPaidForMonth = Math.max(salMeta.paid, Number(row.ownerSalaryPaidForMonth || 0));
    const salAccruedForMonth = Math.max(salMeta.accrued, Number(row.ownerSalaryAccruedForMonth || 0));
    const unlinkedSal =
      row.ownerSalaryUnlinkedExpenses !== undefined
        ? Number(row.ownerSalaryUnlinkedExpenses || 0)
        : salPaidForMonth === 0 && salAccruedForMonth === 0
        ? paidSalCash
        : 0;
    const recSal = Math.max(salPaidForMonth, salAccruedForMonth) + unlinkedSal;
    const bInt = Number(row.bankInterest || 0);
    const bPrin = Number(row.bankPrincipal || 0);
    const bCashOut = row.bankCashOut !== undefined ? Number(row.bankCashOut || 0) : bInt + bPrin;
    const supPaid = Number(row.supplierPayments || 0);
    const privStore = Number(row.privateStoreExpenses || 0);
    const refExp = Number(row.refundExpense || 0);
    const lExp = options.includeLegacy ? Number(row.legacyExpense || 0) : 0;
    const cashPay = Number(row.cashOrderPayments || 0);
    const cashRef = Number(row.cashOrderRefunds || 0);
    const suntik = Number(row.suntikModal || 0);
    const tarik = Number(row.ownerTarik || 0);
    const setorPriv = Number(row.setorPrive || 0);
    const trfAdmin = Number(row.transferAdminFee || 0);
    const gwFee = Number(row.gatewayFee || 0);

    const totalRevenue = sRev + lRev;
    const materialSpendTotal = lunasMat + creditSup;
    const totalSystemCosts = materialSpendTotal + otherOp + recSal + bInt + refExp;
    const totalCosts = totalSystemCosts + lExp;
    const legacyNetProfit = lRev - lExp;
    const hppNormalizedSystemProfit =
      sRev - (clientPerf.systemHpp + otherOp + recSal + bInt + refExp);
    const cashInflow = cashPay + suntik;
    const cashOutflow =
      lunasMat +
      otherOp +
      capex +
      paidSalCash +
      refExp +
      supPaid +
      bCashOut +
      privStore +
      tarik +
      setorPriv +
      trfAdmin +
      gwFee +
      cashRef;

    return {
      ...clientPerf,
      systemRevenue: sRev,
      legacyRevenue: lRev,
      totalRevenue,
      orderCount: Number(row.orderCount || 0),
      lunasMaterialPurchases: lunasMat,
      creditSupplierInvoices: creditSup,
      materialSpendTotal,
      materialSpendVsHppDiff: materialSpendTotal - clientPerf.systemHpp,
      otherOperationalExpenses: otherOp,
      capexAssetPurchases: capex,
      ownerSalaryCost: recSal,
      bankInterestCost: bInt,
      privateStoreExpenses: privStore,
      refundExpenses: refExp,
      legacyExpense: lExp,
      totalSystemCosts,
      totalCosts,
      systemEstimatedProfit: sRev - totalSystemCosts,
      legacyNetProfit,
      estimatedNetProfit: totalRevenue - totalCosts,
      hppNormalizedSystemProfit,
      hppNormalizedNetProfit: hppNormalizedSystemProfit + legacyNetProfit,
      cashInflow,
      cashOutflow,
      netCashMutation: cashInflow - cashOutflow,
      receivablesIssued: sRev,
      receivablesCollected: cashPay,
      debtPaidOut: supPaid + bPrin,
      hasAnyActivity: totalRevenue > 0 || totalCosts > 0 || cashInflow > 0 || cashOutflow > 0,
    };
  };

  // Bangun seri bulanan dalam window
  const monthlySeries: MonthlyBusinessSeriesPoint[] = windowMonthList.map(ym => {
    const mStart = `${ym}-01`;
    const mEnd = ym === currentYm ? todayYmd : getMonthLastYmd(ym);
    const perf = computeMonthPerfHydrated(ym, mStart, mEnd);
    const grossProfit = perf.systemRevenue - perf.systemHpp;
    const grossMarginPct = perf.systemRevenue > 0 ? (grossProfit / perf.systemRevenue) * 100 : 0;
    const netMarginPct = perf.totalRevenue > 0 ? (perf.estimatedNetProfit / perf.totalRevenue) * 100 : 0;
    const aov = perf.orderCount > 0 ? perf.systemRevenue / perf.orderCount : 0;
    const totalEval = perf.snapshotHppRevenue + perf.masterFallbackHppRevenue;
    const snapshotHppRevenueSharePct = totalEval > 0 ? (perf.snapshotHppRevenue / totalEval) * 100 : 0;

    return {
      month: ym,
      label: formatMonthShortId(ym),
      systemRevenue: perf.systemRevenue,
      legacyRevenue: perf.legacyRevenue,
      totalRevenue: perf.totalRevenue,
      systemHpp: perf.systemHpp,
      materialSpendTotal: perf.materialSpendTotal,
      materialSpendVsHppDiff: perf.materialSpendVsHppDiff,
      hppNormalizedNetProfit: perf.hppNormalizedNetProfit,
      capexAssetPurchases: perf.capexAssetPurchases,
      systemOpCost: perf.totalSystemCosts,
      legacyExpense: perf.legacyExpense,
      totalCosts: perf.totalCosts,
      grossProfit,
      grossMarginPct,
      netProfit: perf.estimatedNetProfit,
      netMarginPct,
      cashInflow: perf.cashInflow,
      cashOutflow: perf.cashOutflow,
      netCashFlow: perf.netCashMutation,
      orderCount: perf.orderCount,
      itemCount: perf.itemCount,
      aov,
      receivablesIssued: perf.receivablesIssued,
      receivablesCollected: perf.receivablesCollected,
      supplierBillsIssued: perf.creditSupplierInvoices,
      debtPaymentsOut: perf.debtPaidOut,
      snapshotHppRevenueSharePct,
    };
  });

  // Bandingkan Anchor Month (gunakan server summary penuh saat bulan lengkap; MTD saat bulan berjalan)
  const latestIsOngoing = anchorMonth === currentYm;
  const anchorDayCap = latestIsOngoing ? Number(todayYmd.slice(8, 10)) : getMonthLastDayNum(anchorMonth);
  const anchorStart = `${anchorMonth}-01`;
  const anchorEnd = `${anchorMonth}-${String(anchorDayCap).padStart(2, '0')}`;

  const momMonth = shiftYm(anchorMonth, -1);
  const momCap = Math.min(anchorDayCap, getMonthLastDayNum(momMonth));
  const momStart = `${momMonth}-01`;
  const momEnd = `${momMonth}-${String(momCap).padStart(2, '0')}`;

  const yoyMonth = shiftYm(anchorMonth, -12);
  const yoyCap = Math.min(anchorDayCap, getMonthLastDayNum(yoyMonth));
  const yoyStart = `${yoyMonth}-01`;
  const yoyEnd = `${yoyMonth}-${String(yoyCap).padStart(2, '0')}`;

  const anchorPerf = computeMonthPerfHydrated(anchorMonth, anchorStart, anchorEnd);
  const momPerf =
    serverMonthMap.has(momMonth) && (!latestIsOngoing || computeMetricsForDateRange(input, momStart, momEnd, options.includeLegacy ? new Set([momMonth]) : new Set<string>(), maps).hasAnyActivity === false)
      ? computeMonthPerfHydrated(momMonth, `${momMonth}-01`, getMonthLastYmd(momMonth))
      : computeMetricsForDateRange(
          input,
          momStart,
          momEnd,
          options.includeLegacy ? new Set([momMonth]) : new Set<string>(),
          maps
        );
  const yoyPerf =
    serverMonthMap.has(yoyMonth) && (!latestIsOngoing || computeMetricsForDateRange(input, yoyStart, yoyEnd, options.includeLegacy ? new Set([yoyMonth]) : new Set<string>(), maps).hasAnyActivity === false)
      ? computeMonthPerfHydrated(yoyMonth, `${yoyMonth}-01`, getMonthLastYmd(yoyMonth))
      : computeMetricsForDateRange(
          input,
          yoyStart,
          yoyEnd,
          options.includeLegacy ? new Set([yoyMonth]) : new Set<string>(),
          maps
        );

  const momAvail = Boolean(earliestActivityYmd && momEnd >= earliestActivityYmd && momPerf.hasAnyActivity);
  const yoyAvail = Boolean(earliestActivityYmd && yoyEnd >= earliestActivityYmd && yoyPerf.hasAnyActivity);

  const anchorAov = anchorPerf.orderCount > 0 ? anchorPerf.systemRevenue / anchorPerf.orderCount : 0;
  const momAovVal = momPerf.orderCount > 0 ? momPerf.systemRevenue / momPerf.orderCount : 0;

  // Agregasi Window penuh (untuk Gross/Net Margin, Produk, Analisis Biaya)
  const windowStartYmd = `${startMonth}-01`;
  const windowEndYmd = latestIsOngoing ? todayYmd : getMonthLastYmd(anchorMonth);
  const windowLegacyMonths = options.includeLegacy ? new Set(windowMonthList) : new Set<string>();
  const windowPerf = computeMetricsForDateRange(
    input,
    windowStartYmd,
    windowEndYmd,
    windowLegacyMonths,
    maps
  );

  const windowGrossProfit = windowPerf.systemRevenue - windowPerf.systemHpp;
  const windowGrossMarginPct =
    windowPerf.systemRevenue > 0 ? (windowGrossProfit / windowPerf.systemRevenue) * 100 : 0;
  const windowNetMarginSystemPct =
    windowPerf.systemRevenue > 0 ? (windowPerf.systemEstimatedProfit / windowPerf.systemRevenue) * 100 : 0;
  const windowNetMarginCombinedPct =
    windowPerf.totalRevenue > 0 ? (windowPerf.estimatedNetProfit / windowPerf.totalRevenue) * 100 : 0;

  const totalHppRevEval = windowPerf.snapshotHppRevenue + windowPerf.masterFallbackHppRevenue;
  const hppSnapshotCoveragePct =
    totalHppRevEval > 0 ? (windowPerf.snapshotHppRevenue / totalHppRevEval) * 100 : 0;
  const hppMasterFallbackCoveragePct =
    totalHppRevEval > 0 ? (windowPerf.masterFallbackHppRevenue / totalHppRevEval) * 100 : 0;

  // Analisis Produk dalam window (strictly Transaksi Sistem, tidak pernah dari Legacy)
  const productAggMap = new Map<
    string,
    {
      productId: number | null;
      productName: string;
      categoryName: string;
      orderIds: Set<string>;
      totalQty: number;
      totalAreaM2: number;
      netRevenue: number;
      estimatedCost: number;
      snapshotItemCount: number;
      masterFallbackItemCount: number;
      hasMissingHpp: boolean;
    }
  >();

  input.allOrders.forEach(order => {
    const oYmd = extractBusinessYmd(order.orderDate);
    if (!oYmd || oYmd < windowStartYmd || oYmd > windowEndYmd) return;
    const rec = maps.receivablesMap.get(order.id);
    const fin = computeOrderFinancials(order as DefensiveOrder, rec as DefensiveReceivable | undefined);
    if (fin.cancelled) return;
    const ym = oYmd.slice(0, 7);
    if (isLegacyConvertedOrderId(order.id) && maps.legacyIncomeMonths.has(ym)) return;

    const { itemTotals } = resolveLockedOrderItemTotals(
      order.orderItems,
      order.totalPrice,
      order.customer,
      maps.productsMap,
      maps.categoriesMap,
      maps.customersMap,
      maps.finishingsMap
    );
    const netFactor = fin.grossTotal > 0 ? Math.max(0, fin.netSales / fin.grossTotal) : 1;

    order.orderItems.forEach((item, idx) => {
      const product = item.productId ? maps.productsMap.get(item.productId) : undefined;
      const categoryName = product?.category || 'Lainnya';
      const isAreaBased = maps.categoriesMap.get(categoryName)?.unitType === 'Per Luas';
      const qty = Number(item.qty || 0);
      const area = isAreaBased ? (parseFloat(item.length) || 0) * (parseFloat(item.width) || 0) : 1;
      const itemNet = (itemTotals[idx] ?? 0) * netFactor;

      const resolvedCost = resolveOrderItemUnitCost(item, input.productCostMetadata, maps.costGroupsMap);
      const additionalCosts = resolveOrderItemAdditionalCosts(item, maps.finishingsMap, input.finishingCostMetadata);
      const itemCost = resolvedCost.unitCost * area * qty + additionalCosts.totalAdditionalCost;

      const key = product ? `p-${product.id}` : `d-${(item.description || 'Item').slice(0, 30)}`;
      const entry = productAggMap.get(key) || {
        productId: product?.id ?? null,
        productName: product?.name || item.description || 'Produk Tidak Dikenal',
        categoryName,
        orderIds: new Set<string>(),
        totalQty: 0,
        totalAreaM2: 0,
        netRevenue: 0,
        estimatedCost: 0,
        snapshotItemCount: 0,
        masterFallbackItemCount: 0,
        hasMissingHpp: false,
      };
      entry.orderIds.add(order.id);
      entry.totalQty += qty;
      entry.totalAreaM2 += isAreaBased ? area * qty : 0;
      entry.netRevenue += itemNet;
      entry.estimatedCost += itemCost;
      if (resolvedCost.isSnapshot) entry.snapshotItemCount += 1;
      else entry.masterFallbackItemCount += 1;
      if (resolvedCost.unitCost <= 0 && product) entry.hasMissingHpp = true;
      productAggMap.set(key, entry);
    });
  });

  const allProductRows: ProductAnalyticsRow[] = Array.from(productAggMap.values())
    .map(p => {
      const grossProfit = p.netRevenue - p.estimatedCost;
      const marginPct = p.netRevenue > 0 ? (grossProfit / p.netRevenue) * 100 : 0;
      const revenueSharePct =
        windowPerf.systemRevenue > 0 ? (p.netRevenue / windowPerf.systemRevenue) * 100 : 0;
      return {
        productId: p.productId,
        productName: p.productName,
        categoryName: p.categoryName,
        orderCount: p.orderIds.size,
        totalQty: p.totalQty,
        totalAreaM2: p.totalAreaM2,
        netRevenue: p.netRevenue,
        estimatedCost: p.estimatedCost,
        grossProfit,
        marginPct,
        revenueSharePct,
        snapshotItemCount: p.snapshotItemCount,
        masterFallbackItemCount: p.masterFallbackItemCount,
        hasMissingHpp: p.hasMissingHpp,
      };
    })
    .sort((a, b) => b.netRevenue - a.netRevenue);

  const topProducts = allProductRows.slice(0, 10);
  const lowMarginOrMissingHppProducts = allProductRows
    .filter(p => p.netRevenue > 0 && (p.hasMissingHpp || p.marginPct < 25))
    .slice(0, 8);

  // Analisis Biaya per Kategori (dalam window + perbandingan MoM anchor vs bulan lalu)
  const expByCatWindow = new Map<string, { amount: number; sourceLabel: string }>();
  const expByCatAnchor = new Map<string, number>();
  const expByCatMom = new Map<string, number>();

  const addCatCost = (cat: string, sourceLabel: string, amt: number, ymd: string) => {
    if (amt <= 0) return;
    if (ymd >= windowStartYmd && ymd <= windowEndYmd) {
      const prev = expByCatWindow.get(cat) || { amount: 0, sourceLabel };
      prev.amount += amt;
      expByCatWindow.set(cat, prev);
    }
    if (ymd >= anchorStart && ymd <= anchorEnd) {
      expByCatAnchor.set(cat, (expByCatAnchor.get(cat) || 0) + amt);
    }
    if (ymd >= momStart && ymd <= momEnd) {
      expByCatMom.set(cat, (expByCatMom.get(cat) || 0) + amt);
    }
  };

  input.expenses.forEach(e => {
    if (isCapexExpense(e)) return;
    const eYmd = extractBusinessYmd(e.date);
    if (!eYmd) return;
    const meta = input.expenseMetadata[e.id];
    const isPurchase = Boolean(meta?.purchaseId || maps.purchaseExpenseIds.has(e.id));
    const cat = isPurchase
      ? 'Pembelian Bahan (Lunas)'
      : e.category || 'Lain-lain';
    const src = isPurchase ? 'Pembelian Lunas' : 'Pengeluaran Operasional';
    addCatCost(cat, src, Number(e.amount || 0), eYmd);
  });

  input.supplierBills.forEach(b => {
    const bYmd = extractBusinessYmd(b.date);
    if (!bYmd) return;
    addCatCost(
      'Pembelian Bahan Kredit (Faktur Tempo)',
      'Tagihan Pemasok',
      Number(b.totalAmount || 0),
      bYmd
    );
  });

  input.bankInstallments.forEach(inst => {
    inst.payments.forEach(p => {
      const pYmd = extractBusinessYmd(p.date);
      if (!pYmd) return;
      addCatCost('Bunga Pinjaman Bank', 'Cicilan Bank', Number(p.interestPaid || 0), pYmd);
    });
  });

  if (options.includeLegacy) {
    input.legacyMonthlyExpenses.forEach(le => {
      const ym = extractBusinessYmd(le.month_date).slice(0, 7);
      if (!ym) return;
      const amt = Number(le.amount || 0);
      if (windowLegacyMonths.has(ym)) {
        const prev = expByCatWindow.get('Pengeluaran Legacy (Historis)') || {
          amount: 0,
          sourceLabel: 'Data Legacy',
        };
        prev.amount += amt;
        expByCatWindow.set('Pengeluaran Legacy (Historis)', prev);
      }
      if (ym === anchorMonth) {
        expByCatAnchor.set(
          'Pengeluaran Legacy (Historis)',
          (expByCatAnchor.get('Pengeluaran Legacy (Historis)') || 0) + amt
        );
      }
      if (ym === momMonth) {
        expByCatMom.set(
          'Pengeluaran Legacy (Historis)',
          (expByCatMom.get('Pengeluaran Legacy (Historis)') || 0) + amt
        );
      }
    });
  }

  const totalPeriodCosts = Array.from(expByCatWindow.values()).reduce((s, v) => s + v.amount, 0);
  const expenseBreakdown: ExpenseCategoryAnalysisRow[] = Array.from(expByCatWindow.entries())
    .map(([category, info]) => {
      const anchorAmt = expByCatAnchor.get(category) || 0;
      const prevAmt = expByCatMom.get(category) || 0;
      const momPct =
        momAvail && prevAmt > 0 ? ((anchorAmt - prevAmt) / prevAmt) * 100 : null;
      return {
        category,
        sourceLabel: info.sourceLabel,
        amount: info.amount,
        prevMonthAmount: prevAmt,
        momPct,
        shareOfRevenuePct:
          windowPerf.totalRevenue > 0 ? (info.amount / windowPerf.totalRevenue) * 100 : 0,
        shareOfTotalCostPct: totalPeriodCosts > 0 ? (info.amount / totalPeriodCosts) * 100 : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  // Working Capital (Tanpa Nilai Persediaan)
  const liquidCash = balances.cashSnapshot.totalStoreLiquidCash;
  const activeReceivables = balances.totalActiveReceivables;
  const currentAssetsExclInventory = liquidCash + activeReceivables;
  const shortTermLiabilities = balances.supplierDebt + balances.ownerObligations;
  const workingCapitalExclInventory = currentAssetsExclInventory - shortTermLiabilities;

  const collectionRatePct =
    windowPerf.receivablesIssued > 0
      ? (windowPerf.receivablesCollected / windowPerf.receivablesIssued) * 100
      : 0;
  const cashToDebtRatio =
    balances.totalAllDebts > 0 ? liquidCash / balances.totalAllDebts : null;

  // Insights & Peringatan Bisnis Berbasis Data
  const insights: BusinessInsightItem[] = [];
  const momRevDelta = buildDeltaMetric(
    anchorPerf.totalRevenue,
    momAvail ? momPerf.totalRevenue : null,
    momAvail
  );
  const momProfDelta = buildDeltaMetric(
    anchorPerf.estimatedNetProfit,
    momAvail ? momPerf.estimatedNetProfit : null,
    momAvail
  );

  if (momRevDelta.available && momRevDelta.pct !== null) {
    if (momRevDelta.pct >= 10) {
      insights.push({
        id: 'rev-growth-up',
        severity: 'positive',
        title: `Omzet naik ${momRevDelta.pct.toFixed(1)}% vs bulan lalu`,
        observation: `Omzet periode ${formatMonthShortId(anchorMonth)} mencapai Rp ${Math.round(anchorPerf.totalRevenue).toLocaleString('id-ID')} dibanding Rp ${Math.round(momPerf.totalRevenue).toLocaleString('id-ID')} pada durasi sama bulan lalu.`,
        action: 'Pertahankan produk kontributor utama dan pastikan stok bahan baku cepat laku aman.',
      });
    } else if (momRevDelta.pct <= -10) {
      insights.push({
        id: 'rev-growth-down',
        severity: 'warning',
        title: `Omzet turun ${Math.abs(momRevDelta.pct).toFixed(1)}% vs bulan lalu`,
        observation: `Jumlah order sistem tercatat ${anchorPerf.orderCount} nota dengan AOV Rp ${Math.round(anchorAov).toLocaleString('id-ID')}.`,
        action: 'Evaluasi penurunan order pada pelanggan langganan atau dorong promo produk margin tinggi.',
      });
    }
  }

  if (anchorPerf.estimatedNetProfit > 0 && anchorPerf.netCashMutation < 0) {
    insights.push({
      id: 'profit-vs-cash-gap',
      severity: 'warning',
      title: 'Laba akrual positif, tetapi arus kas bersih bulan ini negatif',
      observation: `Penjualan masih banyak tertahan di piutang atau terserap pembayaran hutang pemasok/cicilan.`,
      action: `Prioritaskan penagihan piutang jatuh tempo (Rp ${Math.round(balances.overdueReceivablesAmount).toLocaleString('id-ID')}) dan kendalikan belanja non-mendesak.`,
    });
  }

  if (balances.overdueReceivablesAmount > 0) {
    insights.push({
      id: 'overdue-ar-action',
      severity: 'critical',
      title: `${balances.overdueReceivablesCount} piutang pelanggan melewati jatuh tempo`,
      observation: `Nilai piutang lewat tempo mencapai Rp ${Math.round(balances.overdueReceivablesAmount).toLocaleString('id-ID')} dari total piutang aktif Rp ${Math.round(activeReceivables).toLocaleString('id-ID')}.`,
      action: 'Follow-up pembayaran melalui menu Pembayaran agar modal kerja tetap lancar.',
    });
  }

  if (windowPerf.missingHppProducts.size > 0) {
    insights.push({
      id: 'hpp-incomplete',
      severity: 'info',
      title: `${windowPerf.missingHppProducts.size} produk belum memiliki HPP di Data Master`,
      observation: `Gross margin saat ini berisiko tampak lebih tinggi karena item tanpa HPP dihitung modal Rp 0.`,
      action: 'Gunakan fitur Atur HPP Massal / Grup Modal Bahan di Data Master → Produk & Layanan.',
    });
  }

  const topCostSpike = expenseBreakdown.find(
    e => e.momPct !== null && e.momPct >= 25 && e.amount >= 500000
  );
  if (topCostSpike) {
    insights.push({
      id: 'cost-spike',
      severity: 'warning',
      title: `Lonjakan biaya pada kategori "${topCostSpike.category}" (+${topCostSpike.momPct!.toFixed(0)}% MoM)`,
      observation: `Biaya bulan ini Rp ${Math.round(expByCatAnchor.get(topCostSpike.category) || 0).toLocaleString('id-ID')} dibanding Rp ${Math.round(topCostSpike.prevMonthAmount).toLocaleString('id-ID')} bulan lalu.`,
      action: 'Periksa rincian nota pembelian/pengeluaran pada kategori ini untuk memastikan tidak ada pemborosan.',
    });
  }

  if (insights.length === 0) {
    insights.push({
      id: 'steady-state',
      severity: 'info',
      title: 'Operasional keuangan dalam kondisi stabil',
      observation: `Belum ditemukan lonjakan biaya ekstrem atau ketimpangan kas signifikan dalam rentang ${options.windowMonths} bulan terakhir.`,
      action: 'Lanjutkan tutup buku rutin tiap akhir bulan dan pantau piutang tempo.',
    });
  }

  return {
    windowMonths: options.windowMonths,
    includeLegacy: options.includeLegacy,
    latestMonth: anchorMonth,
    todayYmd,
    growth: {
      latestMonthRevenue: anchorPerf.totalRevenue,
      momRevenue: momRevDelta,
      yoyRevenue: buildDeltaMetric(
        anchorPerf.totalRevenue,
        yoyAvail ? yoyPerf.totalRevenue : null,
        yoyAvail
      ),
      latestMonthProfit: anchorPerf.estimatedNetProfit,
      momProfit: momProfDelta,
      yoyProfit: buildDeltaMetric(
        anchorPerf.estimatedNetProfit,
        yoyAvail ? yoyPerf.estimatedNetProfit : null,
        yoyAvail
      ),
      windowTotalRevenue: windowPerf.totalRevenue,
      windowTotalProfit: windowPerf.estimatedNetProfit,
      windowOrderCount: windowPerf.orderCount,
      windowAov: windowPerf.orderCount > 0 ? windowPerf.systemRevenue / windowPerf.orderCount : 0,
      momAov: buildDeltaMetric(anchorAov, momAvail ? momAovVal : null, momAvail),
      momOrderCount: buildDeltaMetric(
        anchorPerf.orderCount,
        momAvail ? momPerf.orderCount : null,
        momAvail
      ),
    },
    margins: {
      systemRevenue: windowPerf.systemRevenue,
      estimatedHpp: windowPerf.systemHpp,
      grossProfit: windowGrossProfit,
      grossMarginPct: windowGrossMarginPct,
      netProfitSystemOnly: windowPerf.systemEstimatedProfit,
      netMarginSystemPct: windowNetMarginSystemPct,
      netProfitCombined: windowPerf.estimatedNetProfit,
      netMarginCombinedPct: windowNetMarginCombinedPct,
      hppSnapshotCoveragePct,
      hppMasterFallbackCoveragePct,
      missingHppProductNames: Array.from(windowPerf.missingHppProducts).sort(),
      materialSpendTotal: windowPerf.materialSpendTotal,
      lunasMaterialPurchases: windowPerf.lunasMaterialPurchases,
      creditSupplierInvoices: windowPerf.creditSupplierInvoices,
      materialSpendVsHppDiff: windowPerf.materialSpendVsHppDiff,
      hppNormalizedSystemProfit: windowPerf.hppNormalizedSystemProfit,
      hppNormalizedCombinedProfit: windowPerf.hppNormalizedNetProfit,
      capexAssetPurchases: windowPerf.capexAssetPurchases,
    },
    workingCapital: {
      liquidCash,
      activeReceivables,
      currentAssetsExclInventory,
      supplierDebt: balances.supplierDebt,
      ownerObligations: balances.ownerObligations,
      shortTermLiabilities,
      workingCapitalExclInventory,
      totalAllDebts: balances.totalAllDebts,
      note: 'Working Capital dihitung sementara tanpa nilai persediaan/stok karena belum tersedia valuasi nilai beli per unit di Inventori.',
    },
    receivablesAndDebts: {
      activeReceivables,
      unprocessedOrdersAmount: balances.unprocessedOrdersAmount,
      overdueReceivables: balances.overdueReceivablesAmount,
      collectionRatePct,
      activeSupplierDebt: balances.supplierDebt,
      activeBankLoans: balances.activeBankLoans,
      manualOtherDebts: balances.manualOtherDebts,
      ownerObligations: balances.ownerObligations,
      cashToDebtRatio,
    },
    monthlySeries,
    topProducts,
    lowMarginOrMissingHppProducts,
    expenseBreakdown,
    totalPeriodCosts,
    insights,
  };
};
