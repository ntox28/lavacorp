import {
  type SavedOrder,
  type ReceivableItem,
  type LegacyReceivable,
  type ExpenseItem,
  type ExpenseMetadata,
  type PurchaseRecord,
  type PaymentMethod,
} from '../types';
import {
  getLocalDateStr,
  isCapexExpense,
  isManualMaterialExpense,
  NON_STORE_FUNDING_SOURCES,
} from './cashFlowUtils';

const CANCELLED_STATUSES = new Set(['dibatalkan', 'batal', 'cancelled', 'canceled', 'void']);

export const isCancelledProductionStatus = (status?: string | null): boolean =>
  CANCELLED_STATUSES.has(String(status || '').trim().toLowerCase());

export const formatIdrRecap = (value: number): string =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(value || 0));

const parseYmdUtc = (ymd: string): Date => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1));
};

export const shiftYmdUtc = (ymd: string, deltaDays: number): string => {
  const dt = parseYmdUtc(ymd);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
};

export const getMondayOfWeekUtc = (ymd: string): string => {
  const dt = parseYmdUtc(ymd);
  const dow = dt.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return dt.toISOString().slice(0, 10);
};

export const formatShortDateIdUtc = (ymd?: string | null): string => {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || '-';
  const dt = parseYmdUtc(ymd);
  return dt.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
};

export interface WeeklyPeriodWindow {
  /** 0 = Minggu Lalu (default Senin), 1 = Minggu Ini, -1 = 2 minggu lalu, dst. */
  offsetFromLastWeek: number;
  startYmd: string; // Senin
  endYmd: string; // Minggu
  label: string;
  shortTag: string;
  isCurrentWeek: boolean;
  isLastWeek: boolean;
}

export const resolveWeeklyPeriodWindow = (
  offsetFromLastWeek: number,
  todayYmd: string = getLocalDateStr()
): WeeklyPeriodWindow => {
  const safeOffset = Math.min(1, Math.floor(offsetFromLastWeek));
  const currentWeekMonday = getMondayOfWeekUtc(todayYmd);
  const lastWeekMonday = shiftYmdUtc(currentWeekMonday, -7);
  const startYmd = shiftYmdUtc(lastWeekMonday, safeOffset * 7);
  const endYmd = shiftYmdUtc(startYmd, 6);
  const label = `Sen, ${formatShortDateIdUtc(startYmd)} – Min, ${formatShortDateIdUtc(endYmd)}`;
  const isLastWeek = safeOffset === 0;
  const isCurrentWeek = safeOffset === 1;
  const shortTag = isLastWeek
    ? 'Minggu Lalu'
    : isCurrentWeek
    ? 'Minggu Ini (Berjalan)'
    : `${Math.abs(safeOffset) + 1} Minggu Lalu`;

  return {
    offsetFromLastWeek: safeOffset,
    startYmd,
    endYmd,
    label,
    shortTag,
    isCurrentWeek,
    isLastWeek,
  };
};

const WEEKDAY_SHORT_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'] as const;

export interface WeeklyDailyBreakdownRow {
  ymd: string;
  dayLabel: string;
  cashIncome: number;
  nonCashIncome: number;
  expenses: number;
}

export interface WeeklyPaymentMethodBreakdown {
  methodName: string;
  isCash: boolean;
  amount: number;
  count: number;
}

export interface WeeklyExpenseCategoryBreakdown {
  category: string;
  amount: number;
  count: number;
}

export interface WeeklyCashierRecapData {
  period: WeeklyPeriodWindow;
  dailyBreakdown: WeeklyDailyBreakdownRow[];
  // Aktivitas nota / order terbit pada Senin–Minggu
  orderCount: number;
  grossOrderSales: number;
  orderUnpaidInPeriod: number;
  // Pemasukan riil kasir berdasarkan tanggal bayar pada Senin–Minggu
  cashIncome: number;
  nonCashIncome: number;
  orderRefunds: number;
  totalCashInNet: number;
  paymentCount: number;
  paymentByMethod: WeeklyPaymentMethodBreakdown[];
  // Pengeluaran operasional kasir pada Senin–Minggu (selaras P3: pisah bahan vs operasional lain; bebas CapEx/Gaji Owner/ownerTxId/Uang Pribadi)
  materialExpenses: number;
  otherOperationalExpenses: number;
  totalCashierExpenses: number;
  expenseFromCash: number;
  expenseFromNonCash: number;
  expenseCount: number;
  operationalCategoryBreakdown: WeeklyExpenseCategoryBreakdown[];
  // Selisih arus kasir murni pada periode minggu ini (bukan saldo rekening/kas)
  weeklyCashierNet: number;
}

