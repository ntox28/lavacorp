import {
    type LegacyMonthlyIncome,
    type LegacyMonthlyExpense,
    type ReceivableItem,
    type ExpenseItem,
    type SupplierBill,
    type BankInstallment,
    type PrivateExpenseItem,
    type CashDrawerState,
    type CashDrawerLog,
    type CashTransferRecord,
    type PaymentMethod,
    type AccountBalanceMeta,
    type ExpenseMetadata,
    type PurchaseRecord,
    type SavedOrder,
    type OwnerTransaction,
} from '../types';

export const OWNER_HOLD_ACCOUNT_ID = 'owner-hold-cash';
export const OWNER_HOLD_ACCOUNT_NAME = 'Kas Dipegang Owner (Titipan Toko)';
export const MIDTRANS_GATEWAY_ACCOUNT_ID = 'midtrans-gateway';
export const MIDTRANS_GATEWAY_ACCOUNT_NAME = 'Saldo Midtrans (Gateway)';
export const CAPEX_EXPENSE_CATEGORY = 'Investasi Aset (CapEx)';
export const MANUAL_MATERIAL_EXPENSE_CATEGORY = 'Bahan Cetak, Kertas, Tinta, Dll';

export const isMidtransPayment = (
    p?: { methodId?: string; methodName?: string; gateway?: string } | null
): boolean => {
    if (!p) return false;
    if (p.methodId === MIDTRANS_GATEWAY_ACCOUNT_ID) return true;
    if (String(p.gateway || '').toLowerCase() === 'midtrans') return true;
    if (String(p.methodName || '').toLowerCase().startsWith('midtrans')) return true;
    return false;
};

export const getPaymentGatewayFee = (
    p?: { amount?: number; gatewayFee?: number; feeBorneBy?: string } | null
): number => {
    if (!p) return 0;
    if (String(p.feeBorneBy || '').toLowerCase() === 'customer') return 0;
    const gross = Number(p.amount || 0);
    const fee = Number(p.gatewayFee || 0);
    if (!Number.isFinite(gross) || gross <= 0 || !Number.isFinite(fee) || fee <= 0) return 0;
    return Math.min(gross, fee);
};

export const isCapexExpense = (e?: Pick<ExpenseItem, 'category'> | null): boolean =>
    Boolean(e && e.category === CAPEX_EXPENSE_CATEGORY);

export const isManualMaterialExpense = (e?: Pick<ExpenseItem, 'category'> | null): boolean =>
    Boolean(e && e.category === MANUAL_MATERIAL_EXPENSE_CATEGORY);

// Cut-off hari bisnis seragam 07:00 WIB (= 00:00 UTC) untuk operasional toko 08:00-01:00 WIB.
// Transaksi pukul 00:00-06:59 WIB tetap masuk hari bisnis kemarin, dan hari baru dimulai pukul 07:00 WIB.
export const getLocalDateStr = (date: Date = new Date()): string => {
    if (Number.isNaN(date.getTime())) {
        return new Date().toISOString().slice(0, 10);
    }
    return date.toISOString().slice(0, 10);
};

export const getUtcDateStr = (date: Date = new Date()): string => {
    return getLocalDateStr(date);
};

export const getUtcMonthDateRange = () => {
    const todayStr = getUtcDateStr();
    const [yearStr, monthStr] = todayStr.split('-');
    const year = Number(yearStr) || new Date().getUTCFullYear();
    const month = Number(monthStr) || (new Date().getUTCMonth() + 1);
    const lastDayNum = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const firstDay = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = `${year}-${String(month).padStart(2, '0')}-${String(lastDayNum).padStart(2, '0')}`;
    return { firstDay, lastDay };
};

export interface GlobalFinancialRecapInput {
    legacyMonthlyIncomes: LegacyMonthlyIncome[];
    legacyMonthlyExpenses: LegacyMonthlyExpense[];
    receivables: ReceivableItem[];
    expenses: ExpenseItem[];
    supplierBills: SupplierBill[];
    bankInstallments: BankInstallment[];
    privateExpenses: PrivateExpenseItem[];
    cashDrawerLogs: CashDrawerLog[];
    cashTransfers: CashTransferRecord[];
}

export interface GlobalFinancialRecapResult {
    legacyIncome: number;
    legacyExpense: number;
    orderIncome: number;
    operationalExpense: number;
    suntikModalIn: number;
    grossEstimatedBalance: number;
    supplierStorePaid: number;
    bankStorePaid: number;
    privateStorePaid: number;
    setorOwnerOut: number;
    tarikOwnerOut: number;
    transferAdminFeeOut: number;
    gatewayFeeOut: number;
    totalNonOperationalAndOwnerOut: number;
    totalIncomeAll: number;
    totalExpenseAll: number;
    netEstimatedEndingCash: number;
}

/**
 * Perhitungan kumulatif terpadu untuk Final Rekapitulasi & halaman Arus Kas
 * agar Saldo Akhir (Estimasi) selalu 100% sinkron.
 */
