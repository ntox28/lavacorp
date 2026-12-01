import { type BankInstallment, type BankInstallmentPayment, type BankInstallmentType } from '../types';

export interface FlatLoanPreviewMetrics {
  principal: number;
  tenorMonths: number;
  monthlyInstallment: number;
  totalPayback: number;
  totalEstimatedInterest: number;
  avgPrincipalPerMonth: number;
  avgInterestPerMonth: number;
  isMonthlyBelowPrincipal: boolean;
  estimatedEndYm: string | null;
}

export type InstallmentSlotStatus =
  | 'prior_paid'
  | 'paid'
  | 'missed_past'
  | 'overdue_current'
  | 'due_soon'
  | 'upcoming';

export interface BankInstallmentSlot {
  installmentNumber: number;
  ym: string; // YYYY-MM
  monthLabel: string; // e.g. "Okt 2026"
  dueDate: string; // YYYY-MM-DD
  status: InstallmentSlotStatus;
  payment?: BankInstallmentPayment;
  expectedTotal?: number;
  expectedPrincipal: number;
  expectedInterest?: number;
}

export interface BankInstallmentScheduleInfo {
  installmentType: BankInstallmentType;
  tenorMonths: number | null;
  priorPaidCount: number;
  recordedPaidCount: number;
  totalPaidCount: number;
  remainingCount: number | null;
  dueDayOfMonth: number | null;
  estimatedEndYm: string | null;
  estimatedEndLabel: string | null;
  totalPaybackPlanned: number | null;
  totalEstimatedInterest: number | null;
  avgPrincipalPerMonth: number | null;
  avgInterestPerMonth: number | null;
  estimatedMonthlyCommitment: number;
  slots: BankInstallmentSlot[];
  missedPastSlots: BankInstallmentSlot[];
  overdueSlots: BankInstallmentSlot[];
  dueSoonSlot: BankInstallmentSlot | null;
  nextUnpaidSlot: BankInstallmentSlot | null;
  computedNextDueDate: string | null;
  hasSchedule: boolean;
  isOverdue: boolean;
  overdueCyclesCount: number;
  missedMonthLabels: string[];
  suggestedNextPayment: {
    installmentPeriod?: string;
    installmentNumber?: number;
    totalPaid: number | '';
    principalPaid: number | '';
    interestPaid: number;
    nextDueDate: string;
    notes: string;
  };
}

export interface BankMonthlyCommitmentSummary {
  activeCount: number;
  totalRemainingPrincipal: number;
  flatMonthlyCommitment: number;
  flexibleEstimatedMonthly: number;
  totalMonthlyCommitment: number;
  overdueInstallments: Array<{
    installment: BankInstallment;
    schedule: BankInstallmentScheduleInfo;
    missedCount: number;
    missedMonthLabels: string[];
    estimatedDueAmount: number;
    dueDate: string;
  }>;
  dueSoonInstallments: Array<{
    installment: BankInstallment;
    schedule: BankInstallmentScheduleInfo;
    dueDate: string;
    estimatedAmount: number;
  }>;
  totalOverdueEstimatedAmount: number;
}

const MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export const getTodayWibYmd = (now: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find(p => p.type === 'year')?.value || '2026';
  const m = parts.find(p => p.type === 'month')?.value || '01';
  const d = parts.find(p => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
};

export const formatYmShortId = (ym: string): string => {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const year = Number(ym.slice(0, 4));
  const monthIdx = Number(ym.slice(5, 7)) - 1;
  return `${MONTH_SHORT_ID[monthIdx] || ym.slice(5, 7)} ${year}`;
};

export const addMonthsToYm = (ym: string, offset: number): string => {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7)) - 1;
  const totalMonths = y * 12 + m + offset;
  const targetY = Math.floor(totalMonths / 12);
  const targetM = ((totalMonths % 12) + 12) % 12;
  return `${String(targetY).padStart(4, '0')}-${String(targetM + 1).padStart(2, '0')}`;
};

export const buildDueDateForYm = (ym: string, dayOfMonth: number): string => {
  if (!/^\d{4}-\d{2}$/.test(ym)) return '';
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const safeDay = Math.max(1, Math.min(lastDay, Math.floor(dayOfMonth || 1)));
  return `${ym}-${String(safeDay).padStart(2, '0')}`;
};

export const addDaysToYmdSimple = (ymd: string, days: number): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
};