export const computeWeeklyCashierRecap = ({
  period,
  allOrders,
  receivables,
  expenses,
  expenseMetadata = {},
  purchases = [],
  paymentMethods = [],
}: {
  period: WeeklyPeriodWindow;
  allOrders: SavedOrder[];
  receivables: ReceivableItem[];
  expenses: ExpenseItem[];
  expenseMetadata?: Record<number, ExpenseMetadata>;
  purchases?: PurchaseRecord[];
  paymentMethods?: PaymentMethod[];
}): WeeklyCashierRecapData => {
  const { startYmd, endYmd } = period;
  const inWeek = (d?: string | null): boolean => Boolean(d && d >= startYmd && d <= endYmd);

  // Siapkan 7 hari berurutan Senin s.d. Minggu (cut-off 07:00 WIB / UTC)
  const dailyBreakdown: WeeklyDailyBreakdownRow[] = [];
  const dailyMap = new Map<string, WeeklyDailyBreakdownRow>();
  for (let i = 0; i < 7; i += 1) {
    const ymd = shiftYmdUtc(startYmd, i);
    const row: WeeklyDailyBreakdownRow = {
      ymd,
      dayLabel: `${WEEKDAY_SHORT_ID[i]}, ${formatShortDateIdUtc(ymd)}`,
      cashIncome: 0,
      nonCashIncome: 0,
      expenses: 0,
    };
    dailyBreakdown.push(row);
    dailyMap.set(ymd, row);
  }

  const receivablesById = new Map<string, ReceivableItem>();
  receivables.forEach(r => receivablesById.set(r.id, r));

  const cashMethodIds = new Set(paymentMethods.filter(m => m.type === 'Tunai').map(m => String(m.id)));
  const cashMethodNames = new Set(
    paymentMethods.filter(m => m.type === 'Tunai').map(m => m.name.trim().toLowerCase())
  );

  const isCashPayment = (methodId?: string, methodName?: string): boolean => {
    if (methodId && cashMethodIds.has(String(methodId))) return true;
    const lower = String(methodName || '').trim().toLowerCase();
    if (!lower) return false;
    if (cashMethodNames.has(lower)) return true;
    return lower.includes('tunai') || lower.includes('cash') || lower.includes('laci');
  };

  // 1. Nota / Order Terbit pada minggu tersebut (tidak termasuk nota batal)
  let orderCount = 0;
  let grossOrderSales = 0;
  let orderUnpaidInPeriod = 0;

  allOrders.forEach(order => {
    const orderYmd = String(order.orderDate || '').slice(0, 10);
    if (!inWeek(orderYmd)) return;
    const rec = receivablesById.get(order.id);
    if (isCancelledProductionStatus(rec?.productionStatus)) return;

    orderCount += 1;
    const netOrderVal = Math.max(0, Number(order.totalPrice || 0) - Number(rec?.discount || 0));
    grossOrderSales += netOrderVal;

    if (rec) {
      const totalPaid = (rec.payments || []).reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const rem = Math.max(0, Number(rec.amount || 0) - Number(rec.discount || 0) - totalPaid);
      orderUnpaidInPeriod += rem;
    } else {
      orderUnpaidInPeriod += netOrderVal;
    }
  });

  // 2. Pemasukan Kasir berdasarkan tanggal pembayaran riil (DP + Pelunasan)
  let cashIncome = 0;
  let nonCashIncome = 0;
  let orderRefunds = 0;
  let paymentCount = 0;
  const methodMap = new Map<string, WeeklyPaymentMethodBreakdown>();

  receivables.forEach(rec => {
    if (isCancelledProductionStatus(rec.productionStatus)) return;
    (rec.payments || []).forEach(p => {
      const payYmd = String(p.date || '').slice(0, 10);
      if (!inWeek(payYmd)) return;
      const amt = Number(p.amount || 0);
      if (amt === 0) return;

      if (amt < 0) {
        orderRefunds += Math.abs(amt);
        return;
      }

      paymentCount += 1;
      const isCash = isCashPayment(p.methodId, p.methodName);
      const dayRow = dailyMap.get(payYmd);
      if (isCash) {
        cashIncome += amt;
        if (dayRow) dayRow.cashIncome += amt;
      } else {
        nonCashIncome += amt;
        if (dayRow) dayRow.nonCashIncome += amt;
      }
      const label = (p.methodName || (isCash ? 'Tunai' : 'Transfer / Non-Tunai')).trim();
      const existing = methodMap.get(label);
      if (existing) {
        existing.amount += amt;
        existing.count += 1;
      } else {
        methodMap.set(label, { methodName: label, isCash, amount: amt, count: 1 });
      }
    });
  });

  const paymentByMethod = Array.from(methodMap.values()).sort((a, b) => b.amount - a.amount);
  const totalCashInNet = cashIncome + nonCashIncome - orderRefunds;

  // 3. Pengeluaran Operasional Kasir (konsisten P3: pisah bahan vs operasional lain; kecualikan CapEx, Gaji Owner, ownerTxId, dan Uang Pribadi Owner)
  const purchaseExpenseIds = new Set<number>();
  purchases.forEach(p => {
    if (p.expenseId) purchaseExpenseIds.add(p.expenseId);
  });

  let materialExpenses = 0;
  let otherOperationalExpenses = 0;
  let expenseFromCash = 0;
  let expenseFromNonCash = 0;
  let expenseCount = 0;
  const catMap = new Map<string, WeeklyExpenseCategoryBreakdown>();

  expenses.forEach(exp => {
    const expYmd = String(exp.date || '').slice(0, 10);
    if (!inWeek(expYmd)) return;
    // Privasi Owner & Admin: kecualikan CapEx, Gaji Owner, & transaksi otomatis Owner Dashboard
    if (isCapexExpense(exp) || exp.category === 'Gaji Owner') return;

    const meta = expenseMetadata[exp.id];
    if (meta?.ownerTxId) return;
    const fundingSrc = meta?.fundingSource || 'Kas Laci';
    // Konsisten P3: kecualikan sumber dana non-kas-toko (mis. Uang Pribadi Owner)
    if (NON_STORE_FUNDING_SOURCES.has(fundingSrc)) return;

    const amt = Math.max(0, Number(exp.amount || 0));
    if (amt <= 0) return;

    expenseCount += 1;
    const dayRow = dailyMap.get(expYmd);
    if (dayRow) dayRow.expenses += amt;

    if (fundingSrc === 'Kas Laci') {
      expenseFromCash += amt;
    } else {
      expenseFromNonCash += amt;
    }

    const isMaterial = Boolean(
      meta?.purchaseId || purchaseExpenseIds.has(exp.id) || isManualMaterialExpense(exp)
    );
    if (isMaterial) {
      materialExpenses += amt;
    } else {
      otherOperationalExpenses += amt;
      const catLabel = (exp.category || 'Lain-lain').trim();
      const existingCat = catMap.get(catLabel);
      if (existingCat) {
        existingCat.amount += amt;
        existingCat.count += 1;
      } else {
        catMap.set(catLabel, { category: catLabel, amount: amt, count: 1 });
      }
    }
  });

  const operationalCategoryBreakdown = Array.from(catMap.values()).sort((a, b) => b.amount - a.amount);
  const totalCashierExpenses = materialExpenses + otherOperationalExpenses;
  const weeklyCashierNet = totalCashInNet - totalCashierExpenses;

  return {
    period,
    dailyBreakdown,
    orderCount,
    grossOrderSales,
    orderUnpaidInPeriod,
    cashIncome,
    nonCashIncome,
    orderRefunds,
    totalCashInNet,
    paymentCount,
    paymentByMethod,
    materialExpenses,
    otherOperationalExpenses,
    totalCashierExpenses,
    expenseFromCash,
    expenseFromNonCash,
    expenseCount,
    operationalCategoryBreakdown,
    weeklyCashierNet,
  };
};