export const calculateGlobalFinancialRecap = ({
    legacyMonthlyIncomes,
    legacyMonthlyExpenses,
    receivables,
    expenses,
    supplierBills,
    bankInstallments,
    privateExpenses,
    cashDrawerLogs,
    cashTransfers,
}: GlobalFinancialRecapInput): GlobalFinancialRecapResult => {
    const legacyIncome = legacyMonthlyIncomes.reduce((sum, i) => sum + Number(i.amount || 0), 0);
    const legacyExpense = legacyMonthlyExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);

    const orderIncome = receivables.reduce((sum, r) => {
        const totalPaid = r.payments?.reduce((pSum, p) => pSum + Number(p.amount || 0), 0) || 0;
        return sum + totalPaid;
    }, 0);

    const gatewayFeeOut = receivables.reduce((sum, r) => {
        const feeSum = r.payments?.reduce((pSum, p) => pSum + getPaymentGatewayFee(p), 0) || 0;
        return sum + feeSum;
    }, 0);

    const operationalExpense = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const grossEstimatedBalance = (legacyIncome + orderIncome) - (legacyExpense + operationalExpense);

    const isStoreOutflowSource = (src: string) =>
        src === 'Kas Laci' || src === 'Transfer Bank' || src === 'Kas Dipegang Owner';

    const supplierStorePaid = supplierBills.reduce((sum, bill) => {
        return sum + bill.payments
            .filter(p => isStoreOutflowSource(p.fundingSource))
            .reduce((ps, p) => ps + Number(p.amount || 0), 0);
    }, 0);

    const bankStorePaid = bankInstallments.reduce((sum, inst) => {
        return sum + inst.payments
            .filter(p => isStoreOutflowSource(p.fundingSource))
            .reduce((ps, p) => ps + Number(p.totalPaid || 0), 0);
    }, 0);

    const privateStorePaid = privateExpenses
        .filter(pe => pe.fundingSource !== 'Uang Pribadi Owner')
        .reduce((sum, pe) => sum + Number(pe.amount || 0), 0);

    // Setor ke rekening bank toko atau Titipan Owner (owner_hold) adalah pindah kantong internal, bukan uang keluar usaha
    const setorOwnerOut = cashDrawerLogs
        .filter(log => {
            if (log.type !== 'Setor') return false;
            if (log.depositMode === 'owner_hold' || log.depositMode === 'bank_account') return false;
            if (log.depositMode === 'owner_prive') return true;
            return !log.depositToAccountId;
        })
        .reduce((sum, log) => sum + Number(log.depositAmount || 0), 0);

    const tarikOwnerOut = cashTransfers
        .filter(t => t.transferType === 'Tarik Owner')
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);

    const transferAdminFeeOut = cashTransfers
        .filter(t => t.transferType === 'Pindah Akun')
        .reduce((sum, t) => sum + Number(t.adminFee || 0), 0);

    const suntikModalIn = cashTransfers
        .filter(t => t.transferType === 'Suntik Modal')
        .reduce((sum, t) => sum + Number(t.netAmount ?? t.amount ?? 0), 0);

    const totalIncomeAll = legacyIncome + orderIncome + suntikModalIn;
    const totalNonOperationalAndOwnerOut =
        supplierStorePaid +
        bankStorePaid +
        privateStorePaid +
        setorOwnerOut +
        tarikOwnerOut +
        transferAdminFeeOut +
        gatewayFeeOut;
    const totalExpenseAll = legacyExpense + operationalExpense + totalNonOperationalAndOwnerOut;
    const netEstimatedEndingCash = totalIncomeAll - totalExpenseAll;

    return {
        legacyIncome,
        legacyExpense,
        orderIncome,
        operationalExpense,
        suntikModalIn,
        grossEstimatedBalance,
        supplierStorePaid,
        bankStorePaid,
        privateStorePaid,
        setorOwnerOut,
        tarikOwnerOut,
        transferAdminFeeOut,
        gatewayFeeOut,
        totalNonOperationalAndOwnerOut,
        totalIncomeAll,
        totalExpenseAll,
        netEstimatedEndingCash,
    };
};

export interface StoreCashAccountItem {
    id: string;
    name: string;
    type: string;
    balance: number;
}

export interface StoreCashSnapshot {
    cashDrawerBalance: number;
    ownerHoldBalance: number;
    nonCashAccounts: StoreCashAccountItem[];
    totalBankBalance: number;
    totalStoreLiquidCash: number;
    unpaidSupplierBills: number;
    dueSoonSupplierBills: number;
    activeBankLoans: number;
    unpaidCustomerReceivables: number;
}

