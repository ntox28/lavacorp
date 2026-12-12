import {
  type AccountBalanceMeta,
  type CashDrawerLog,
  type CashDrawerState,
  type CashTransferRecord,
  type CashTransferType,
  type OwnerMonthlyClosing,
  type Payment,
  type PaymentMethod,
} from '../types';
import {
  OWNER_HOLD_ACCOUNT_ID,
  OWNER_HOLD_ACCOUNT_NAME,
  NON_STORE_FUNDING_SOURCES,
  checkBackdateAgainstOpening,
  getUtcDateStr,
  type StoreCashSnapshot,
} from './cashFlowUtils';

export interface FinancialAuditMeta {
  reason?: string;
  warningAcknowledged?: string[];
}

export interface PeriodWarningContext {
  dates: string[];
  fundingSource?: string;
  fundingAccountId?: string;
  fundingAccountName?: string;
  previousFundingSource?: string;
  previousFundingAccountId?: string;
  previousFundingAccountName?: string;
  cashDrawerState?: CashDrawerState;
  cashDrawerLogs?: CashDrawerLog[];
  accountBalancesMeta?: Record<string, AccountBalanceMeta>;
  ownerMonthlyClosings?: OwnerMonthlyClosing[];
  paymentMethods?: PaymentMethod[];
}