export const computeFlatLoanMetrics = (params: {
  principal: number;
  tenorMonths: number;
  monthlyInstallment: number;
  startDate?: string;
}): FlatLoanPreviewMetrics | null => {
  const principal = Math.max(0, Number(params.principal || 0));
  const tenorMonths = Math.max(0, Math.floor(Number(params.tenorMonths || 0)));
  const monthlyInstallment = Math.max(0, Number(params.monthlyInstallment || 0));
  if (principal <= 0 || tenorMonths <= 0 || monthlyInstallment <= 0) return null;

  const totalPayback = monthlyInstallment * tenorMonths;
  const totalEstimatedInterest = Math.max(0, totalPayback - principal);
  const avgPrincipalPerMonth = Math.round(principal / tenorMonths);
  const avgInterestPerMonth = Math.max(0, monthlyInstallment - avgPrincipalPerMonth);
  const startYm = params.startDate && /^\d{4}-\d{2}-\d{2}$/.test(params.startDate)
    ? params.startDate.slice(0, 7)
    : null;

  return {
    principal,
    tenorMonths,
    monthlyInstallment,
    totalPayback,
    totalEstimatedInterest,
    avgPrincipalPerMonth,
    avgInterestPerMonth,
    isMonthlyBelowPrincipal: totalPayback < principal,
    estimatedEndYm: startYm ? addMonthsToYm(startYm, tenorMonths - 1) : null,
  };
};