export const computeStoreCashSnapshot = ({
    paymentMethods,
    cashDrawerState,
    cashDrawerLogs,
    cashTransfers,
    accountBalancesMeta,
    receivables,
    expenses,
    expenseMetadata,
    supplierBills,
    bankInstallments,
    privateExpenses,
}: {
    paymentMethods: PaymentMethod[];
    cashDrawerState: CashDrawerState;
    cashDrawerLogs: CashDrawerLog[];
    cashTransfers: CashTransferRecord[];
    accountBalancesMeta: Record<string, AccountBalanceMeta>;
    receivables: ReceivableItem[];
    expenses: ExpenseItem[];
    expenseMetadata: Record<number, ExpenseMetadata>;
    supplierBills: SupplierBill[];
    bankInstallments: BankInstallment[];
    privateExpenses: PrivateExpenseItem[];
}): StoreCashSnapshot => {
    const todayLocal = getUtcDateStr();
    const effectiveMethods: PaymentMethod[] = paymentMethods.length > 0
        ? paymentMethods
        : [{ id: 'cash-default', name: 'Tunai', type: 'Tunai', details: 'Pembayaran tunai di kasir' }];
    const cashMethodIds = new Set(effectiveMethods.filter(m => m.type === 'Tunai').map(m => m.id));
    const isCashMethod = (id?: string, name?: string, gateway?: string) => {
        if (isMidtransPayment({ methodId: id, methodName: name, gateway })) return false;
        if (id && (cashMethodIds.has(id) || id === 'cash-drawer')) return true;
        if (name) {
            const lower = name.toLowerCase();
            if (lower.includes('tunai') || lower.includes('cash')) return true;
        }
        return !id && !name;
    };
    const matchPaymentMethodId = (methodId?: string, methodName?: string, gateway?: string): string | undefined => {
        if (isMidtransPayment({ methodId, methodName, gateway })) return MIDTRANS_GATEWAY_ACCOUNT_ID;
        if (methodId && effectiveMethods.some(m => m.id === methodId)) return methodId;
        if (methodName) {
            const found = effectiveMethods.find(m => m.name.toLowerCase() === methodName.toLowerCase());
            if (found) return found.id;
        }
        return undefined;
    };

    // 1. Kas Laci Aktif
    const startDate = cashDrawerState?.periodStartDate || todayLocal;
    let rawCashIn = 0;
    receivables.forEach(r => {
        r.payments?.forEach(p => {
            if (p.date >= startDate && p.date <= todayLocal && isCashMethod(p.methodId, p.methodName, p.gateway)) {
                rawCashIn += Number(p.amount || 0);
            }
        });
    });
    let rawCashOut = 0;
    expenses.forEach(e => {
        const funding = expenseMetadata[e.id]?.fundingSource || 'Kas Laci';
        if (funding === 'Kas Laci' && e.date >= startDate && e.date <= todayLocal) rawCashOut += Number(e.amount || 0);
    });
    supplierBills.forEach(b => b.payments.forEach(p => {
        if (p.fundingSource === 'Kas Laci' && p.date >= startDate && p.date <= todayLocal) rawCashOut += Number(p.amount || 0);
    }));
    bankInstallments.forEach(i => i.payments.forEach(p => {
        if (p.fundingSource === 'Kas Laci' && p.date >= startDate && p.date <= todayLocal) rawCashOut += Number(p.totalPaid || 0);
    }));
    privateExpenses.forEach(pe => {
        if (pe.fundingSource === 'Kas Laci' && pe.date >= startDate && pe.date <= todayLocal) rawCashOut += Number(pe.amount || 0);
    });

    let rawTransferIn = 0;
    let rawTransferOut = 0;
    cashTransfers.forEach(t => {
        const toIsCash = !!t.toAccountId && (cashMethodIds.has(t.toAccountId) || t.toAccountId === 'cash-drawer');
        const fromIsCash = !!t.fromAccountId && (cashMethodIds.has(t.fromAccountId) || t.fromAccountId === 'cash-drawer');
        if (t.date >= startDate && t.date <= todayLocal) {
            if (toIsCash) rawTransferIn += Number(t.netAmount || 0);
            if (fromIsCash) rawTransferOut += Number(t.amount || 0);
        }
    });

    const cashIn = Math.max(0, rawCashIn - (cashDrawerState?.settledCashInOnStartDate || 0));
    const cashOut = Math.max(0, rawCashOut - (cashDrawerState?.settledCashOutOnStartDate || 0));
    const transferIn = Math.max(0, rawTransferIn - (cashDrawerState?.settledCashTransferInOnStartDate || 0));
    const transferOut = Math.max(0, rawTransferOut - (cashDrawerState?.settledCashTransferOutOnStartDate || 0));
    const cashDrawerBalance = (cashDrawerState?.openingCash || 0) + cashIn - cashOut + transferIn - transferOut;

    // 2. Non-cash bank accounts + Saldo Midtrans (Gateway) + Kas Dipegang Owner
    const hasMidtransActivity =
        Boolean(accountBalancesMeta[MIDTRANS_GATEWAY_ACCOUNT_ID]) ||
        receivables.some(r => r.payments?.some(p => isMidtransPayment(p))) ||
        cashTransfers.some(
            t => t.fromAccountId === MIDTRANS_GATEWAY_ACCOUNT_ID || t.toAccountId === MIDTRANS_GATEWAY_ACCOUNT_ID
        );

    const nonCashMethods: Array<{ id: string; name: string; type: string }> = effectiveMethods
        .filter(m => m.type !== 'Tunai')
        .map(m => ({ id: m.id, name: m.name, type: m.type }));
    if (hasMidtransActivity && !nonCashMethods.some(m => m.id === MIDTRANS_GATEWAY_ACCOUNT_ID)) {
        nonCashMethods.push({
            id: MIDTRANS_GATEWAY_ACCOUNT_ID,
            name: MIDTRANS_GATEWAY_ACCOUNT_NAME,
            type: 'Payment Gateway',
        });
    }

    const trackedIds = [...nonCashMethods.map(m => m.id), OWNER_HOLD_ACCOUNT_ID];
    const balanceMap = new Map<string, number>();
    trackedIds.forEach(id => {
        balanceMap.set(id, Number(accountBalancesMeta[id]?.openingBalance || 0));
    });

    const isAfterCutoff = (id: string, txDate: string) => {
        const openDate = accountBalancesMeta[id]?.openingDate;
        if (!openDate) return true;
        return txDate >= openDate;
    };

    receivables.forEach(r => {
        r.payments?.forEach(p => {
            if (!p.date || !p.amount || p.date > todayLocal) return;
            const matchedId = matchPaymentMethodId(p.methodId, p.methodName, p.gateway);
            if (matchedId && balanceMap.has(matchedId) && isAfterCutoff(matchedId, p.date)) {
                const netAmount = Number(p.amount || 0) - getPaymentGatewayFee(p);
                balanceMap.set(matchedId, (balanceMap.get(matchedId) || 0) + netAmount);
            }
        });
    });

    expenses.forEach(e => {
        if (!e.date || !e.amount || e.date > todayLocal) return;
        const meta = expenseMetadata[e.id];
        if (meta?.fundingSource === 'Kas Dipegang Owner' && isAfterCutoff(OWNER_HOLD_ACCOUNT_ID, e.date)) {
            balanceMap.set(OWNER_HOLD_ACCOUNT_ID, (balanceMap.get(OWNER_HOLD_ACCOUNT_ID) || 0) - Number(e.amount || 0));
        } else if (meta?.fundingSource === 'Transfer Bank' && meta.fundingAccountId && balanceMap.has(meta.fundingAccountId) && isAfterCutoff(meta.fundingAccountId, e.date)) {
            balanceMap.set(meta.fundingAccountId, (balanceMap.get(meta.fundingAccountId) || 0) - Number(e.amount || 0));
        }
    });

    supplierBills.forEach(bill => {
        bill.payments.forEach(p => {
            if (!p.date || !p.amount || p.date > todayLocal) return;
            if (p.fundingSource === 'Kas Dipegang Owner' && isAfterCutoff(OWNER_HOLD_ACCOUNT_ID, p.date)) {
                balanceMap.set(OWNER_HOLD_ACCOUNT_ID, (balanceMap.get(OWNER_HOLD_ACCOUNT_ID) || 0) - Number(p.amount || 0));
            } else if (p.fundingSource === 'Transfer Bank' && p.fundingAccountId && balanceMap.has(p.fundingAccountId) && isAfterCutoff(p.fundingAccountId, p.date)) {
                balanceMap.set(p.fundingAccountId, (balanceMap.get(p.fundingAccountId) || 0) - Number(p.amount || 0));
            }
        });
    });

    bankInstallments.forEach(inst => {
        inst.payments.forEach(p => {
            if (!p.date || !p.totalPaid || p.date > todayLocal) return;
            if (p.fundingSource === 'Kas Dipegang Owner' && isAfterCutoff(OWNER_HOLD_ACCOUNT_ID, p.date)) {
                balanceMap.set(OWNER_HOLD_ACCOUNT_ID, (balanceMap.get(OWNER_HOLD_ACCOUNT_ID) || 0) - Number(p.totalPaid || 0));
            } else if (p.fundingSource === 'Transfer Bank' && p.fundingAccountId && balanceMap.has(p.fundingAccountId) && isAfterCutoff(p.fundingAccountId, p.date)) {
                balanceMap.set(p.fundingAccountId, (balanceMap.get(p.fundingAccountId) || 0) - Number(p.totalPaid || 0));
            }
        });
    });

    privateExpenses.forEach(pe => {
        if (!pe.date || !pe.amount || pe.date > todayLocal || pe.fundingSource === 'Uang Pribadi Owner') return;
        if (pe.fundingSource === 'Kas Dipegang Owner' && isAfterCutoff(OWNER_HOLD_ACCOUNT_ID, pe.date)) {
            balanceMap.set(OWNER_HOLD_ACCOUNT_ID, (balanceMap.get(OWNER_HOLD_ACCOUNT_ID) || 0) - Number(pe.amount || 0));
        } else if (pe.fundingSource === 'Transfer Bank' && pe.fundingAccountId && balanceMap.has(pe.fundingAccountId) && isAfterCutoff(pe.fundingAccountId, pe.date)) {
            balanceMap.set(pe.fundingAccountId, (balanceMap.get(pe.fundingAccountId) || 0) - Number(pe.amount || 0));
        }
    });

    cashDrawerLogs.forEach(log => {
        if (log.type !== 'Setor' || !log.depositAmount) return;
        const logDate = log.timestamp ? getUtcDateStr(new Date(log.timestamp)) : log.periodEndDate;
        if (logDate > todayLocal) return;
        const isOwnerHold = log.depositMode === 'owner_hold' || log.depositToAccountId === OWNER_HOLD_ACCOUNT_ID;
        const isToBank = log.depositMode === 'bank_account' || (!isOwnerHold && !!log.depositToAccountId);
        const destId = isOwnerHold ? OWNER_HOLD_ACCOUNT_ID : isToBank ? log.depositToAccountId : undefined;
        if (destId && balanceMap.has(destId) && isAfterCutoff(destId, logDate)) {
            balanceMap.set(destId, (balanceMap.get(destId) || 0) + Number(log.depositAmount || 0));
        }
    });

    cashTransfers.forEach(t => {
        if (!t.date || !t.amount || t.date > todayLocal) return;
        if (t.fromAccountId && balanceMap.has(t.fromAccountId) && isAfterCutoff(t.fromAccountId, t.date)) {
            balanceMap.set(t.fromAccountId, (balanceMap.get(t.fromAccountId) || 0) - Number(t.amount || 0));
        }
        if (t.toAccountId && balanceMap.has(t.toAccountId) && isAfterCutoff(t.toAccountId, t.date)) {
            balanceMap.set(t.toAccountId, (balanceMap.get(t.toAccountId) || 0) + Number(t.netAmount || 0));
        }
    });

    trackedIds.forEach(id => {
        const settledNet = accountBalancesMeta[id]?.settledNetOnOpeningDate || 0;
        if (settledNet) {
            balanceMap.set(id, (balanceMap.get(id) || 0) - settledNet);
        }
    });

    const nonCashAccounts: StoreCashAccountItem[] = nonCashMethods.map(m => ({
        id: m.id,
        name: m.name,
        type: m.type,
        balance: balanceMap.get(m.id) || 0,
    }));
    const ownerHoldBalance = balanceMap.get(OWNER_HOLD_ACCOUNT_ID) || 0;
    const totalBankBalance = nonCashAccounts.reduce((s, a) => s + a.balance, 0);
    const totalStoreLiquidCash = cashDrawerBalance + totalBankBalance + ownerHoldBalance;

    // 3. Kewajiban & Piutang
    const next14Date = getUtcDateStr(new Date(Date.now() + 14 * 86400000));
    let unpaidSupplierBills = 0;
    let dueSoonSupplierBills = 0;
    supplierBills.forEach(bill => {
        const paid = bill.payments.reduce((s, p) => s + Number(p.amount || 0), 0);
        const rem = Math.max(0, Number(bill.totalAmount || 0) - paid);
        if (rem > 0) {
            unpaidSupplierBills += rem;
            if (bill.dueDate && bill.dueDate <= next14Date) {
                dueSoonSupplierBills += rem;
            }
        }
    });

    const activeBankLoans = bankInstallments
        .filter(i => i.status === 'Aktif')
        .reduce((s, i) => s + Math.max(0, Number(i.remainingPrincipal || 0)), 0);

    const unpaidCustomerReceivables = receivables.reduce((s, r) => {
        if (r.paymentStatus === 'Lunas') return s;
        const paid = r.payments?.reduce((ps, p) => ps + Number(p.amount || 0), 0) || 0;
        const rem = Math.max(0, Number(r.amount || 0) - Number(r.discount || 0) - paid);
        return s + rem;
    }, 0);

    return {
        cashDrawerBalance,
        ownerHoldBalance,
        nonCashAccounts,
        totalBankBalance,
        totalStoreLiquidCash,
        unpaidSupplierBills,
        dueSoonSupplierBills,
        activeBankLoans,
        unpaidCustomerReceivables,
    };
};