export interface WeeklyRecapEditableFields {
  orderCount: number;
  grossOrderSales: number;
  cashIncome: number;
  nonCashIncome: number;
  orderRefunds: number;
  materialExpenses: number;
  otherOperationalExpenses: number;
  notes: string;
}

export const createEditableFieldsFromRecap = (recap: WeeklyCashierRecapData): WeeklyRecapEditableFields => ({
  orderCount: recap.orderCount,
  grossOrderSales: Math.round(recap.grossOrderSales),
  cashIncome: Math.round(recap.cashIncome),
  nonCashIncome: Math.round(recap.nonCashIncome),
  orderRefunds: Math.round(recap.orderRefunds),
  materialExpenses: Math.round(recap.materialExpenses),
  otherOperationalExpenses: Math.round(recap.otherOperationalExpenses),
  notes: '',
});

const FIELD_AUDIT_LABELS: Record<Exclude<keyof WeeklyRecapEditableFields, 'notes'>, string> = {
  orderCount: 'Jumlah Nota',
  grossOrderSales: 'Omzet Nota Terbit',
  cashIncome: 'Pemasukan Tunai',
  nonCashIncome: 'Pemasukan Transfer/Non-Tunai',
  orderRefunds: 'Refund Pembayaran',
  materialExpenses: 'Belanja Bahan (Lunas)',
  otherOperationalExpenses: 'Pengeluaran Operasional Lain',
};