export const computeBankInstallmentSchedule = (
  inst: BankInstallment,
  todayYmd: string = getTodayWibYmd()
): BankInstallmentScheduleInfo => {
  const installmentType: BankInstallmentType = inst.installmentType === 'flat' ? 'flat' : 'flexible';
  const creditLimit = Math.max(0, Number(inst.creditLimit || 0));
  const remainingPrincipal = Math.max(0, Number(inst.remainingPrincipal || 0));
  const tenorMonths = inst.tenorMonths && inst.tenorMonths > 0 ? Math.floor(inst.tenorMonths) : null;
  const priorPaidCount = Math.max(0, Math.floor(Number(inst.priorPaidCount || 0)));
  const recordedPaidCount = inst.payments.length;
  const totalPaidCount = priorPaidCount + recordedPaidCount;
  const remainingCount = tenorMonths !== null ? Math.max(0, tenorMonths - totalPaidCount) : null;
  const monthlyInstallment =
    inst.monthlyInstallment && inst.monthlyInstallment > 0 ? Number(inst.monthlyInstallment) : null;

  const parsedDueDay =
    inst.dueDayOfMonth && inst.dueDayOfMonth > 0
      ? Math.min(31, Math.floor(inst.dueDayOfMonth))
      : inst.startDate && /^\d{4}-\d{2}-\d{2}$/.test(inst.startDate)
      ? Number(inst.startDate.slice(8, 10))
      : inst.nextDueDate && /^\d{4}-\d{2}-\d{2}$/.test(inst.nextDueDate)
      ? Number(inst.nextDueDate.slice(8, 10))
      : null;

  const startYm =
    inst.startDate && /^\d{4}-\d{2}-\d{2}$/.test(inst.startDate) ? inst.startDate.slice(0, 7) : null;

  const flatPreview =
    installmentType === 'flat' && tenorMonths && monthlyInstallment
      ? computeFlatLoanMetrics({
          principal: creditLimit > 0 ? creditLimit : remainingPrincipal,
          tenorMonths,
          monthlyInstallment,
          startDate: inst.startDate,
        })
      : null;

  const avgPrincipalPerMonth =
    flatPreview?.avgPrincipalPerMonth ??
    (tenorMonths && creditLimit > 0 ? Math.round(creditLimit / tenorMonths) : null);
  const avgInterestPerMonth = flatPreview ? flatPreview.avgInterestPerMonth : null;

  // Estimated monthly cash commitment
  const sortedPaymentsAsc = [...inst.payments].sort((a, b) => a.date.localeCompare(b.date));
  const latestPayment = sortedPaymentsAsc[sortedPaymentsAsc.length - 1];
  const estimatedMonthlyCommitment =
    inst.status === 'Lunas' || remainingPrincipal <= 0
      ? 0
      : installmentType === 'flat' && monthlyInstallment
      ? monthlyInstallment
      : latestPayment && latestPayment.totalPaid > 0
      ? Number(latestPayment.totalPaid)
      : avgPrincipalPerMonth || 0;

  const currentYm = todayYmd.slice(0, 7);
  const dueSoonLimitYmd = addDaysToYmdSimple(todayYmd, 14);

  const slots: BankInstallmentSlot[] = [];
  const hasSchedule = Boolean(startYm && tenorMonths && tenorMonths > 0 && parsedDueDay);

  if (hasSchedule && startYm && tenorMonths && parsedDueDay) {
    const usedPaymentIds = new Set<string>();
    const paymentForSlot = new Map<number, BankInstallmentPayment>();

    // Pass 1: Match explicitly tagged payments (by installmentNumber or installmentPeriod)
    for (let i = 1; i <= tenorMonths; i++) {
      if (i <= priorPaidCount) continue;
      const slotYm = addMonthsToYm(startYm, i - 1);
      const matched = sortedPaymentsAsc.find(
        p =>
          !usedPaymentIds.has(p.id) &&
          ((p.installmentNumber !== undefined && p.installmentNumber === i) ||
            (p.installmentPeriod && p.installmentPeriod === slotYm))
      );
      if (matched) {
        paymentForSlot.set(i, matched);
        usedPaymentIds.add(matched.id);
      }
    }

    // Pass 2: Match untagged legacy/manual payments sequentially to earliest open slot after priorPaidCount
    const remainingPayments = sortedPaymentsAsc.filter(p => !usedPaymentIds.has(p.id));
    let payIdx = 0;
    for (let i = 1; i <= tenorMonths && payIdx < remainingPayments.length; i++) {
      if (i <= priorPaidCount || paymentForSlot.has(i)) continue;
      paymentForSlot.set(i, remainingPayments[payIdx++]);
    }

    for (let i = 1; i <= tenorMonths; i++) {
      const ym = addMonthsToYm(startYm, i - 1);
      const dueDate = buildDueDateForYm(ym, parsedDueDay);
      const payment = paymentForSlot.get(i);
      const isLastInstallment = i === tenorMonths;
      const basePrincipal = avgPrincipalPerMonth ?? 0;
      const expectedPrincipal = isLastInstallment
        ? Math.max(0, creditLimit - basePrincipal * Math.max(0, tenorMonths - 1))
        : basePrincipal;
      const expectedTotal =
        installmentType === 'flat' && monthlyInstallment ? monthlyInstallment : undefined;
      const expectedInterest =
        expectedTotal !== undefined ? Math.max(0, expectedTotal - expectedPrincipal) : undefined;

      let status: InstallmentSlotStatus;
      if (i <= priorPaidCount) {
        status = 'prior_paid';
      } else if (payment || inst.status === 'Lunas' || remainingPrincipal <= 0) {
        status = payment ? 'paid' : 'prior_paid';
      } else if (dueDate < todayYmd) {
        status = ym < currentYm ? 'missed_past' : 'overdue_current';
      } else if (dueDate <= dueSoonLimitYmd) {
        status = 'due_soon';
      } else {
        status = 'upcoming';
      }

      slots.push({
        installmentNumber: i,
        ym,
        monthLabel: formatYmShortId(ym),
        dueDate,
        status,
        payment,
        expectedTotal,
        expectedPrincipal,
        expectedInterest,
      });
    }
  }

  const missedPastSlots = slots.filter(s => s.status === 'missed_past');
  const overdueSlots = slots.filter(s => s.status === 'missed_past' || s.status === 'overdue_current');
  const dueSoonSlot = slots.find(s => s.status === 'due_soon') || null;
  const nextUnpaidSlot =
    slots.find(
      s =>
        s.status === 'missed_past' ||
        s.status === 'overdue_current' ||
        s.status === 'due_soon' ||
        s.status === 'upcoming'
    ) || null;

  // Fallback overdue detection when no startDate+tenorMonths schedule exists
  let fallbackMissedLabels: string[] = [];
  let fallbackOverdue = false;
  let fallbackDueSoon = false;

  if (!hasSchedule && inst.status === 'Aktif' && remainingPrincipal > 0 && inst.nextDueDate) {
    if (inst.nextDueDate < todayYmd) {
      fallbackOverdue = true;
      const anchorDay = parsedDueDay || Number(inst.nextDueDate.slice(8, 10)) || 1;
      let cursorYm = inst.nextDueDate.slice(0, 7);
      let guard = 0;
      while (guard < 24) {
        const checkDate = buildDueDateForYm(cursorYm, anchorDay);
        if (checkDate >= todayYmd) break;
        fallbackMissedLabels.push(formatYmShortId(cursorYm));
        cursorYm = addMonthsToYm(cursorYm, 1);
        guard++;
      }
      if (fallbackMissedLabels.length === 0) {
        fallbackMissedLabels = [formatYmShortId(inst.nextDueDate.slice(0, 7))];
      }
    } else if (inst.nextDueDate <= dueSoonLimitYmd) {
      fallbackDueSoon = true;
    }
  }

  const isOverdue =
    inst.status === 'Aktif' &&
    remainingPrincipal > 0 &&
    (hasSchedule ? overdueSlots.length > 0 : fallbackOverdue);

  const overdueCyclesCount =
    inst.status === 'Aktif' && remainingPrincipal > 0
      ? hasSchedule
        ? overdueSlots.length
        : fallbackMissedLabels.length
      : 0;

  const missedMonthLabels = hasSchedule
    ? overdueSlots.map(s => s.monthLabel)
    : fallbackMissedLabels;

  const computedNextDueDate =
    inst.status === 'Lunas' || remainingPrincipal <= 0
      ? null
      : nextUnpaidSlot?.dueDate || inst.nextDueDate || null;

  // Prepare prefilled suggestion for the next payment ("1-Klik Semi-Otomatis")
  const nextIdxAfterPay = nextUnpaidSlot
    ? slots.findIndex(s => s.installmentNumber === nextUnpaidSlot.installmentNumber) + 1
    : -1;
  const followingSlot =
    nextIdxAfterPay > 0 && nextIdxAfterPay < slots.length ? slots[nextIdxAfterPay] : null;

  let suggestedNextDue = '';
  if (followingSlot) {
    suggestedNextDue = followingSlot.dueDate;
  } else if (inst.nextDueDate && /^\d{4}-\d{2}-\d{2}$/.test(inst.nextDueDate)) {
    const nextYm = addMonthsToYm(inst.nextDueDate.slice(0, 7), 1);
    const dayAnchor = parsedDueDay || Number(inst.nextDueDate.slice(8, 10)) || 1;
    suggestedNextDue = buildDueDateForYm(nextYm, dayAnchor);
  }

  let suggestedTotal: number | '' = '';
  let suggestedPrincipal: number | '' = '';
  let suggestedInterest = 0;

  if (installmentType === 'flat' && monthlyInstallment) {
    const isFinalByRemaining =
      (tenorMonths !== null && totalPaidCount + 1 >= tenorMonths) ||
      remainingPrincipal <= (avgPrincipalPerMonth || monthlyInstallment);

    if (isFinalByRemaining && remainingPrincipal <= monthlyInstallment) {
      suggestedPrincipal = remainingPrincipal;
      suggestedTotal = monthlyInstallment;
      suggestedInterest = Math.max(0, monthlyInstallment - remainingPrincipal);
    } else if (avgPrincipalPerMonth !== null) {
      const p = Math.min(remainingPrincipal, avgPrincipalPerMonth);
      suggestedPrincipal = p;
      suggestedTotal = monthlyInstallment;
      suggestedInterest = Math.max(0, monthlyInstallment - p);
    } else {
      suggestedTotal = monthlyInstallment;
      suggestedPrincipal = Math.min(remainingPrincipal, monthlyInstallment);
      suggestedInterest = Math.max(0, monthlyInstallment - Number(suggestedPrincipal));
    }
  } else if (avgPrincipalPerMonth !== null && remainingPrincipal > 0) {
    suggestedPrincipal = Math.min(remainingPrincipal, avgPrincipalPerMonth);
  }

  const nextNum = nextUnpaidSlot?.installmentNumber ?? totalPaidCount + 1;
  const periodYm = nextUnpaidSlot?.ym ?? (computedNextDueDate ? computedNextDueDate.slice(0, 7) : undefined);
  const periodText = periodYm ? ` (${formatYmShortId(periodYm)})` : '';
  const tenorText = tenorMonths ? `/${tenorMonths}` : '';
  const suggestedNotes = `Angsuran ke-${nextNum}${tenorText}${periodText}`;

  const estimatedEndYm = flatPreview?.estimatedEndYm ?? (startYm && tenorMonths ? addMonthsToYm(startYm, tenorMonths - 1) : null);

  return {
    installmentType,
    tenorMonths,
    priorPaidCount,
    recordedPaidCount,
    totalPaidCount,
    remainingCount,
    dueDayOfMonth: parsedDueDay,
    estimatedEndYm,
    estimatedEndLabel: estimatedEndYm ? formatYmShortId(estimatedEndYm) : null,
    totalPaybackPlanned: flatPreview?.totalPayback ?? null,
    totalEstimatedInterest: flatPreview?.totalEstimatedInterest ?? null,
    avgPrincipalPerMonth,
    avgInterestPerMonth,
    estimatedMonthlyCommitment,
    slots,
    missedPastSlots,
    overdueSlots,
    dueSoonSlot:
      dueSoonSlot ||
      (fallbackDueSoon && inst.nextDueDate
        ? {
            installmentNumber: totalPaidCount + 1,
            ym: inst.nextDueDate.slice(0, 7),
            monthLabel: formatYmShortId(inst.nextDueDate.slice(0, 7)),
            dueDate: inst.nextDueDate,
            status: 'due_soon',
            expectedPrincipal: avgPrincipalPerMonth || 0,
            expectedTotal: monthlyInstallment || undefined,
          }
        : null),
    nextUnpaidSlot,
    computedNextDueDate,
    hasSchedule,
    isOverdue,
    overdueCyclesCount,
    missedMonthLabels,
    suggestedNextPayment: {
      installmentPeriod: periodYm,
      installmentNumber: nextNum,
      totalPaid: suggestedTotal,
      principalPaid: suggestedPrincipal,
      interestPaid: suggestedInterest,
      nextDueDate: suggestedNextDue,
      notes: suggestedNotes,
    },
  };
};