export interface MonthlyAccrualPerformance {
    month: string;
    accrualSales: number;
    cashOrderPayments: number;
    lunasMaterialPurchases: number;
    creditSupplierInvoices: number;
    otherOperationalExpenses: number;
    capexAssetPurchases?: number;
    ownerSalaryPaidInExpenses: number;
    ownerSalaryUnlinkedInExpenses: number;
    ownerSalaryUnpaidAccrued: number;
    recognizedOwnerSalary: number;
    bankInterestInMonth: number;
    gatewayFeeInMonth?: number;
    accrualNetProfit: number;
    cashNetInMonth: number;
}

export const computeMonthlyAccrualPerformance = ({
    month,
    allOrders,
    receivables,
    expenses,
    expenseMetadata,
    purchases,
    supplierBills,
    bankInstallments,
    ownerTransactions = [],
    ownerSalaryPaidForMonth,
    ownerSalaryAccruedForMonth,
}: {
    month: string; // YYYY-MM
    allOrders: SavedOrder[];
    receivables: ReceivableItem[];
    expenses: ExpenseItem[];
    expenseMetadata: Record<number, ExpenseMetadata>;
    purchases: PurchaseRecord[];
    supplierBills: SupplierBill[];
    bankInstallments: BankInstallment[];
    ownerTransactions?: OwnerTransaction[];
    targetMonthlyOwnerSalary: number;
    ownerSalaryPaidForMonth: number;
    ownerSalaryAccruedForMonth: number;
}): MonthlyAccrualPerformance => {
    const start = `${month}-01`;
    const end = `${month}-31`;
    const inMonth = (d?: string) => !!d && d >= start && d <= end;

    const discountByOrderId = new Map<string, number>();
    receivables.forEach(r => {
        if (r.discount) discountByOrderId.set(r.id, Number(r.discount));
    });

    // Omzet Akrual: total nilai order yang terbit di bulan ini (Lunas + Tempo) dikurangi diskon
    const accrualSales = allOrders
        .filter(o => inMonth(o.orderDate))
        .reduce((s, o) => s + Math.max(0, Number(o.totalPrice || 0) - (discountByOrderId.get(o.id) || 0)), 0);

    // Kas Masuk Order di bulan ini (tetap nilai kotor) + potongan fee gateway Midtrans
    let cashOrderPayments = 0;
    let gatewayFeeInMonth = 0;
    receivables.forEach(r => {
        r.payments?.forEach(p => {
            if (inMonth(p.date)) {
                cashOrderPayments += Number(p.amount || 0);
                gatewayFeeInMonth += getPaymentGatewayFee(p);
            }
        });
    });

    // Pembelian bahan Lunas yang tercatat ke expenses
    const purchaseExpenseIds = new Set<number>();
    purchases.forEach(p => {
        if (p.expenseId) purchaseExpenseIds.add(p.expenseId);
    });

    // Daftar expenseId yang tertaut ke owner_transactions agar pelunasan gaji lintas bulan tidak double-count
    const linkedOwnerSalaryExpenseIds = new Set<number>();
    ownerTransactions.forEach(tx => {
        if (tx.type === 'salary_paid' && tx.linkedExpenseId) {
            linkedOwnerSalaryExpenseIds.add(tx.linkedExpenseId);
        }
    });

    let lunasMaterialPurchases = 0;
    let ownerSalaryPaidInExpenses = 0;
    let ownerSalaryUnlinkedInExpenses = 0;
    let otherOperationalExpenses = 0;
    let capexAssetPurchases = 0;

    expenses.forEach(e => {
        if (!inMonth(e.date)) return;
        const meta = expenseMetadata[e.id];
        if (meta?.purchaseId || purchaseExpenseIds.has(e.id) || isManualMaterialExpense(e)) {
            lunasMaterialPurchases += Number(e.amount || 0);
        } else if (e.category === 'Gaji Owner') {
            const amt = Number(e.amount || 0);
            ownerSalaryPaidInExpenses += amt;
            const isLinkedToOwnerTx = Boolean(meta?.ownerTxId || linkedOwnerSalaryExpenseIds.has(e.id));
            if (!isLinkedToOwnerTx) {
                ownerSalaryUnlinkedInExpenses += amt;
            }
        } else if (isCapexExpense(e)) {
            capexAssetPurchases += Number(e.amount || 0);
        } else {
            otherOperationalExpenses += Number(e.amount || 0);
        }
    });

    // Faktur Pembelian Kredit/Tempo di bulan ini (nilai total faktur, tidak peduli sudah lunas atau belum)
    const creditSupplierInvoices = supplierBills
        .filter(b => inMonth(b.date))
        .reduce((s, b) => s + Number(b.totalAmount || 0), 0);

    // Bunga Bank bulan ini
    let bankInterestInMonth = 0;
    let supplierCashPaidInMonth = 0;
    let bankCashPaidInMonth = 0;
    const isStoreOut = (src: string) => src === 'Kas Laci' || src === 'Transfer Bank' || src === 'Kas Dipegang Owner';

    supplierBills.forEach(b => {
        b.payments.forEach(p => {
            if (inMonth(p.date) && isStoreOut(p.fundingSource)) {
                supplierCashPaidInMonth += Number(p.amount || 0);
            }
        });
    });

    bankInstallments.forEach(inst => {
        inst.payments.forEach(p => {
            if (inMonth(p.date)) {
                bankInterestInMonth += Number(p.interestPaid || 0);
                if (isStoreOut(p.fundingSource)) {
                    bankCashPaidInMonth += Number(p.totalPaid || 0);
                }
            }
        });
    });

    // Akrual Gaji Owner diatribusikan ke bulan hak (owner_transactions.month), bukan tanggal bayar kas,
    // sehingga pelunasan gaji terhutang bulan lalu di bulan berikutnya tidak pernah double-counting.
    // Input manual kategori "Gaji Owner" yang tidak tertaut ke owner_transactions tetap dihitung sebagai fallback.
    const ownerSalaryUnpaidAccrued = Math.max(0, ownerSalaryAccruedForMonth - ownerSalaryPaidForMonth);
    const recognizedFromOwnerTx = Math.max(ownerSalaryPaidForMonth, ownerSalaryAccruedForMonth);
    const recognizedOwnerSalary = recognizedFromOwnerTx + ownerSalaryUnlinkedInExpenses;

    const totalAccrualCosts =
        lunasMaterialPurchases +
        creditSupplierInvoices +
        otherOperationalExpenses +
        recognizedOwnerSalary +
        bankInterestInMonth +
        gatewayFeeInMonth;

    const accrualNetProfit = accrualSales - totalAccrualCosts;

    const totalCashOutInMonth =
        lunasMaterialPurchases +
        otherOperationalExpenses +
        capexAssetPurchases +
        ownerSalaryPaidInExpenses +
        supplierCashPaidInMonth +
        bankCashPaidInMonth +
        gatewayFeeInMonth;

    const cashNetInMonth = cashOrderPayments - totalCashOutInMonth;

    return {
        month,
        accrualSales,
        cashOrderPayments,
        lunasMaterialPurchases,
        creditSupplierInvoices,
        otherOperationalExpenses,
        capexAssetPurchases,
        ownerSalaryPaidInExpenses,
        ownerSalaryUnlinkedInExpenses,
        ownerSalaryUnpaidAccrued,
        recognizedOwnerSalary,
        bankInterestInMonth,
        gatewayFeeInMonth,
        accrualNetProfit,
        cashNetInMonth,
    };
};