export const getEditedRecapFieldKeys = (
  systemRecap: WeeklyCashierRecapData,
  draft: WeeklyRecapEditableFields
): Array<Exclude<keyof WeeklyRecapEditableFields, 'notes'>> => {
  const base = createEditableFieldsFromRecap(systemRecap);
  const numericKeys: Array<Exclude<keyof WeeklyRecapEditableFields, 'notes'>> = [
    'orderCount',
    'grossOrderSales',
    'cashIncome',
    'nonCashIncome',
    'orderRefunds',
    'materialExpenses',
    'otherOperationalExpenses',
  ];
  return numericKeys.filter(k => Math.round(Number(draft[k] || 0)) !== Math.round(Number(base[k] || 0)));
};

export const buildWeeklyCashierRecapText = ({
  systemRecap,
  draft,
  storeName,
  branchName,
}: {
  systemRecap: WeeklyCashierRecapData;
  draft: WeeklyRecapEditableFields;
  storeName?: string;
  branchName?: string;
}): {
  text: string;
  editedFields: Array<Exclude<keyof WeeklyRecapEditableFields, 'notes'>>;
  hasManualEdits: boolean;
} => {
  const editedFields = getEditedRecapFieldKeys(systemRecap, draft);
  const editedSet = new Set(editedFields);
  const hasManualEdits = editedFields.length > 0;
  const tag = (key: Exclude<keyof WeeklyRecapEditableFields, 'notes'>) =>
    editedSet.has(key) ? ' [Diedit manual]' : '';

  const totalCashInNet = draft.cashIncome + draft.nonCashIncome - draft.orderRefunds;
  const totalCashierExpenses = draft.materialExpenses + draft.otherOperationalExpenses;
  const weeklyCashierNet = totalCashInNet - totalCashierExpenses;

  const incomeTotalEdited =
    editedSet.has('cashIncome') || editedSet.has('nonCashIncome') || editedSet.has('orderRefunds');
  const expenseTotalEdited =
    editedSet.has('materialExpenses') || editedSet.has('otherOperationalExpenses');
  const netEdited = incomeTotalEdited || expenseTotalEdited;

  const rawBranch = (branchName || '').trim();
  const formattedBranchLabel = rawBranch
    ? /^cabang\b/i.test(rawBranch)
      ? rawBranch
      : `Cabang ${rawBranch}`
    : 'Cabang Pusat';

  const lines: string[] = [];
  lines.push(`*REKAP MINGGUAN KASIR${hasManualEdits ? ' [Diedit manual]' : ''}*`);
  if (storeName?.trim()) {
    lines.push(storeName.trim());
  }
  lines.push(`*(${formattedBranchLabel})*`);
  lines.push('');
  lines.push('Tanggal Periode:');
  lines.push(`*${systemRecap.period.label}*`);
  lines.push('');

  lines.push('*Rincian Per Tanggal*');
  systemRecap.dailyBreakdown.forEach((day, idx) => {
    lines.push(`*${day.dayLabel}:*`);
    lines.push(`Tunai ${formatIdrRecap(day.cashIncome)}`);
    lines.push(`Non-Tunai ${formatIdrRecap(day.nonCashIncome)}`);
    lines.push(`Keluar ${formatIdrRecap(day.expenses)}`);
    if (idx < systemRecap.dailyBreakdown.length - 1) {
      lines.push('');
    }
  });
  lines.push('');

  lines.push('*1. Aktivitas Order (Nota Terbit)*');
  lines.push(`- Jumlah Nota: ${draft.orderCount} nota${tag('orderCount')}`);
  lines.push(`- Omzet Nota Terbit: ${formatIdrRecap(draft.grossOrderSales)}${tag('grossOrderSales')}`);
  lines.push(`- Sisa Piutang Nota Minggu Ini: ${formatIdrRecap(systemRecap.orderUnpaidInPeriod)}`);
  lines.push('');

  lines.push('*2. Pemasukan Kasir (Tanggal Bayar Riil)*');
  lines.push(`- Tunai (Kas Laci): ${formatIdrRecap(draft.cashIncome)}${tag('cashIncome')}`);
  lines.push(`- Transfer / QRIS / Non-Tunai: ${formatIdrRecap(draft.nonCashIncome)}${tag('nonCashIncome')}`);
  if (draft.orderRefunds > 0 || editedSet.has('orderRefunds')) {
    lines.push(`- Pengembalian / Refund: -${formatIdrRecap(draft.orderRefunds)}${tag('orderRefunds')}`);
  }
  lines.push(
    `- *Total Pemasukan Bersih:* ${formatIdrRecap(totalCashInNet)}${incomeTotalEdited ? ' [Diedit manual]' : ''}`
  );
  lines.push('');

  lines.push('*3. Pengeluaran Operasional Kasir*');
  lines.push(`- Belanja Bahan (Lunas): ${formatIdrRecap(draft.materialExpenses)}${tag('materialExpenses')}`);
  lines.push(
    `- Pengeluaran Operasional Lain: ${formatIdrRecap(draft.otherOperationalExpenses)}${tag('otherOperationalExpenses')}`
  );
  lines.push(
    `- *Total Pengeluaran Kasir:* ${formatIdrRecap(totalCashierExpenses)}${expenseTotalEdited ? ' [Diedit manual]' : ''}`
  );
  lines.push('');

  lines.push('*4. Ringkasan Periode*');
  lines.push(
    `- *Selisih Pemasukan vs Pengeluaran Kasir:* ${formatIdrRecap(weeklyCashierNet)}${
      netEdited ? ' [Diedit manual]' : ''
    }`
  );

  if (draft.notes.trim()) {
    lines.push('');
    lines.push(`Catatan Kasir: ${draft.notes.trim()}`);
  }

  if (hasManualEdits) {
    lines.push('');
    const editedLabels = editedFields.map(k => FIELD_AUDIT_LABELS[k]).join(', ');
    lines.push(`_[Diedit manual] Bagian diubah manual: ${editedLabels}_`);
  }

  return {
    text: lines.join('\n'),
    editedFields,
    hasManualEdits,
  };
};