export const computeBankMonthlyCommitmentSummary = (
  bankInstallments: BankInstallment[],
  todayYmd: string = getTodayWibYmd()
): BankMonthlyCommitmentSummary => {
  let activeCount = 0;
  let totalRemainingPrincipal = 0;
  let flatMonthlyCommitment = 0;
  let flexibleEstimatedMonthly = 0;
  let totalOverdueEstimatedAmount = 0;

  const overdueInstallments: BankMonthlyCommitmentSummary['overdueInstallments'] = [];
  const dueSoonInstallments: BankMonthlyCommitmentSummary['dueSoonInstallments'] = [];

  bankInstallments.forEach(inst => {
    const rem = Math.max(0, Number(inst.remainingPrincipal || 0));
    if (inst.status !== 'Aktif' || rem <= 0) return;

    activeCount += 1;
    totalRemainingPrincipal += rem;

    const schedule = computeBankInstallmentSchedule(inst, todayYmd);
    if (schedule.installmentType === 'flat' && inst.monthlyInstallment && inst.monthlyInstallment > 0) {
      flatMonthlyCommitment += Number(inst.monthlyInstallment);
    } else {
      flexibleEstimatedMonthly += schedule.estimatedMonthlyCommitment;
    }

    if (schedule.isOverdue) {
      const estSingle = schedule.estimatedMonthlyCommitment || 0;
      const missedCount = Math.max(1, schedule.overdueCyclesCount);
      const estDue = estSingle * missedCount;
      totalOverdueEstimatedAmount += estDue;
      overdueInstallments.push({
        installment: inst,
        schedule,
        missedCount,
        missedMonthLabels: schedule.missedMonthLabels,
        estimatedDueAmount: estDue,
        dueDate: schedule.overdueSlots[0]?.dueDate || inst.nextDueDate || todayYmd,
      });
    } else if (schedule.dueSoonSlot) {
      dueSoonInstallments.push({
        installment: inst,
        schedule,
        dueDate: schedule.dueSoonSlot.dueDate,
        estimatedAmount: schedule.estimatedMonthlyCommitment,
      });
    }
  });

  overdueInstallments.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  dueSoonInstallments.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  return {
    activeCount,
    totalRemainingPrincipal,
    flatMonthlyCommitment,
    flexibleEstimatedMonthly,
    totalMonthlyCommitment: flatMonthlyCommitment + flexibleEstimatedMonthly,
    overdueInstallments,
    dueSoonInstallments,
    totalOverdueEstimatedAmount,
  };
};