// --- RPC Saldo Kas Riil & Guardrail Anti-Minus ---

export interface ServerCashBalancesPayload {
    asOfDate: string;
    openingCash: number;
    cashDrawerPeriodStartDate: string;
    cashDrawerBalance: number;
    ownerHoldBalance: number;
    nonCashAccounts: StoreCashAccountItem[];
    totalBankBalance: number;
    totalStoreLiquidCash: number;
    unallocatedBankOutflowsGlobal?: number;
}

export const mergeServerCashSnapshot = (
    localSnapshot: StoreCashSnapshot,
    serverBalances?: ServerCashBalancesPayload | null
): StoreCashSnapshot => {
    if (!serverBalances) return localSnapshot;
    const nonCashAccounts = Array.isArray(serverBalances.nonCashAccounts)
        ? serverBalances.nonCashAccounts.map(a => ({
              id: String(a.id),
              name: String(a.name || ''),
              type: String(a.type || 'Transfer Bank'),
              balance: Number(a.balance || 0),
          }))
        : localSnapshot.nonCashAccounts;
    const cashDrawerBalance = Number(serverBalances.cashDrawerBalance ?? localSnapshot.cashDrawerBalance);
    const ownerHoldBalance = Number(serverBalances.ownerHoldBalance ?? localSnapshot.ownerHoldBalance);
    const totalBankBalance = Number(
        serverBalances.totalBankBalance ?? nonCashAccounts.reduce((s, a) => s + a.balance, 0)
    );
    const totalStoreLiquidCash = Number(
        serverBalances.totalStoreLiquidCash ?? (cashDrawerBalance + totalBankBalance + ownerHoldBalance)
    );
    return {
        ...localSnapshot,
        cashDrawerBalance,
        ownerHoldBalance,
        nonCashAccounts,
        totalBankBalance,
        totalStoreLiquidCash,
    };
};