// --- Top 10 Piutang Terbanyak & Top 10 Piutang Terlama (Sistem + Legacy) ---

export interface TopReceivableCustomerRow {
  customer: string;
  totalRemaining: number;
  invoiceCount: number;
  legacyCount: number;
}

export interface OldestReceivableInvoiceRow {
  orderId: string;
  customer: string;
  orderDate: string;
  isDueFallback: boolean;
  remainingAmount: number;
  isLegacy: boolean;
}

export interface CashierReceivablesTopSummary {
  totalActiveReceivablesAmount: number;
  totalActiveReceivablesCount: number;
  topCustomers: TopReceivableCustomerRow[];
  oldestInvoices: OldestReceivableInvoiceRow[];
}

export const computeCashierReceivablesTopLists = ({
  receivables,
  legacyReceivables = [],
  allOrders,
  limit = 10,
}: {
  receivables: ReceivableItem[];
  legacyReceivables?: LegacyReceivable[];
  allOrders: SavedOrder[];
  limit?: number;
}): CashierReceivablesTopSummary => {
  const ordersById = new Map<string, SavedOrder>();
  allOrders.forEach(o => ordersById.set(o.id, o));

  const customerAgg = new Map<string, TopReceivableCustomerRow>();
  const unpaidInvoices: OldestReceivableInvoiceRow[] = [];
  let totalActiveReceivablesAmount = 0;
  let totalActiveReceivablesCount = 0;

  const pushEntry = (entry: OldestReceivableInvoiceRow) => {
    if (entry.remainingAmount <= 0) return;
    totalActiveReceivablesAmount += entry.remainingAmount;
    totalActiveReceivablesCount += 1;
    unpaidInvoices.push(entry);

    const displayName = (entry.customer || 'Tanpa Nama').trim();
    const key = displayName.toLowerCase();
    const existing = customerAgg.get(key);
    if (existing) {
      existing.totalRemaining += entry.remainingAmount;
      existing.invoiceCount += 1;
      if (entry.isLegacy) existing.legacyCount += 1;
    } else {
      customerAgg.set(key, {
        customer: displayName,
        totalRemaining: entry.remainingAmount,
        invoiceCount: 1,
        legacyCount: entry.isLegacy ? 1 : 0,
      });
    }
  };

  // 1. Piutang transaksi sistem yang belum lunas (kecuali batal)
  receivables.forEach(rec => {
    if (isCancelledProductionStatus(rec.productionStatus)) return;
    if (rec.paymentStatus !== 'Belum Lunas') return;
    const paid = (rec.payments || []).reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const remaining = Math.max(0, Number(rec.amount || 0) - Number(rec.discount || 0) - paid);
    if (remaining <= 0) return;

    const matchedOrder = ordersById.get(rec.id);
    const rawOrderDate = String(matchedOrder?.orderDate || '').slice(0, 10);
    const rawDue = String(rec.due || '').slice(0, 10);

    pushEntry({
      orderId: rec.id,
      customer: rec.customer || matchedOrder?.customer || 'Tanpa Nama',
      orderDate: rawOrderDate || rawDue,
      isDueFallback: !rawOrderDate && Boolean(rawDue),
      remainingAmount: remaining,
      isLegacy: false,
    });
  });

  // 2. Piutang legacy yang belum lunas (baris aktif di legacy_receivables)
  legacyReceivables.forEach(lr => {
    const remaining = Math.max(0, Number(lr.amount || 0));
    if (remaining <= 0) return;
    pushEntry({
      orderId: lr.nota_id || `LEGACY-${lr.id}`,
      customer: lr.customer || 'Tanpa Nama',
      orderDate: String(lr.order_date || '').slice(0, 10),
      isDueFallback: false,
      remainingAmount: remaining,
      isLegacy: true,
    });
  });

  const topCustomers = Array.from(customerAgg.values())
    .sort((a, b) => b.totalRemaining - a.totalRemaining)
    .slice(0, limit);

  const oldestInvoices = unpaidInvoices
    .sort((a, b) => {
      if (a.orderDate && b.orderDate) {
        const cmp = a.orderDate.localeCompare(b.orderDate);
        if (cmp !== 0) return cmp;
      } else if (a.orderDate) {
        return -1;
      } else if (b.orderDate) {
        return 1;
      }
      return b.remainingAmount - a.remainingAmount;
    })
    .slice(0, limit);

  return {
    totalActiveReceivablesAmount,
    totalActiveReceivablesCount,
    topCustomers,
    oldestInvoices,
  };
};