const formatDisplayYmd = (ymd: string): string => {
  if (!ymd) return '-';
  const parts = ymd.slice(0, 10).split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const formatGuardIdr = (value: number): string =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(
    Math.round(Number(value || 0))
  );

const isCashDrawerSource = (
  fundingSource: string | undefined,
  fundingAccountId: string | undefined,
  paymentMethods: PaymentMethod[]
): boolean => {
  if (fundingSource === 'Kas Laci') return true;
  if (fundingAccountId === 'cash-drawer' || fundingAccountId === 'cash-default') return true;
  if (fundingAccountId) {
    return paymentMethods.some((m) => m.id === fundingAccountId && m.type === 'Tunai');
  }
  return false;
};

/**
 * Mendeteksi peringatan periode tertutup (Tutup Buku Owner, Setor Dana Laci, dan Cut-off Saldo Awal)
 * untuk menampilkan konfirmasi inline non-blokir saat koreksi transaksi keuangan.
 */
export const detectFinancialPeriodWarnings = (ctx: PeriodWarningContext): string[] => {
  const warnings: string[] = [];
  const seen = new Set<string>();
  const addWarning = (msg: string) => {
    if (msg && !seen.has(msg)) {
      seen.add(msg);
      warnings.push(msg);
    }
  };

  const methods = ctx.paymentMethods || [];
  const closedMonths = new Set(
    (ctx.ownerMonthlyClosings || [])
      .map((c) => (c.month || '').slice(0, 7))
      .filter(Boolean)
  );
  const setorLogs = (ctx.cashDrawerLogs || []).filter((l) => l.type === 'Setor');

  const uniqueDates = Array.from(
    new Set(ctx.dates.map((d) => String(d || '').slice(0, 10)).filter(Boolean))
  );

  const sourcesToCheck: Array<{
    label: string;
    fundingSource?: string;
    fundingAccountId?: string;
    fundingAccountName?: string;
  }> = [
    {
      label: 'Sumber Dana Baru',
      fundingSource: ctx.fundingSource,
      fundingAccountId: ctx.fundingAccountId,
      fundingAccountName: ctx.fundingAccountName,
    },
  ];

  if (
    ctx.previousFundingSource &&
    (ctx.previousFundingSource !== ctx.fundingSource ||
      (ctx.previousFundingAccountId || '') !== (ctx.fundingAccountId || ''))
  ) {
    sourcesToCheck.push({
      label: 'Sumber Dana Sebelumnya',
      fundingSource: ctx.previousFundingSource,
      fundingAccountId: ctx.previousFundingAccountId,
      fundingAccountName: ctx.previousFundingAccountName,
    });
  }

  uniqueDates.forEach((ymd) => {
    const ym = ymd.slice(0, 7);
    if (closedMonths.has(ym)) {
      addWarning(
        `Periode Tutup Buku Owner: bulan ${ym} sudah ditutup bukunya. Koreksi tetap dapat disimpan dan akan dicatat di log aktivitas.`
      );
    }

    sourcesToCheck.forEach((src) => {
      if (!src.fundingSource && !src.fundingAccountId) return;
      const backdate = checkBackdateAgainstOpening({
        txDate: ymd,
        fundingSource: src.fundingSource,
        fundingAccountId: src.fundingAccountId,
        fundingAccountName: src.fundingAccountName,
        cashDrawerState: ctx.cashDrawerState,
        accountBalancesMeta: ctx.accountBalancesMeta,
        paymentMethods: methods,
      });
      if (backdate.isBackdated) {
        const refLabel = backdate.referenceDate ? formatDisplayYmd(backdate.referenceDate) : '-';
        addWarning(
          `Batas Saldo Awal (${backdate.accountLabel} · ${src.label}): tanggal ${formatDisplayYmd(ymd)} berada pada/sebelum tanggal cut-off ${refLabel}.`
        );
      } else if (isCashDrawerSource(src.fundingSource, src.fundingAccountId, methods)) {
        const coveredSetor = setorLogs.find(
          (log) => log.periodEndDate && ymd <= log.periodEndDate
        );
        if (coveredSetor) {
          addWarning(
            `Periode Setor Dana Laci (${src.label}): tanggal ${formatDisplayYmd(ymd)} sudah tercakup riwayat setor laci s/d ${formatDisplayYmd(coveredSetor.periodEndDate)}.`
          );
        }
      }
    });
  });

  return warnings;
};

export interface BalanceGuardResult {
  ok: boolean;
  accountLabel?: string;
  availableBalance?: number;
  requiredAmount?: number;
  message?: string;
}

/**
 * Mengecek apakah tanggal transaksi termasuk dalam periode saldo berjalan aktif akun terkait
 * (sesuai batas periodStartDate Kas Laci dan openingDate rekening non-tunai / Owner Hold).
 */
export const isTxInActiveBalancePeriod = ({
  txDate,
  fundingSource,
  fundingAccountId,
  cashDrawerState,
  accountBalancesMeta,
  paymentMethods = [],
  todayYmd = getUtcDateStr(),
}: {
  txDate?: string;
  fundingSource?: string;
  fundingAccountId?: string;
  cashDrawerState?: CashDrawerState;
  accountBalancesMeta?: Record<string, AccountBalanceMeta>;
  paymentMethods?: PaymentMethod[];
  todayYmd?: string;
}): boolean => {
  const ymd = String(txDate || '').slice(0, 10);
  if (!ymd || ymd > todayYmd) return false;
  if (fundingSource && NON_STORE_FUNDING_SOURCES.has(fundingSource)) return false;

  if (isCashDrawerSource(fundingSource, fundingAccountId, paymentMethods)) {
    const startDate = cashDrawerState?.periodStartDate || todayYmd;
    return ymd >= startDate;
  }

  const targetAccountId =
    fundingSource === 'Kas Dipegang Owner' || fundingAccountId === OWNER_HOLD_ACCOUNT_ID
      ? OWNER_HOLD_ACCOUNT_ID
      : fundingAccountId;
  if (!targetAccountId) return true;
  const openDate = accountBalancesMeta?.[targetAccountId]?.openingDate;
  if (!openDate) return true;
  return ymd >= openDate;
};

/**
 * Jika transaksi keluar lama berada di luar periode cut-off (belum memotong saldo berjalan)
 * lalu digeser ke periode aktif yang memotong saldo berjalan, kompensasi previousOutflow
 * tidak boleh diberikan agar kecukupan saldo tetap divalidasi penuh.
 */
export const resolveEffectivePreviousOutflow = (params: {
  previousOutflow?: {
    fundingSource?: string;
    fundingAccountId?: string;
    amount: number;
    date?: string;
  };
  nextDate?: string;
  nextFundingSource: string;
  nextFundingAccountId?: string;
  cashDrawerState?: CashDrawerState;
  accountBalancesMeta?: Record<string, AccountBalanceMeta>;
  paymentMethods?: PaymentMethod[];
}): { fundingSource?: string; fundingAccountId?: string; amount: number } | undefined => {
  const prev = params.previousOutflow;
  if (!prev) return undefined;
  if (prev.date) {
    const prevInActive = isTxInActiveBalancePeriod({
      txDate: prev.date,
      fundingSource: prev.fundingSource,
      fundingAccountId: prev.fundingAccountId,
      cashDrawerState: params.cashDrawerState,
      accountBalancesMeta: params.accountBalancesMeta,
      paymentMethods: params.paymentMethods,
    });
    const nextInActive = params.nextDate
      ? isTxInActiveBalancePeriod({
          txDate: params.nextDate,
          fundingSource: params.nextFundingSource,
          fundingAccountId: params.nextFundingAccountId,
          cashDrawerState: params.cashDrawerState,
          accountBalancesMeta: params.accountBalancesMeta,
          paymentMethods: params.paymentMethods,
        })
      : true;
    if (!prevInActive && nextInActive) {
      return undefined;
    }
  }
  return {
    fundingSource: prev.fundingSource,
    fundingAccountId: prev.fundingAccountId,
    amount: prev.amount,
  };
};

/**
 * Validasi anti-minus tegas untuk koreksi pembayaran Lunas (Receivables):
 * memblokir jika memindahkan/mengurangi dana masuk dari akun yang saldo aktifnya < nominal ditarik.
 */
export const validateReceivablePaymentsBalanceImpact = ({
  snapshot,
  existingPayments,
  nextPayments,
  paymentMethods,
  cashDrawerState,
  accountBalancesMeta,
  todayYmd = getUtcDateStr(),
}: {
  snapshot: StoreCashSnapshot;
  existingPayments: Payment[];
  nextPayments: Payment[];
  paymentMethods: PaymentMethod[];
  cashDrawerState?: CashDrawerState;
  accountBalancesMeta?: Record<string, AccountBalanceMeta>;
  todayYmd?: string;
}): BalanceGuardResult => {
  const effectiveMethods: PaymentMethod[] =
    paymentMethods.length > 0
      ? paymentMethods
      : [{ id: 'cash-default', name: 'Tunai', type: 'Tunai', details: 'Pembayaran tunai di kasir' }];
  const cashMethodIds = new Set(effectiveMethods.filter((m) => m.type === 'Tunai').map((m) => m.id));

  const isCashPayment = (p: Payment): boolean => {
    if (p.methodId && (cashMethodIds.has(p.methodId) || p.methodId === 'cash-drawer' || p.methodId === 'cash-default')) {
      return true;
    }
    if (p.methodName) {
      const lower = p.methodName.toLowerCase();
      if (lower.includes('tunai') || lower.includes('cash')) return true;
    }
    return !p.methodId && !p.methodName;
  };

  const resolveBucket = (p: Payment): { key: string; label: string; isCash: boolean; accountId?: string } | null => {
    if (isCashPayment(p)) {
      return { key: '__cash_drawer__', label: 'Tunai + Kas Awal (Kas Laci)', isCash: true };
    }
    let matchedId: string | undefined;
    if (p.methodId && effectiveMethods.some((m) => m.id === p.methodId)) {
      matchedId = p.methodId;
    } else if (p.methodName) {
      matchedId = effectiveMethods.find((m) => m.name.toLowerCase() === p.methodName.toLowerCase())?.id;
    }
    if (!matchedId) return null;
    const snapAcc = snapshot.nonCashAccounts.find((a) => a.id === matchedId);
    if (!snapAcc) return null;
    return { key: matchedId, label: snapAcc.name || p.methodName || 'Rekening', isCash: false, accountId: matchedId };
  };

  const oldByBucket = new Map<string, number>();
  const newByBucket = new Map<string, number>();
  const labels = new Map<string, string>();

  const accumulate = (list: Payment[], targetMap: Map<string, number>) => {
    list.forEach((p) => {
      const amt = Number(p.amount || 0);
      if (!Number.isFinite(amt) || amt === 0) return;
      const bucket = resolveBucket(p);
      if (!bucket) return;
      const inActive = isTxInActiveBalancePeriod({
        txDate: p.date,
        fundingSource: bucket.isCash ? 'Kas Laci' : 'Transfer Bank',
        fundingAccountId: bucket.accountId,
        cashDrawerState,
        accountBalancesMeta,
        paymentMethods: effectiveMethods,
        todayYmd,
      });
      if (!inActive) return;
      targetMap.set(bucket.key, (targetMap.get(bucket.key) || 0) + amt);
      labels.set(bucket.key, bucket.label);
    });
  };

  accumulate(existingPayments, oldByBucket);
  accumulate(nextPayments, newByBucket);

  const allKeys = new Set([...oldByBucket.keys(), ...newByBucket.keys()]);
  for (const key of allKeys) {
    const delta = (newByBucket.get(key) || 0) - (oldByBucket.get(key) || 0);
    if (delta < -0.001) {
      const requiredAmount = Math.abs(delta);
      const currentBal =
        key === '__cash_drawer__'
          ? Number(snapshot.cashDrawerBalance || 0)
          : Number(snapshot.nonCashAccounts.find((a) => a.id === key)?.balance ?? 0);
      if (currentBal + 0.001 < requiredAmount) {
        const accountLabel = labels.get(key) || 'Akun Pembayaran';
        return {
          ok: false,
          accountLabel,
          availableBalance: currentBal,
          requiredAmount,
          message: `Saldo "${accountLabel}" tidak cukup (tersedia ${formatGuardIdr(currentBal)}, dipindah ${formatGuardIdr(requiredAmount)}); koreksi ditolak agar tidak minus.`,
        };
      }
    }
  }

  return { ok: true };
};

/**
 * Validasi anti-minus tegas untuk koreksi tujuan Setor Dana Laci:
 * memblokir jika memindahkan setoran keluar dari Kas Dipegang Owner / Rekening Bank
 * saat saldo akun penerima sebelumnya < nominal setoran.
 */
export const validateSetorLogEditBalanceImpact = ({
  snapshot,
  log,
  nextDepositMode,
  nextDepositToAccountId,
  accountBalancesMeta,
  paymentMethods = [],
  todayYmd = getUtcDateStr(),
}: {
  snapshot: StoreCashSnapshot;
  log: CashDrawerLog;
  nextDepositMode: 'owner_hold' | 'bank_account' | 'owner_prive';
  nextDepositToAccountId?: string;
  accountBalancesMeta?: Record<string, AccountBalanceMeta>;
  paymentMethods?: PaymentMethod[];
  todayYmd?: string;
}): BalanceGuardResult => {
  const depositAmount = Number(log.depositAmount || 0);
  if (log.type !== 'Setor' || depositAmount <= 0) return { ok: true };

  const oldMode: 'owner_hold' | 'bank_account' | 'owner_prive' =
    log.depositMode === 'owner_hold' || log.depositToAccountId === OWNER_HOLD_ACCOUNT_ID
      ? 'owner_hold'
      : log.depositMode === 'bank_account' || (!log.depositMode && Boolean(log.depositToAccountId))
      ? 'bank_account'
      : 'owner_prive';

  const oldDestId =
    oldMode === 'owner_hold'
      ? OWNER_HOLD_ACCOUNT_ID
      : oldMode === 'bank_account'
      ? log.depositToAccountId
      : undefined;
  const newDestId =
    nextDepositMode === 'owner_hold'
      ? OWNER_HOLD_ACCOUNT_ID
      : nextDepositMode === 'bank_account'
      ? nextDepositToAccountId
      : undefined;

  if (!oldDestId || oldDestId === newDestId) return { ok: true };

  const logDate = log.timestamp ? getUtcDateStr(new Date(log.timestamp)) : log.periodEndDate;
  const inActive = isTxInActiveBalancePeriod({
    txDate: logDate,
    fundingSource: oldMode === 'owner_hold' ? 'Kas Dipegang Owner' : 'Transfer Bank',
    fundingAccountId: oldDestId,
    accountBalancesMeta,
    paymentMethods,
    todayYmd,
  });
  if (!inActive) return { ok: true };

  if (oldMode === 'owner_hold') {
    const currentBal = Number(snapshot.ownerHoldBalance || 0);
    if (currentBal + 0.001 < depositAmount) {
      return {
        ok: false,
        accountLabel: OWNER_HOLD_ACCOUNT_NAME,
        availableBalance: currentBal,
        requiredAmount: depositAmount,
        message: `Saldo "${OWNER_HOLD_ACCOUNT_NAME}" tidak cukup (tersedia ${formatGuardIdr(currentBal)}, ditarik ${formatGuardIdr(depositAmount)}); koreksi ditolak agar tidak minus.`,
      };
    }
  } else {
    const oldAcc = snapshot.nonCashAccounts.find((a) => a.id === oldDestId);
    if (oldAcc) {
      const currentBal = Number(oldAcc.balance || 0);
      if (currentBal + 0.001 < depositAmount) {
        const accountLabel = log.depositToAccountName || oldAcc.name || 'Rekening Tujuan Sebelumnya';
        return {
          ok: false,
          accountLabel,
          availableBalance: currentBal,
          requiredAmount: depositAmount,
          message: `Saldo "${accountLabel}" tidak cukup (tersedia ${formatGuardIdr(currentBal)}, ditarik ${formatGuardIdr(depositAmount)}); koreksi ditolak agar tidak minus.`,
        };
      }
    }
  }

  return { ok: true };
};

/**
 * Validasi anti-minus tegas untuk Edit Mutasi Kas (cash_transfers):
 * menghitung delta bersih per akun dari mutasi lama ke mutasi baru sehingga secara atomik
 * melindungi akun asal baru, akun tujuan lama, kasus tukar arah (A->B jadi B->A),
 * dan pergeseran tanggal melewati cut-off saldo awal.
 */
export const validateCashTransferEditBalanceImpact = ({
  snapshot,
  oldTransfer,
  nextTransfer,
  paymentMethods,
  cashMethodIds,
  cashDrawerState,
  accountBalancesMeta,
  todayYmd = getUtcDateStr(),
}: {
  snapshot: StoreCashSnapshot;
  oldTransfer: CashTransferRecord;
  nextTransfer: {
    date: string;
    transferType: CashTransferType;
    fromAccountId?: string;
    fromAccountName?: string;
    toAccountId?: string;
    toAccountName?: string;
    amount: number;
    adminFee?: number;
    netAmount?: number;
  };
  paymentMethods: PaymentMethod[];
  cashMethodIds: Set<string>;
  cashDrawerState?: CashDrawerState;
  accountBalancesMeta?: Record<string, AccountBalanceMeta>;
  todayYmd?: string;
}): BalanceGuardResult => {
  const resolveBucket = (accId?: string, accName?: string): { key: string; label: string; fundingSource: string; accountId?: string } | null => {
    if (!accId) return null;
    if (cashMethodIds.has(accId) || accId === 'cash-drawer' || accId === 'cash-default') {
      return { key: '__cash_drawer__', label: 'Tunai + Kas Awal (Kas Laci)', fundingSource: 'Kas Laci' };
    }
    if (accId === OWNER_HOLD_ACCOUNT_ID) {
      return {
        key: OWNER_HOLD_ACCOUNT_ID,
        label: OWNER_HOLD_ACCOUNT_NAME,
        fundingSource: 'Kas Dipegang Owner',
        accountId: OWNER_HOLD_ACCOUNT_ID,
      };
    }
    const snapAcc = snapshot.nonCashAccounts.find((a) => a.id === accId);
    if (!snapAcc) return null;
    return {
      key: accId,
      label: snapAcc.name || accName || 'Rekening Usaha',
      fundingSource: 'Transfer Bank',
      accountId: accId,
    };
  };

  const oldEffect = new Map<string, number>();
  const newEffect = new Map<string, number>();
  const labels = new Map<string, string>();

  const applyTransfer = (
    trf: {
      date: string;
      transferType: CashTransferType;
      fromAccountId?: string;
      fromAccountName?: string;
      toAccountId?: string;
      toAccountName?: string;
      amount: number;
      adminFee?: number;
      netAmount?: number;
    },
    targetMap: Map<string, number>
  ) => {
    const gross = Number(trf.amount || 0);
    const fee = trf.transferType === 'Pindah Akun' ? Math.max(0, Number(trf.adminFee || 0)) : 0;
    const netIn =
      trf.transferType === 'Pindah Akun'
        ? Number(trf.netAmount ?? Math.max(0, gross - fee))
        : gross;

    if (trf.transferType !== 'Suntik Modal' && trf.fromAccountId && gross > 0) {
      const fromBucket = resolveBucket(trf.fromAccountId, trf.fromAccountName);
      if (
        fromBucket &&
        isTxInActiveBalancePeriod({
          txDate: trf.date,
          fundingSource: fromBucket.fundingSource,
          fundingAccountId: fromBucket.accountId,
          cashDrawerState,
          accountBalancesMeta,
          paymentMethods,
          todayYmd,
        })
      ) {
        targetMap.set(fromBucket.key, (targetMap.get(fromBucket.key) || 0) - gross);
        labels.set(fromBucket.key, fromBucket.label);
      }
    }

    if (trf.transferType !== 'Tarik Owner' && trf.toAccountId && netIn > 0) {
      const toBucket = resolveBucket(trf.toAccountId, trf.toAccountName);
      if (
        toBucket &&
        isTxInActiveBalancePeriod({
          txDate: trf.date,
          fundingSource: toBucket.fundingSource,
          fundingAccountId: toBucket.accountId,
          cashDrawerState,
          accountBalancesMeta,
          paymentMethods,
          todayYmd,
        })
      ) {
        targetMap.set(toBucket.key, (targetMap.get(toBucket.key) || 0) + netIn);
        labels.set(toBucket.key, toBucket.label);
      }
    }
  };

  applyTransfer(oldTransfer, oldEffect);
  applyTransfer(nextTransfer, newEffect);

  const allKeys = new Set([...oldEffect.keys(), ...newEffect.keys()]);
  for (const key of allKeys) {
    const delta = (newEffect.get(key) || 0) - (oldEffect.get(key) || 0);
    if (delta < -0.001) {
      const requiredAmount = Math.abs(delta);
      const currentBal =
        key === '__cash_drawer__'
          ? Number(snapshot.cashDrawerBalance || 0)
          : key === OWNER_HOLD_ACCOUNT_ID
          ? Number(snapshot.ownerHoldBalance || 0)
          : Number(snapshot.nonCashAccounts.find((a) => a.id === key)?.balance ?? 0);
      if (currentBal + 0.001 < requiredAmount) {
        const accountLabel = labels.get(key) || 'Akun Kas/Bank';
        return {
          ok: false,
          accountLabel,
          availableBalance: currentBal,
          requiredAmount,
          message: `Saldo "${accountLabel}" tidak cukup (tersedia ${formatGuardIdr(currentBal)}, dampak keluar ${formatGuardIdr(requiredAmount)}); mutasi ditolak agar tidak minus.`,
        };
      }
    }
  }

  return { ok: true };
};