const formatIdrPlain = (value: number): string =>
    new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(
        Math.round(Number(value || 0))
    );

export const NON_STORE_FUNDING_SOURCES = new Set<string>([
    'Uang Pribadi Owner',
    'Dana Owner',
    'Sistem Lama (Sudah Tercatat)',
]);

export const formatInsufficientCashMessage = (
    accountLabel: string,
    available: number,
    required: number
): string => {
    return `Nilai uang "${accountLabel}" tidak mencukupi (Saldo tersedia: ${formatIdrPlain(available)}, Dibutuhkan: ${formatIdrPlain(required)}). Silakan mutasikan dahulu atau konsultasikan ke Admin atau Owner.`;
};

export const formatInsufficientCashPrivateMessage = (accountLabel: string): string => {
    return `Saldo sumber dana "${accountLabel}" belum mencukupi untuk transaksi ini. Silakan periksa detail saldo di menu Arus Kas atau konsultasikan ke Admin/Owner.`;
};

export interface CashOutValidationInput {
    fundingSource: string;
    fundingAccountId?: string;
    fundingAccountName?: string;
    amount: number;
    previousOutflow?: {
        fundingSource?: string;
        fundingAccountId?: string;
        amount: number;
    };
    hideBalanceAmounts?: boolean;
}

export interface CashOutValidationResult {
    ok: boolean;
    isStoreCash: boolean;
    accountLabel: string;
    availableBalance: number;
    requiredAmount: number;
    message?: string;
}

export const getAvailableBalanceForSource = (
    snapshot: StoreCashSnapshot,
    fundingSource: string,
    fundingAccountId?: string,
    fundingAccountName?: string
): { isStoreCash: boolean; accountLabel: string; availableBalance: number; missingAccount: boolean } => {
    if (!fundingSource || NON_STORE_FUNDING_SOURCES.has(fundingSource)) {
        return {
            isStoreCash: false,
            accountLabel: fundingSource || 'Non-Kas Toko',
            availableBalance: Number.POSITIVE_INFINITY,
            missingAccount: false,
        };
    }

    if (fundingSource === 'Kas Laci') {
        return {
            isStoreCash: true,
            accountLabel: 'Tunai + Kas Awal (Kas Laci)',
            availableBalance: Number(snapshot.cashDrawerBalance || 0),
            missingAccount: false,
        };
    }

    if (fundingSource === 'Kas Dipegang Owner') {
        return {
            isStoreCash: true,
            accountLabel: OWNER_HOLD_ACCOUNT_NAME,
            availableBalance: Number(snapshot.ownerHoldBalance || 0),
            missingAccount: false,
        };
    }

    if (fundingSource === 'Transfer Bank') {
        if (!fundingAccountId) {
            return {
                isStoreCash: true,
                accountLabel: fundingAccountName || 'Rekening Bank / E-Wallet',
                availableBalance: 0,
                missingAccount: true,
            };
        }
        const matched = snapshot.nonCashAccounts.find(a => a.id === fundingAccountId);
        return {
            isStoreCash: true,
            accountLabel: matched?.name || fundingAccountName || 'Rekening Bank / E-Wallet',
            availableBalance: Number(matched?.balance || 0),
            missingAccount: false,
        };
    }

    return {
        isStoreCash: false,
        accountLabel: fundingSource,
        availableBalance: Number.POSITIVE_INFINITY,
        missingAccount: false,
    };
};

const getStoreAccountKey = (fundingSource?: string, fundingAccountId?: string): string | null => {
    if (!fundingSource || NON_STORE_FUNDING_SOURCES.has(fundingSource)) return null;
    if (fundingSource === 'Kas Laci') return 'KAS_LACI';
    if (fundingSource === 'Kas Dipegang Owner') return OWNER_HOLD_ACCOUNT_ID;
    if (fundingSource === 'Transfer Bank') return fundingAccountId ? `BANK:${fundingAccountId}` : null;
    return null;
};

/**
 * Validasi terpusat anti-minus untuk seluruh transaksi keluar kas toko.
 * - Transaksi masa lalu yang sudah minus tetap dibiarkan apa adanya.
 * - Transaksi baru / edit yang menambah beban keluar akan diblokir jika saldo akun < nominal.
 */
export const validateCashOutAvailability = (
    snapshot: StoreCashSnapshot,
    input: CashOutValidationInput
): CashOutValidationResult => {
    const amount = Number(input.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
        return {
            ok: true,
            isStoreCash: false,
            accountLabel: input.fundingSource,
            availableBalance: 0,
            requiredAmount: 0,
        };
    }

    const info = getAvailableBalanceForSource(
        snapshot,
        input.fundingSource,
        input.fundingAccountId,
        input.fundingAccountName
    );

    if (!info.isStoreCash) {
        return {
            ok: true,
            isStoreCash: false,
            accountLabel: info.accountLabel,
            availableBalance: info.availableBalance,
            requiredAmount: amount,
        };
    }

    if (info.missingAccount) {
        if (
            input.fundingSource === 'Transfer Bank' &&
            !input.fundingAccountId &&
            input.previousOutflow &&
            input.previousOutflow.fundingSource === 'Transfer Bank' &&
            !input.previousOutflow.fundingAccountId &&
            amount <= Number(input.previousOutflow.amount || 0)
        ) {
            return {
                ok: true,
                isStoreCash: true,
                accountLabel: info.accountLabel,
                availableBalance: info.availableBalance,
                requiredAmount: 0,
            };
        }
        return {
            ok: false,
            isStoreCash: true,
            accountLabel: info.accountLabel,
            availableBalance: 0,
            requiredAmount: amount,
            message: 'Pilih rekening Bank / QRIS / E-Wallet yang spesifik terlebih dahulu sebelum melanjutkan pembayaran.',
        };
    }

    // Penanganan Edit transaksi lama: jika akun sumber sama dan nominal tidak bertambah, tetap diizinkan
    let effectiveRequired = amount;
    if (input.previousOutflow) {
        const prevKey = getStoreAccountKey(
            input.previousOutflow.fundingSource,
            input.previousOutflow.fundingAccountId
        );
        const nextKey = getStoreAccountKey(input.fundingSource, input.fundingAccountId);
        if (prevKey && nextKey && prevKey === nextKey) {
            const deltaIncrease = amount - Number(input.previousOutflow.amount || 0);
            if (deltaIncrease <= 0) {
                return {
                    ok: true,
                    isStoreCash: true,
                    accountLabel: info.accountLabel,
                    availableBalance: info.availableBalance,
                    requiredAmount: 0,
                };
            }
            effectiveRequired = deltaIncrease;
        }
    }

    if (info.availableBalance + 0.001 < effectiveRequired) {
        return {
            ok: false,
            isStoreCash: true,
            accountLabel: info.accountLabel,
            availableBalance: info.availableBalance,
            requiredAmount: effectiveRequired,
            message: input.hideBalanceAmounts
                ? formatInsufficientCashPrivateMessage(info.accountLabel)
                : formatInsufficientCashMessage(info.accountLabel, info.availableBalance, effectiveRequired),
        };
    }

    return {
        ok: true,
        isStoreCash: true,
        accountLabel: info.accountLabel,
        availableBalance: info.availableBalance,
        requiredAmount: effectiveRequired,
    };
};

export const validateAccountTransferOut = (
    snapshot: StoreCashSnapshot,
    params: {
        fromAccountId?: string;
        fromAccountName?: string;
        amount: number;
        cashMethodIds: Set<string>;
    }
): CashOutValidationResult => {
    const amount = Number(params.amount || 0);
    if (!params.fromAccountId || !Number.isFinite(amount) || amount <= 0) {
        return {
            ok: true,
            isStoreCash: false,
            accountLabel: params.fromAccountName || '',
            availableBalance: 0,
            requiredAmount: 0,
        };
    }

    const isCash = params.cashMethodIds.has(params.fromAccountId) || params.fromAccountId === 'cash-drawer';
    if (isCash) {
        return validateCashOutAvailability(snapshot, {
            fundingSource: 'Kas Laci',
            amount,
        });
    }
    if (params.fromAccountId === OWNER_HOLD_ACCOUNT_ID) {
        return validateCashOutAvailability(snapshot, {
            fundingSource: 'Kas Dipegang Owner',
            amount,
        });
    }
    return validateCashOutAvailability(snapshot, {
        fundingSource: 'Transfer Bank',
        fundingAccountId: params.fromAccountId,
        fundingAccountName: params.fromAccountName,
        amount,
    });
};

// --- P2.3: Pemisahan Visibilitas DP, Order Dalam Proses, & Order Belum Diproses ---

export const isReceivableProductionDone = (r?: Pick<ReceivableItem, 'productionStatus'> | null): boolean => {
    if (!r) return false;
    return r.productionStatus === 'Telah Dikirim' || r.productionStatus === 'Data Lama';
};

export interface OrderRealizationBreakdown {
    /** Pembayaran kas masuk di periode untuk order yang sudah selesai dikirim / data lama */
    completedOrderPayments: number;
    /** Pembayaran kas masuk di periode (DP / bayar muka) untuk order yang belum dikirim/selesai produksi */
    inProgressOrderPayments: number;
    inProgressPaymentCount: number;
    /** Pembayaran kas masuk di periode untuk nota yang status pembayarannya masih Belum Lunas (DP / cicilan) */
    unpaidStatusDpPayments: number;
    /** Nilai order (allOrders) di periode yang sudah selesai dikirim */
    completedOrderValue: number;
    /** Nilai order (allOrders) di periode yang sudah masuk produksi namun belum selesai dikirim */
    inProgressOrderValue: number;
    inProgressOrderCount: number;
    /** Order di antrean Penjualan (unprocessedOrders) pada periode yang belum diproses ke produksi */
    unprocessedInPeriodCount: number;
    unprocessedInPeriodValue: number;
    /** Seluruh order aktif di antrean Penjualan (unprocessedOrders) saat ini */
    unprocessedActiveCount: number;
    unprocessedActiveValue: number;
}

export const computeOrderRealizationBreakdown = ({
    allOrders,
    unprocessedOrders = [],
    receivables,
    startDate,
    endDate,
}: {
    allOrders: SavedOrder[];
    unprocessedOrders?: SavedOrder[];
    receivables: ReceivableItem[];
    startDate: string;
    endDate: string;
}): OrderRealizationBreakdown => {
    const inRange = (d?: string) => !!d && d >= startDate && d <= endDate;
    const unprocessedIdSet = new Set(unprocessedOrders.map(o => o.id));
    const receivableById = new Map<string, ReceivableItem>();
    receivables.forEach(r => receivableById.set(r.id, r));

    let completedOrderPayments = 0;
    let inProgressOrderPayments = 0;
    let inProgressPaymentCount = 0;
    let unpaidStatusDpPayments = 0;

    receivables.forEach(r => {
        const done = isReceivableProductionDone(r);
        r.payments?.forEach(p => {
            if (!inRange(p.date)) return;
            const amt = Number(p.amount || 0);
            if (amt <= 0) return;
            if (r.paymentStatus !== 'Lunas') {
                unpaidStatusDpPayments += amt;
            }
            if (done) {
                completedOrderPayments += amt;
            } else {
                inProgressOrderPayments += amt;
                inProgressPaymentCount += 1;
            }
        });
    });

    let completedOrderValue = 0;
    let inProgressOrderValue = 0;
    let inProgressOrderCount = 0;
    let unprocessedInPeriodCount = 0;
    let unprocessedInPeriodValue = 0;

    allOrders.forEach(o => {
        if (!inRange(o.orderDate)) return;
        const r = receivableById.get(o.id);
        const netOrderVal = Math.max(0, Number(o.totalPrice || 0) - Number(r?.discount || 0));
        if (unprocessedIdSet.has(o.id)) {
            unprocessedInPeriodCount += 1;
            unprocessedInPeriodValue += netOrderVal;
        } else if (r && !isReceivableProductionDone(r)) {
            inProgressOrderCount += 1;
            inProgressOrderValue += netOrderVal;
        } else {
            completedOrderValue += netOrderVal;
        }
    });

    const unprocessedActiveCount = unprocessedOrders.length;
    const unprocessedActiveValue = unprocessedOrders.reduce((s, o) => s + Number(o.totalPrice || 0), 0);

    return {
        completedOrderPayments,
        inProgressOrderPayments,
        inProgressPaymentCount,
        unpaidStatusDpPayments,
        completedOrderValue,
        inProgressOrderValue,
        inProgressOrderCount,
        unprocessedInPeriodCount,
        unprocessedInPeriodValue,
        unprocessedActiveCount,
        unprocessedActiveValue,
    };
};

// --- P2.4: Peringatan Backdate Saldo Awal (Warning + Konfirmasi, bukan blokir keras) ---

export interface BackdateCheckResult {
    isBackdated: boolean;
    relation: 'before' | 'on' | 'after';
    referenceDate?: string;
    accountLabel: string;
    warningMessage: string;
}

export const checkBackdateAgainstOpening = ({
    txDate,
    fundingSource,
    fundingAccountId,
    fundingAccountName,
    cashDrawerState,
    accountBalancesMeta,
    paymentMethods = [],
}: {
    txDate: string;
    fundingSource?: string;
    fundingAccountId?: string;
    fundingAccountName?: string;
    cashDrawerState?: CashDrawerState;
    accountBalancesMeta?: Record<string, AccountBalanceMeta>;
    paymentMethods?: PaymentMethod[];
}): BackdateCheckResult => {
    const cleanResult: BackdateCheckResult = {
        isBackdated: false,
        relation: 'after',
        accountLabel: fundingAccountName || fundingSource || 'Kas',
        warningMessage: '',
    };
    if (!txDate) return cleanResult;
    if (fundingSource && NON_STORE_FUNDING_SOURCES.has(fundingSource)) return cleanResult;

    const cashMethodIds = new Set(paymentMethods.filter(m => m.type === 'Tunai').map(m => m.id));
    const isCashDrawer =
        fundingSource === 'Kas Laci' ||
        fundingAccountId === 'cash-drawer' ||
        (!!fundingAccountId && cashMethodIds.has(fundingAccountId));

    if (isCashDrawer) {
        const refDate = cashDrawerState?.periodStartDate;
        if (!refDate) return cleanResult;
        const hasSettledOnRef =
            Number(cashDrawerState?.settledCashInOnStartDate || 0) !== 0 ||
            Number(cashDrawerState?.settledCashOutOnStartDate || 0) !== 0 ||
            Number(cashDrawerState?.settledCashTransferInOnStartDate || 0) !== 0 ||
            Number(cashDrawerState?.settledCashTransferOutOnStartDate || 0) !== 0;
        const accountLabel = 'Kas Laci';
        if (txDate < refDate) {
            return {
                isBackdated: true,
                relation: 'before',
                referenceDate: refDate,
                accountLabel,
                warningMessage:
                    `Peringatan Tanggal Mundur (Backdate):\n` +
                    `Tanggal transaksi (${txDate}) berada SEBELUM tanggal mulai periode Kas Laci (${refDate}).\n` +
                    `Transaksi tetap tercatat di laporan historis, tetapi tidak akan mengubah saldo Kas Laci aktif saat ini.\n\n` +
                    `Lanjutkan simpan transaksi?`,
            };
        }
        if (txDate === refDate && hasSettledOnRef) {
            return {
                isBackdated: true,
                relation: 'on',
                referenceDate: refDate,
                accountLabel,
                warningMessage:
                    `Peringatan Batas Saldo Awal:\n` +
                    `Tanggal transaksi (${txDate}) tepat pada tanggal setoran/saldo awal Kas Laci (${refDate}).\n` +
                    `Pastikan transaksi ini belum termasuk pada saldo awal agar tidak terhitung ganda.\n\n` +
                    `Lanjutkan simpan transaksi?`,
            };
        }
        return cleanResult;
    }

    const targetAccountId =
        fundingSource === 'Kas Dipegang Owner' || fundingAccountId === OWNER_HOLD_ACCOUNT_ID
            ? OWNER_HOLD_ACCOUNT_ID
            : fundingAccountId;

    if (!targetAccountId || !accountBalancesMeta) return cleanResult;
    const meta = accountBalancesMeta[targetAccountId];
    const refDate = meta?.openingDate;
    if (!refDate) return cleanResult;

    const matchedMethod = paymentMethods.find(m => m.id === targetAccountId);
    const accountLabel =
        targetAccountId === OWNER_HOLD_ACCOUNT_ID
            ? OWNER_HOLD_ACCOUNT_NAME
            : targetAccountId === MIDTRANS_GATEWAY_ACCOUNT_ID
                ? MIDTRANS_GATEWAY_ACCOUNT_NAME
                : matchedMethod?.name || fundingAccountName || 'Rekening Bank / E-Wallet';

    if (txDate < refDate) {
        return {
            isBackdated: true,
            relation: 'before',
            referenceDate: refDate,
            accountLabel,
            warningMessage:
                `Peringatan Tanggal Mundur (Backdate):\n` +
                `Tanggal transaksi (${txDate}) berada SEBELUM tanggal saldo awal ${accountLabel} (${refDate}).\n` +
                `Transaksi tetap tercatat di laporan historis, tetapi tidak akan mengubah saldo aktif ${accountLabel}.\n\n` +
                `Lanjutkan simpan transaksi?`,
        };
    }

    if (txDate === refDate && Number(meta?.settledNetOnOpeningDate || 0) !== 0) {
        return {
            isBackdated: true,
            relation: 'on',
            referenceDate: refDate,
            accountLabel,
            warningMessage:
                `Peringatan Batas Saldo Awal:\n` +
                `Tanggal transaksi (${txDate}) tepat pada tanggal penetapan saldo awal ${accountLabel} (${refDate}).\n` +
                `Pastikan nominal ini belum masuk dalam saldo awal rekening agar saldo tidak terhitung ganda.\n\n` +
                `Lanjutkan simpan transaksi?`,
        };
    }

    return cleanResult;
};

