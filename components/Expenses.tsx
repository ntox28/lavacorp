import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  type ExpenseItem,
  type ExpenseMetadata,
  type ExpenseFundingSource,
  type SupplierData,
  type SupplierBill,
  type BillPayment,
  type InstallmentFundingSource,
  type DebtItem,
  type BankInstallment,
  type BankInstallmentPayment,
  type BankInstallmentType,
  type PrivateExpenseItem,
  type PrivateFundingSource,
  type PaymentMethod,
  type StoreInfo,
  type TenantMenuOverrides,
  type CashDrawerState,
  type CashDrawerLog,
  type AccountBalanceMeta,
  type OwnerMonthlyClosing,
  type UserLevel,
} from '../types';
import {
  MagnifyingGlassIcon,
  PlusCircleIcon,
  TrashIcon,
  EyeIcon,
  CreditCardIcon,
  PencilIcon,
  PrinterIcon,
  ArrowDownTrayIcon,
  ChevronDownIcon,
  ExclamationTriangleIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  LockClosedIcon,
} from './Icons';
import { isTabAllowed, getLockedBadgeLabel, getLockedTooltip } from '../src/utils/planAccess';
import Pagination from './Pagination';
import { type HistorySearchSummary } from '../src/utils/supabaseRangeQuery';
import {
  computeSupplierBillPaymentLedger,
  buildSupplierBillStatementHtml,
  exportSupplierBillDetailExcel,
  buildSupplierBillsRecapHtml,
  exportSupplierBillsExcel,
  buildOperationalExpensesHtml,
  exportOperationalExpensesExcel,
  buildBankInstallmentDetailHtml,
  buildBankInstallmentsListHtml,
  exportBankInstallmentDetailExcel,
  exportBankInstallmentsExcel,
  buildPrivateExpensesHtml,
  exportPrivateExpensesExcel,
} from './expenseExportUtils';
import {
  computeBankInstallmentSchedule,
  computeBankMonthlyCommitmentSummary,
  computeFlatLoanMetrics,
  formatYmShortId,
  getTodayWibYmd,
  type BankInstallmentSlot,
} from './bankInstallmentUtils';
import {
  validateCashOutAvailability,
  checkBackdateAgainstOpening,
  NON_STORE_FUNDING_SOURCES,
  type StoreCashSnapshot,
  type CashOutValidationInput,
} from './cashFlowUtils';
import {
  detectFinancialPeriodWarnings,
  resolveEffectivePreviousOutflow,
  type FinancialAuditMeta,
} from './financialPeriodGuard';

const ITEMS_PER_PAGE = 20;

const TABS = [
  { key: 'operational', label: 'Pengeluaran Operasional' },
  { key: 'installments', label: 'Cicilan Bank & Pemasok' },
  { key: 'private', label: 'Pengeluaran Pribadi / Lain-lain' },
];

const OPERATIONAL_CATEGORIES = [
  'Biaya Konsumsi Karyawan',
  'Biaya Operasional',
  'ATK dan Perlengkapan Kantor',
  'Biaya Sponsor atau Iklan',
  'Administrasi dan Umum',
  'Bahan Cetak, Kertas, Tinta, Dll',
  'Listrik, Internet dan PDAM',
  'Gaji Karyawan',
  'Maintenence dan Perawatan Mesin',
  'Lain-lain',
];

const PRIVATE_CATEGORIES = [
  'Perjamuan Klien & Relasi',
  'Akomodasi & Hotel Teknisi/Tamu',
  'Transportasi & Kunjungan Bisnis',
  'Keperluan Pribadi Owner (Prive)',
  'Sumbangan / Sosial',
  'Lain-lain Non-Operasional',
];

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(value);

const getLocalToday = () => {
  return new Date().toISOString().substring(0, 10);
};

interface ExpensesProps {
  expenses: ExpenseItem[];
  expenseMetadata: Record<number, ExpenseMetadata>;
  suppliers: SupplierData[];
  supplierBills: SupplierBill[];
  debts: DebtItem[];
  bankInstallments: BankInstallment[];
  privateExpenses: PrivateExpenseItem[];
  paymentMethods?: PaymentMethod[];
  storeCashSnapshot?: StoreCashSnapshot;
  cashDrawerState?: CashDrawerState;
  cashDrawerLogs?: CashDrawerLog[];
  accountBalancesMeta?: Record<string, AccountBalanceMeta>;
  ownerMonthlyClosings?: OwnerMonthlyClosing[];
  storeInfo?: StoreInfo;
  menuPermissions: string[];
  userLevel?: UserLevel;
  isTenantOwner?: boolean;
  onAddExpense: (newExpense: Omit<ExpenseItem, 'id'>, metadata?: ExpenseMetadata) => Promise<boolean | void>;
  onUpdateExpense: (updatedExpense: ExpenseItem, metadata?: ExpenseMetadata, auditMeta?: FinancialAuditMeta) => Promise<boolean | void>;
  onDeleteExpense: (id: number) => Promise<void>;
  onAddSupplierBill: (bill: Omit<SupplierBill, 'id' | 'payments' | 'status'> & {
    priorPaidAmount?: number;
    priorPaidDate?: string;
    priorPaidNotes?: string;
  }) => Promise<void>;
  onAddSupplierBillsBatch?: (bills: Array<Omit<SupplierBill, 'id' | 'payments' | 'status'> & {
    priorPaidAmount?: number;
    priorPaidDate?: string;
    priorPaidNotes?: string;
  }>) => Promise<void>;
  onUpdateSupplierBill: (bill: SupplierBill) => Promise<void>;
  onPaySupplierBill: (
    billId: string,
    payment: {
      date: string;
      amount: number;
      fundingSource: InstallmentFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      notes?: string;
    }
  ) => Promise<boolean | void>;
  onBulkPaySupplierBills?: (payload: {
    allocations: Array<{ billId: string; amount: number }>;
    date: string;
    fundingSource: InstallmentFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    notes?: string;
  }) => Promise<boolean | void>;
  onUpdateSupplierBillPayment: (
    billId: string,
    paymentId: string,
    payment: {
      date: string;
      amount: number;
      fundingSource: InstallmentFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      notes?: string;
    },
    auditMeta?: FinancialAuditMeta
  ) => Promise<boolean | void>;
  onDeleteSupplierBillPayment: (billId: string, paymentId: string) => Promise<void>;
  onDeleteSupplierBill: (billId: string) => Promise<void>;
  onAddBankInstallment: (payload: {
    debtId?: number;
    syncToDebts: boolean;
    name: string;
    installmentType?: BankInstallmentType;
    creditLimit: number;
    remainingPrincipal: number;
    tenorMonths?: number;
    startDate?: string;
    monthlyInstallment?: number;
    priorPaidCount?: number;
    dueDayOfMonth?: number;
    nextDueDate?: string;
    notes?: string;
  }) => Promise<void>;
  onUpdateBankInstallment: (updated: BankInstallment) => Promise<void>;
  onPayBankInstallment: (
    installmentId: string,
    payment: {
      date: string;
      totalPaid: number;
      principalPaid: number;
      interestPaid: number;
      fundingSource: InstallmentFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      installmentPeriod?: string;
      installmentNumber?: number;
      nextDueDate?: string;
      notes?: string;
    }
  ) => Promise<boolean | void>;
  onUpdateBankInstallmentPayment: (
    installmentId: string,
    paymentId: string,
    payment: {
      date: string;
      totalPaid: number;
      principalPaid: number;
      interestPaid: number;
      fundingSource: InstallmentFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      installmentPeriod?: string;
      installmentNumber?: number;
      notes?: string;
    },
    auditMeta?: FinancialAuditMeta
  ) => Promise<boolean | void>;
  onDeleteBankInstallmentPayment: (installmentId: string, paymentId: string) => Promise<void>;
  onDeleteBankInstallment: (installmentId: string) => Promise<void>;
  onAddPrivateExpense: (item: Omit<PrivateExpenseItem, 'id'>) => Promise<boolean | void>;
  onUpdatePrivateExpense: (item: PrivateExpenseItem, auditMeta?: FinancialAuditMeta) => Promise<boolean | void>;
  onToggleReimbursePrivateExpense: (id: string) => Promise<void>;
  onDeletePrivateExpense: (id: string) => Promise<void>;
  isDemoMode?: boolean;
  isFullHistoryLoaded?: boolean;
  onSearchExpensesHistory?: (params: {
    query?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
  }) => Promise<HistorySearchSummary>;
  plan?: string | null;
  menuOverrides?: TenantMenuOverrides;
}

const Expenses: React.FC<ExpensesProps> = ({
  expenses,
  expenseMetadata,
  suppliers,
  supplierBills,
  debts,
  bankInstallments,
  privateExpenses,
  paymentMethods = [],
  storeCashSnapshot,
  cashDrawerState,
  cashDrawerLogs = [],
  accountBalancesMeta,
  ownerMonthlyClosings = [],
  storeInfo,
  menuPermissions,
  userLevel,
  isTenantOwner = false,
  onAddExpense,
  onUpdateExpense,
  onDeleteExpense,
  onAddSupplierBill,
  onAddSupplierBillsBatch,
  onUpdateSupplierBill,
  onPaySupplierBill,
  onBulkPaySupplierBills,
  onUpdateSupplierBillPayment,
  onDeleteSupplierBillPayment,
  onDeleteSupplierBill,
  onAddBankInstallment,
  onUpdateBankInstallment,
  onPayBankInstallment,
  onUpdateBankInstallmentPayment,
  onDeleteBankInstallmentPayment,
  onDeleteBankInstallment,
  onAddPrivateExpense,
  onUpdatePrivateExpense,
  onToggleReimbursePrivateExpense,
  onDeletePrivateExpense,
  isDemoMode = false,
  isFullHistoryLoaded = false,
  onSearchExpensesHistory,
  plan,
  menuOverrides,
}) => {
  const canEditFinance = Boolean(
    isDemoMode || isTenantOwner || userLevel === 'Admin' || userLevel === 'Office' || userLevel === 'Kasir' || !userLevel
  );
  const today = getLocalToday();
  const todayWib = getTodayWibYmd();
  const nonCashAccounts = useMemo(
    () => paymentMethods.filter(m => m.type !== 'Tunai'),
    [paymentMethods]
  );
  const resolveAccountName = (id?: string) => nonCashAccounts.find(a => a.id === id)?.name;

  const validateExpenseOutflow = (
    input: CashOutValidationInput & { txDate?: string; previousDate?: string }
  ): boolean => {
    const effectivePreviousOutflow = resolveEffectivePreviousOutflow({
      previousOutflow: input.previousOutflow
        ? { ...input.previousOutflow, date: input.previousDate }
        : undefined,
      nextDate: input.txDate,
      nextFundingSource: input.fundingSource,
      nextFundingAccountId: input.fundingAccountId,
      cashDrawerState,
      accountBalancesMeta,
      paymentMethods,
    });
    if (!storeCashSnapshot) {
      const isLegacyUnallocatedSameOrLower =
        input.fundingSource === 'Transfer Bank' &&
        !input.fundingAccountId &&
        effectivePreviousOutflow &&
        effectivePreviousOutflow.fundingSource === 'Transfer Bank' &&
        !effectivePreviousOutflow.fundingAccountId &&
        input.amount <= effectivePreviousOutflow.amount;
      if (input.fundingSource === 'Transfer Bank' && nonCashAccounts.length > 0 && !input.fundingAccountId && !isLegacyUnallocatedSameOrLower) {
        alert('Pilih rekening / dompet non-tunai tujuan terlebih dahulu.');
        return false;
      }
      return true;
    }
    const res = validateCashOutAvailability(storeCashSnapshot, {
      ...input,
      previousOutflow: effectivePreviousOutflow,
      hideBalanceAmounts: true,
    });
    if (!res.ok) {
      alert(res.message);
      return false;
    }
    return true;
  };

  const renderBalanceHint = (
    fundingSource: string,
    fundingAccountId: string,
    amountNum: number,
    previousOutflow?: { fundingSource: string; fundingAccountId?: string; amount: number; date?: string },
    txDate?: string
  ) => {
    if (!storeCashSnapshot || NON_STORE_FUNDING_SOURCES.has(fundingSource)) return null;
    const effectivePreviousOutflow = resolveEffectivePreviousOutflow({
      previousOutflow,
      nextDate: txDate,
      nextFundingSource: fundingSource,
      nextFundingAccountId: fundingSource === 'Transfer Bank' ? fundingAccountId : undefined,
      cashDrawerState,
      accountBalancesMeta,
      paymentMethods,
    });
    const isBankUnselected = fundingSource === 'Transfer Bank' && nonCashAccounts.length > 0 && !fundingAccountId;
    if (isBankUnselected) {
      const isLegacySameOrLower =
        effectivePreviousOutflow &&
        effectivePreviousOutflow.fundingSource === 'Transfer Bank' &&
        !effectivePreviousOutflow.fundingAccountId &&
        amountNum <= effectivePreviousOutflow.amount;
      if (isLegacySameOrLower) return null;
      return (
        <div className="p-2 rounded-lg text-xs border bg-amber-50 border-amber-200 text-amber-800">
          Pilih rekening / dompet non-tunai spesifik agar ketersediaan dana dapat divalidasi.
        </div>
      );
    }
    const check = validateCashOutAvailability(storeCashSnapshot, {
      fundingSource,
      fundingAccountId,
      amount: Math.max(0, amountNum || 0),
      previousOutflow: effectivePreviousOutflow,
      hideBalanceAmounts: true,
    });
    if (check.ok) return null;
    return (
      <div className="p-2 rounded-lg text-xs border bg-red-50 border-red-200 text-red-700">
        <p className="font-semibold leading-snug">
          {check.message || 'Saldo sumber dana belum mencukupi. Silakan cek detail saldo di Arus Kas atau konsultasikan ke Admin/Owner.'}
        </p>
      </div>
    );
  };

  // Print Preview Modal (Iframe-safe, no window.open needed)
  const [printPreviewDoc, setPrintPreviewDoc] = useState<{
    title: string;
    html: string;
    onExportExcel?: () => void;
  } | null>(null);
  const printIframeRef = useRef<HTMLIFrameElement>(null);

  const handleOpenPrintPreview = (title: string, html: string, onExportExcel?: () => void) => {
    setPrintPreviewDoc({ title, html, onExportExcel });
  };

  const handleTriggerPrint = () => {
    const win = printIframeRef.current?.contentWindow;
    if (win) {
      win.focus();
      win.print();
    }
  };

  const accessCtx = useMemo(() => ({ isDemoMode, plan, menuOverrides }), [isDemoMode, plan, menuOverrides]);

  const roleTabs = useMemo(() => {
    if (isDemoMode) {
      return TABS;
    }
    const hasExplicitSubPerm = menuPermissions.some(p => p.startsWith('expenses/'));
    if (!hasExplicitSubPerm && menuPermissions.includes('expenses')) {
      return TABS.filter(t => t.key === 'operational');
    }
    return TABS.filter(tab => menuPermissions.includes(`expenses/${tab.key}`));
  }, [menuPermissions, isDemoMode]);

  const accessibleTabs = useMemo(
    () => roleTabs.filter(tab => isTabAllowed(`expenses/${tab.key}`, accessCtx)),
    [roleTabs, accessCtx]
  );

  const visibleTabs = roleTabs;

  const [activeTab, setActiveTab] = useState(accessibleTabs.length > 0 ? accessibleTabs[0].key : 'operational');

  useEffect(() => {
    if (accessibleTabs.length > 0 && !accessibleTabs.some(t => t.key === activeTab)) {
      setActiveTab(accessibleTabs[0].key);
    }
  }, [accessibleTabs, activeTab]);

  // ==========================================
  // 1. STATE: PENGELUARAN OPERASIONAL
  // ==========================================
  const [expenseName, setExpenseName] = useState('');
  const [category, setCategory] = useState(OPERATIONAL_CATEGORIES[0]);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [opFundingSource, setOpFundingSource] = useState<ExpenseFundingSource>('Kas Laci');
  const [opAccountId, setOpAccountId] = useState<string>('');
  const [opNotes, setOpNotes] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [opStartDate, setOpStartDate] = useState('');
  const [opEndDate, setOpEndDate] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [isSearchingExpenseHistory, setIsSearchingExpenseHistory] = useState(false);
  const [expenseHistoryStatus, setExpenseHistoryStatus] = useState<{
    tone: 'info' | 'success' | 'empty' | 'error';
    message: string;
  } | null>(null);

  const handleSearchOperationalHistory = async () => {
    const trimmed = searchQuery.trim();
    if (isDemoMode || !onSearchExpensesHistory) {
      setExpenseHistoryStatus({
        tone: 'info',
        message: 'Mode Demo sudah memuat seluruh data pengeluaran secara lokal.',
      });
      return;
    }
    if (!trimmed && !opStartDate && !opEndDate) {
      setExpenseHistoryStatus({
        tone: 'info',
        message: 'Masukkan nama/kategori pengeluaran atau pilih rentang tanggal untuk mencari di riwayat lama.',
      });
      return;
    }
    setIsSearchingExpenseHistory(true);
    setExpenseHistoryStatus({
      tone: 'info',
      message: 'Mencari data pengeluaran di seluruh riwayat database...',
    });
    try {
      const res = await onSearchExpensesHistory({
        query: trimmed || undefined,
        startDate: opStartDate || undefined,
        endDate: opEndDate || undefined,
        limit: 300,
      });
      setExpenseHistoryStatus({
        tone: res.foundCount > 0 ? 'success' : 'empty',
        message: res.message,
      });
    } catch (err) {
      console.error('Error searching expenses history:', err);
      setExpenseHistoryStatus({
        tone: 'error',
        message: 'Gagal mencari data pengeluaran dari riwayat database. Silakan coba lagi.',
      });
    } finally {
      setIsSearchingExpenseHistory(false);
    }
  };

  // Edit Operational Expense Modal State
  const [editingOpExpense, setEditingOpExpense] = useState<ExpenseItem | null>(null);
  const [editOpName, setEditOpName] = useState('');
  const [editOpCategory, setEditOpCategory] = useState(OPERATIONAL_CATEGORIES[0]);
  const [editOpAmount, setEditOpAmount] = useState('');
  const [editOpDate, setEditOpDate] = useState(today);
  const [editOpFunding, setEditOpFunding] = useState<ExpenseFundingSource>('Kas Laci');
  const [editOpAccountId, setEditOpAccountId] = useState('');
  const [editOpNotes, setEditOpNotes] = useState('');
  const [editOpReason, setEditOpReason] = useState('');
  const [showEditOpWarningConfirm, setShowEditOpWarningConfirm] = useState(false);
  const [isSavingAction, setIsSavingAction] = useState(false);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, opStartDate, opEndDate]);

  useEffect(() => {
    if (opFundingSource === 'Transfer Bank' && !opAccountId && nonCashAccounts.length > 0) {
      setOpAccountId(nonCashAccounts[0].id);
    }
  }, [opFundingSource, opAccountId, nonCashAccounts]);

  const handleOpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingAction) return;
    const numAmount = Number(amount);
    if (!expenseName || !numAmount || numAmount <= 0) {
      alert('Nama pengeluaran dan jumlah harus lebih dari 0.');
      return;
    }
    if (
      !validateExpenseOutflow({
        fundingSource: opFundingSource,
        fundingAccountId: opFundingSource === 'Transfer Bank' ? opAccountId : undefined,
        amount: numAmount,
      })
    ) {
      return;
    }
    const accountName = opFundingSource === 'Transfer Bank' ? resolveAccountName(opAccountId) : undefined;
    const backdateCheck = checkBackdateAgainstOpening({
      txDate: date,
      fundingSource: opFundingSource,
      fundingAccountId: opFundingSource === 'Transfer Bank' ? opAccountId : undefined,
      fundingAccountName: accountName,
      cashDrawerState,
      accountBalancesMeta,
      paymentMethods,
    });
    if (backdateCheck.isBackdated && !window.confirm(backdateCheck.warningMessage)) {
      return;
    }
    setIsSavingAction(true);
    try {
      const ok = await onAddExpense(
        {
          name: expenseName,
          category,
          amount: numAmount,
          date,
        },
        {
          fundingSource: opFundingSource,
          fundingAccountId: opFundingSource === 'Transfer Bank' && opAccountId ? opAccountId : undefined,
          fundingAccountName: accountName,
          notes: opNotes.trim() || undefined,
        }
      );
      if (ok !== false) {
        setExpenseName('');
        setCategory(OPERATIONAL_CATEGORIES[0]);
        setAmount('');
        setDate(today);
        setOpNotes('');
      }
    } finally {
      setIsSavingAction(false);
    }
  };

  const handleOpenEditOpExpense = (exp: ExpenseItem) => {
    const meta = expenseMetadata[exp.id];
    setEditingOpExpense(exp);
    setEditOpName(exp.name);
    setEditOpCategory(exp.category);
    setEditOpAmount(String(exp.amount));
    setEditOpDate(exp.date);
    setEditOpFunding(meta?.fundingSource || 'Kas Laci');
    setEditOpAccountId(meta?.fundingAccountId || '');
    setEditOpNotes(meta?.notes || '');
    setEditOpReason('');
    setShowEditOpWarningConfirm(false);
  };

  const editOpPeriodWarnings = useMemo<string[]>(() => {
    if (!editingOpExpense) return [];
    const prevMeta = expenseMetadata[editingOpExpense.id];
    const isPurchaseLinked = Boolean(prevMeta?.purchaseId);
    const effectiveEditDate = isPurchaseLinked ? editingOpExpense.date : editOpDate;
    const prevFunding = prevMeta?.fundingSource || 'Kas Laci';
    const prevAccId = prevMeta?.fundingAccountId || '';
    const nextAccId = editOpFunding === 'Transfer Bank' ? editOpAccountId : '';
    const paymentOrDateChanged =
      effectiveEditDate !== editingOpExpense.date ||
      editOpFunding !== prevFunding ||
      nextAccId !== prevAccId;
    if (!paymentOrDateChanged) return [];
    return detectFinancialPeriodWarnings({
      dates: [editingOpExpense.date, effectiveEditDate],
      fundingSource: editOpFunding,
      fundingAccountId: nextAccId || undefined,
      fundingAccountName: editOpFunding === 'Transfer Bank' ? resolveAccountName(editOpAccountId) : undefined,
      previousFundingSource: prevFunding,
      previousFundingAccountId: prevAccId || undefined,
      previousFundingAccountName: prevMeta?.fundingAccountName,
      cashDrawerState,
      cashDrawerLogs,
      accountBalancesMeta,
      ownerMonthlyClosings,
      paymentMethods,
    });
  }, [
    editingOpExpense,
    expenseMetadata,
    editOpDate,
    editOpFunding,
    editOpAccountId,
    cashDrawerState,
    cashDrawerLogs,
    accountBalancesMeta,
    ownerMonthlyClosings,
    paymentMethods,
    nonCashAccounts,
  ]);

  const submitEditOpExpense = async (confirmedWarnings = false) => {
    if (!editingOpExpense || isSavingAction) return;
    const prevMeta = expenseMetadata[editingOpExpense.id];
    const isPurchaseLinked = Boolean(prevMeta?.purchaseId);
    const numAmount = isPurchaseLinked ? editingOpExpense.amount : Number(editOpAmount);
    if (!editOpName.trim() || numAmount < 0) {
      alert('Nama pengeluaran dan jumlah harus valid.');
      return;
    }
    if (
      !validateExpenseOutflow({
        fundingSource: editOpFunding,
        fundingAccountId: editOpFunding === 'Transfer Bank' ? editOpAccountId : undefined,
        amount: numAmount,
        txDate: isPurchaseLinked ? editingOpExpense.date : editOpDate,
        previousDate: editingOpExpense.date,
        previousOutflow: {
          fundingSource: prevMeta?.fundingSource || 'Kas Laci',
          fundingAccountId: prevMeta?.fundingAccountId,
          amount: editingOpExpense.amount,
        },
      })
    ) {
      return;
    }
    if (editOpPeriodWarnings.length > 0 && !confirmedWarnings) {
      setShowEditOpWarningConfirm(true);
      return;
    }
    const accountName = editOpFunding === 'Transfer Bank' ? resolveAccountName(editOpAccountId) : undefined;
    setIsSavingAction(true);
    try {
      const ok = await onUpdateExpense(
        {
          ...editingOpExpense,
          name: editOpName.trim(),
          category: editOpCategory,
          amount: numAmount,
          date: isPurchaseLinked ? editingOpExpense.date : editOpDate,
        },
        {
          fundingSource: editOpFunding,
          fundingAccountId: editOpFunding === 'Transfer Bank' && editOpAccountId ? editOpAccountId : undefined,
          fundingAccountName: accountName,
          notes: editOpNotes.trim() || undefined,
        },
        {
          reason: editOpReason.trim() || undefined,
          warningAcknowledged: editOpPeriodWarnings,
        }
      );
      if (ok !== false) {
        setEditingOpExpense(null);
        setShowEditOpWarningConfirm(false);
      }
    } finally {
      setIsSavingAction(false);
    }
  };

  const handleSaveEditOpExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitEditOpExpense(false);
  };

  const filteredExpenses = useMemo(() => {
    const sorted = [...expenses].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime() || b.id - a.id);
    return sorted.filter(e => {
      if (opStartDate && e.date < opStartDate) return false;
      if (opEndDate && e.date > opEndDate) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const metaNotes = expenseMetadata[e.id]?.notes?.toLowerCase() || '';
        return (
          e.name.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q) ||
          metaNotes.includes(q)
        );
      }
      return true;
    });
  }, [expenses, searchQuery, opStartDate, opEndDate, expenseMetadata]);

  const opFilterLabel = useMemo(() => {
    const parts: string[] = [];
    if (opStartDate || opEndDate) {
      parts.push(`Periode: ${opStartDate || 'Awal'} s/d ${opEndDate || 'Sekarang'}`);
    } else {
      parts.push('Semua Periode');
    }
    if (searchQuery) parts.push(`Pencarian: "${searchQuery}"`);
    return parts.join(' | ');
  }, [opStartDate, opEndDate, searchQuery]);

  const paginatedExpenses = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredExpenses.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredExpenses, currentPage]);

  // ==========================================
  // 2. STATE: CICILAN BANK & PEMASOK
  // ==========================================
  const [installmentSubTab, setInstallmentSubTab] = useState<'supplier' | 'bank'>('supplier');
  const [selectedSupplierFilter, setSelectedSupplierFilter] = useState<string>('ALL');
  const [billStatusFilter, setBillStatusFilter] = useState<'Semua' | 'Belum Lunas' | 'Lunas'>('Semua');
  const [billSearch, setBillSearch] = useState('');
  const [expandedSuppliers, setExpandedSuppliers] = useState<Record<number, boolean>>({});
  const [selectedBillIds, setSelectedBillIds] = useState<Record<string, boolean>>({});

  // Modal: Add Manual Supplier Bill (Single & Multi-Nota)
  const [isAddBillOpen, setAddBillOpen] = useState(false);
  const [addBillMode, setAddBillMode] = useState<'single' | 'multi'>('single');
  const [newBillSupplierId, setNewBillSupplierId] = useState('');
  const [newBillInvoice, setNewBillInvoice] = useState('');
  const [newBillDesc, setNewBillDesc] = useState('');
  const [newBillDate, setNewBillDate] = useState(today);
  const [newBillDueDate, setNewBillDueDate] = useState(today);
  const [newBillAmount, setNewBillAmount] = useState('');
  const [newBillPriorPaid, setNewBillPriorPaid] = useState('');
  const [newBillPriorDate, setNewBillPriorDate] = useState(today);
  const [newBillPriorNotes, setNewBillPriorNotes] = useState('');
  const [multiBillRows, setMultiBillRows] = useState<Array<{
    key: string;
    invoiceNumber: string;
    description: string;
    date: string;
    dueDate: string;
    totalAmount: string;
    priorPaidAmount: string;
    priorPaidNotes: string;
  }>>([]);

  // Modal: Edit Supplier Bill
  const [editingBill, setEditingBill] = useState<SupplierBill | null>(null);
  const [editBillSupplierId, setEditBillSupplierId] = useState('');
  const [editBillInvoice, setEditBillInvoice] = useState('');
  const [editBillDesc, setEditBillDesc] = useState('');
  const [editBillDate, setEditBillDate] = useState(today);
  const [editBillDueDate, setEditBillDueDate] = useState(today);
  const [editBillAmount, setEditBillAmount] = useState('');
  const [editBillNotes, setEditBillNotes] = useState('');

  // Modal: Pay Supplier Bill (Single) & Multi-Nota Payment & Live History
  const [payingBill, setPayingBill] = useState<SupplierBill | null>(null);
  const [billPayDate, setBillPayDate] = useState(today);
  const [billPayAmount, setBillPayAmount] = useState('');
  const [billPayFunding, setBillPayFunding] = useState<InstallmentFundingSource>('Transfer Bank');
  const [billPayAccountId, setBillPayAccountId] = useState<string>('');
  const [billPayNotes, setBillPayNotes] = useState('');

  const [multiPaySupplier, setMultiPaySupplier] = useState<{ supplierId: number; supplierName: string } | null>(null);
  const [multiPayCheckedIds, setMultiPayCheckedIds] = useState<string[]>([]);
  const [multiPayPriority, setMultiPayPriority] = useState<'dueDate' | 'oldestDate' | 'smallestFirst' | 'largestFirst'>('dueDate');
  const [multiPayAmount, setMultiPayAmount] = useState('');
  const [isMultiPayCustomAmount, setIsMultiPayCustomAmount] = useState(false);
  const [multiPayDate, setMultiPayDate] = useState(today);
  const [multiPayFunding, setMultiPayFunding] = useState<InstallmentFundingSource>('Transfer Bank');
  const [multiPayAccountId, setMultiPayAccountId] = useState<string>('');
  const [multiPayNotes, setMultiPayNotes] = useState('');

  const [historyBillId, setHistoryBillId] = useState<string | null>(null);
  const historyBill = useMemo(
    () => supplierBills.find(b => b.id === historyBillId) || null,
    [supplierBills, historyBillId]
  );

  // Modal: Edit Supplier Bill Payment Row
  const [editingBillPayment, setEditingBillPayment] = useState<{ billId: string; payment: BillPayment } | null>(null);
  const [editBillPayDate, setEditBillPayDate] = useState(today);
  const [editBillPayAmount, setEditBillPayAmount] = useState('');
  const [editBillPayFunding, setEditBillPayFunding] = useState<InstallmentFundingSource>('Transfer Bank');
  const [editBillPayAccountId, setEditBillPayAccountId] = useState('');
  const [editBillPayNotes, setEditBillPayNotes] = useState('');
  const [editBillPayReason, setEditBillPayReason] = useState('');
  const [showEditBillPayWarningConfirm, setShowEditBillPayWarningConfirm] = useState(false);

  // Modal: Add Bank Installment
  const [isAddBankOpen, setAddBankOpen] = useState(false);
  const [bankDebtId, setBankDebtId] = useState<string>('');
  const [bankSyncToDebts, setBankSyncToDebts] = useState(true);
  const [bankType, setBankType] = useState<BankInstallmentType>('flat');
  const [bankName, setBankName] = useState('');
  const [bankCreditLimit, setBankCreditLimit] = useState('');
  const [bankRemaining, setBankRemaining] = useState('');
  const [bankTenor, setBankTenor] = useState('');
  const [bankMonthlyFlat, setBankMonthlyFlat] = useState('');
  const [bankStartDate, setBankStartDate] = useState(todayWib);
  const [bankPriorPaidCount, setBankPriorPaidCount] = useState('0');
  const [bankNextDue, setBankNextDue] = useState(todayWib);
  const [bankNotes, setBankNotes] = useState('');

  // Modal: Edit Bank Installment
  const [editingBank, setEditingBank] = useState<BankInstallment | null>(null);
  const [editBankType, setEditBankType] = useState<BankInstallmentType>('flexible');
  const [editBankName, setEditBankName] = useState('');
  const [editBankLimit, setEditBankLimit] = useState('');
  const [editBankRemaining, setEditBankRemaining] = useState('');
  const [editBankTenor, setEditBankTenor] = useState('');
  const [editBankMonthlyFlat, setEditBankMonthlyFlat] = useState('');
  const [editBankStartDate, setEditBankStartDate] = useState('');
  const [editBankPriorPaidCount, setEditBankPriorPaidCount] = useState('0');
  const [editBankNextDue, setEditBankNextDue] = useState('');
  const [editBankNotes, setEditBankNotes] = useState('');

  // Modal: Pay Bank Installment (Flat & Fleksibel Semi-Otomatis) & Live History
  const [payingBank, setPayingBank] = useState<BankInstallment | null>(null);
  const [bankPayDate, setBankPayDate] = useState(todayWib);
  const [bankPayTotal, setBankPayTotal] = useState('');
  const [bankPayPrincipal, setBankPayPrincipal] = useState('');
  const [bankPayFunding, setBankPayFunding] = useState<InstallmentFundingSource>('Transfer Bank');
  const [bankPayAccountId, setBankPayAccountId] = useState<string>('');
  const [bankPayNextDue, setBankPayNextDue] = useState('');
  const [bankPayPeriod, setBankPayPeriod] = useState('');
  const [bankPayNumber, setBankPayNumber] = useState<number | undefined>(undefined);
  const [bankPayNotes, setBankPayNotes] = useState('');
  const [historyBankId, setHistoryBankId] = useState<string | null>(null);
  const [historyBankTab, setHistoryBankTab] = useState<'schedule' | 'payments'>('schedule');
  const historyBank = useMemo(
    () => bankInstallments.find(b => b.id === historyBankId) || null,
    [bankInstallments, historyBankId]
  );

  // Modal: Edit Bank Installment Payment Row
  const [editingBankPayment, setEditingBankPayment] = useState<{ installmentId: string; payment: BankInstallmentPayment } | null>(null);
  const [editBankPayDate, setEditBankPayDate] = useState(today);
  const [editBankPayTotal, setEditBankPayTotal] = useState('');
  const [editBankPayPrincipal, setEditBankPayPrincipal] = useState('');
  const [editBankPayFunding, setEditBankPayFunding] = useState<InstallmentFundingSource>('Transfer Bank');
  const [editBankPayAccountId, setEditBankPayAccountId] = useState('');
  const [editBankPayNotes, setEditBankPayNotes] = useState('');
  const [editBankPayReason, setEditBankPayReason] = useState('');
  const [showEditBankPayWarningConfirm, setShowEditBankPayWarningConfirm] = useState(false);

  // Jadwal & Ringkasan Komitmen Cicilan Bank
  const bankScheduleMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeBankInstallmentSchedule>>();
    bankInstallments.forEach(inst => {
      map.set(inst.id, computeBankInstallmentSchedule(inst, todayWib));
    });
    return map;
  }, [bankInstallments, todayWib]);

  const bankCommitmentSummary = useMemo(
    () => computeBankMonthlyCommitmentSummary(bankInstallments, todayWib),
    [bankInstallments, todayWib]
  );

  // Live preview helper for Add & Edit Bank Installment modals
  const addBankPreview = useMemo(() => {
    const principal = parseFloat(bankCreditLimit) || 0;
    const tenor = Math.floor(parseFloat(bankTenor) || 0);
    const monthly = parseFloat(bankMonthlyFlat) || 0;
    const prior = Math.max(0, Math.floor(parseFloat(bankPriorPaidCount) || 0));
    const flatMetrics =
      bankType === 'flat'
        ? computeFlatLoanMetrics({ principal, tenorMonths: tenor, monthlyInstallment: monthly, startDate: bankStartDate })
        : null;
    const avgPrincipalPerMonth = principal > 0 && tenor > 0 ? Math.round(principal / tenor) : 0;
    const estimatedRemainingFromPrior =
      principal > 0 && tenor > 0 && prior > 0
        ? Math.max(0, principal - avgPrincipalPerMonth * Math.min(prior, tenor))
        : principal;
    return {
      flatMetrics,
      avgPrincipalPerMonth,
      estimatedRemainingFromPrior,
    };
  }, [bankType, bankCreditLimit, bankTenor, bankMonthlyFlat, bankStartDate, bankPriorPaidCount]);

  const editBankPreview = useMemo(() => {
    const principal = parseFloat(editBankLimit) || 0;
    const tenor = Math.floor(parseFloat(editBankTenor) || 0);
    const monthly = parseFloat(editBankMonthlyFlat) || 0;
    const flatMetrics =
      editBankType === 'flat'
        ? computeFlatLoanMetrics({ principal, tenorMonths: tenor, monthlyInstallment: monthly, startDate: editBankStartDate })
        : null;
    const avgPrincipalPerMonth = principal > 0 && tenor > 0 ? Math.round(principal / tenor) : 0;
    return {
      flatMetrics,
      avgPrincipalPerMonth,
    };
  }, [editBankType, editBankLimit, editBankTenor, editBankMonthlyFlat, editBankStartDate]);

  // Unlinked debts from Aset & Hutang
  const unlinkedDebts = useMemo(() => {
    const linkedIds = new Set(bankInstallments.map(b => b.debtId).filter(Boolean));
    return debts.filter(d => !linkedIds.has(d.id) && d.value > 0);
  }, [debts, bankInstallments]);

  const supplierBillSummaries = useMemo(() => {
    const map = new Map<number, { supplierId: number; supplierName: string; totalBilled: number; totalPaid: number; remaining: number; openBills: number }>();
    supplierBills.forEach(bill => {
      const paid = bill.payments.reduce((s, p) => s + p.amount, 0);
      const rem = Math.max(0, bill.totalAmount - paid);
      const existing = map.get(bill.supplierId) || {
        supplierId: bill.supplierId,
        supplierName: bill.supplierName,
        totalBilled: 0,
        totalPaid: 0,
        remaining: 0,
        openBills: 0,
      };
      existing.totalBilled += bill.totalAmount;
      existing.totalPaid += paid;
      existing.remaining += rem;
      if (bill.status === 'Belum Lunas') existing.openBills += 1;
      map.set(bill.supplierId, existing);
    });
    return Array.from(map.values()).sort((a, b) => b.remaining - a.remaining);
  }, [supplierBills]);

  const totalSupplierDebt = useMemo(
    () => supplierBillSummaries.reduce((s, item) => s + item.remaining, 0),
    [supplierBillSummaries]
  );

  const totalBankDebt = useMemo(
    () => bankInstallments.reduce((s, item) => s + Math.max(0, item.remainingPrincipal), 0),
    [bankInstallments]
  );

  const filteredSupplierBills = useMemo(() => {
    return [...supplierBills]
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'Belum Lunas' ? -1 : 1;
        return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
      })
      .filter(b => {
        if (selectedSupplierFilter !== 'ALL' && b.supplierId !== Number(selectedSupplierFilter)) return false;
        if (billStatusFilter !== 'Semua' && b.status !== billStatusFilter) return false;
        if (billSearch) {
          const q = billSearch.toLowerCase();
          return (
            b.supplierName.toLowerCase().includes(q) ||
            b.invoiceNumber.toLowerCase().includes(q) ||
            b.description.toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [supplierBills, selectedSupplierFilter, billStatusFilter, billSearch]);

  const groupedSupplierBills = useMemo(() => {
    const map = new Map<
      number,
      {
        supplierId: number;
        supplierName: string;
        bills: SupplierBill[];
        totalBilled: number;
        totalPaid: number;
        remaining: number;
        openCount: number;
        paidCount: number;
        nearestDueDate: string | null;
        hasOverdue: boolean;
      }
    >();

    filteredSupplierBills.forEach(bill => {
      const paid = bill.payments.reduce((s, p) => s + p.amount, 0);
      const rem = Math.max(0, bill.totalAmount - paid);
      const isOverdue = bill.status === 'Belum Lunas' && bill.dueDate < today;
      const existing = map.get(bill.supplierId) || {
        supplierId: bill.supplierId,
        supplierName: bill.supplierName,
        bills: [],
        totalBilled: 0,
        totalPaid: 0,
        remaining: 0,
        openCount: 0,
        paidCount: 0,
        nearestDueDate: null,
        hasOverdue: false,
      };
      existing.bills.push(bill);
      existing.totalBilled += bill.totalAmount;
      existing.totalPaid += paid;
      existing.remaining += rem;
      if (bill.status === 'Belum Lunas') {
        existing.openCount += 1;
        if (!existing.nearestDueDate || bill.dueDate < existing.nearestDueDate) {
          existing.nearestDueDate = bill.dueDate;
        }
        if (isOverdue) existing.hasOverdue = true;
      } else {
        existing.paidCount += 1;
      }
      map.set(bill.supplierId, existing);
    });

    return Array.from(map.values()).sort((a, b) => {
      if ((a.remaining > 0) !== (b.remaining > 0)) return a.remaining > 0 ? -1 : 1;
      return b.remaining - a.remaining;
    });
  }, [filteredSupplierBills, today]);

  const isSupplierGroupExpanded = (supplierId: number) => {
    if (expandedSuppliers[supplierId] !== undefined) return expandedSuppliers[supplierId];
    return selectedSupplierFilter !== 'ALL' || Boolean(billSearch.trim()) || groupedSupplierBills.length === 1;
  };

  const toggleSupplierExpand = (supplierId: number) => {
    setExpandedSuppliers(prev => {
      const current = prev[supplierId] !== undefined
        ? prev[supplierId]
        : (selectedSupplierFilter !== 'ALL' || Boolean(billSearch.trim()) || groupedSupplierBills.length === 1);
      return { ...prev, [supplierId]: !current };
    });
  };

  const handleSetAllGroupsExpanded = (expand: boolean) => {
    const next: Record<number, boolean> = {};
    groupedSupplierBills.forEach(g => {
      next[g.supplierId] = expand;
    });
    setExpandedSuppliers(next);
  };

  const toggleBillSelected = (billId: string) => {
    setSelectedBillIds(prev => ({ ...prev, [billId]: !prev[billId] }));
  };

  const toggleSupplierAllOpenSelected = (openBills: SupplierBill[]) => {
    const allSelected = openBills.length > 0 && openBills.every(b => selectedBillIds[b.id]);
    setSelectedBillIds(prev => {
      const next = { ...prev };
      openBills.forEach(b => {
        next[b.id] = !allSelected;
      });
      return next;
    });
  };

  const createEmptyMultiBillRow = (idx: number) => ({
    key: `MROW-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    invoiceNumber: '',
    description: '',
    date: today,
    dueDate: today,
    totalAmount: '',
    priorPaidAmount: '',
    priorPaidNotes: '',
  });

  const handleOpenAddBill = () => {
    const defaultSupId =
      selectedSupplierFilter !== 'ALL'
        ? selectedSupplierFilter
        : suppliers[0]?.id.toString() || '';
    setAddBillMode('single');
    setNewBillSupplierId(defaultSupId);
    setNewBillInvoice('');
    setNewBillDesc('');
    setNewBillDate(today);
    setNewBillDueDate(today);
    setNewBillAmount('');
    setNewBillPriorPaid('');
    setNewBillPriorDate(today);
    setNewBillPriorNotes('');
    setMultiBillRows([createEmptyMultiBillRow(1), createEmptyMultiBillRow(2)]);
    setAddBillOpen(true);
  };

  const handleSaveManualBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const sup = suppliers.find(s => s.id === Number(newBillSupplierId));
    if (!sup) return;

    if (addBillMode === 'single') {
      const totalAmt = Number(newBillAmount);
      const priorAmt = Number(newBillPriorPaid || 0);
      if (!totalAmt || totalAmt <= 0) return;
      if (priorAmt < 0 || priorAmt > totalAmt) {
        alert('Nominal cicilan lama tidak boleh negatif atau melebihi Total Tagihan.');
        return;
      }
      await onAddSupplierBill({
        invoiceNumber: newBillInvoice.trim() || `TAG-${Date.now().toString().slice(-5)}`,
        supplierId: sup.id,
        supplierName: sup.name,
        description: newBillDesc.trim() || 'Tagihan Pemasok Bahan',
        date: newBillDate,
        dueDate: newBillDueDate,
        totalAmount: totalAmt,
        priorPaidAmount: priorAmt > 0 ? priorAmt : undefined,
        priorPaidDate: priorAmt > 0 ? newBillPriorDate : undefined,
        priorPaidNotes: priorAmt > 0 ? newBillPriorNotes.trim() : undefined,
      });
      setAddBillOpen(false);
      return;
    }

    // Multi-Nota Manual Input Mode
    const filledRows = multiBillRows.filter(
      r => r.invoiceNumber.trim() || r.description.trim() || Number(r.totalAmount || 0) > 0
    );
    if (filledRows.length === 0) {
      alert('Isi minimal 1 baris nota tagihan.');
      return;
    }
    const baseTag = Date.now().toString().slice(-5);
    const billsPayload: Array<Omit<SupplierBill, 'id' | 'payments' | 'status'> & {
      priorPaidAmount?: number;
      priorPaidDate?: string;
      priorPaidNotes?: string;
    }> = [];

    for (let i = 0; i < filledRows.length; i++) {
      const row = filledRows[i];
      const totalAmt = Number(row.totalAmount || 0);
      const priorAmt = Number(row.priorPaidAmount || 0);
      if (!totalAmt || totalAmt <= 0) {
        alert(`Baris nota ke-${i + 1}: Total tagihan harus lebih dari 0.`);
        return;
      }
      if (priorAmt < 0 || priorAmt > totalAmt) {
        alert(`Baris nota ke-${i + 1}: Nominal cicilan lama tidak boleh melebihi total tagihan.`);
        return;
      }
      billsPayload.push({
        invoiceNumber: row.invoiceNumber.trim() || `TAG-${baseTag}-${i + 1}`,
        supplierId: sup.id,
        supplierName: sup.name,
        description: row.description.trim() || 'Tagihan Pemasok Bahan',
        date: row.date || today,
        dueDate: row.dueDate || row.date || today,
        totalAmount: totalAmt,
        priorPaidAmount: priorAmt > 0 ? priorAmt : undefined,
        priorPaidDate: priorAmt > 0 ? newBillPriorDate : undefined,
        priorPaidNotes: priorAmt > 0 ? (row.priorPaidNotes.trim() || undefined) : undefined,
      });
    }

    if (onAddSupplierBillsBatch) {
      await onAddSupplierBillsBatch(billsPayload);
    } else {
      for (const b of billsPayload) {
        await onAddSupplierBill(b);
      }
    }
    setAddBillOpen(false);
  };

  const handleOpenMultiPayModal = (supplierId: number, supplierName: string, preselectedIds?: string[]) => {
    const openBills = supplierBills.filter(b => b.supplierId === supplierId && b.status === 'Belum Lunas');
    if (openBills.length === 0) return;

    const checkedIds =
      preselectedIds && preselectedIds.length > 0
        ? preselectedIds.filter(id => openBills.some(b => b.id === id))
        : openBills.map(b => b.id);

    const totalRem = openBills
      .filter(b => checkedIds.includes(b.id))
      .reduce((sum, b) => {
        const paid = b.payments.reduce((s, p) => s + p.amount, 0);
        return sum + Math.max(0, b.totalAmount - paid);
      }, 0);

    setMultiPaySupplier({ supplierId, supplierName });
    setMultiPayCheckedIds(checkedIds);
    setMultiPayPriority('dueDate');
    setMultiPayAmount(totalRem > 0 ? String(totalRem) : '');
    setIsMultiPayCustomAmount(false);
    setMultiPayDate(today);
    setMultiPayFunding('Transfer Bank');
    setMultiPayAccountId(nonCashAccounts[0]?.id || '');
    setMultiPayNotes('');
  };

  const multiPayData = useMemo(() => {
    if (!multiPaySupplier) {
      return {
        openBillsSorted: [] as Array<{ bill: SupplierBill; remaining: number }>,
        selectedTotalRemaining: 0,
        allocations: [] as Array<{
          bill: SupplierBill;
          remainingBefore: number;
          allocated: number;
          remainingAfter: number;
          willBePaidOff: boolean;
        }>,
        effectivePaidAmount: 0,
      };
    }

    const openBills = supplierBills
      .filter(b => b.supplierId === multiPaySupplier.supplierId && b.status === 'Belum Lunas')
      .map(bill => {
        const paid = bill.payments.reduce((s, p) => s + p.amount, 0);
        return { bill, remaining: Math.max(0, bill.totalAmount - paid) };
      })
      .filter(item => item.remaining > 0);

    openBills.sort((a, b) => {
      if (multiPayPriority === 'smallestFirst') return a.remaining - b.remaining;
      if (multiPayPriority === 'largestFirst') return b.remaining - a.remaining;
      if (multiPayPriority === 'oldestDate') {
        return new Date(a.bill.date).getTime() - new Date(b.bill.date).getTime();
      }
      return new Date(a.bill.dueDate).getTime() - new Date(b.bill.dueDate).getTime();
    });

    const checkedItems = openBills.filter(item => multiPayCheckedIds.includes(item.bill.id));
    const selectedTotalRemaining = checkedItems.reduce((s, item) => s + item.remaining, 0);
    const rawPay = Number(multiPayAmount || 0);
    const effectivePaidAmount = Math.max(0, Math.min(rawPay, selectedTotalRemaining));

    let pool = effectivePaidAmount;
    const allocations = checkedItems.map(item => {
      const allocated = Math.min(item.remaining, pool);
      pool = Math.max(0, pool - allocated);
      const remainingAfter = Math.max(0, item.remaining - allocated);
      return {
        bill: item.bill,
        remainingBefore: item.remaining,
        allocated,
        remainingAfter,
        willBePaidOff: allocated > 0 && remainingAfter <= 0,
      };
    });

    return {
      openBillsSorted: openBills,
      selectedTotalRemaining,
      allocations,
      effectivePaidAmount,
    };
  }, [multiPaySupplier, supplierBills, multiPayCheckedIds, multiPayPriority, multiPayAmount]);

  const handleToggleMultiPayCheck = (billId: string) => {
    const nextChecked = multiPayCheckedIds.includes(billId)
      ? multiPayCheckedIds.filter(id => id !== billId)
      : [...multiPayCheckedIds, billId];
    setMultiPayCheckedIds(nextChecked);

    if (!isMultiPayCustomAmount && multiPaySupplier) {
      const nextSum = supplierBills
        .filter(b => b.supplierId === multiPaySupplier.supplierId && nextChecked.includes(b.id))
        .reduce((sum, b) => {
          const paid = b.payments.reduce((s, p) => s + p.amount, 0);
          return sum + Math.max(0, b.totalAmount - paid);
        }, 0);
      setMultiPayAmount(nextSum > 0 ? String(nextSum) : '');
    }
  };

  const handleConfirmMultiPayBills = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!multiPaySupplier) return;
    const rawPay = Number(multiPayAmount || 0);
    if (multiPayData.allocations.length === 0) {
      alert('Centang minimal 1 nota tagihan yang akan dibayar.');
      return;
    }
    if (!rawPay || rawPay <= 0) {
      alert('Masukkan nominal pembayaran yang valid.');
      return;
    }
    if (rawPay > multiPayData.selectedTotalRemaining) {
      alert(`Nominal pembayaran melebihi total sisa nota terpilih (${formatCurrency(multiPayData.selectedTotalRemaining)}).`);
      return;
    }

    const allocations = multiPayData.allocations
      .filter(a => a.allocated > 0)
      .map(a => ({ billId: a.bill.id, amount: a.allocated }));
    if (allocations.length === 0) return;

    const totalAllocated = allocations.reduce((s, a) => s + a.amount, 0);
    if (
      !validateExpenseOutflow({
        fundingSource: multiPayFunding,
        fundingAccountId: multiPayFunding === 'Transfer Bank' ? multiPayAccountId : undefined,
        amount: totalAllocated,
      })
    ) {
      return;
    }

    const accountName = multiPayFunding === 'Transfer Bank' ? resolveAccountName(multiPayAccountId) : undefined;
    const backdateCheck = checkBackdateAgainstOpening({
      txDate: multiPayDate,
      fundingSource: multiPayFunding,
      fundingAccountId: multiPayFunding === 'Transfer Bank' ? multiPayAccountId : undefined,
      fundingAccountName: accountName,
      cashDrawerState,
      accountBalancesMeta,
      paymentMethods,
    });
    if (backdateCheck.isBackdated && !window.confirm(backdateCheck.warningMessage)) {
      return;
    }
    if (isSavingAction) return;
    setIsSavingAction(true);
    try {
      let ok: boolean | void = true;
      if (onBulkPaySupplierBills) {
        ok = await onBulkPaySupplierBills({
          allocations,
          date: multiPayDate,
          fundingSource: multiPayFunding,
          fundingAccountId: multiPayFunding === 'Transfer Bank' && multiPayAccountId ? multiPayAccountId : undefined,
          fundingAccountName: accountName,
          notes: multiPayNotes.trim() || undefined,
        });
      } else {
        for (const a of allocations) {
          const singleOk = await onPaySupplierBill(a.billId, {
            date: multiPayDate,
            amount: a.amount,
            fundingSource: multiPayFunding,
            fundingAccountId: multiPayFunding === 'Transfer Bank' && multiPayAccountId ? multiPayAccountId : undefined,
            fundingAccountName: accountName,
            notes: multiPayNotes.trim() || undefined,
          });
          if (singleOk === false) {
            ok = false;
            break;
          }
        }
      }

      if (ok !== false) {
        // Clear checked IDs for paid bills
        setSelectedBillIds(prev => {
          const next = { ...prev };
          multiPayCheckedIds.forEach(id => {
            delete next[id];
          });
          return next;
        });
        setMultiPaySupplier(null);
      }
    } finally {
      setIsSavingAction(false);
    }
  };

  const handleOpenPayBill = (bill: SupplierBill) => {
    const paid = bill.payments.reduce((s, p) => s + p.amount, 0);
    const rem = Math.max(0, bill.totalAmount - paid);
    setPayingBill(bill);
    setBillPayDate(today);
    setBillPayAmount(rem.toString());
    setBillPayFunding('Transfer Bank');
    setBillPayAccountId(nonCashAccounts[0]?.id || '');
    setBillPayNotes('');
  };

  const handleOpenEditBill = (bill: SupplierBill) => {
    setEditingBill(bill);
    setEditBillSupplierId(String(bill.supplierId));
    setEditBillInvoice(bill.invoiceNumber);
    setEditBillDesc(bill.description);
    setEditBillDate(bill.date);
    setEditBillDueDate(bill.dueDate);
    setEditBillAmount(String(bill.totalAmount));
    setEditBillNotes(bill.notes || '');
  };

  const handleSaveEditBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBill) return;
    const isPurchaseLinked = Boolean(editingBill.purchaseId);
    const sup = suppliers.find(s => s.id === Number(editBillSupplierId));
    const totalAmt = isPurchaseLinked ? editingBill.totalAmount : Number(editBillAmount);
    if (!totalAmt || totalAmt <= 0) {
      alert('Total tagihan harus lebih dari 0.');
      return;
    }
    await onUpdateSupplierBill({
      ...editingBill,
      supplierId: isPurchaseLinked ? editingBill.supplierId : (sup ? sup.id : editingBill.supplierId),
      supplierName: isPurchaseLinked ? editingBill.supplierName : (sup ? sup.name : editingBill.supplierName),
      invoiceNumber: editBillInvoice.trim() || editingBill.invoiceNumber,
      description: editBillDesc.trim() || editingBill.description,
      date: isPurchaseLinked ? editingBill.date : editBillDate,
      dueDate: editBillDueDate,
      totalAmount: totalAmt,
      notes: editBillNotes.trim() || undefined,
    });
    setEditingBill(null);
  };

  const editingBillParent = useMemo(
    () => (editingBillPayment ? supplierBills.find(b => b.id === editingBillPayment.billId) || null : null),
    [editingBillPayment, supplierBills]
  );

  const editBillPayPeriodWarnings = useMemo<string[]>(() => {
    if (!editingBillPayment) return [];
    const prev = editingBillPayment.payment;
    const prevAccId = prev.fundingAccountId || '';
    const nextAccId = editBillPayFunding === 'Transfer Bank' ? editBillPayAccountId : '';
    const paymentOrDateChanged =
      editBillPayDate !== prev.date ||
      editBillPayFunding !== prev.fundingSource ||
      nextAccId !== prevAccId;
    if (!paymentOrDateChanged) return [];
    return detectFinancialPeriodWarnings({
      dates: [prev.date, editBillPayDate],
      fundingSource: editBillPayFunding,
      fundingAccountId: nextAccId || undefined,
      fundingAccountName: editBillPayFunding === 'Transfer Bank' ? resolveAccountName(editBillPayAccountId) : undefined,
      previousFundingSource: prev.fundingSource,
      previousFundingAccountId: prevAccId || undefined,
      previousFundingAccountName: prev.fundingAccountName,
      cashDrawerState,
      cashDrawerLogs,
      accountBalancesMeta,
      ownerMonthlyClosings,
      paymentMethods,
    });
  }, [
    editingBillPayment,
    editBillPayDate,
    editBillPayFunding,
    editBillPayAccountId,
    cashDrawerState,
    cashDrawerLogs,
    accountBalancesMeta,
    ownerMonthlyClosings,
    paymentMethods,
    nonCashAccounts,
  ]);

  const handleOpenEditBillPayment = (billId: string, payment: BillPayment) => {
    setEditingBillPayment({ billId, payment });
    setEditBillPayDate(payment.date);
    setEditBillPayAmount(String(payment.amount));
    setEditBillPayFunding(payment.fundingSource);
    setEditBillPayAccountId(payment.fundingAccountId || '');
    setEditBillPayNotes(payment.notes || '');
    setEditBillPayReason('');
    setShowEditBillPayWarningConfirm(false);
  };

  const submitEditBillPayment = async (confirmedWarnings = false) => {
    if (!editingBillPayment || isSavingAction) return;
    const isBillLunas = editingBillParent?.status === 'Lunas';
    const num = isBillLunas ? editingBillPayment.payment.amount : parseFloat(editBillPayAmount);
    if (!num || num <= 0) {
      alert('Masukkan nominal pembayaran yang valid.');
      return;
    }
    if (
      !validateExpenseOutflow({
        fundingSource: editBillPayFunding,
        fundingAccountId: editBillPayFunding === 'Transfer Bank' ? editBillPayAccountId : undefined,
        amount: num,
        txDate: editBillPayDate,
        previousDate: editingBillPayment.payment.date,
        previousOutflow: {
          fundingSource: editingBillPayment.payment.fundingSource,
          fundingAccountId: editingBillPayment.payment.fundingAccountId,
          amount: editingBillPayment.payment.amount,
        },
      })
    ) {
      return;
    }
    if (editBillPayPeriodWarnings.length > 0 && !confirmedWarnings) {
      setShowEditBillPayWarningConfirm(true);
      return;
    }
    const accountName = editBillPayFunding === 'Transfer Bank' ? resolveAccountName(editBillPayAccountId) : undefined;
    setIsSavingAction(true);
    try {
      const ok = await onUpdateSupplierBillPayment(
        editingBillPayment.billId,
        editingBillPayment.payment.id,
        {
          date: editBillPayDate,
          amount: num,
          fundingSource: editBillPayFunding,
          fundingAccountId: editBillPayFunding === 'Transfer Bank' && editBillPayAccountId ? editBillPayAccountId : undefined,
          fundingAccountName: accountName,
          notes: editBillPayNotes.trim() || undefined,
        },
        {
          reason: editBillPayReason.trim() || undefined,
          warningAcknowledged: editBillPayPeriodWarnings,
        }
      );
      if (ok !== false) {
        setEditingBillPayment(null);
        setShowEditBillPayWarningConfirm(false);
      }
    } finally {
      setIsSavingAction(false);
    }
  };

  const handleSaveEditBillPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitEditBillPayment(false);
  };

  const handleConfirmPayBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingBill) return;
    const num = parseFloat(billPayAmount);
    if (!num || num <= 0) {
      alert('Masukkan nominal pembayaran yang valid.');
      return;
    }
    if (
      !validateExpenseOutflow({
        fundingSource: billPayFunding,
        fundingAccountId: billPayFunding === 'Transfer Bank' ? billPayAccountId : undefined,
        amount: num,
      })
    ) {
      return;
    }
    const accountName = billPayFunding === 'Transfer Bank' ? resolveAccountName(billPayAccountId) : undefined;
    const backdateCheck = checkBackdateAgainstOpening({
      txDate: billPayDate,
      fundingSource: billPayFunding,
      fundingAccountId: billPayFunding === 'Transfer Bank' ? billPayAccountId : undefined,
      fundingAccountName: accountName,
      cashDrawerState,
      accountBalancesMeta,
      paymentMethods,
    });
    if (backdateCheck.isBackdated && !window.confirm(backdateCheck.warningMessage)) {
      return;
    }
    if (isSavingAction) return;
    setIsSavingAction(true);
    try {
      const ok = await onPaySupplierBill(payingBill.id, {
        date: billPayDate,
        amount: num,
        fundingSource: billPayFunding,
        fundingAccountId: billPayFunding === 'Transfer Bank' && billPayAccountId ? billPayAccountId : undefined,
        fundingAccountName: accountName,
        notes: billPayNotes.trim() || undefined,
      });
      if (ok !== false) {
        setPayingBill(null);
      }
    } finally {
      setIsSavingAction(false);
    }
  };

  const handleOpenAddBank = (prefillDebt?: DebtItem) => {
    setBankType('flat');
    setBankTenor('');
    setBankMonthlyFlat('');
    setBankStartDate(todayWib);
    setBankPriorPaidCount('0');
    if (prefillDebt) {
      setBankDebtId(prefillDebt.id.toString());
      setBankSyncToDebts(true);
      setBankName(prefillDebt.name);
      setBankCreditLimit(prefillDebt.value.toString());
      setBankRemaining(prefillDebt.value.toString());
    } else {
      setBankDebtId('');
      setBankSyncToDebts(true);
      setBankName('');
      setBankCreditLimit('');
      setBankRemaining('');
    }
    setBankNextDue('');
    setBankNotes('');
    setAddBankOpen(true);
  };

  const handleDebtSelectionChange = (selectedId: string) => {
    setBankDebtId(selectedId);
    if (selectedId) {
      const found = debts.find(d => d.id === Number(selectedId));
      if (found) {
        setBankName(found.name);
        setBankCreditLimit(found.value.toString());
        setBankRemaining(found.value.toString());
        setBankSyncToDebts(true);
      }
    }
  };

  const handleSaveBankInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    const limit = parseFloat(bankCreditLimit) || 0;
    const rem = parseFloat(bankRemaining) || limit;
    const tenor = Math.floor(parseFloat(bankTenor) || 0);
    const monthlyFlat = parseFloat(bankMonthlyFlat) || 0;
    const priorPaid = Math.max(0, Math.floor(parseFloat(bankPriorPaidCount) || 0));

    if (!bankName.trim() || rem <= 0) {
      alert('Nama bank/kredit dan nominal pokok pinjaman harus valid.');
      return;
    }
    if (tenor <= 0) {
      alert('Tenor pinjaman (dalam bulan) wajib diisi minimal 1 bulan.');
      return;
    }
    if (!bankStartDate) {
      alert('Tanggal mulai angsuran / jatuh tempo pertama wajib diisi.');
      return;
    }
    if (bankType === 'flat' && monthlyFlat <= 0) {
      alert('Nominal angsuran flat per bulan harus lebih dari 0.');
      return;
    }
    if (bankType === 'flat' && monthlyFlat * tenor < (limit || rem)) {
      alert('Total angsuran flat (Angsuran × Tenor) lebih kecil dari Pokok Pinjaman Awal. Periksa kembali nominal flat atau tenor.');
      return;
    }
    if (priorPaid >= tenor) {
      alert('Jumlah angsuran yang sudah terbayar tidak boleh sama atau melebihi total tenor.');
      return;
    }

    const dueDay = Number(bankStartDate.slice(8, 10)) || undefined;
    await onAddBankInstallment({
      debtId: bankDebtId ? Number(bankDebtId) : undefined,
      syncToDebts: bankSyncToDebts,
      name: bankName.trim(),
      installmentType: bankType,
      creditLimit: limit > 0 ? limit : rem,
      remainingPrincipal: rem,
      tenorMonths: tenor,
      startDate: bankStartDate,
      monthlyInstallment: bankType === 'flat' ? monthlyFlat : undefined,
      priorPaidCount: priorPaid > 0 ? priorPaid : undefined,
      dueDayOfMonth: dueDay,
      nextDueDate: bankNextDue || undefined,
      notes: bankNotes.trim() || undefined,
    });
    setAddBankOpen(false);
  };

  const handleOpenEditBank = (inst: BankInstallment) => {
    setEditingBank(inst);
    setEditBankType(inst.installmentType === 'flat' ? 'flat' : 'flexible');
    setEditBankName(inst.name);
    setEditBankLimit(String(inst.creditLimit));
    setEditBankRemaining(String(inst.remainingPrincipal));
    setEditBankTenor(inst.tenorMonths ? String(inst.tenorMonths) : '');
    setEditBankMonthlyFlat(inst.monthlyInstallment ? String(inst.monthlyInstallment) : '');
    setEditBankStartDate(inst.startDate || '');
    setEditBankPriorPaidCount(String(inst.priorPaidCount || 0));
    setEditBankNextDue(inst.nextDueDate || '');
    setEditBankNotes(inst.notes || '');
  };

  const handleSaveEditBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBank) return;
    const limit = parseFloat(editBankLimit) || 0;
    const rem = parseFloat(editBankRemaining);
    const tenor = Math.floor(parseFloat(editBankTenor) || 0);
    const monthlyFlat = parseFloat(editBankMonthlyFlat) || 0;
    const priorPaid = Math.max(0, Math.floor(parseFloat(editBankPriorPaidCount) || 0));

    if (!editBankName.trim() || isNaN(rem) || rem < 0) {
      alert('Nama cicilan dan sisa pokok harus valid.');
      return;
    }
    if (editBankType === 'flat' && (tenor <= 0 || monthlyFlat <= 0)) {
      alert('Untuk tipe Flat, tenor dan nominal angsuran per bulan harus lebih dari 0.');
      return;
    }
    if (editBankType === 'flat' && tenor > 0 && monthlyFlat * tenor < (limit || rem)) {
      alert('Total angsuran flat (Angsuran × Tenor) lebih kecil dari Pokok Pinjaman Awal.');
      return;
    }

    const derivedDueDay = editBankStartDate
      ? Number(editBankStartDate.slice(8, 10)) || editingBank.dueDayOfMonth
      : editBankNextDue
      ? Number(editBankNextDue.slice(8, 10)) || editingBank.dueDayOfMonth
      : editingBank.dueDayOfMonth;

    await onUpdateBankInstallment({
      ...editingBank,
      name: editBankName.trim(),
      installmentType: editBankType,
      creditLimit: limit > 0 ? limit : rem,
      remainingPrincipal: rem,
      tenorMonths: tenor > 0 ? tenor : undefined,
      startDate: editBankStartDate || undefined,
      monthlyInstallment: editBankType === 'flat' && monthlyFlat > 0 ? monthlyFlat : undefined,
      priorPaidCount: priorPaid > 0 ? priorPaid : undefined,
      dueDayOfMonth: derivedDueDay,
      nextDueDate: editBankNextDue || undefined,
      notes: editBankNotes.trim() || undefined,
    });
    setEditingBank(null);
  };

  const handleOpenPayBank = (inst: BankInstallment, targetSlot?: BankInstallmentSlot) => {
    const schedule = bankScheduleMap.get(inst.id) || computeBankInstallmentSchedule(inst, todayWib);
    setPayingBank(inst);
    setBankPayDate(todayWib);
    setBankPayFunding('Transfer Bank');
    setBankPayAccountId(nonCashAccounts[0]?.id || '');

    if (targetSlot) {
      const slotIdx = schedule.slots.findIndex(s => s.installmentNumber === targetSlot.installmentNumber);
      const afterSlot = slotIdx >= 0 && slotIdx + 1 < schedule.slots.length ? schedule.slots[slotIdx + 1] : null;
      setBankPayPeriod(targetSlot.ym);
      setBankPayNumber(targetSlot.installmentNumber);
      if (schedule.installmentType === 'flat' && inst.monthlyInstallment) {
        const isLast = schedule.tenorMonths ? targetSlot.installmentNumber >= schedule.tenorMonths : false;
        const pSuggested = isLast
          ? Math.min(inst.remainingPrincipal, inst.monthlyInstallment)
          : Math.min(inst.remainingPrincipal, schedule.avgPrincipalPerMonth || inst.monthlyInstallment);
        setBankPayTotal(String(inst.monthlyInstallment));
        setBankPayPrincipal(String(pSuggested));
      } else {
        setBankPayTotal('');
        setBankPayPrincipal(
          schedule.avgPrincipalPerMonth
            ? String(Math.min(inst.remainingPrincipal, schedule.avgPrincipalPerMonth))
            : ''
        );
      }
      setBankPayNextDue(afterSlot?.dueDate || schedule.suggestedNextPayment.nextDueDate || '');
      const tenorSuffix = schedule.tenorMonths ? `/${schedule.tenorMonths}` : '';
      setBankPayNotes(`Angsuran ke-${targetSlot.installmentNumber}${tenorSuffix} (${targetSlot.monthLabel})`);
    } else {
      const sug = schedule.suggestedNextPayment;
      setBankPayPeriod(sug.installmentPeriod || '');
      setBankPayNumber(sug.installmentNumber);
      setBankPayTotal(sug.totalPaid !== '' ? String(sug.totalPaid) : '');
      setBankPayPrincipal(sug.principalPaid !== '' ? String(sug.principalPaid) : '');
      setBankPayNextDue(sug.nextDueDate || '');
      setBankPayNotes(sug.notes || '');
    }
  };

  const handleBankPayTotalChange = (val: string) => {
    setBankPayTotal(val);
    // Hanya auto-samakan jika tipe lama tanpa tenor & user belum mengisi porsi pokok
    if (!payingBank?.installmentType && !payingBank?.tenorMonths && !bankPayPrincipal) {
      setBankPayPrincipal(val);
    }
  };

  const handleConfirmPayBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingBank) return;
    const total = parseFloat(bankPayTotal) || 0;
    const principal = parseFloat(bankPayPrincipal) || 0;
    if (total <= 0) {
      alert('Nominal pembayaran harus lebih dari 0.');
      return;
    }
    if (principal < 0 || principal > total) {
      alert('Porsi pengurang pokok tidak boleh negatif atau melebihi total yang dibayar.');
      return;
    }
    const interest = Math.max(0, total - principal);
    if (
      !validateExpenseOutflow({
        fundingSource: bankPayFunding,
        fundingAccountId: bankPayFunding === 'Transfer Bank' ? bankPayAccountId : undefined,
        amount: total,
      })
    ) {
      return;
    }
    const accountName = bankPayFunding === 'Transfer Bank' ? resolveAccountName(bankPayAccountId) : undefined;
    const backdateCheck = checkBackdateAgainstOpening({
      txDate: bankPayDate,
      fundingSource: bankPayFunding,
      fundingAccountId: bankPayFunding === 'Transfer Bank' ? bankPayAccountId : undefined,
      fundingAccountName: accountName,
      cashDrawerState,
      accountBalancesMeta,
      paymentMethods,
    });
    if (backdateCheck.isBackdated && !window.confirm(backdateCheck.warningMessage)) {
      return;
    }
    if (isSavingAction) return;
    setIsSavingAction(true);
    try {
      const ok = await onPayBankInstallment(payingBank.id, {
        date: bankPayDate,
        totalPaid: total,
        principalPaid: principal,
        interestPaid: interest,
        fundingSource: bankPayFunding,
        fundingAccountId: bankPayFunding === 'Transfer Bank' && bankPayAccountId ? bankPayAccountId : undefined,
        fundingAccountName: accountName,
        installmentPeriod: bankPayPeriod || undefined,
        installmentNumber: bankPayNumber,
        nextDueDate: bankPayNextDue || undefined,
        notes: bankPayNotes.trim() || undefined,
      });
      if (ok !== false) {
        setPayingBank(null);
      }
    } finally {
      setIsSavingAction(false);
    }
  };

  const editingBankParent = useMemo(
    () => (editingBankPayment ? bankInstallments.find(b => b.id === editingBankPayment.installmentId) || null : null),
    [editingBankPayment, bankInstallments]
  );

  const editBankPayPeriodWarnings = useMemo<string[]>(() => {
    if (!editingBankPayment) return [];
    const prev = editingBankPayment.payment;
    const prevAccId = prev.fundingAccountId || '';
    const nextAccId = editBankPayFunding === 'Transfer Bank' ? editBankPayAccountId : '';
    const paymentOrDateChanged =
      editBankPayDate !== prev.date ||
      editBankPayFunding !== prev.fundingSource ||
      nextAccId !== prevAccId;
    if (!paymentOrDateChanged) return [];
    return detectFinancialPeriodWarnings({
      dates: [prev.date, editBankPayDate],
      fundingSource: editBankPayFunding,
      fundingAccountId: nextAccId || undefined,
      fundingAccountName: editBankPayFunding === 'Transfer Bank' ? resolveAccountName(editBankPayAccountId) : undefined,
      previousFundingSource: prev.fundingSource,
      previousFundingAccountId: prevAccId || undefined,
      previousFundingAccountName: prev.fundingAccountName,
      cashDrawerState,
      cashDrawerLogs,
      accountBalancesMeta,
      ownerMonthlyClosings,
      paymentMethods,
    });
  }, [
    editingBankPayment,
    editBankPayDate,
    editBankPayFunding,
    editBankPayAccountId,
    cashDrawerState,
    cashDrawerLogs,
    accountBalancesMeta,
    ownerMonthlyClosings,
    paymentMethods,
    nonCashAccounts,
  ]);

  const handleOpenEditBankPayment = (installmentId: string, payment: BankInstallmentPayment) => {
    setEditingBankPayment({ installmentId, payment });
    setEditBankPayDate(payment.date);
    setEditBankPayTotal(String(payment.totalPaid));
    setEditBankPayPrincipal(String(payment.principalPaid));
    setEditBankPayFunding(payment.fundingSource);
    setEditBankPayAccountId(payment.fundingAccountId || '');
    setEditBankPayNotes(payment.notes || '');
    setEditBankPayReason('');
    setShowEditBankPayWarningConfirm(false);
  };

  const submitEditBankPayment = async (confirmedWarnings = false) => {
    if (!editingBankPayment || isSavingAction) return;
    const isBankLunas = editingBankParent?.status === 'Lunas';
    const total = isBankLunas ? editingBankPayment.payment.totalPaid : (parseFloat(editBankPayTotal) || 0);
    const principal = isBankLunas ? editingBankPayment.payment.principalPaid : (parseFloat(editBankPayPrincipal) || 0);
    if (total <= 0) {
      alert('Nominal pembayaran harus lebih dari 0.');
      return;
    }
    if (principal < 0 || principal > total) {
      alert('Porsi pengurang pokok tidak boleh negatif atau melebihi total yang dibayar.');
      return;
    }
    if (
      !validateExpenseOutflow({
        fundingSource: editBankPayFunding,
        fundingAccountId: editBankPayFunding === 'Transfer Bank' ? editBankPayAccountId : undefined,
        amount: total,
        txDate: editBankPayDate,
        previousDate: editingBankPayment.payment.date,
        previousOutflow: {
          fundingSource: editingBankPayment.payment.fundingSource,
          fundingAccountId: editingBankPayment.payment.fundingAccountId,
          amount: editingBankPayment.payment.totalPaid,
        },
      })
    ) {
      return;
    }
    if (editBankPayPeriodWarnings.length > 0 && !confirmedWarnings) {
      setShowEditBankPayWarningConfirm(true);
      return;
    }
    const interest = isBankLunas ? editingBankPayment.payment.interestPaid : Math.max(0, total - principal);
    const accountName = editBankPayFunding === 'Transfer Bank' ? resolveAccountName(editBankPayAccountId) : undefined;
    setIsSavingAction(true);
    try {
      const ok = await onUpdateBankInstallmentPayment(
        editingBankPayment.installmentId,
        editingBankPayment.payment.id,
        {
          date: editBankPayDate,
          totalPaid: total,
          principalPaid: principal,
          interestPaid: interest,
          fundingSource: editBankPayFunding,
          fundingAccountId: editBankPayFunding === 'Transfer Bank' && editBankPayAccountId ? editBankPayAccountId : undefined,
          fundingAccountName: accountName,
          notes: editBankPayNotes.trim() || undefined,
        },
        {
          reason: editBankPayReason.trim() || undefined,
          warningAcknowledged: editBankPayPeriodWarnings,
        }
      );
      if (ok !== false) {
        setEditingBankPayment(null);
        setShowEditBankPayWarningConfirm(false);
      }
    } finally {
      setIsSavingAction(false);
    }
  };

  const handleSaveEditBankPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitEditBankPayment(false);
  };

  // ==========================================
  // 3. STATE: PENGELUARAN PRIBADI / LAIN-LAIN
  // ==========================================
  const [privName, setPrivName] = useState('');
  const [privCat, setPrivCat] = useState(PRIVATE_CATEGORIES[0]);
  const [privAmount, setPrivAmount] = useState('');
  const [privDate, setPrivDate] = useState(today);
  const [privFunding, setPrivFunding] = useState<PrivateFundingSource>('Uang Pribadi Owner');
  const [privAccountId, setPrivAccountId] = useState<string>('');
  const [privGuest, setPrivGuest] = useState('');
  const [privNeedsReimburse, setPrivNeedsReimburse] = useState(false);
  const [privNotes, setPrivNotes] = useState('');
  const [privSearch, setPrivSearch] = useState('');
  const [privStartDate, setPrivStartDate] = useState('');
  const [privEndDate, setPrivEndDate] = useState('');

  // Modal: Edit Private Expense
  const [editingPrivate, setEditingPrivate] = useState<PrivateExpenseItem | null>(null);
  const [editPrivName, setEditPrivName] = useState('');
  const [editPrivCat, setEditPrivCat] = useState(PRIVATE_CATEGORIES[0]);
  const [editPrivAmount, setEditPrivAmount] = useState('');
  const [editPrivDate, setEditPrivDate] = useState(today);
  const [editPrivFunding, setEditPrivFunding] = useState<PrivateFundingSource>('Uang Pribadi Owner');
  const [editPrivAccountId, setEditPrivAccountId] = useState('');
  const [editPrivGuest, setEditPrivGuest] = useState('');
  const [editPrivNeedsReimburse, setEditPrivNeedsReimburse] = useState(false);
  const [editPrivReimbursed, setEditPrivReimbursed] = useState(false);
  const [editPrivNotes, setEditPrivNotes] = useState('');
  const [editPrivReason, setEditPrivReason] = useState('');
  const [showEditPrivWarningConfirm, setShowEditPrivWarningConfirm] = useState(false);

  const editPrivPeriodWarnings = useMemo<string[]>(() => {
    if (!editingPrivate) return [];
    const prevAccId = editingPrivate.fundingAccountId || '';
    const nextAccId = editPrivFunding === 'Transfer Bank' ? editPrivAccountId : '';
    const paymentOrDateChanged =
      editPrivDate !== editingPrivate.date ||
      editPrivFunding !== editingPrivate.fundingSource ||
      nextAccId !== prevAccId;
    if (!paymentOrDateChanged) return [];
    return detectFinancialPeriodWarnings({
      dates: [editingPrivate.date, editPrivDate],
      fundingSource: editPrivFunding,
      fundingAccountId: nextAccId || undefined,
      fundingAccountName: editPrivFunding === 'Transfer Bank' ? resolveAccountName(editPrivAccountId) : undefined,
      previousFundingSource: editingPrivate.fundingSource,
      previousFundingAccountId: prevAccId || undefined,
      previousFundingAccountName: editingPrivate.fundingAccountName,
      cashDrawerState,
      cashDrawerLogs,
      accountBalancesMeta,
      ownerMonthlyClosings,
      paymentMethods,
    });
  }, [
    editingPrivate,
    editPrivDate,
    editPrivFunding,
    editPrivAccountId,
    cashDrawerState,
    cashDrawerLogs,
    accountBalancesMeta,
    ownerMonthlyClosings,
    paymentMethods,
    nonCashAccounts,
  ]);

  const handleOpenEditPrivate = (item: PrivateExpenseItem) => {
    setEditingPrivate(item);
    setEditPrivName(item.name);
    setEditPrivCat(item.category);
    setEditPrivAmount(String(item.amount));
    setEditPrivDate(item.date);
    setEditPrivFunding(item.fundingSource);
    setEditPrivAccountId(item.fundingAccountId || '');
    setEditPrivGuest(item.guestOrEvent || '');
    setEditPrivNeedsReimburse(Boolean(item.needsReimburse));
    setEditPrivReimbursed(Boolean(item.reimbursed));
    setEditPrivNotes(item.notes || '');
    setEditPrivReason('');
    setShowEditPrivWarningConfirm(false);
  };

  useEffect(() => {
    if (privFunding === 'Transfer Bank' && !privAccountId && nonCashAccounts.length > 0) {
      setPrivAccountId(nonCashAccounts[0].id);
    }
  }, [privFunding, privAccountId, nonCashAccounts]);

  const submitEditPrivate = async (confirmedWarnings = false) => {
    if (!editingPrivate || isSavingAction) return;
    const numAmount = Number(editPrivAmount);
    if (!editPrivName.trim() || !numAmount || numAmount <= 0) {
      alert('Nama keperluan dan nominal harus lebih dari 0.');
      return;
    }
    if (
      !validateExpenseOutflow({
        fundingSource: editPrivFunding,
        fundingAccountId: editPrivFunding === 'Transfer Bank' ? editPrivAccountId : undefined,
        amount: numAmount,
        txDate: editPrivDate,
        previousDate: editingPrivate.date,
        previousOutflow: {
          fundingSource: editingPrivate.fundingSource,
          fundingAccountId: editingPrivate.fundingAccountId,
          amount: editingPrivate.amount,
        },
      })
    ) {
      return;
    }
    if (editPrivPeriodWarnings.length > 0 && !confirmedWarnings) {
      setShowEditPrivWarningConfirm(true);
      return;
    }
    const accountName = editPrivFunding === 'Transfer Bank' ? resolveAccountName(editPrivAccountId) : undefined;
    setIsSavingAction(true);
    try {
      const ok = await onUpdatePrivateExpense(
        {
          ...editingPrivate,
          name: editPrivName.trim(),
          category: editPrivCat,
          amount: numAmount,
          date: editPrivDate,
          fundingSource: editPrivFunding,
          fundingAccountId: editPrivFunding === 'Transfer Bank' && editPrivAccountId ? editPrivAccountId : undefined,
          fundingAccountName: accountName,
          guestOrEvent: editPrivGuest.trim() || undefined,
          needsReimburse: editPrivFunding === 'Uang Pribadi Owner' ? editPrivNeedsReimburse : false,
          reimbursed: editPrivFunding === 'Uang Pribadi Owner' && editPrivNeedsReimburse ? editPrivReimbursed : false,
          notes: editPrivNotes.trim() || undefined,
        },
        {
          reason: editPrivReason.trim() || undefined,
          warningAcknowledged: editPrivPeriodWarnings,
        }
      );
      if (ok !== false) {
        setEditingPrivate(null);
        setShowEditPrivWarningConfirm(false);
      }
    } finally {
      setIsSavingAction(false);
    }
  };

  const handleSaveEditPrivate = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitEditPrivate(false);
  };

  const handlePrivSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = Number(privAmount);
    if (!privName.trim() || !numAmount || numAmount <= 0) {
      alert('Nama keperluan dan nominal harus lebih dari 0.');
      return;
    }
    if (
      !validateExpenseOutflow({
        fundingSource: privFunding,
        fundingAccountId: privFunding === 'Transfer Bank' ? privAccountId : undefined,
        amount: numAmount,
      })
    ) {
      return;
    }
    const accountName = privFunding === 'Transfer Bank' ? resolveAccountName(privAccountId) : undefined;
    const backdateCheck = checkBackdateAgainstOpening({
      txDate: privDate,
      fundingSource: privFunding,
      fundingAccountId: privFunding === 'Transfer Bank' ? privAccountId : undefined,
      fundingAccountName: accountName,
      cashDrawerState,
      accountBalancesMeta,
      paymentMethods,
    });
    if (backdateCheck.isBackdated && !window.confirm(backdateCheck.warningMessage)) {
      return;
    }
    if (isSavingAction) return;
    setIsSavingAction(true);
    try {
      const ok = await onAddPrivateExpense({
        name: privName.trim(),
        category: privCat,
        amount: numAmount,
        date: privDate,
        fundingSource: privFunding,
        fundingAccountId: privFunding === 'Transfer Bank' && privAccountId ? privAccountId : undefined,
        fundingAccountName: accountName,
        guestOrEvent: privGuest.trim() || undefined,
        needsReimburse: privFunding === 'Uang Pribadi Owner' ? privNeedsReimburse : false,
        reimbursed: false,
        notes: privNotes.trim() || undefined,
      });
      if (ok !== false) {
        setPrivName('');
        setPrivAmount('');
        setPrivDate(today);
        setPrivGuest('');
        setPrivNeedsReimburse(false);
        setPrivNotes('');
      }
    } finally {
      setIsSavingAction(false);
    }
  };

  const filteredPrivateExpenses = useMemo(() => {
    const sorted = [...privateExpenses].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return sorted.filter(p => {
      if (privStartDate && p.date < privStartDate) return false;
      if (privEndDate && p.date > privEndDate) return false;
      if (privSearch) {
        const q = privSearch.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          (p.guestOrEvent || '').toLowerCase().includes(q) ||
          (p.notes || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [privateExpenses, privSearch, privStartDate, privEndDate]);

  const privFilterLabel = useMemo(() => {
    const parts: string[] = [];
    if (privStartDate || privEndDate) {
      parts.push(`Periode: ${privStartDate || 'Awal'} s/d ${privEndDate || 'Sekarang'}`);
    } else {
      parts.push('Semua Periode');
    }
    if (privSearch) parts.push(`Pencarian: "${privSearch}"`);
    return parts.join(' | ');
  }, [privStartDate, privEndDate, privSearch]);

  const supplierFilterLabel = useMemo(() => {
    const parts: string[] = [];
    if (selectedSupplierFilter !== 'ALL') {
      const supName =
        suppliers.find(s => s.id === Number(selectedSupplierFilter))?.name ||
        supplierBills.find(b => b.supplierId === Number(selectedSupplierFilter))?.supplierName ||
        'Pemasok Terpilih';
      parts.push(`Pemasok: ${supName}`);
    } else {
      parts.push('Semua Pemasok');
    }
    parts.push(`Status: ${billStatusFilter}`);
    if (billSearch) parts.push(`Cari: "${billSearch}"`);
    return parts.join(' | ');
  }, [selectedSupplierFilter, billStatusFilter, billSearch, suppliers, supplierBills]);

  const privateStats = useMemo(() => {
    const total = privateExpenses.reduce((s, p) => s + p.amount, 0);
    const fromStore = privateExpenses.filter(p => p.fundingSource !== 'Uang Pribadi Owner').reduce((s, p) => s + p.amount, 0);
    const pendingReimburse = privateExpenses
      .filter(p => p.fundingSource === 'Uang Pribadi Owner' && p.needsReimburse && !p.reimbursed)
      .reduce((s, p) => s + p.amount, 0);
    return { total, fromStore, pendingReimburse };
  }, [privateExpenses]);

  // ==========================================
  // RENDERERS
  // ==========================================
  const renderOperationalTab = () => {
    let lastDate: string | null = null;
    return (
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
        <div className="lg:col-span-2">
          <div className="bg-white p-6 rounded-xl shadow-md h-full border">
            <h2 className="text-xl font-bold mb-1">Catat Pengeluaran Operasional</h2>
            <p className="text-xs text-gray-500 mb-4">Pastikan sumber dana dipilih dengan tepat agar mutasi kas dan laporan tetap akurat.</p>
            <form onSubmit={handleOpSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">Nama Pengeluaran</label>
                <input
                  type="text"
                  value={expenseName}
                  onChange={e => setExpenseName(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:ring-pink-500 focus:border-pink-500"
                  placeholder="e.g., Makan Siang Karyawan"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Kategori</label>
                <select
                  value={category}
                  onChange={e => setCategory(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 bg-white rounded-md shadow-sm focus:ring-pink-500 focus:border-pink-500"
                >
                  {OPERATIONAL_CATEGORIES.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Jumlah (Rp)</label>
                  <input
                    type="number"
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                    className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:ring-pink-500 focus:border-pink-500"
                    placeholder="50000"
                    required
                    min="0"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Tanggal</label>
                  <input
                    type="date"
                    value={date}
                    onChange={e => setDate(e.target.value)}
                    className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:ring-pink-500 focus:border-pink-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Sumber Dana</label>
                <select
                  value={opFundingSource}
                  onChange={e => setOpFundingSource(e.target.value as ExpenseFundingSource)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 bg-white rounded-md shadow-sm focus:ring-pink-500 focus:border-pink-500"
                >
                  <option value="Kas Laci">Tunai + Kas Awal (Kas Laci) — Memotong Laci</option>
                  <option value="Transfer Bank">Transfer Bank / Non-Laci — Tidak Memotong Laci</option>
                  <option value="Kas Dipegang Owner">Kas Dipegang Owner (Titipan Toko)</option>
                </select>
              </div>
              {opFundingSource === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                <div>
                  <label className="block text-sm font-medium text-gray-700">Pilih Rekening / Dompet Non-Tunai *</label>
                  <select
                    value={opAccountId}
                    onChange={e => setOpAccountId(e.target.value)}
                    required
                    className="mt-1 block w-full px-3 py-2 border border-indigo-300 bg-indigo-50/40 rounded-md shadow-sm text-sm focus:ring-pink-500 focus:border-pink-500"
                  >
                    <option value="">-- Pilih Rekening / Dompet --</option>
                    {nonCashAccounts.map(acc => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.type})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {renderBalanceHint(opFundingSource, opAccountId, Number(amount || 0))}
              <div>
                <label className="block text-sm font-medium text-gray-700">Catatan (Opsional)</label>
                <input
                  type="text"
                  value={opNotes}
                  onChange={e => setOpNotes(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm text-sm"
                  placeholder="Keterangan tambahan..."
                />
              </div>
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isSavingAction}
                  title="Simpan catatan pengeluaran baru ke riwayat dan perbarui saldo sumber dana"
                  className="w-full bg-pink-600 text-white py-2.5 rounded-lg font-bold hover:bg-pink-700 disabled:bg-pink-300 transition-colors"
                >
                  {isSavingAction ? 'Menyimpan...' : 'Simpan Pengeluaran Operasional'}
                </button>
              </div>
            </form>
          </div>
        </div>

        <div className="lg:col-span-3 min-w-0">
          <div className="bg-white p-3.5 sm:p-6 rounded-xl shadow-md h-full flex flex-col border min-w-0">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
              <div className="min-w-0">
                <h2 className="text-xl font-bold">Riwayat Pengeluaran Operasional</h2>
                <p className="text-xs text-gray-500 mt-0.5">Cari, saring tanggal, cetak, atau ekspor catatan pengeluaran yang telah tersimpan.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleOpenPrintPreview(
                      'Laporan Pengeluaran Operasional',
                      buildOperationalExpensesHtml(filteredExpenses, expenseMetadata, opFilterLabel, storeInfo),
                      () => exportOperationalExpensesExcel(filteredExpenses, expenseMetadata, opFilterLabel)
                    )
                  }
                  disabled={filteredExpenses.length === 0}
                  title="Cetak daftar riwayat pengeluaran sesuai filter yang tampil"
                  className="inline-flex items-center px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 disabled:opacity-40"
                >
                  <PrinterIcon className="h-4 w-4 mr-1.5 text-pink-600" /> Cetak
                </button>
                <button
                  type="button"
                  onClick={() => exportOperationalExpensesExcel(filteredExpenses, expenseMetadata, opFilterLabel)}
                  disabled={filteredExpenses.length === 0}
                  title="Unduh data riwayat pengeluaran ke format Excel"
                  className="inline-flex items-center px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-40"
                >
                  <ArrowDownTrayIcon className="h-4 w-4 mr-1.5" /> Export Excel
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mb-3">
              <div className="relative flex-1 min-w-[180px]">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
                </div>
                <input
                  type="text"
                  placeholder="Cari nama/kategori pengeluaran..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSearchOperationalHistory();
                    }
                  }}
                  className="w-full pl-10 pr-4 py-2 border rounded-lg text-sm focus:ring-pink-500 focus:border-pink-500"
                />
              </div>
              <input
                type="date"
                value={opStartDate}
                onChange={e => setOpStartDate(e.target.value)}
                title="Dari Tanggal"
                className="px-2.5 py-2 border rounded-lg text-xs text-gray-700"
              />
              <input
                type="date"
                value={opEndDate}
                onChange={e => setOpEndDate(e.target.value)}
                title="Sampai Tanggal"
                className="px-2.5 py-2 border rounded-lg text-xs text-gray-700"
              />
              {!isDemoMode && onSearchExpensesHistory && (
                <button
                  type="button"
                  onClick={() => void handleSearchOperationalHistory()}
                  disabled={isSearchingExpenseHistory}
                  title="Saring riwayat pengeluaran berdasarkan kata kunci dan rentang tanggal"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:bg-pink-300 whitespace-nowrap"
                >
                  {isSearchingExpenseHistory ? (
                    <span className="h-3.5 w-3.5 rounded-full border-2 border-white/40 border-t-white animate-spin" aria-hidden="true" />
                  ) : (
                    <MagnifyingGlassIcon className="h-3.5 w-3.5" />
                  )}
                  <span>{isSearchingExpenseHistory ? 'Mencari...' : 'Cari Data Pengeluaran'}</span>
                </button>
              )}
              {(opStartDate || opEndDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setOpStartDate('');
                    setOpEndDate('');
                    setExpenseHistoryStatus(null);
                  }}
                  className="px-2.5 py-2 text-xs font-semibold text-gray-600 bg-gray-100 rounded-lg hover:bg-gray-200"
                >
                  Reset Tgl
                </button>
              )}
            </div>
            {expenseHistoryStatus && (
              <div
                className={`mb-3 px-3 py-2 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2 border ${
                  expenseHistoryStatus.tone === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : expenseHistoryStatus.tone === 'error'
                      ? 'bg-red-50 border-red-200 text-red-700'
                      : expenseHistoryStatus.tone === 'empty'
                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                        : 'bg-blue-50 border-blue-200 text-blue-800'
                }`}
              >
                <div className="flex items-center gap-2">
                  {isSearchingExpenseHistory && (
                    <span className="h-3.5 w-3.5 rounded-full border-2 border-blue-300 border-t-blue-700 animate-spin shrink-0" aria-hidden="true" />
                  )}
                  <span>{expenseHistoryStatus.message}</span>
                </div>
                {!isSearchingExpenseHistory && (
                  <button
                    type="button"
                    onClick={() => setExpenseHistoryStatus(null)}
                    className="font-semibold underline opacity-80 hover:opacity-100"
                  >
                    Tutup
                  </button>
                )}
              </div>
            )}
            {!isDemoMode && !isFullHistoryLoaded && !expenseHistoryStatus && (
              <p className="text-[11px] text-gray-500 mb-3">
                Default menampilkan pengeluaran 30 hari terakhir. Ketik kata kunci / pilih tanggal lalu klik <b>Cari Data Pengeluaran</b> untuk mencari riwayat lebih lama.
              </p>
            )}
            <div className="overflow-x-auto flex-1">
              <table className="min-w-full bg-white text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Tanggal</th>
                    <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Nama</th>
                    <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Kategori & Sumber</th>
                    <th className="py-3 px-4 text-right text-xs font-medium text-gray-500 uppercase">Jumlah</th>
                    <th className="py-3 px-4 text-center text-xs font-medium text-gray-500 uppercase">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {paginatedExpenses.map(exp => {
                    const showDate = exp.date !== lastDate;
                    lastDate = exp.date;
                    const meta = expenseMetadata[exp.id];
                    const funding = meta?.fundingSource || 'Kas Laci';
                    return (
                      <tr key={exp.id} className="hover:bg-gray-50">
                        <td className="py-3 px-4 whitespace-nowrap text-gray-500">
                          {showDate ? new Date(exp.date).toLocaleDateString('id-ID') : ''}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-gray-900">{exp.name}</p>
                          {meta?.purchaseId && (
                            <span className="inline-block text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded font-semibold mt-0.5">
                              Otomatis dari Barang Masuk
                            </span>
                          )}
                          {meta?.ownerTxId && (
                            <span className="inline-block text-[10px] bg-fuchsia-50 text-fuchsia-700 px-1.5 py-0.5 rounded font-semibold mt-0.5">
                              Otomatis dari Owner Dashboard
                            </span>
                          )}
                          {meta?.notes && <p className="text-xs text-gray-400">{meta.notes}</p>}
                        </td>
                        <td className="py-3 px-4">
                          <p className="text-gray-700">{exp.category}</p>
                          <span
                            className={`inline-block mt-0.5 px-2 py-0.5 text-[11px] font-semibold rounded-full ${
                              funding === 'Kas Laci'
                                ? 'bg-amber-100 text-amber-800'
                                : funding === 'Kas Dipegang Owner'
                                ? 'bg-fuchsia-100 text-fuchsia-800'
                                : 'bg-indigo-100 text-indigo-800'
                            }`}
                          >
                            {funding}{meta?.fundingAccountName ? ` • ${meta.fundingAccountName}` : ''}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-semibold text-red-600 text-right">
                          {formatCurrency(exp.amount)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-center">
                          <div className="inline-flex items-center space-x-1">
                            {canEditFinance && (
                              <button
                                type="button"
                                onClick={() => handleOpenEditOpExpense(exp)}
                                className="p-1 text-blue-600 hover:bg-blue-50 rounded"
                                title="Edit Pengeluaran & Koreksi Sumber Dana"
                              >
                                <PencilIcon className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (meta?.purchaseId) {
                                  alert('Pengeluaran ini tercatat otomatis dari menu Pembelian / Barang Masuk. Hapus transaksinya dari menu Pembelian / Barang Masuk agar stok inventori ikut dikembalikan dengan benar.');
                                  return;
                                }
                                if (window.confirm(`Hapus pengeluaran "${exp.name}" sebesar ${formatCurrency(exp.amount)}?`)) {
                                  onDeleteExpense(exp.id);
                                }
                              }}
                              className="p-1 text-red-600 hover:bg-red-50 rounded"
                              title={meta?.purchaseId ? 'Hapus melalui menu Pembelian / Barang Masuk' : 'Hapus Pengeluaran'}
                            >
                              <TrashIcon className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {paginatedExpenses.length === 0 && (
                <div className="text-center py-12 text-gray-500">Tidak ada data pengeluaran operasional yang cocok.</div>
              )}
            </div>
            <Pagination
              totalItems={filteredExpenses.length}
              itemsPerPage={ITEMS_PER_PAGE}
              currentPage={currentPage}
              onPageChange={setCurrentPage}
            />
          </div>
        </div>
      </div>
    );
  };

  const renderInstallmentsTab = () => (
    <div className="space-y-6">
      {/* Top summary cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="p-5 rounded-xl shadow-md text-white bg-gradient-to-br from-amber-500 to-orange-600">
          <p className="text-sm font-medium text-white/90">Total Sisa Hutang Pemasok (Supplier)</p>
          <p className="text-2xl font-bold mt-1">{formatCurrency(totalSupplierDebt)}</p>
        </div>
        <div className="p-5 rounded-xl shadow-md text-white bg-gradient-to-br from-purple-500 to-indigo-600">
          <p className="text-sm font-medium text-white/90">Total Sisa Pokok Cicilan Bank</p>
          <p className="text-2xl font-bold mt-1">{formatCurrency(totalBankDebt)}</p>
        </div>
        <div className="p-5 rounded-xl shadow-md text-white bg-gradient-to-br from-rose-500 to-red-600">
          <p className="text-sm font-medium text-white/90">Total Kewajiban Cicilan Aktif</p>
          <p className="text-2xl font-bold mt-1">{formatCurrency(totalSupplierDebt + totalBankDebt)}</p>
        </div>
      </div>

      {/* Sub-tab switch */}
      <div className="flex flex-wrap gap-2 border-b pb-3">
        <button
          onClick={() => setInstallmentSubTab('supplier')}
          className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors ${
            installmentSubTab === 'supplier'
              ? 'bg-pink-600 text-white shadow'
              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
          }`}
        >
          Hutang & Tagihan Pemasok ({supplierBills.filter(b => b.status === 'Belum Lunas').length} Aktif)
        </button>
        <button
          onClick={() => setInstallmentSubTab('bank')}
          className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors ${
            installmentSubTab === 'bank'
              ? 'bg-pink-600 text-white shadow'
              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
          }`}
        >
          Cicilan Bank / Kredit ({bankInstallments.filter(b => b.status === 'Aktif').length} Aktif)
        </button>
      </div>

      {installmentSubTab === 'supplier' ? (
        <div className="space-y-6">
          {/* Rekap Per Pemasok */}
          {supplierBillSummaries.length > 0 && (
            <div>
              <div className="flex justify-between items-center mb-2">
                <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wider">Rekap Hutang Per Pemasok (Dari Data Supplier)</h3>
                {selectedSupplierFilter !== 'ALL' && (
                  <button
                    onClick={() => setSelectedSupplierFilter('ALL')}
                    className="text-xs text-pink-600 hover:underline font-semibold"
                  >
                    Tampilkan Semua Pemasok
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {supplierBillSummaries.map(sum => (
                  <div
                    key={sum.supplierId}
                    onClick={() =>
                      setSelectedSupplierFilter(prev =>
                        prev === sum.supplierId.toString() ? 'ALL' : sum.supplierId.toString()
                      )
                    }
                    className={`p-4 rounded-xl border cursor-pointer transition-all ${
                      selectedSupplierFilter === sum.supplierId.toString()
                        ? 'border-pink-500 bg-pink-50 shadow-sm'
                        : 'border-gray-200 bg-white hover:border-pink-300'
                    }`}
                  >
                    <p className="font-bold text-gray-800 truncate">{sum.supplierName}</p>
                    <p className="text-lg font-extrabold text-red-600 mt-1">{formatCurrency(sum.remaining)}</p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {sum.openBills} faktur belum lunas &bull; Terbayar {formatCurrency(sum.totalPaid)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Daftar Tagihan Pemasok */}
          <div className="bg-white p-6 rounded-xl shadow-md border">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-800">Daftar Tagihan Pemasok Bahan</h3>
                <p className="text-xs text-gray-500">Terisi otomatis dari menu Pembelian / Barang Masuk (Kredit) atau input manual.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleOpenPrintPreview(
                      'Rekap Tagihan & Cicilan Pemasok',
                      buildSupplierBillsRecapHtml(filteredSupplierBills, supplierFilterLabel, storeInfo),
                      () => exportSupplierBillsExcel(filteredSupplierBills, supplierFilterLabel)
                    )
                  }
                  disabled={filteredSupplierBills.length === 0}
                  title="Cetak daftar riwayat pengeluaran sesuai filter yang tampil"
                  className="inline-flex items-center px-3 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 disabled:opacity-40"
                >
                  <PrinterIcon className="h-4 w-4 mr-1.5 text-pink-600" /> Cetak Rekap
                </button>
                <button
                  type="button"
                  onClick={() => exportSupplierBillsExcel(filteredSupplierBills, supplierFilterLabel)}
                  disabled={filteredSupplierBills.length === 0}
                  title="Unduh data riwayat pengeluaran ke format Excel"
                  className="inline-flex items-center px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-40"
                >
                  <ArrowDownTrayIcon className="h-4 w-4 mr-1.5" /> Export Excel
                </button>
                <button
                  onClick={handleOpenAddBill}
                  disabled={suppliers.length === 0}
                  className="inline-flex items-center bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-pink-700 disabled:bg-gray-300"
                >
                  <PlusCircleIcon className="h-4 w-4 mr-1.5" /> Tambah Tagihan Pemasok
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 mb-4 items-center">
              <div className="relative flex-1 min-w-[200px]">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <MagnifyingGlassIcon className="h-4 w-4 text-gray-400" />
                </div>
                <input
                  type="text"
                  value={billSearch}
                  onChange={e => setBillSearch(e.target.value)}
                  placeholder="Cari faktur, supplier, deskripsi..."
                  className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <select
                value={billStatusFilter}
                onChange={e => setBillStatusFilter(e.target.value as 'Semua' | 'Belum Lunas' | 'Lunas')}
                className="p-2 border rounded-lg text-sm bg-white"
              >
                <option value="Semua">Semua Status</option>
                <option value="Belum Lunas">Belum Lunas</option>
                <option value="Lunas">Lunas</option>
              </select>
              {groupedSupplierBills.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSetAllGroupsExpanded(true)}
                    className="px-2.5 py-2 border rounded-lg text-xs font-semibold text-gray-700 bg-gray-50 hover:bg-gray-100"
                  >
                    Buka Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetAllGroupsExpanded(false)}
                    className="px-2.5 py-2 border rounded-lg text-xs font-semibold text-gray-700 bg-gray-50 hover:bg-gray-100"
                  >
                    Tutup Semua
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-3">
              {groupedSupplierBills.map(group => {
                const isExpanded = isSupplierGroupExpanded(group.supplierId);
                const openBills = group.bills.filter(b => b.status === 'Belum Lunas');
                const selectedOpenBills = openBills.filter(b => selectedBillIds[b.id]);
                const selectedOpenTotal = selectedOpenBills.reduce((sum, b) => {
                  const paid = b.payments.reduce((s, p) => s + p.amount, 0);
                  return sum + Math.max(0, b.totalAmount - paid);
                }, 0);
                const allOpenSelected = openBills.length > 0 && selectedOpenBills.length === openBills.length;

                return (
                  <div
                    key={group.supplierId}
                    className={`border rounded-xl overflow-hidden transition-all ${
                      group.remaining > 0 ? 'border-gray-200 bg-white' : 'border-emerald-200 bg-emerald-50/20'
                    }`}
                  >
                    {/* Supplier Group Header (1 row per supplier) */}
                    <div
                      onClick={() => toggleSupplierExpand(group.supplierId)}
                      className={`p-4 flex flex-wrap justify-between items-center gap-3 cursor-pointer select-none transition-colors ${
                        isExpanded ? 'bg-gray-50 border-b border-gray-200' : 'hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`p-1.5 rounded-lg border bg-white text-gray-600 transition-transform ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        >
                          <ChevronDownIcon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-bold text-gray-900 text-base truncate">{group.supplierName}</h4>
                            {group.openCount > 0 ? (
                              <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-amber-100 text-amber-800">
                                {group.openCount} Nota Belum Lunas
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-green-100 text-green-800">
                                Semua Lunas ({group.paidCount} Nota)
                              </span>
                            )}
                            {group.openCount > 0 && group.paidCount > 0 && (
                              <span className="text-[11px] text-gray-500">• {group.paidCount} Lunas</span>
                            )}
                            {group.hasOverdue && (
                              <span className="px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-red-100 text-red-700">
                                ADA LEWAT JT
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500 mt-0.5">
                            Total Nota: <b>{formatCurrency(group.totalBilled)}</b> &bull; Sudah Dibayar:{' '}
                            <b className="text-emerald-700">{formatCurrency(group.totalPaid)}</b>
                            {group.nearestDueDate && (
                              <> &bull; JT Terdekat: <b>{new Date(group.nearestDueDate).toLocaleDateString('id-ID')}</b></>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 ml-auto" onClick={e => e.stopPropagation()}>
                        <div className="text-right">
                          <p className="text-[11px] text-gray-500 uppercase font-semibold">Sisa Hutang Supplier</p>
                          <p className={`text-lg font-extrabold ${group.remaining > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                            {formatCurrency(group.remaining)}
                          </p>
                        </div>

                        {group.openCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenMultiPayModal(
                                group.supplierId,
                                group.supplierName,
                                selectedOpenBills.length > 0 ? selectedOpenBills.map(b => b.id) : undefined
                              )
                            }
                            className="inline-flex items-center px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 shadow-sm"
                          >
                            <CreditCardIcon className="h-4 w-4 mr-1.5" />
                            {selectedOpenBills.length > 0
                              ? `Bayar Terpilih (${selectedOpenBills.length})`
                              : 'Bayar Multi-Nota'}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            handleOpenPrintPreview(
                              `Rekap Tagihan ${group.supplierName}`,
                              buildSupplierBillsRecapHtml(group.bills, `Pemasok: ${group.supplierName} | Status: ${billStatusFilter}`, storeInfo),
                              () => exportSupplierBillsExcel(group.bills, group.supplierName)
                            )
                          }
                          className="p-2 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                          title={`Cetak Rekap Gabungan ${group.supplierName}`}
                        >
                          <PrinterIcon className="h-4 w-4 text-pink-600" />
                        </button>
                      </div>
                    </div>

                    {/* Expanded Multi-Nota List for This Supplier */}
                    {isExpanded && (
                      <div className="p-3 bg-white">
                        {selectedOpenBills.length > 0 && (
                          <div className="mb-3 p-3 rounded-lg bg-pink-50 border border-pink-200 flex flex-wrap justify-between items-center gap-2">
                            <div className="text-xs text-pink-900">
                              <b>{selectedOpenBills.length} nota</b> dipilih untuk <b>{group.supplierName}</b> &bull; Total Sisa:{' '}
                              <b className="text-red-600 text-sm">{formatCurrency(selectedOpenTotal)}</b>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedBillIds(prev => {
                                    const next = { ...prev };
                                    openBills.forEach(b => {
                                      delete next[b.id];
                                    });
                                    return next;
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg bg-white border border-pink-300 text-pink-700 text-xs font-semibold hover:bg-pink-100"
                              >
                                Batal Pilih
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenMultiPayModal(
                                    group.supplierId,
                                    group.supplierName,
                                    selectedOpenBills.map(b => b.id)
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-pink-600 text-white text-xs font-bold hover:bg-pink-700 shadow-sm"
                              >
                                Bayar / Cicil Nota Terpilih →
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="overflow-x-auto">
                          <table className="min-w-full text-sm">
                            <thead className="bg-gray-50">
                              <tr>
                                <th className="py-2.5 px-2.5 text-center w-9">
                                  {openBills.length > 0 && (
                                    <input
                                      type="checkbox"
                                      checked={allOpenSelected}
                                      onChange={() => toggleSupplierAllOpenSelected(openBills)}
                                      title="Pilih semua nota belum lunas milik supplier ini"
                                      className="h-4 w-4 text-pink-600 rounded cursor-pointer"
                                    />
                                  )}
                                </th>
                                <th className="py-2.5 px-3 text-left text-xs font-medium text-gray-500 uppercase">No. Faktur & Tgl</th>
                                <th className="py-2.5 px-3 text-left text-xs font-medium text-gray-500 uppercase">Keterangan</th>
                                <th className="py-2.5 px-3 text-left text-xs font-medium text-gray-500 uppercase">Jatuh Tempo</th>
                                <th className="py-2.5 px-3 text-right text-xs font-medium text-gray-500 uppercase">Total & Dibayar</th>
                                <th className="py-2.5 px-3 text-right text-xs font-medium text-gray-500 uppercase">Sisa Tagihan</th>
                                <th className="py-2.5 px-3 text-center text-xs font-medium text-gray-500 uppercase">Status</th>
                                <th className="py-2.5 px-3 text-center text-xs font-medium text-gray-500 uppercase">Aksi</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y">
                              {group.bills.map(bill => {
                                const paid = bill.payments.reduce((s, p) => s + p.amount, 0);
                                const remaining = Math.max(0, bill.totalAmount - paid);
                                const isOverdue = bill.status === 'Belum Lunas' && bill.dueDate < today;
                                const isChecked = Boolean(selectedBillIds[bill.id]);

                                return (
                                  <tr key={bill.id} className={isChecked ? 'bg-pink-50/60' : 'hover:bg-gray-50'}>
                                    <td className="py-2.5 px-2.5 text-center">
                                      {bill.status === 'Belum Lunas' ? (
                                        <input
                                          type="checkbox"
                                          checked={isChecked}
                                          onChange={() => toggleBillSelected(bill.id)}
                                          className="h-4 w-4 text-pink-600 rounded cursor-pointer"
                                        />
                                      ) : (
                                        <span className="text-gray-300 text-xs">-</span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3">
                                      <p className="font-bold text-gray-800">{bill.invoiceNumber}</p>
                                      <p className="text-xs text-gray-500">{new Date(bill.date).toLocaleDateString('id-ID')}</p>
                                    </td>
                                    <td className="py-2.5 px-3">
                                      <p className="text-gray-700 max-w-[220px] truncate">{bill.description}</p>
                                      {bill.purchaseId && (
                                        <span className="inline-block text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded font-semibold mt-0.5">
                                          Dari Pembelian
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                      <span className={`font-medium ${isOverdue ? 'text-red-600 font-bold' : 'text-gray-700'}`}>
                                        {new Date(bill.dueDate).toLocaleDateString('id-ID')}
                                      </span>
                                      {isOverdue && <span className="block text-[10px] text-red-600 font-bold">LEWAT JATUH TEMPO</span>}
                                    </td>
                                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                      <p className="font-medium">{formatCurrency(bill.totalAmount)}</p>
                                      <p className="text-[11px] text-green-600">Dibayar: {formatCurrency(paid)}</p>
                                    </td>
                                    <td className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${remaining > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                                      {formatCurrency(remaining)}
                                    </td>
                                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                      <span
                                        className={`px-2 py-0.5 text-xs font-semibold rounded-full ${
                                          bill.status === 'Lunas' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'
                                        }`}
                                      >
                                        {bill.status}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                      <div className="inline-flex items-center space-x-1">
                                        {bill.status === 'Belum Lunas' && (
                                          <button
                                            onClick={() => handleOpenPayBill(bill)}
                                            className="bg-emerald-600 text-white px-2.5 py-1 rounded text-xs font-bold hover:bg-emerald-700"
                                          >
                                            Bayar
                                          </button>
                                        )}
                                        {bill.status === 'Lunas' && bill.payments.length > 0 && canEditFinance && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (bill.payments.length === 1) {
                                                handleOpenEditBillPayment(bill.id, bill.payments[0]);
                                              } else {
                                                setHistoryBillId(bill.id);
                                              }
                                            }}
                                            className="px-2 py-1 rounded border border-indigo-200 bg-indigo-50 text-indigo-700 text-[11px] font-bold hover:bg-indigo-100"
                                            title="Koreksi Metode / Tanggal Bayar (Lunas)"
                                          >
                                            Edit Bayar
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleOpenPrintPreview(
                                              `Kartu Hutang ${bill.supplierName} (${bill.invoiceNumber})`,
                                              buildSupplierBillStatementHtml(bill, storeInfo),
                                              () => exportSupplierBillDetailExcel(bill)
                                            )
                                          }
                                          className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                                          title="Cetak Bukti & Kartu Hutang Faktur Ini"
                                        >
                                          <PrinterIcon className="h-4 w-4" />
                                        </button>
                                        <button
                                          onClick={() => setHistoryBillId(bill.id)}
                                          className="p-1 text-blue-600 hover:bg-blue-50 rounded"
                                          title="Riwayat & Edit Cicilan Pembayaran"
                                        >
                                          <EyeIcon className="h-4 w-4" />
                                        </button>
                                        {canEditFinance && (
                                          <button
                                            onClick={() => handleOpenEditBill(bill)}
                                            className="p-1 text-indigo-600 hover:bg-indigo-50 rounded"
                                            title="Edit Info Tagihan"
                                          >
                                            <PencilIcon className="h-4 w-4" />
                                          </button>
                                        )}
                                        <button
                                          onClick={() => {
                                            if (bill.purchaseId) {
                                              alert('Tagihan ini dibuat otomatis dari menu Pembelian / Barang Masuk. Hapus transaksinya melalui menu Pembelian / Barang Masuk agar stok inventori ikut dikembalikan.');
                                              return;
                                            }
                                            if (window.confirm(`Hapus tagihan "${bill.invoiceNumber}" dari ${bill.supplierName}?`)) {
                                              onDeleteSupplierBill(bill.id);
                                            }
                                          }}
                                          className="p-1 text-red-600 hover:bg-red-50 rounded"
                                          title={bill.purchaseId ? 'Hapus melalui menu Pembelian / Barang Masuk' : 'Hapus Tagihan'}
                                        >
                                          <TrashIcon className="h-4 w-4" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {groupedSupplierBills.length === 0 && (
                <div className="text-center py-10 text-gray-500 border-2 border-dashed rounded-xl">
                  Belum ada tagihan pemasok bahan.
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* SUB-TAB B: CICILAN BANK */
        <div className="space-y-6">
          {/* Import/Link prompt from Aset dan Hutang */}
          {unlinkedDebts.length > 0 && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">
              <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
                <div>
                  <h4 className="font-bold text-indigo-900 text-sm">Daftar Hutang dari Menu "Aset dan Hutang" Tersedia untuk Dicicil</h4>
                  <p className="text-xs text-indigo-700">
                    Klik untuk menghubungkan data hutang tersebut agar pembayaran cicilannya otomatis mengurangi sisa hutang di Laporan Aset & Hutang.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 mt-2">
                {unlinkedDebts.map(d => (
                  <button
                    key={d.id}
                    onClick={() => handleOpenAddBank(d)}
                    className="inline-flex items-center bg-white border border-indigo-300 text-indigo-800 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-indigo-100"
                  >
                    + Atur Cicilan: {d.name} ({formatCurrency(d.value)})
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Ringkasan Komitmen Bulanan & Pengingat Cicilan Bank */}
          {bankInstallments.length > 0 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                  <p className="text-xs font-medium text-gray-500">Total Sisa Pokok Hutang Bank</p>
                  <p className="text-xl font-bold text-red-600 mt-1 tabular-nums">
                    {formatCurrency(bankCommitmentSummary.totalRemainingPrincipal)}
                  </p>
                  <p className="text-[11px] text-gray-500 mt-1">
                    {bankCommitmentSummary.activeCount} fasilitas aktif (hanya pokok, tidak termasuk bunga masa depan)
                  </p>
                </div>
                <div className="bg-white p-4 rounded-xl border border-indigo-200 shadow-sm">
                  <p className="text-xs font-medium text-indigo-800">Acuan Pengeluaran Tetap / Bulan</p>
                  <p className="text-xl font-bold text-indigo-700 mt-1 tabular-nums">
                    {formatCurrency(bankCommitmentSummary.totalMonthlyCommitment)}
                  </p>
                  <p className="text-[11px] text-gray-600 mt-1">
                    Flat pasti: <b>{formatCurrency(bankCommitmentSummary.flatMonthlyCommitment)}</b>
                    {bankCommitmentSummary.flexibleEstimatedMonthly > 0 && (
                      <> · Est. Fleksibel: <b>{formatCurrency(bankCommitmentSummary.flexibleEstimatedMonthly)}</b></>
                    )}
                  </p>
                </div>
                <div className={`p-4 rounded-xl border shadow-sm ${
                  bankCommitmentSummary.overdueInstallments.length > 0
                    ? 'bg-rose-50 border-rose-200'
                    : bankCommitmentSummary.dueSoonInstallments.length > 0
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-emerald-50 border-emerald-200'
                }`}>
                  <p className="text-xs font-medium text-gray-700">Status Jatuh Tempo Angsuran</p>
                  <p className={`text-lg font-bold mt-1 ${
                    bankCommitmentSummary.overdueInstallments.length > 0
                      ? 'text-rose-700'
                      : bankCommitmentSummary.dueSoonInstallments.length > 0
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}>
                    {bankCommitmentSummary.overdueInstallments.length > 0
                      ? `${bankCommitmentSummary.overdueInstallments.length} Cicilan Terlewat / Menunggak`
                      : bankCommitmentSummary.dueSoonInstallments.length > 0
                      ? `${bankCommitmentSummary.dueSoonInstallments.length} Jatuh Tempo Terdekat`
                      : 'Semua Angsuran Terkendali'}
                  </p>
                  <p className="text-[11px] text-gray-600 mt-1">
                    {bankCommitmentSummary.overdueInstallments.length > 0
                      ? `Est. tagihan belum tercatat: ${formatCurrency(bankCommitmentSummary.totalOverdueEstimatedAmount)}`
                      : bankCommitmentSummary.dueSoonInstallments.length > 0
                      ? 'Jatuh tempo dalam 14 hari ke depan'
                      : 'Tidak ada bulan terlewat yang belum dicatat'}
                  </p>
                </div>
              </div>

              {bankCommitmentSummary.overdueInstallments.length > 0 && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-rose-900">
                    <ExclamationTriangleIcon className="h-5 w-5 text-rose-600 shrink-0" />
                    <h4 className="font-bold text-sm">
                      Pengingat Owner: Ada Angsuran Bulan Lalu / Jatuh Tempo Belum Tercatat
                    </h4>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {bankCommitmentSummary.overdueInstallments.map(({ installment, schedule, missedCount, missedMonthLabels, estimatedDueAmount }) => (
                      <div
                        key={installment.id}
                        className="bg-white border border-rose-200 rounded-lg p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-sm text-gray-900 truncate">{installment.name}</p>
                          <p className="text-xs text-rose-700 font-medium">
                            {missedCount}x belum tercatat: {missedMonthLabels.slice(0, 3).join(', ')}
                            {missedMonthLabels.length > 3 ? ` (+${missedMonthLabels.length - 3} lainnya)` : ''}
                          </p>
                          {estimatedDueAmount > 0 && (
                            <p className="text-[11px] text-gray-600">
                              Est. dana dibutuhkan: <b>{formatCurrency(estimatedDueAmount)}</b>
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenPayBank(installment, schedule.overdueSlots[0])}
                          className="shrink-0 bg-rose-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-rose-700"
                        >
                          Catat Bayar
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {bankCommitmentSummary.dueSoonInstallments.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2">
                  <div className="flex items-center gap-2 text-amber-900">
                    <CalendarDaysIcon className="h-5 w-5 text-amber-600 shrink-0" />
                    <h4 className="font-bold text-sm">Pengingat Jatuh Tempo Terdekat (≤ 14 Hari)</h4>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {bankCommitmentSummary.dueSoonInstallments.map(({ installment, schedule, dueDate, estimatedAmount }) => (
                      <div
                        key={installment.id}
                        className="bg-white border border-amber-200 rounded-lg px-3 py-2 text-xs flex items-center gap-3"
                      >
                        <div>
                          <span className="font-bold text-gray-900">{installment.name}</span>{' '}
                          <span className="text-amber-800">
                            · JT {new Date(dueDate).toLocaleDateString('id-ID')}
                          </span>
                          {estimatedAmount > 0 && (
                            <span className="text-gray-600"> · {formatCurrency(estimatedAmount)}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenPayBank(installment, schedule.dueSoonSlot || undefined)}
                          className="text-pink-700 font-bold hover:underline whitespace-nowrap"
                        >
                          Bayar →
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="bg-white p-6 rounded-xl shadow-md border">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-800">Daftar Cicilan Bank / Leasing (Flat &amp; Fleksibel)</h3>
                <p className="text-xs text-gray-500">
                  Mendukung skema <b>Angsuran Flat</b> (hitung otomatis pokok, bunga, &amp; beban bulanan) maupun <b>Fleksibel / Non-Flat</b>. Saldo sisa pokok tersinkron otomatis ke <b>Owner Dashboard → Aset, Modal &amp; Hutang</b>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleOpenPrintPreview(
                      'Rekap Cicilan Bank & Leasing',
                      buildBankInstallmentsListHtml(bankInstallments, storeInfo),
                      () => exportBankInstallmentsExcel(bankInstallments)
                    )
                  }
                  disabled={bankInstallments.length === 0}
                  title="Cetak daftar riwayat pengeluaran sesuai filter yang tampil"
                  className="inline-flex items-center px-3 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 disabled:opacity-40"
                >
                  <PrinterIcon className="h-4 w-4 mr-1.5 text-pink-600" /> Cetak Rekap
                </button>
                <button
                  type="button"
                  onClick={() => exportBankInstallmentsExcel(bankInstallments)}
                  disabled={bankInstallments.length === 0}
                  title="Unduh data riwayat pengeluaran ke format Excel"
                  className="inline-flex items-center px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-40"
                >
                  <ArrowDownTrayIcon className="h-4 w-4 mr-1.5" /> Export Excel
                </button>
                <button
                  onClick={() => handleOpenAddBank()}
                  className="inline-flex items-center bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-pink-700"
                >
                  <PlusCircleIcon className="h-4 w-4 mr-1.5" /> Tambah Cicilan Bank
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {bankInstallments.map(inst => {
                const totalPaidAll = inst.payments.reduce((s, p) => s + p.totalPaid, 0);
                const totalPrincipalPaid = inst.payments.reduce((s, p) => s + p.principalPaid, 0);
                const totalInterestPaid = inst.payments.reduce((s, p) => s + p.interestPaid, 0);
                const schedule = bankScheduleMap.get(inst.id) || computeBankInstallmentSchedule(inst, todayWib);
                const progress = inst.creditLimit > 0 ? Math.min(100, Math.round(((inst.creditLimit - inst.remainingPrincipal) / inst.creditLimit) * 100)) : 0;
                const displayDueDate = schedule.computedNextDueDate || inst.nextDueDate;

                return (
                  <div
                    key={inst.id}
                    className={`border rounded-xl p-5 flex flex-col justify-between space-y-4 ${
                      schedule.isOverdue ? 'bg-rose-50/30 border-rose-300' : 'bg-gray-50/60'
                    }`}
                  >
                    <div>
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h4 className="font-bold text-lg text-gray-800">{inst.name}</h4>
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                                schedule.installmentType === 'flat'
                                  ? 'bg-pink-100 text-pink-800'
                                  : 'bg-slate-200 text-slate-800'
                              }`}
                            >
                              {schedule.installmentType === 'flat' ? 'Flat' : 'Fleksibel'}
                            </span>
                            {inst.debtId && (
                              <span className="text-[10px] bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-full font-semibold">
                                Sinkron Aset &amp; Hutang
                              </span>
                            )}
                          </div>
                          {displayDueDate && inst.status === 'Aktif' && (
                            <p className={`text-xs mt-1 ${schedule.isOverdue ? 'text-rose-700 font-bold' : 'text-gray-500'}`}>
                              Jatuh Tempo Berikutnya: {new Date(displayDueDate).toLocaleDateString('id-ID')}
                              {schedule.dueDayOfMonth ? ` (Tgl ${schedule.dueDayOfMonth}/bln)` : ''}
                            </p>
                          )}
                          {schedule.isOverdue && (
                            <p className="text-xs text-rose-700 font-semibold mt-0.5">
                              ⚠ {schedule.overdueCyclesCount} angsuran belum tercatat ({schedule.missedMonthLabels.slice(0, 3).join(', ')})
                            </p>
                          )}
                        </div>
                        <span
                          className={`px-2.5 py-0.5 text-xs font-bold rounded-full shrink-0 ${
                            inst.status === 'Lunas' ? 'bg-green-100 text-green-800' : 'bg-purple-100 text-purple-800'
                          }`}
                        >
                          {inst.status}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3 mt-4 text-sm">
                        <div className="bg-white p-2.5 rounded-lg border">
                          <p className="text-xs text-gray-500">Pokok Pinjaman Awal</p>
                          <p className="font-bold text-gray-800">{formatCurrency(inst.creditLimit)}</p>
                        </div>
                        <div className="bg-white p-2.5 rounded-lg border">
                          <p className="text-xs text-gray-500">Sisa Pokok (Neraca)</p>
                          <p className="font-bold text-red-600">{formatCurrency(inst.remainingPrincipal)}</p>
                        </div>
                      </div>

                      {/* Info Skema Flat / Fleksibel & Acuan Bulanan */}
                      {(schedule.tenorMonths || inst.monthlyInstallment) && (
                        <div className="mt-3 bg-white border border-slate-200 rounded-lg p-2.5 text-xs space-y-1">
                          {schedule.installmentType === 'flat' && inst.monthlyInstallment ? (
                            <>
                              <div className="flex justify-between">
                                <span className="text-gray-600">Angsuran Flat / Bulan:</span>
                                <span className="font-bold text-indigo-700">{formatCurrency(inst.monthlyInstallment)}</span>
                              </div>
                              {schedule.avgPrincipalPerMonth !== null && schedule.avgInterestPerMonth !== null && (
                                <div className="flex justify-between text-[11px] text-gray-500">
                                  <span>Porsi Pokok ~{formatCurrency(schedule.avgPrincipalPerMonth)}</span>
                                  <span>Bunga ~{formatCurrency(schedule.avgInterestPerMonth)}/bln</span>
                                </div>
                              )}
                              {schedule.totalEstimatedInterest !== null && (
                                <div className="flex justify-between text-[11px] text-gray-500 pt-1 border-t border-slate-100">
                                  <span>Total Kewajiban ({schedule.tenorMonths} bln): {formatCurrency(schedule.totalPaybackPlanned || 0)}</span>
                                  <span>Est. Total Bunga: {formatCurrency(schedule.totalEstimatedInterest)}</span>
                                </div>
                              )}
                            </>
                          ) : (
                            <>
                              {schedule.avgPrincipalPerMonth !== null && (
                                <div className="flex justify-between">
                                  <span className="text-gray-600">Acuan Pokok Rata-rata / Bulan:</span>
                                  <span className="font-bold text-gray-800">{formatCurrency(schedule.avgPrincipalPerMonth)}</span>
                                </div>
                              )}
                              {schedule.estimatedMonthlyCommitment > 0 && (
                                <div className="flex justify-between text-[11px] text-gray-500">
                                  <span>Acuan Beban Kas / Bulan:</span>
                                  <span className="font-semibold text-indigo-700">{formatCurrency(schedule.estimatedMonthlyCommitment)}</span>
                                </div>
                              )}
                            </>
                          )}
                          {schedule.tenorMonths && (
                            <div className="flex justify-between text-[11px] text-gray-500 pt-1 border-t border-slate-100">
                              <span>
                                Progress Tenor: <b>{Math.min(schedule.totalPaidCount, schedule.tenorMonths)}/{schedule.tenorMonths} bln</b>
                                {schedule.priorPaidCount > 0 ? ` (${schedule.priorPaidCount} awal + ${schedule.recordedPaidCount} tercatat)` : ''}
                              </span>
                              {schedule.estimatedEndLabel && <span>Est. Lunas: <b>{schedule.estimatedEndLabel}</b></span>}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Progress bar */}
                      <div className="mt-3">
                        <div className="flex justify-between text-xs text-gray-500 mb-1">
                          <span>Pelunasan Pokok ({progress}%)</span>
                          <span>
                            {inst.payments.length}x tercatat
                            {schedule.tenorMonths ? ` · Sisa ${schedule.remainingCount}x` : ''}
                          </span>
                        </div>
                        <div className="w-full bg-gray-200 rounded-full h-2">
                          <div className="bg-pink-600 h-2 rounded-full transition-all" style={{ width: `${progress}%` }} />
                        </div>
                      </div>

                      <div className="mt-3 text-xs text-gray-600 flex flex-wrap gap-x-4 gap-y-1">
                        <span>Total Bayar: <b>{formatCurrency(totalPaidAll)}</b></span>
                        <span>Pokok: <b>{formatCurrency(totalPrincipalPaid)}</b></span>
                        <span>Bunga/Admin: <b>{formatCurrency(totalInterestPaid)}</b></span>
                      </div>
                      {inst.notes && <p className="text-xs text-gray-500 mt-1 italic">{inst.notes}</p>}
                    </div>

                    <div className="flex justify-between items-center pt-3 border-t">
                      <div className="space-x-2">
                        <button
                          onClick={() => {
                            setHistoryBankTab(schedule.hasSchedule ? 'schedule' : 'payments');
                            setHistoryBankId(inst.id);
                          }}
                          className="text-xs font-semibold text-blue-600 hover:underline"
                        >
                          {schedule.hasSchedule
                            ? `Jadwal & Riwayat (${inst.payments.length})`
                            : `Riwayat & Edit Angsuran (${inst.payments.length})`}
                        </button>
                      </div>
                      <div className="flex items-center space-x-1.5">
                        {inst.status === 'Aktif' && (
                          <button
                            onClick={() => handleOpenPayBank(inst)}
                            className="inline-flex items-center bg-pink-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-pink-700"
                          >
                            <CreditCardIcon className="h-4 w-4 mr-1" /> Bayar Angsuran
                          </button>
                        )}
                        <button
                          onClick={() => handleOpenEditBank(inst)}
                          className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded"
                          title="Edit Cicilan Bank"
                        >
                          <PencilIcon className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => {
                            if (window.confirm(`Hapus cicilan bank "${inst.name}"?`)) {
                              onDeleteBankInstallment(inst.id);
                            }
                          }}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                          title="Hapus Cicilan"
                        >
                          <TrashIcon className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
              {bankInstallments.length === 0 && (
                <div className="md:col-span-2 text-center py-12 text-gray-500 border-2 border-dashed rounded-xl">
                  Belum ada data cicilan bank. Klik <b>"+ Tambah Cicilan Bank"</b> atau impor dari daftar Hutang di atas.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const renderPrivateTab = () => (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="p-5 rounded-xl shadow-md text-white bg-gradient-to-br from-slate-600 to-gray-800">
          <p className="text-sm font-medium text-white/90">Total Pengeluaran Pribadi / Non-Opr</p>
          <p className="text-2xl font-bold mt-1">{formatCurrency(privateStats.total)}</p>
        </div>
        <div className="p-5 rounded-xl shadow-md text-white bg-gradient-to-br from-pink-500 to-rose-600">
          <p className="text-sm font-medium text-white/90">Keluar dari Kas / Rekening Toko</p>
          <p className="text-2xl font-bold mt-1">{formatCurrency(privateStats.fromStore)}</p>
        </div>
        <div className="p-5 rounded-xl shadow-md text-white bg-gradient-to-br from-teal-500 to-emerald-600">
          <p className="text-sm font-medium text-white/90">Dana Pribadi Owner (Perlu Reimburse)</p>
          <p className="text-2xl font-bold mt-1">{formatCurrency(privateStats.pendingReimburse)}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
        <div className="lg:col-span-2">
          <div className="bg-white p-6 rounded-xl shadow-md border">
            <h2 className="text-xl font-bold mb-1">Catat Pengeluaran Pribadi / Non-Operasional</h2>
            <p className="text-xs text-gray-500 mb-4">
              Pastikan sumber dana dipilih dengan tepat agar mutasi kas dan laporan tetap akurat.
            </p>
            <form onSubmit={handlePrivSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">Keperluan / Nama Pengeluaran</label>
                <input
                  type="text"
                  value={privName}
                  onChange={e => setPrivName(e.target.value)}
                  className="mt-1 w-full p-2 border border-gray-300 rounded-md text-sm"
                  placeholder="e.g., Hotel Teknisi Mesin & Jamuan Makan"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Kategori Non-Operasional</label>
                <select
                  value={privCat}
                  onChange={e => setPrivCat(e.target.value)}
                  className="mt-1 w-full p-2 border border-gray-300 rounded-md bg-white text-sm"
                >
                  {PRIVATE_CATEGORIES.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Jumlah (Rp)</label>
                  <input
                    type="number"
                    min="0"
                    value={privAmount}
                    onChange={e => setPrivAmount(e.target.value)}
                    className="mt-1 w-full p-2 border border-gray-300 rounded-md text-sm"
                    placeholder="500000"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Tanggal</label>
                  <input
                    type="date"
                    value={privDate}
                    onChange={e => setPrivDate(e.target.value)}
                    className="mt-1 w-full p-2 border border-gray-300 rounded-md text-sm"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Sumber Dana</label>
                <select
                  value={privFunding}
                  onChange={e => setPrivFunding(e.target.value as PrivateFundingSource)}
                  className="mt-1 w-full p-2 border border-gray-300 rounded-md bg-white text-sm"
                >
                  <option value="Uang Pribadi Owner">Uang Pribadi Owner (Tidak Potong Kas Toko)</option>
                  <option value="Transfer Bank">Transfer Rekening Usaha</option>
                  <option value="Kas Laci">Tunai + Kas Awal (Kas Laci) — Potong Laci</option>
                  <option value="Kas Dipegang Owner">Kas Dipegang Owner (Titipan Toko)</option>
                </select>
              </div>
              {privFunding === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                <div>
                  <label className="block text-sm font-medium text-gray-700">Pilih Rekening / Dompet Non-Tunai *</label>
                  <select
                    value={privAccountId}
                    onChange={e => setPrivAccountId(e.target.value)}
                    required
                    className="mt-1 w-full p-2 border border-indigo-300 bg-indigo-50/40 rounded-md text-sm"
                  >
                    <option value="">-- Pilih Rekening / Dompet --</option>
                    {nonCashAccounts.map(acc => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.type})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {renderBalanceHint(privFunding, privAccountId, Number(privAmount || 0))}
              {privFunding === 'Uang Pribadi Owner' && (
                <label className="flex items-center space-x-2 text-sm text-gray-700 bg-gray-50 p-2.5 rounded-lg border">
                  <input
                    type="checkbox"
                    checked={privNeedsReimburse}
                    onChange={e => setPrivNeedsReimburse(e.target.checked)}
                    className="h-4 w-4 text-pink-600 rounded"
                  />
                  <span>Tandai perlu Reimburse / diganti dari kas toko nanti</span>
                </label>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700">Nama Tamu / Klien / Event (Opsional)</label>
                <input
                  type="text"
                  value={privGuest}
                  onChange={e => setPrivGuest(e.target.value)}
                  className="mt-1 w-full p-2 border border-gray-300 rounded-md text-sm"
                  placeholder="e.g., Pak Budi (Teknisi Mimaki)"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Catatan Tambahan</label>
                <input
                  type="text"
                  value={privNotes}
                  onChange={e => setPrivNotes(e.target.value)}
                  className="mt-1 w-full p-2 border border-gray-300 rounded-md text-sm"
                  placeholder="Keterangan tambahan..."
                />
              </div>
              <button
                type="submit"
                disabled={isSavingAction}
                title="Simpan catatan pengeluaran baru ke riwayat dan perbarui saldo sumber dana"
                className="w-full bg-pink-600 text-white py-2.5 rounded-lg font-bold hover:bg-pink-700 disabled:bg-pink-300 transition-colors"
              >
                {isSavingAction ? 'Menyimpan...' : 'Simpan Pengeluaran Non-Operasional'}
              </button>
            </form>
          </div>
        </div>

        <div className="lg:col-span-3">
          <div className="bg-white p-6 rounded-xl shadow-md border h-full flex flex-col">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
              <div className="min-w-0">
                <h2 className="text-xl font-bold">Riwayat Pengeluaran Pribadi & Jamuan</h2>
                <p className="text-xs text-gray-500 mt-0.5">Cari, saring tanggal, cetak, atau ekspor catatan pengeluaran yang telah tersimpan.</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    handleOpenPrintPreview(
                      'Laporan Pengeluaran Pribadi & Non-Operasional',
                      buildPrivateExpensesHtml(filteredPrivateExpenses, privFilterLabel, storeInfo),
                      () => exportPrivateExpensesExcel(filteredPrivateExpenses, privFilterLabel)
                    )
                  }
                  disabled={filteredPrivateExpenses.length === 0}
                  title="Cetak daftar riwayat pengeluaran sesuai filter yang tampil"
                  className="inline-flex items-center px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 disabled:opacity-40"
                >
                  <PrinterIcon className="h-4 w-4 mr-1.5 text-pink-600" /> Cetak
                </button>
                <button
                  type="button"
                  onClick={() => exportPrivateExpensesExcel(filteredPrivateExpenses, privFilterLabel)}
                  disabled={filteredPrivateExpenses.length === 0}
                  title="Unduh data riwayat pengeluaran ke format Excel"
                  className="inline-flex items-center px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-40"
                >
                  <ArrowDownTrayIcon className="h-4 w-4 mr-1.5" /> Export Excel
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mb-4">
              <div className="relative flex-1 min-w-[180px]">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
                </div>
                <input
                  type="text"
                  placeholder="Cari keperluan, kategori, nama tamu..."
                  value={privSearch}
                  onChange={e => setPrivSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 border rounded-lg text-sm"
                />
              </div>
              <input
                type="date"
                value={privStartDate}
                onChange={e => setPrivStartDate(e.target.value)}
                title="Dari Tanggal"
                className="px-2.5 py-2 border rounded-lg text-xs text-gray-700"
              />
              <input
                type="date"
                value={privEndDate}
                onChange={e => setPrivEndDate(e.target.value)}
                title="Sampai Tanggal"
                className="px-2.5 py-2 border rounded-lg text-xs text-gray-700"
              />
              {(privStartDate || privEndDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setPrivStartDate('');
                    setPrivEndDate('');
                  }}
                  className="px-2.5 py-2 text-xs font-semibold text-gray-600 bg-gray-100 rounded-lg hover:bg-gray-200"
                >
                  Reset Tgl
                </button>
              )}
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="py-3 px-3 text-left text-xs font-medium text-gray-500 uppercase">Tanggal</th>
                    <th className="py-3 px-3 text-left text-xs font-medium text-gray-500 uppercase">Keperluan & Tamu</th>
                    <th className="py-3 px-3 text-left text-xs font-medium text-gray-500 uppercase">Sumber Dana</th>
                    <th className="py-3 px-3 text-right text-xs font-medium text-gray-500 uppercase">Jumlah</th>
                    <th className="py-3 px-3 text-center text-xs font-medium text-gray-500 uppercase">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredPrivateExpenses.map(item => (
                    <tr key={item.id} className="hover:bg-gray-50">
                      <td className="py-3 px-3 whitespace-nowrap text-gray-500">
                        {new Date(item.date).toLocaleDateString('id-ID')}
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-semibold text-gray-800">{item.name}</p>
                        <p className="text-xs text-gray-500">
                          {item.category}
                          {item.guestOrEvent && ` • Tamu: ${item.guestOrEvent}`}
                        </p>
                        {item.notes && <p className="text-xs text-gray-400 italic">{item.notes}</p>}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded-full ${
                            item.fundingSource === 'Kas Laci'
                              ? 'bg-amber-100 text-amber-800'
                              : item.fundingSource === 'Transfer Bank'
                              ? 'bg-indigo-100 text-indigo-800'
                              : item.fundingSource === 'Kas Dipegang Owner'
                              ? 'bg-fuchsia-100 text-fuchsia-800'
                              : 'bg-gray-200 text-gray-800'
                          }`}
                        >
                          {item.fundingSource}{item.fundingAccountName ? ` • ${item.fundingAccountName}` : ''}
                        </span>
                        {item.needsReimburse && (
                          <button
                            onClick={() => onToggleReimbursePrivateExpense(item.id)}
                            className={`block mt-1 text-[10px] font-bold px-2 py-0.5 rounded ${
                              item.reimbursed
                                ? 'bg-green-100 text-green-700'
                                : 'bg-rose-100 text-rose-700 hover:bg-rose-200'
                            }`}
                          >
                            {item.reimbursed ? 'Sudah Direimburse' : 'Tandai Sudah Reimburse'}
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-gray-800 whitespace-nowrap">
                        {formatCurrency(item.amount)}
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center space-x-1">
                          {canEditFinance && (
                            <button
                              type="button"
                              onClick={() => handleOpenEditPrivate(item)}
                              className="p-1 text-blue-600 hover:bg-blue-50 rounded"
                              title="Edit Pengeluaran Pribadi"
                            >
                              <PencilIcon className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`Hapus catatan "${item.name}"?`)) {
                                onDeletePrivateExpense(item.id);
                              }
                            }}
                            className="p-1 text-red-600 hover:bg-red-50 rounded"
                            title="Hapus Pengeluaran Pribadi"
                          >
                            <TrashIcon className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredPrivateExpenses.length === 0 && (
                    <tr>
                      <td colSpan={5} className="text-center py-12 text-gray-500">
                        Belum ada catatan pengeluaran pribadi / non-operasional.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Main Tabs */}
      {accessibleTabs.length > 0 ? (
        <>
          <div className="bg-white px-4 sm:px-6 pt-4 pb-3 rounded-xl shadow-md border border-gray-200">
            <div className="mb-3">
              <h2 className="text-xl font-bold text-gray-900">Pengeluaran</h2>
              <p className="text-xs sm:text-sm text-gray-600 mt-0.5">
                Catat dan tinjau pengeluaran usaha agar biaya operasional dan kas tetap terkontrol.
              </p>
            </div>
            {/* Mobile Tabs (< md): grid 2 kolom rapi seperti Produksi */}
            <div className="md:hidden grid grid-cols-2 gap-1.5 pb-2.5 border-b border-gray-200" role="tablist" aria-label="Tabs Pengeluaran">
              {visibleTabs.map((tab, idx) => {
                const tabKey = `expenses/${tab.key}`;
                const isLocked = !isTabAllowed(tabKey, accessCtx);
                const badgeLabel = isLocked ? getLockedBadgeLabel(tabKey, accessCtx) : '';
                const isLastOdd = visibleTabs.length % 2 === 1 && idx === visibleTabs.length - 1;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={!isLocked && activeTab === tab.key}
                    disabled={isLocked}
                    title={isLocked ? getLockedTooltip(tabKey, accessCtx) : tab.label}
                    onClick={() => !isLocked && setActiveTab(tab.key)}
                    className={`${isLastOdd ? 'col-span-2' : ''} min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1 leading-tight text-center transition-colors ${
                      isLocked
                        ? 'bg-gray-50 text-gray-400 border-gray-200 opacity-75 cursor-not-allowed'
                        : activeTab === tab.key
                          ? 'bg-pink-600 text-white border-pink-600 shadow-sm'
                          : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    <span className="truncate">{tab.label}</span>
                    {isLocked && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold bg-gray-200/80 text-gray-500 px-1 py-0.5 rounded flex-shrink-0">
                        <LockClosedIcon className="h-2.5 w-2.5" />
                        <span>{badgeLabel}</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Desktop Tabs (md: ke atas — 100% utuh seperti semula) */}
            <div className="hidden md:block border-b border-gray-200">
              <nav className="-mb-px flex space-x-6 overflow-x-auto" aria-label="Tabs">
                {visibleTabs.map(tab => {
                  const tabKey = `expenses/${tab.key}`;
                  const isLocked = !isTabAllowed(tabKey, accessCtx);
                  const badgeLabel = isLocked ? getLockedBadgeLabel(tabKey, accessCtx) : '';
                  const tabDesc =
                    tab.key === 'operational'
                      ? 'Catat biaya operasional rutin toko dan kantor yang masuk ke laporan laba rugi.'
                      : tab.key === 'installments'
                        ? 'Catat dan pantau pembayaran cicilan bank serta kewajiban ke pemasok.'
                        : 'Catat pengeluaran pribadi atau kebutuhan lain-lain di luar operasional rutin.';
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      disabled={isLocked}
                      title={isLocked ? getLockedTooltip(tabKey, accessCtx) : tabDesc}
                      onClick={() => !isLocked && setActiveTab(tab.key)}
                      className={`${
                        isLocked
                          ? 'border-transparent text-gray-400 opacity-75 cursor-not-allowed'
                          : activeTab === tab.key
                            ? 'border-pink-600 text-pink-600'
                            : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                      } whitespace-nowrap py-3 px-1 border-b-2 font-semibold text-sm transition-colors inline-flex items-center gap-1.5`}
                    >
                      <span>{tab.label}</span>
                      {isLocked && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">
                          <LockClosedIcon className="h-3 w-3" />
                          <span>{badgeLabel}</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
            <p className="text-xs text-gray-500 mt-2.5">
              {activeTab === 'operational'
                ? 'Catat biaya operasional rutin toko dan kantor yang masuk ke laporan laba rugi.'
                : activeTab === 'installments'
                  ? 'Catat dan pantau pembayaran cicilan bank serta kewajiban ke pemasok.'
                  : 'Catat pengeluaran pribadi atau kebutuhan lain-lain di luar operasional rutin.'}
            </p>
          </div>

          {activeTab === 'operational' && isTabAllowed('expenses/operational', accessCtx) && renderOperationalTab()}
          {activeTab === 'installments' && isTabAllowed('expenses/installments', accessCtx) && renderInstallmentsTab()}
          {activeTab === 'private' && isTabAllowed('expenses/private', accessCtx) && renderPrivateTab()}
        </>
      ) : (
        <div className="bg-white p-8 rounded-xl shadow-md text-center text-gray-500">
          Anda tidak memiliki izin akses untuk tab pengeluaran mana pun.
        </div>
      )}

      {/* MODAL: ADD MANUAL SUPPLIER BILL (SINGLE & MULTI-NOTA) */}
      {isAddBillOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={() => setAddBillOpen(false)}>
          <div
            className={`bg-white rounded-xl shadow-2xl p-6 w-full ${
              addBillMode === 'multi' ? 'max-w-4xl' : 'max-w-md'
            } max-h-[90vh] overflow-y-auto`}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-between items-center border-b pb-3 mb-4">
              <div>
                <h3 className="text-lg font-bold">Tambah Tagihan Pemasok Manual</h3>
                <p className="text-xs text-gray-500">Bisa input 1 faktur atau banyak nota sekaligus untuk 1 supplier.</p>
              </div>
              <button onClick={() => setAddBillOpen(false)} className="text-2xl text-gray-500 leading-none">&times;</button>
            </div>

            {/* Mode Switch */}
            <div className="grid grid-cols-2 gap-2 p-1 bg-gray-100 rounded-lg mb-4">
              <button
                type="button"
                onClick={() => setAddBillMode('single')}
                className={`py-1.5 px-3 rounded-md text-xs font-bold transition-all ${
                  addBillMode === 'single' ? 'bg-white text-pink-600 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                1 Faktur (Satuan)
              </button>
              <button
                type="button"
                onClick={() => setAddBillMode('multi')}
                className={`py-1.5 px-3 rounded-md text-xs font-bold transition-all ${
                  addBillMode === 'multi' ? 'bg-white text-pink-600 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Banyak Nota Sekaligus (Multi-Nota)
              </button>
            </div>

            <form onSubmit={handleSaveManualBill} className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700">Pemasok (Supplier)</label>
                <select
                  value={newBillSupplierId}
                  onChange={e => setNewBillSupplierId(e.target.value)}
                  className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
                  required
                >
                  {suppliers.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              {addBillMode === 'single' ? (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700">No. Faktur / Nota</label>
                    <input
                      type="text"
                      value={newBillInvoice}
                      onChange={e => setNewBillInvoice(e.target.value)}
                      className="mt-1 w-full p-2 border rounded-md text-sm"
                      placeholder="Kosongkan untuk auto"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Keterangan Bahan / Tagihan</label>
                    <input
                      type="text"
                      value={newBillDesc}
                      onChange={e => setNewBillDesc(e.target.value)}
                      className="mt-1 w-full p-2 border rounded-md text-sm"
                      placeholder="e.g., Pembelian Bahan Flexi & Tinta"
                      required
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-medium text-gray-700">Tanggal Faktur</label>
                      <input type="date" value={newBillDate} onChange={e => setNewBillDate(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700">Jatuh Tempo</label>
                      <input type="date" value={newBillDueDate} onChange={e => setNewBillDueDate(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Total Tagihan (Rp)</label>
                    <input
                      type="number"
                      min="1"
                      value={newBillAmount}
                      onChange={e => setNewBillAmount(e.target.value)}
                      className="mt-1 w-full p-2 border rounded-md text-sm"
                      placeholder="Misal: 1000000"
                      required
                    />
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2.5">
                    <div>
                      <p className="text-xs font-bold text-slate-800">Sudah Pernah Dicicil Sebelumnya (Sistem Lama) — Opsional</p>
                      <p className="text-[11px] text-slate-500">
                        Isi jika sebagian tagihan sudah dibayar &amp; dicatat di pengeluaran lama agar sisa hutang akurat tanpa memotong kas lagi.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-medium text-gray-700">Sudah Dibayar (Rp)</label>
                        <input
                          type="number"
                          min="0"
                          value={newBillPriorPaid}
                          onChange={e => setNewBillPriorPaid(e.target.value)}
                          className="mt-1 w-full p-2 border rounded-md text-sm bg-white"
                          placeholder="0 (Misal: 200000)"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700">Tgl Cicilan Lama</label>
                        <input
                          type="date"
                          value={newBillPriorDate}
                          onChange={e => setNewBillPriorDate(e.target.value)}
                          className="mt-1 w-full p-2 border rounded-md text-sm bg-white"
                        />
                      </div>
                    </div>
                    {Number(newBillPriorPaid || 0) > 0 && (
                      <>
                        <div>
                          <label className="block text-xs font-medium text-gray-700">Catatan Cicilan Lama (Opsional)</label>
                          <input
                            type="text"
                            value={newBillPriorNotes}
                            onChange={e => setNewBillPriorNotes(e.target.value)}
                            className="mt-1 w-full p-2 border rounded-md text-sm bg-white"
                            placeholder="Sudah tercatat di pengeluaran sistem lama"
                          />
                        </div>
                        <div className="bg-sky-50 border border-sky-200 rounded p-2 text-xs text-sky-900 space-y-0.5">
                          <div className="flex justify-between font-bold">
                            <span>Sisa Tagihan Tercatat:</span>
                            <span className="text-red-600">
                              {formatCurrency(Math.max(0, (Number(newBillAmount) || 0) - (Number(newBillPriorPaid) || 0)))}
                            </span>
                          </div>
                          <p className="text-[11px] text-sky-800">
                            Sumber dana otomatis <b>Sistem Lama (Sudah Tercatat)</b> — tidak memotong Kas Laci, Rekening, Arus Kas, maupun Laba Rugi.
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                </>
              ) : (
                /* MULTI-NOTA MANUAL MODE */
                <div className="space-y-3">
                  <div className="flex flex-wrap justify-between items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg p-3">
                    <div>
                      <p className="text-xs font-bold text-slate-800">Daftar Nota Tagihan untuk Supplier Ini</p>
                      <p className="text-[11px] text-slate-500">
                        Semua baris akan tersimpan ke 1 grup supplier di atas. Kosongkan &quot;Cicil Lama&quot; jika tagihan masih utuh.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMultiBillRows(prev => [...prev, createEmptyMultiBillRow(prev.length + 1)])}
                      className="inline-flex items-center px-3 py-1.5 rounded-lg bg-pink-600 text-white text-xs font-bold hover:bg-pink-700"
                    >
                      <PlusCircleIcon className="h-4 w-4 mr-1" /> Tambah Baris Nota
                    </button>
                  </div>

                  <div className="overflow-x-auto border rounded-lg">
                    <table className="min-w-full text-xs">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="py-2 px-2 text-left">No. Faktur</th>
                          <th className="py-2 px-2 text-left">Keterangan</th>
                          <th className="py-2 px-2 text-left">Tgl Faktur</th>
                          <th className="py-2 px-2 text-left">Jatuh Tempo</th>
                          <th className="py-2 px-2 text-right">Total Tagihan (Rp)</th>
                          <th className="py-2 px-2 text-right">Cicil Lama (Rp)</th>
                          <th className="py-2 px-2 text-center w-9"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {multiBillRows.map((row, idx) => (
                          <tr key={row.key}>
                            <td className="p-1.5">
                              <input
                                type="text"
                                value={row.invoiceNumber}
                                onChange={e =>
                                  setMultiBillRows(prev =>
                                    prev.map(r => (r.key === row.key ? { ...r, invoiceNumber: e.target.value } : r))
                                  )
                                }
                                placeholder={`INV-000${idx + 1}`}
                                className="w-28 p-1.5 border rounded text-xs"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="text"
                                value={row.description}
                                onChange={e =>
                                  setMultiBillRows(prev =>
                                    prev.map(r => (r.key === row.key ? { ...r, description: e.target.value } : r))
                                  )
                                }
                                placeholder="Bahan / Catatan nota"
                                className="w-40 p-1.5 border rounded text-xs"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="date"
                                value={row.date}
                                onChange={e =>
                                  setMultiBillRows(prev =>
                                    prev.map(r => (r.key === row.key ? { ...r, date: e.target.value } : r))
                                  )
                                }
                                className="p-1.5 border rounded text-xs"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="date"
                                value={row.dueDate}
                                onChange={e =>
                                  setMultiBillRows(prev =>
                                    prev.map(r => (r.key === row.key ? { ...r, dueDate: e.target.value } : r))
                                  )
                                }
                                className="p-1.5 border rounded text-xs"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                min="0"
                                value={row.totalAmount}
                                onChange={e =>
                                  setMultiBillRows(prev =>
                                    prev.map(r => (r.key === row.key ? { ...r, totalAmount: e.target.value } : r))
                                  )
                                }
                                placeholder="1000000"
                                className="w-28 p-1.5 border rounded text-xs text-right font-semibold"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                min="0"
                                value={row.priorPaidAmount}
                                onChange={e =>
                                  setMultiBillRows(prev =>
                                    prev.map(r => (r.key === row.key ? { ...r, priorPaidAmount: e.target.value } : r))
                                  )
                                }
                                placeholder="0"
                                className="w-24 p-1.5 border rounded text-xs text-right"
                              />
                            </td>
                            <td className="p-1.5 text-center">
                              {multiBillRows.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setMultiBillRows(prev => prev.filter(r => r.key !== row.key))}
                                  className="p-1 text-red-600 hover:bg-red-50 rounded"
                                  title="Hapus Baris"
                                >
                                  <TrashIcon className="h-4 w-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 flex flex-wrap justify-between items-center gap-3 text-xs">
                    <div>
                      Jumlah Nota Diisi:{' '}
                      <b>{multiBillRows.filter(r => Number(r.totalAmount || 0) > 0).length} Nota</b>
                    </div>
                    <div className="flex flex-wrap gap-4">
                      <span>
                        Total Tagihan:{' '}
                        <b>{formatCurrency(multiBillRows.reduce((s, r) => s + Number(r.totalAmount || 0), 0))}</b>
                      </span>
                      <span>
                        Total Sisa Hutang:{' '}
                        <b className="text-red-600">
                          {formatCurrency(
                            multiBillRows.reduce(
                              (s, r) => s + Math.max(0, Number(r.totalAmount || 0) - Number(r.priorPaidAmount || 0)),
                              0
                            )
                          )}
                        </b>
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex justify-end space-x-2 pt-3 border-t">
                <button type="button" onClick={() => setAddBillOpen(false)} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold">Batal</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700">
                  {addBillMode === 'multi' ? 'Simpan Semua Nota' : 'Simpan Tagihan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: MULTI-NOTA SUPPLIER PAYMENT & LUMP-SUM ALLOCATION */}
      {multiPaySupplier && (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={() => setMultiPaySupplier(null)}>
          <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-3xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center border-b pb-3 mb-4">
              <div>
                <h3 className="text-lg font-bold">Bayar Multi-Nota Pemasok</h3>
                <p className="text-xs text-gray-500">
                  Supplier: <b>{multiPaySupplier.supplierName}</b> &bull; Centang nota yang ingin dibayar (bisa lunas penuh atau cicilan sebagian).
                </p>
              </div>
              <button onClick={() => setMultiPaySupplier(null)} className="text-2xl text-gray-500 leading-none">&times;</button>
            </div>

            <form onSubmit={handleConfirmMultiPayBills} className="flex-1 overflow-y-auto space-y-4 pr-1">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <span className="text-xs font-bold text-gray-700 uppercase">
                  1. Pilih Nota &amp; Urutan Prioritas Alokasi Cicilan
                </span>
                <div className="flex items-center gap-2">
                  <select
                    value={multiPayPriority}
                    onChange={e =>
                      setMultiPayPriority(
                        e.target.value as 'dueDate' | 'oldestDate' | 'smallestFirst' | 'largestFirst'
                      )
                    }
                    className="p-1.5 border rounded-lg text-xs bg-white"
                  >
                    <option value="dueDate">Urutkan: Jatuh Tempo Terdekat</option>
                    <option value="oldestDate">Urutkan: Tanggal Faktur Terlama</option>
                    <option value="smallestFirst">Urutkan: Sisa Terkecil Dahulu</option>
                    <option value="largestFirst">Urutkan: Sisa Terbesar Dahulu</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const allIds = multiPayData.openBillsSorted.map(i => i.bill.id);
                      const allChecked = allIds.every(id => multiPayCheckedIds.includes(id));
                      const nextIds = allChecked ? [] : allIds;
                      setMultiPayCheckedIds(nextIds);
                      if (!isMultiPayCustomAmount) {
                        const nextSum = allChecked
                          ? 0
                          : multiPayData.openBillsSorted.reduce((s, i) => s + i.remaining, 0);
                        setMultiPayAmount(nextSum > 0 ? String(nextSum) : '');
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-xs font-semibold text-gray-700"
                  >
                    {multiPayData.openBillsSorted.every(i => multiPayCheckedIds.includes(i.bill.id))
                      ? 'Kosongkan Centang'
                      : 'Centang Semua'}
                  </button>
                </div>
              </div>

              <div className="border rounded-lg overflow-x-auto max-h-56 overflow-y-auto">
                <table className="min-w-full text-xs">
                  <thead className="bg-gray-50 sticky top-0">
                    <tr>
                      <th className="py-2 px-2.5 text-center w-8">Pilih</th>
                      <th className="py-2 px-2.5 text-left">No. Faktur &amp; Tgl</th>
                      <th className="py-2 px-2.5 text-left">Jatuh Tempo</th>
                      <th className="py-2 px-2.5 text-right">Sisa Tagihan</th>
                      <th className="py-2 px-2.5 text-right">Alokasi Bayar</th>
                      <th className="py-2 px-2.5 text-center">Hasil Setelah Bayar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {multiPayData.openBillsSorted.map(({ bill, remaining }) => {
                      const checked = multiPayCheckedIds.includes(bill.id);
                      const allocInfo = multiPayData.allocations.find(a => a.bill.id === bill.id);
                      return (
                        <tr
                          key={bill.id}
                          onClick={() => handleToggleMultiPayCheck(bill.id)}
                          className={`cursor-pointer ${checked ? 'bg-pink-50/70' : 'hover:bg-gray-50 opacity-75'}`}
                        >
                          <td className="py-2 px-2.5 text-center" onClick={e => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleMultiPayCheck(bill.id)}
                              className="h-4 w-4 text-pink-600 rounded cursor-pointer"
                            />
                          </td>
                          <td className="py-2 px-2.5">
                            <p className="font-bold text-gray-800">{bill.invoiceNumber}</p>
                            <p className="text-[11px] text-gray-500 truncate max-w-[180px]">
                              {new Date(bill.date).toLocaleDateString('id-ID')} &bull; {bill.description}
                            </p>
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            {new Date(bill.dueDate).toLocaleDateString('id-ID')}
                          </td>
                          <td className="py-2 px-2.5 text-right font-semibold text-red-600 whitespace-nowrap">
                            {formatCurrency(remaining)}
                          </td>
                          <td className="py-2 px-2.5 text-right font-bold text-emerald-700 whitespace-nowrap">
                            {checked ? formatCurrency(allocInfo?.allocated || 0) : '-'}
                          </td>
                          <td className="py-2 px-2.5 text-center whitespace-nowrap">
                            {!checked ? (
                              <span className="text-gray-400">Tidak dipilih</span>
                            ) : allocInfo?.willBePaidOff ? (
                              <span className="px-2 py-0.5 rounded-full bg-green-100 text-green-800 font-bold text-[10px]">
                                LUNAS
                              </span>
                            ) : allocInfo && allocInfo.allocated > 0 ? (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">
                                Cicil • Sisa {formatCurrency(allocInfo.remainingAfter)}
                              </span>
                            ) : (
                              <span className="text-gray-400">Belum teralokasi</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 flex flex-wrap justify-between items-center gap-2 text-sm">
                <div>
                  <span className="text-amber-900">Total Sisa Nota Terpilih ({multiPayCheckedIds.length} Nota):</span>
                </div>
                <span className="font-extrabold text-red-600 text-base">
                  {formatCurrency(multiPayData.selectedTotalRemaining)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Nominal Pembayaran (Rp)</label>
                  <div className="flex gap-2 mt-1">
                    <input
                      type="number"
                      min="1"
                      max={multiPayData.selectedTotalRemaining || undefined}
                      value={multiPayAmount}
                      onChange={e => {
                        setIsMultiPayCustomAmount(true);
                        setMultiPayAmount(e.target.value);
                      }}
                      className="w-full p-2 border rounded-md text-sm font-bold"
                      placeholder="Masukkan nominal bayar"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setIsMultiPayCustomAmount(false);
                        setMultiPayAmount(
                          multiPayData.selectedTotalRemaining > 0
                            ? String(multiPayData.selectedTotalRemaining)
                            : ''
                        );
                      }}
                      className="whitespace-nowrap px-3 py-2 rounded-md bg-cyan-600 text-white text-xs font-bold hover:bg-cyan-700"
                    >
                      Lunas Terpilih
                    </button>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1">
                    Bisa isi penuh untuk melunasi semua nota terpilih, atau isi nominal sebagian untuk alokasi cicilan otomatis sesuai urutan di atas.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">Tanggal Bayar</label>
                  <input
                    type="date"
                    value={multiPayDate}
                    onChange={e => setMultiPayDate(e.target.value)}
                    className="mt-1 w-full p-2 border rounded-md text-sm"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Sumber Dana</label>
                  <select
                    value={multiPayFunding}
                    onChange={e => setMultiPayFunding(e.target.value as InstallmentFundingSource)}
                    className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
                  >
                    <option value="Transfer Bank">Transfer Rekening Usaha</option>
                    <option value="Kas Laci">Tunai + Kas Awal (Kas Laci) — Potong Laci</option>
                    <option value="Kas Dipegang Owner">Kas Dipegang Owner (Titipan Toko)</option>
                    <option value="Dana Owner">Dana Pribadi Owner</option>
                    <option value="Sistem Lama (Sudah Tercatat)">Sistem Lama / Sudah Tercatat (Tidak Potong Kas)</option>
                  </select>
                </div>

                {multiPayFunding === 'Transfer Bank' && nonCashAccounts.length > 0 ? (
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Pilih Rekening / Dompet Non-Tunai *</label>
                    <select
                      value={multiPayAccountId}
                      onChange={e => setMultiPayAccountId(e.target.value)}
                      required
                      className="mt-1 w-full p-2 border border-indigo-300 rounded-md bg-indigo-50/40 text-sm"
                    >
                      <option value="">-- Pilih Rekening / Dompet --</option>
                      {nonCashAccounts.map(acc => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({acc.type})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Catatan Pembayaran</label>
                    <input
                      type="text"
                      value={multiPayNotes}
                      onChange={e => setMultiPayNotes(e.target.value)}
                      className="mt-1 w-full p-2 border rounded-md text-sm"
                      placeholder="Contoh: Transfer pelunasan multi-nota"
                    />
                  </div>
                )}
              </div>

              {renderBalanceHint(multiPayFunding, multiPayAccountId, multiPayData.effectivePaidAmount || Number(multiPayAmount || 0))}

              {multiPayFunding === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                <div>
                  <label className="block text-sm font-medium text-gray-700">Catatan Pembayaran</label>
                  <input
                    type="text"
                    value={multiPayNotes}
                    onChange={e => setMultiPayNotes(e.target.value)}
                    className="mt-1 w-full p-2 border rounded-md text-sm"
                    placeholder="Contoh: Transfer pelunasan multi-nota"
                  />
                </div>
              )}

              <div className="flex justify-end space-x-2 pt-3 border-t">
                <button type="button" disabled={isSavingAction} onClick={() => setMultiPaySupplier(null)} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold disabled:opacity-60">
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingAction || multiPayData.allocations.length === 0 || Number(multiPayAmount || 0) <= 0}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:bg-gray-300"
                >
                  {isSavingAction ? 'Memproses Pembayaran...' : 'Simpan Pembayaran Multi-Nota'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PAY SUPPLIER BILL (SINGLE) */}
      {payingBill && (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={() => setPayingBill(null)}>
          <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center border-b pb-3 mb-4">
              <div>
                <h3 className="text-lg font-bold">Bayar Tagihan Pemasok</h3>
                <p className="text-xs text-gray-500">{payingBill.supplierName} &bull; {payingBill.invoiceNumber}</p>
              </div>
              <button onClick={() => setPayingBill(null)} className="text-2xl text-gray-500 leading-none">&times;</button>
            </div>
            <form onSubmit={handleConfirmPayBill} className="space-y-4">
              <div className="bg-amber-50 p-3 rounded-lg text-sm flex justify-between">
                <span className="text-amber-800">Sisa Tagihan Saat Ini:</span>
                <span className="font-bold text-red-600">
                  {formatCurrency(Math.max(0, payingBill.totalAmount - payingBill.payments.reduce((s, p) => s + p.amount, 0)))}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Tanggal Bayar</label>
                  <input type="date" value={billPayDate} onChange={e => setBillPayDate(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Nominal Bayar (Rp)</label>
                  <input type="number" min="1" value={billPayAmount} onChange={e => setBillPayAmount(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Sumber Dana</label>
                <select value={billPayFunding} onChange={e => setBillPayFunding(e.target.value as InstallmentFundingSource)} className="mt-1 w-full p-2 border rounded-md bg-white text-sm">
                  <option value="Transfer Bank">Transfer Rekening Usaha</option>
                  <option value="Kas Laci">Tunai + Kas Awal (Kas Laci) — Potong Laci</option>
                  <option value="Kas Dipegang Owner">Kas Dipegang Owner (Titipan Toko)</option>
                  <option value="Dana Owner">Dana Pribadi Owner</option>
                  <option value="Sistem Lama (Sudah Tercatat)">Sistem Lama / Sudah Tercatat (Tidak Potong Kas)</option>
                </select>
                {billPayFunding === 'Sistem Lama (Sudah Tercatat)' && (
                  <p className="mt-1.5 text-[11px] text-sky-800 bg-sky-50 border border-sky-200 rounded p-2">
                    Khusus cicilan lama yang sudah masuk di pengeluaran sistem lama. Hanya mengurangi sisa hutang tagihan tanpa memotong Kas Laci, Bank, Arus Kas, Laba Rugi, maupun Talangan Owner.
                  </p>
                )}
              </div>
              {billPayFunding === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                <div>
                  <label className="block text-sm font-medium text-gray-700">Pilih Rekening / Dompet Non-Tunai *</label>
                  <select
                    value={billPayAccountId}
                    onChange={e => setBillPayAccountId(e.target.value)}
                    required
                    className="mt-1 w-full p-2 border border-indigo-300 rounded-md bg-indigo-50/40 text-sm"
                  >
                    <option value="">-- Pilih Rekening / Dompet --</option>
                    {nonCashAccounts.map(acc => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.type})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {renderBalanceHint(billPayFunding, billPayAccountId, parseFloat(billPayAmount) || 0)}
              <div>
                <label className="block text-sm font-medium text-gray-700">Catatan Pembayaran</label>
                <input type="text" value={billPayNotes} onChange={e => setBillPayNotes(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" placeholder="Cicilan ke-1 / Pelunasan" />
              </div>
              <div className="flex justify-end space-x-2 pt-3 border-t">
                <button type="button" disabled={isSavingAction} onClick={() => setPayingBill(null)} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold disabled:opacity-60">Batal</button>
                <button type="submit" disabled={isSavingAction} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:bg-emerald-300">
                  {isSavingAction ? 'Menyimpan...' : 'Simpan Pembayaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SUPPLIER BILL HISTORY (LIVE + EDIT/DELETE PER ROW + CETAK/EXPORT KARTU HUTANG) */}
      {historyBill && (() => {
        const ledger = computeSupplierBillPaymentLedger(historyBill);
        const totalPaid = ledger.reduce((s, r) => s + r.payment.amount, 0);
        const remaining = Math.max(0, historyBill.totalAmount - totalPaid);
        return (
          <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={() => setHistoryBillId(null)}>
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-3xl max-h-[88vh] flex flex-col" onClick={e => e.stopPropagation()}>
              <div className="flex flex-wrap justify-between items-start gap-3 border-b pb-3 mb-4">
                <div>
                  <h3 className="text-lg font-bold">Riwayat & Kartu Hutang Tagihan Pemasok</h3>
                  <p className="text-xs text-gray-500">
                    {historyBill.supplierName} &bull; {historyBill.invoiceNumber} &bull; Tgl Faktur: {new Date(historyBill.date).toLocaleDateString('id-ID')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenPrintPreview(
                        `Kartu Hutang ${historyBill.supplierName} (${historyBill.invoiceNumber})`,
                        buildSupplierBillStatementHtml(historyBill, storeInfo),
                        () => exportSupplierBillDetailExcel(historyBill)
                      )
                    }
                    className="inline-flex items-center px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50"
                  >
                    <PrinterIcon className="h-4 w-4 mr-1.5 text-pink-600" /> Cetak Kartu Hutang
                  </button>
                  <button
                    type="button"
                    onClick={() => exportSupplierBillDetailExcel(historyBill)}
                    className="inline-flex items-center px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                  >
                    <ArrowDownTrayIcon className="h-4 w-4 mr-1.5" /> Export Excel
                  </button>
                  <button onClick={() => setHistoryBillId(null)} className="text-2xl text-gray-500 leading-none ml-1">&times;</button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 mb-4">
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <p className="text-[11px] text-gray-500 font-semibold uppercase">Total Tagihan Awal</p>
                  <p className="text-base font-extrabold text-gray-900 mt-0.5">{formatCurrency(historyBill.totalAmount)}</p>
                </div>
                <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                  <p className="text-[11px] text-emerald-700 font-semibold uppercase">Sudah Dibayar ({ledger.length}x)</p>
                  <p className="text-base font-extrabold text-emerald-700 mt-0.5">{formatCurrency(totalPaid)}</p>
                </div>
                <div className={`border rounded-lg p-3 ${remaining > 0 ? 'bg-red-50 border-red-200' : 'bg-emerald-50 border-emerald-200'}`}>
                  <p className={`text-[11px] font-semibold uppercase ${remaining > 0 ? 'text-red-700' : 'text-emerald-700'}`}>Sisa Tagihan Sah</p>
                  <p className={`text-base font-extrabold mt-0.5 ${remaining > 0 ? 'text-red-600' : 'text-emerald-700'}`}>{formatCurrency(remaining)}</p>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto">
                {ledger.length > 0 ? (
                  <table className="min-w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="py-2 px-3 text-left">Tanggal</th>
                        <th className="py-2 px-3 text-left">Sumber Dana</th>
                        <th className="py-2 px-3 text-left">Catatan</th>
                        <th className="py-2 px-3 text-right">Nominal Bayar</th>
                        <th className="py-2 px-3 text-right">Sisa Berjalan</th>
                        <th className="py-2 px-3 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {ledger.map(({ payment: p, runningBalance }) => (
                        <tr key={p.id} className="hover:bg-gray-50">
                          <td className="py-2 px-3 whitespace-nowrap">{new Date(p.date).toLocaleDateString('id-ID')}</td>
                          <td className="py-2 px-3">
                            {p.fundingSource === 'Sistem Lama (Sudah Tercatat)' ? (
                              <span className="inline-block px-2 py-0.5 text-[11px] font-semibold rounded-full bg-sky-100 text-sky-800">
                                Sistem Lama (Sudah Tercatat)
                              </span>
                            ) : p.fundingSource === 'Dana Owner' ? (
                              <span className="inline-block px-2 py-0.5 text-[11px] font-semibold rounded-full bg-amber-100 text-amber-800">
                                Dana Owner
                              </span>
                            ) : p.fundingSource === 'Kas Dipegang Owner' ? (
                              <span className="inline-block px-2 py-0.5 text-[11px] font-semibold rounded-full bg-fuchsia-100 text-fuchsia-800">
                                Kas Dipegang Owner
                              </span>
                            ) : (
                              <span>{p.fundingSource}{p.fundingAccountName ? ` (${p.fundingAccountName})` : ''}</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-gray-500">{p.notes || '-'}</td>
                          <td className="py-2 px-3 text-right font-bold text-emerald-700 whitespace-nowrap">{formatCurrency(p.amount)}</td>
                          <td className={`py-2 px-3 text-right font-bold whitespace-nowrap ${runningBalance > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                            {formatCurrency(runningBalance)}
                          </td>
                          <td className="py-2 px-3 text-center whitespace-nowrap">
                            <div className="inline-flex items-center space-x-1">
                              {canEditFinance && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditBillPayment(historyBill.id, p)}
                                  className="p-1 text-blue-600 hover:bg-blue-50 rounded"
                                  title="Edit Pembayaran Ini"
                                >
                                  <PencilIcon className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  if (window.confirm(`Hapus pembayaran tanggal ${new Date(p.date).toLocaleDateString('id-ID')} sebesar ${formatCurrency(p.amount)}?`)) {
                                    onDeleteSupplierBillPayment(historyBill.id, p.id);
                                  }
                                }}
                                className="p-1 text-red-600 hover:bg-red-50 rounded"
                                title="Hapus Pembayaran Ini"
                              >
                                <TrashIcon className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="text-center text-gray-500 py-8">Belum ada pembayaran untuk tagihan ini.</p>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: ADD BANK INSTALLMENT */}
      {isAddBankOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={() => setAddBankOpen(false)}>
          <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-lg max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center border-b pb-3 mb-4">
              <h3 className="text-lg font-bold">Tambah Cicilan Bank / Leasing</h3>
              <button onClick={() => setAddBankOpen(false)} className="text-2xl text-gray-500 leading-none">&times;</button>
            </div>
            <form onSubmit={handleSaveBankInstallment} className="space-y-3">
              {/* Pilihan Skema */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Tipe Skema Angsuran</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBankType('flat')}
                    className={`p-2.5 rounded-lg border text-left text-xs transition-all ${
                      bankType === 'flat'
                        ? 'border-pink-600 bg-pink-50 text-pink-900 font-bold ring-1 ring-pink-600'
                        : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <div>Angsuran Flat</div>
                    <div className="text-[11px] font-normal opacity-80 mt-0.5">Nominal tetap tiap bulan</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBankType('flexible')}
                    className={`p-2.5 rounded-lg border text-left text-xs transition-all ${
                      bankType === 'flexible'
                        ? 'border-pink-600 bg-pink-50 text-pink-900 font-bold ring-1 ring-pink-600'
                        : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <div>Angsuran Fleksibel / Non-Flat</div>
                    <div className="text-[11px] font-normal opacity-80 mt-0.5">Bunga efektif / tagihan berubah</div>
                  </button>
                </div>
              </div>

              {debts.length > 0 && (
                <div>
                  <label className="block text-sm font-medium text-gray-700">Ambil dari Daftar Hutang (Opsional)</label>
                  <select
                    value={bankDebtId}
                    onChange={e => handleDebtSelectionChange(e.target.value)}
                    className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
                  >
                    <option value="">-- Buat Cicilan Baru --</option>
                    {debts.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({formatCurrency(d.value)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700">Nama Bank / Leasing</label>
                <input
                  type="text"
                  value={bankName}
                  onChange={e => setBankName(e.target.value)}
                  className="mt-1 w-full p-2 border rounded-md text-sm"
                  placeholder="e.g., KUR BRI / Kredit Mesin"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Pokok Pinjaman Awal (Rp)</label>
                  <input
                    type="number"
                    min="1"
                    value={bankCreditLimit}
                    onChange={e => {
                      const val = e.target.value;
                      const prevSame = bankRemaining === bankCreditLimit || !bankRemaining;
                      setBankCreditLimit(val);
                      if (prevSame) {
                        const pNum = parseFloat(val) || 0;
                        const tNum = Math.floor(parseFloat(bankTenor) || 0);
                        const prNum = Math.max(0, Math.floor(parseFloat(bankPriorPaidCount) || 0));
                        if (pNum > 0 && tNum > 0 && prNum > 0) {
                          setBankRemaining(String(Math.max(0, pNum - Math.round(pNum / tNum) * Math.min(prNum, tNum))));
                        } else {
                          setBankRemaining(val);
                        }
                      }
                    }}
                    className="mt-1 w-full p-2 border rounded-md text-sm"
                    placeholder="Contoh: 100000000"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Tenor (Bulan)</label>
                  <input
                    type="number"
                    min="1"
                    max="360"
                    value={bankTenor}
                    onChange={e => setBankTenor(e.target.value)}
                    className="mt-1 w-full p-2 border rounded-md text-sm"
                    placeholder="Contoh: 36"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Mulai Angsuran (Jatuh Tempo ke-1)</label>
                  <input
                    type="date"
                    value={bankStartDate}
                    onChange={e => setBankStartDate(e.target.value)}
                    className="mt-1 w-full p-2 border rounded-md text-sm"
                    required
                  />
                </div>
                {bankType === 'flat' ? (
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Angsuran Flat / Bulan (Rp)</label>
                    <input
                      type="number"
                      min="1"
                      value={bankMonthlyFlat}
                      onChange={e => setBankMonthlyFlat(e.target.value)}
                      className="mt-1 w-full p-2 border rounded-md text-sm font-semibold"
                      placeholder="Contoh: 3500000"
                      required
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Sisa Pokok Saat Ini (Rp)</label>
                    <input
                      type="number"
                      min="1"
                      value={bankRemaining}
                      onChange={e => setBankRemaining(e.target.value)}
                      className="mt-1 w-full p-2 border rounded-md text-sm"
                      required
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                <div>
                  <label className="block text-xs font-medium text-gray-700">Sudah Terbayar Sebelumnya (kali)</label>
                  <input
                    type="number"
                    min="0"
                    value={bankPriorPaidCount}
                    onChange={e => {
                      const val = e.target.value;
                      setBankPriorPaidCount(val);
                      const pNum = parseFloat(bankCreditLimit) || 0;
                      const tNum = Math.floor(parseFloat(bankTenor) || 0);
                      const prNum = Math.max(0, Math.floor(parseFloat(val) || 0));
                      if (pNum > 0 && tNum > 0) {
                        const calcRem = Math.max(0, pNum - Math.round(pNum / tNum) * Math.min(prNum, tNum));
                        setBankRemaining(String(calcRem));
                      }
                    }}
                    className="mt-1 w-full p-1.5 border rounded-md text-sm bg-white"
                  />
                  <p className="text-[10px] text-gray-500 mt-0.5">Isi 0 jika cicilan baru mulai.</p>
                </div>
                {bankType === 'flat' ? (
                  <div>
                    <label className="block text-xs font-medium text-gray-700">Sisa Pokok Saat Ini (Rp)</label>
                    <input
                      type="number"
                      min="1"
                      value={bankRemaining}
                      onChange={e => setBankRemaining(e.target.value)}
                      className="mt-1 w-full p-1.5 border rounded-md text-sm bg-white"
                      required
                    />
                    <p className="text-[10px] text-gray-500 mt-0.5">Masuk ke Aset &amp; Hutang (pokok saja).</p>
                  </div>
                ) : (
                  <div className="flex items-center text-[11px] text-gray-600">
                    Jika pinjaman sudah berjalan sebelum memakai aplikasi, isi jumlah bulan terbayar agar pengingat jadwal akurat.
                  </div>
                )}
              </div>

              {/* Preview Hitungan Otomatis */}
              {(addBankPreview.flatMetrics || addBankPreview.avgPrincipalPerMonth > 0) && (
                <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-3 text-xs space-y-1">
                  <p className="font-bold text-indigo-900">Ringkasan Perhitungan Otomatis:</p>
                  {addBankPreview.flatMetrics ? (
                    <>
                      {addBankPreview.flatMetrics.isMonthlyBelowPrincipal ? (
                        <p className="text-rose-700 font-semibold">
                          ⚠ Total angsuran ({formatCurrency(addBankPreview.flatMetrics.totalPayback)}) lebih kecil dari pokok pinjaman!
                        </p>
                      ) : (
                        <>
                          <div className="flex justify-between text-indigo-900">
                            <span>Total Kewajiban ({addBankPreview.flatMetrics.tenorMonths} bln):</span>
                            <b>{formatCurrency(addBankPreview.flatMetrics.totalPayback)}</b>
                          </div>
                          <div className="flex justify-between text-indigo-900">
                            <span>Total Estimasi Bunga:</span>
                            <b>{formatCurrency(addBankPreview.flatMetrics.totalEstimatedInterest)}</b>
                          </div>
                          <div className="flex justify-between text-indigo-800 pt-1 border-t border-indigo-200">
                            <span>Est. Pokok/bln: <b>{formatCurrency(addBankPreview.flatMetrics.avgPrincipalPerMonth)}</b></span>
                            <span>Est. Bunga/bln: <b>{formatCurrency(addBankPreview.flatMetrics.avgInterestPerMonth)}</b></span>
                          </div>
                          {addBankPreview.flatMetrics.estimatedEndYm && (
                            <p className="text-[11px] text-indigo-700">
                              Perkiraan Lunas: <b>{formatYmShortId(addBankPreview.flatMetrics.estimatedEndYm)}</b> (tiap tgl {Number(bankStartDate.slice(8, 10) || 1)})
                            </p>
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between text-indigo-900">
                        <span>Acuan Pokok Rata-rata / Bulan:</span>
                        <b>{formatCurrency(addBankPreview.avgPrincipalPerMonth)}</b>
                      </div>
                      <p className="text-[11px] text-indigo-700">
                        Bunga bersifat fleksibel dan dicatat saat bayar angsuran bulanan sesuai tagihan bank.
                      </p>
                    </>
                  )}
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700">Catatan</label>
                <input
                  type="text"
                  value={bankNotes}
                  onChange={e => setBankNotes(e.target.value)}
                  className="mt-1 w-full p-2 border rounded-md text-sm"
                  placeholder="e.g., No. Rekening Pinjaman / Keterangan agunan"
                />
              </div>

              {!bankDebtId && (
                <label className="flex items-center space-x-2 text-xs text-gray-700 bg-indigo-50 p-2.5 rounded-lg border border-indigo-200">
                  <input
                    type="checkbox"
                    checked={bankSyncToDebts}
                    onChange={e => setBankSyncToDebts(e.target.checked)}
                    className="h-4 w-4 text-pink-600 rounded"
                  />
                  <span>Otomatis tambahkan Sisa Pokok ke <b>Aset, Modal &amp; Hutang</b> (terupdate tiap bayar angsuran)</span>
                </label>
              )}
              <div className="flex justify-end space-x-2 pt-3 border-t">
                <button type="button" onClick={() => setAddBankOpen(false)} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold">Batal</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700">Simpan Cicilan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PAY BANK INSTALLMENT (SEMI-OTOMATIS FLAT & FLEKSIBEL) */}
      {payingBank && (() => {
        const paySchedule = bankScheduleMap.get(payingBank.id) || computeBankInstallmentSchedule(payingBank, todayWib);
        const unpaidSlots = paySchedule.slots.filter(
          s => s.status !== 'paid' && s.status !== 'prior_paid'
        );
        return (
          <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={() => setPayingBank(null)}>
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <div className="flex justify-between items-center border-b pb-3 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-bold">Bayar Angsuran Bank</h3>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      paySchedule.installmentType === 'flat' ? 'bg-pink-100 text-pink-800' : 'bg-slate-200 text-slate-800'
                    }`}>
                      {paySchedule.installmentType === 'flat' ? 'Flat' : 'Fleksibel'}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500">{payingBank.name}</p>
                </div>
                <button onClick={() => setPayingBank(null)} className="text-2xl text-gray-500 leading-none">&times;</button>
              </div>
              <form onSubmit={handleConfirmPayBank} className="space-y-3">
                <div className="bg-purple-50 p-3 rounded-lg text-sm flex justify-between items-center">
                  <span className="text-purple-900">Sisa Pokok Kredit:</span>
                  <span className="font-bold text-red-600">{formatCurrency(payingBank.remainingPrincipal)}</span>
                </div>

                {unpaidSlots.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-gray-700">Periode Angsuran yang Dibayar</label>
                    <select
                      value={bankPayPeriod}
                      onChange={e => {
                        const ym = e.target.value;
                        const found = unpaidSlots.find(s => s.ym === ym);
                        if (found) handleOpenPayBank(payingBank, found);
                      }}
                      className="mt-1 w-full p-2 border rounded-md bg-white text-sm font-medium"
                    >
                      {unpaidSlots.slice(0, 12).map(slot => (
                        <option key={slot.ym} value={slot.ym}>
                          Angsuran ke-{slot.installmentNumber}/{paySchedule.tenorMonths} — {slot.monthLabel} (JT {new Date(slot.dueDate).toLocaleDateString('id-ID')})
                          {slot.status === 'missed_past' || slot.status === 'overdue_current' ? ' [TERLEWAT]' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Tanggal Bayar</label>
                    <input type="date" value={bankPayDate} onChange={e => setBankPayDate(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Jatuh Tempo Berikutnya</label>
                    <input type="date" value={bankPayNextDue} onChange={e => setBankPayNextDue(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Total Nominal Dibayar Bulan Ini (Rp)</label>
                  <input
                    type="number"
                    min="1"
                    value={bankPayTotal}
                    onChange={e => handleBankPayTotalChange(e.target.value)}
                    className="mt-1 w-full p-2 border rounded-md text-sm font-bold"
                    placeholder="Sesuai tagihan angsuran bulan ini"
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-700">Porsi Pengurang Pokok (Rp)</label>
                    <input
                      type="number"
                      min="0"
                      value={bankPayPrincipal}
                      onChange={e => setBankPayPrincipal(e.target.value)}
                      className="mt-1 w-full p-2 border rounded-md text-sm"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700">Bunga / Admin (Otomatis)</label>
                    <p className="mt-1 p-2 bg-gray-100 rounded-md text-sm font-semibold text-gray-700">
                      {formatCurrency(Math.max(0, (parseFloat(bankPayTotal) || 0) - (parseFloat(bankPayPrincipal) || 0)))}
                    </p>
                  </div>
                </div>

                {paySchedule.installmentType === 'flexible' && (
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {paySchedule.avgPrincipalPerMonth && (
                      <button
                        type="button"
                        onClick={() =>
                          setBankPayPrincipal(String(Math.min(payingBank.remainingPrincipal, paySchedule.avgPrincipalPerMonth!)))
                        }
                        className="px-2 py-1 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 font-medium"
                      >
                        Isi Acuan Pokok ({formatCurrency(Math.min(payingBank.remainingPrincipal, paySchedule.avgPrincipalPerMonth))})
                      </button>
                    )}
                    {parseFloat(bankPayTotal) > 0 && (
                      <button
                        type="button"
                        onClick={() => setBankPayPrincipal(String(Math.min(payingBank.remainingPrincipal, parseFloat(bankPayTotal) || 0)))}
                        className="px-2 py-1 rounded bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200 font-medium"
                      >
                        Samakan dgn Total (Bunga Rp 0)
                      </button>
                    )}
                  </div>
                )}

                <p className="text-[11px] text-gray-500">
                  {paySchedule.installmentType === 'flat'
                    ? '*Nominal total, porsi pokok, & bunga terisi otomatis sesuai skema Flat. Anda tetap bisa mengedit jika mutasi bank (anuitas/pembulatan) sedikit berbeda.'
                    : '*Isi porsi pokok sesuai rincian rekening koran/bank agar sisa hutang berkurang akurat, dan selisihnya tercatat sebagai biaya bunga di Laba Rugi.'}
                </p>

                <div>
                  <label className="block text-sm font-medium text-gray-700">Sumber Dana</label>
                  <select value={bankPayFunding} onChange={e => setBankPayFunding(e.target.value as InstallmentFundingSource)} className="mt-1 w-full p-2 border rounded-md bg-white text-sm">
                    <option value="Transfer Bank">Transfer Rekening Usaha</option>
                    <option value="Kas Laci">Tunai + Kas Awal (Kas Laci) — Potong Laci</option>
                    <option value="Kas Dipegang Owner">Kas Dipegang Owner (Titipan Toko)</option>
                    <option value="Dana Owner">Dana Pribadi Owner</option>
                    <option value="Sistem Lama (Sudah Tercatat)">Sistem Lama / Sudah Tercatat (Tidak Potong Kas)</option>
                  </select>
                  {bankPayFunding === 'Sistem Lama (Sudah Tercatat)' && (
                    <p className="mt-1.5 text-[11px] text-sky-800 bg-sky-50 border border-sky-200 rounded p-2">
                      Khusus angsuran lama yang sudah tercatat sebelumnya. Mengurangi sisa pokok hutang tanpa memotong Kas Laci, Bank, Arus Kas, maupun Laba Rugi.
                    </p>
                  )}
                </div>
                {bankPayFunding === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Pilih Rekening / Dompet Non-Tunai *</label>
                    <select
                      value={bankPayAccountId}
                      onChange={e => setBankPayAccountId(e.target.value)}
                      required
                      className="mt-1 w-full p-2 border border-indigo-300 rounded-md bg-indigo-50/40 text-sm"
                    >
                      <option value="">-- Pilih Rekening / Dompet --</option>
                      {nonCashAccounts.map(acc => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({acc.type})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {renderBalanceHint(bankPayFunding, bankPayAccountId, parseFloat(bankPayTotal) || 0)}
                <div>
                  <label className="block text-sm font-medium text-gray-700">Catatan</label>
                  <input type="text" value={bankPayNotes} onChange={e => setBankPayNotes(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" placeholder="Angsuran ke-..." />
                </div>
                <div className="flex justify-end space-x-2 pt-3 border-t">
                  <button type="button" disabled={isSavingAction} onClick={() => setPayingBank(null)} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold disabled:opacity-60">Batal</button>
                  <button type="submit" disabled={isSavingAction} className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700 disabled:bg-pink-300">
                    {isSavingAction ? 'Menyimpan...' : 'Konfirmasi & Bayar'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MODAL: BANK INSTALLMENT HISTORY + JADWAL BULANAN */}
      {historyBank && (() => {
        const histSchedule = bankScheduleMap.get(historyBank.id) || computeBankInstallmentSchedule(historyBank, todayWib);
        const activeTab = histSchedule.hasSchedule ? historyBankTab : 'payments';
        return (
          <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={() => setHistoryBankId(null)}>
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-4xl max-h-[88vh] flex flex-col" onClick={e => e.stopPropagation()}>
              <div className="flex flex-wrap justify-between items-center gap-2 border-b pb-3 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-bold">Kartu Cicilan: {historyBank.name}</h3>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      histSchedule.installmentType === 'flat' ? 'bg-pink-100 text-pink-800' : 'bg-slate-200 text-slate-800'
                    }`}>
                      {histSchedule.installmentType === 'flat' ? 'Flat' : 'Fleksibel'}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500">
                    Pokok Awal: {formatCurrency(historyBank.creditLimit)} &bull; Sisa Pokok: {formatCurrency(historyBank.remainingPrincipal)}
                    {histSchedule.tenorMonths ? ` • Tenor: ${histSchedule.tenorMonths} bln` : ''}
                    {histSchedule.estimatedEndLabel ? ` • Est. Lunas: ${histSchedule.estimatedEndLabel}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenPrintPreview(
                        `Kartu Angsuran ${historyBank.name}`,
                        buildBankInstallmentDetailHtml(historyBank, storeInfo),
                        () => exportBankInstallmentDetailExcel(historyBank)
                      )
                    }
                    className="inline-flex items-center px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50"
                  >
                    <PrinterIcon className="h-4 w-4 mr-1.5 text-pink-600" /> Cetak Kartu
                  </button>
                  <button
                    type="button"
                    onClick={() => exportBankInstallmentDetailExcel(historyBank)}
                    className="inline-flex items-center px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                  >
                    <ArrowDownTrayIcon className="h-4 w-4 mr-1.5" /> Export Excel
                  </button>
                  <button onClick={() => setHistoryBankId(null)} className="text-2xl text-gray-500 leading-none ml-1">&times;</button>
                </div>
              </div>

              {histSchedule.hasSchedule && (
                <div className="flex gap-2 mb-3 border-b pb-2">
                  <button
                    type="button"
                    onClick={() => setHistoryBankTab('schedule')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                      activeTab === 'schedule' ? 'bg-pink-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}
                  >
                    Jadwal Bulanan ({histSchedule.slots.length} bln)
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryBankTab('payments')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                      activeTab === 'payments' ? 'bg-pink-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}
                  >
                    Riwayat Pembayaran ({historyBank.payments.length})
                  </button>
                </div>
              )}

              <div className="flex-1 overflow-y-auto">
                {activeTab === 'schedule' && histSchedule.hasSchedule ? (
                  <table className="min-w-full text-xs sm:text-sm">
                    <thead className="bg-gray-50 sticky top-0">
                      <tr>
                        <th className="py-2 px-3 text-center">Ke-</th>
                        <th className="py-2 px-3 text-left">Periode</th>
                        <th className="py-2 px-3 text-left">Jatuh Tempo</th>
                        <th className="py-2 px-3 text-right">Est. Pokok</th>
                        {histSchedule.installmentType === 'flat' && (
                          <th className="py-2 px-3 text-right">Est. Bunga</th>
                        )}
                        <th className="py-2 px-3 text-right">
                          {histSchedule.installmentType === 'flat' ? 'Tagihan Flat' : 'Realisasi Bayar'}
                        </th>
                        <th className="py-2 px-3 text-center">Status</th>
                        <th className="py-2 px-3 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {histSchedule.slots.map(slot => {
                        const statusPill =
                          slot.status === 'paid'
                            ? { text: `Lunas (${new Date(slot.payment!.date).toLocaleDateString('id-ID')})`, cls: 'bg-emerald-100 text-emerald-800' }
                            : slot.status === 'prior_paid'
                            ? { text: 'Terbayar (Awal)', cls: 'bg-sky-100 text-sky-800' }
                            : slot.status === 'missed_past'
                            ? { text: 'Terlewat (Bulan Lalu)', cls: 'bg-rose-100 text-rose-800' }
                            : slot.status === 'overdue_current'
                            ? { text: 'Lewat Jatuh Tempo', cls: 'bg-rose-100 text-rose-800' }
                            : slot.status === 'due_soon'
                            ? { text: 'Jatuh Tempo Dekat', cls: 'bg-amber-100 text-amber-800' }
                            : { text: 'Akan Datang', cls: 'bg-slate-100 text-slate-600' };
                        const canPay =
                          historyBank.status === 'Aktif' &&
                          slot.status !== 'paid' &&
                          slot.status !== 'prior_paid';

                        return (
                          <tr key={slot.installmentNumber} className="hover:bg-gray-50">
                            <td className="py-2 px-3 text-center font-semibold">{slot.installmentNumber}</td>
                            <td className="py-2 px-3 font-medium">{slot.monthLabel}</td>
                            <td className="py-2 px-3 whitespace-nowrap">{new Date(slot.dueDate).toLocaleDateString('id-ID')}</td>
                            <td className="py-2 px-3 text-right">
                              {slot.payment
                                ? formatCurrency(slot.payment.principalPaid)
                                : formatCurrency(slot.expectedPrincipal)}
                            </td>
                            {histSchedule.installmentType === 'flat' && (
                              <td className="py-2 px-3 text-right text-amber-700">
                                {slot.payment
                                  ? formatCurrency(slot.payment.interestPaid)
                                  : formatCurrency(slot.expectedInterest || 0)}
                              </td>
                            )}
                            <td className="py-2 px-3 text-right font-bold">
                              {slot.payment
                                ? formatCurrency(slot.payment.totalPaid)
                                : slot.expectedTotal
                                ? formatCurrency(slot.expectedTotal)
                                : '-'}
                            </td>
                            <td className="py-2 px-3 text-center">
                              <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${statusPill.cls}`}>
                                {statusPill.text}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-center">
                              {canPay ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenPayBank(historyBank, slot)}
                                  className="px-2.5 py-1 rounded bg-pink-600 text-white text-[11px] font-bold hover:bg-pink-700 whitespace-nowrap"
                                >
                                  Catat Bayar
                                </button>
                              ) : slot.status === 'paid' && slot.payment && canEditFinance ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditBankPayment(historyBank.id, slot.payment!)}
                                  className="px-2.5 py-1 rounded border border-indigo-200 bg-indigo-50 text-indigo-700 text-[11px] font-bold hover:bg-indigo-100 whitespace-nowrap"
                                  title="Koreksi Sumber Dana / Tanggal Angsuran"
                                >
                                  Edit Bayar
                                </button>
                              ) : (
                                <span className="text-gray-400 text-[11px]">-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : historyBank.payments.length > 0 ? (
                  <table className="min-w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="py-2 px-3 text-left">Tanggal</th>
                        <th className="py-2 px-3 text-left">Sumber Dana</th>
                        <th className="py-2 px-3 text-right">Pokok</th>
                        <th className="py-2 px-3 text-right">Bunga/Admin</th>
                        <th className="py-2 px-3 text-right">Total Bayar</th>
                        <th className="py-2 px-3 text-left">Catatan</th>
                        <th className="py-2 px-3 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {historyBank.payments.map(p => (
                        <tr key={p.id} className="hover:bg-gray-50">
                          <td className="py-2 px-3 whitespace-nowrap">
                            {new Date(p.date).toLocaleDateString('id-ID')}
                            {p.installmentPeriod && (
                              <span className="block text-[10px] text-gray-500">
                                Periode {formatYmShortId(p.installmentPeriod)}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {p.fundingSource === 'Sistem Lama (Sudah Tercatat)' ? (
                              <span className="inline-block px-2 py-0.5 text-[11px] font-semibold rounded-full bg-sky-100 text-sky-800">
                                Sistem Lama (Sudah Tercatat)
                              </span>
                            ) : p.fundingSource === 'Dana Owner' ? (
                              <span className="inline-block px-2 py-0.5 text-[11px] font-semibold rounded-full bg-amber-100 text-amber-800">
                                Dana Owner
                              </span>
                            ) : p.fundingSource === 'Kas Dipegang Owner' ? (
                              <span className="inline-block px-2 py-0.5 text-[11px] font-semibold rounded-full bg-fuchsia-100 text-fuchsia-800">
                                Kas Dipegang Owner
                              </span>
                            ) : (
                              <span>{p.fundingSource}{p.fundingAccountName ? ` (${p.fundingAccountName})` : ''}</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right">{formatCurrency(p.principalPaid)}</td>
                          <td className="py-2 px-3 text-right text-amber-700">{formatCurrency(p.interestPaid)}</td>
                          <td className="py-2 px-3 text-right font-bold">{formatCurrency(p.totalPaid)}</td>
                          <td className="py-2 px-3 text-gray-500">{p.notes || '-'}</td>
                          <td className="py-2 px-3 text-center whitespace-nowrap">
                            <div className="inline-flex items-center space-x-1">
                              {canEditFinance && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditBankPayment(historyBank.id, p)}
                                  className="p-1 text-blue-600 hover:bg-blue-50 rounded"
                                  title="Edit Angsuran Ini"
                                >
                                  <PencilIcon className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  if (window.confirm(`Hapus angsuran tanggal ${new Date(p.date).toLocaleDateString('id-ID')} sebesar ${formatCurrency(p.totalPaid)}? Sisa pokok akan otomatis dikembalikan.`)) {
                                    onDeleteBankInstallmentPayment(historyBank.id, p.id);
                                  }
                                }}
                                className="p-1 text-red-600 hover:bg-red-50 rounded"
                                title="Hapus Angsuran Ini"
                              >
                                <TrashIcon className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="text-center text-gray-500 py-8">Belum ada riwayat angsuran.</p>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: EDIT OPERATIONAL EXPENSE */}
      {editingOpExpense && (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={() => setEditingOpExpense(null)}>
          <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center border-b pb-3 mb-4">
              <h3 className="text-lg font-bold">Edit Pengeluaran Operasional</h3>
              <button onClick={() => setEditingOpExpense(null)} className="text-2xl text-gray-500 leading-none">&times;</button>
            </div>
            {expenseMetadata[editingOpExpense.id]?.purchaseId && (
              <div className="mb-3 p-2.5 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-800">
                Terhubung ke <b>Pembelian / Barang Masuk</b>: nominal &amp; tanggal dikunci agar stok tetap sinkron.
              </div>
            )}
            {!expenseMetadata[editingOpExpense.id]?.purchaseId && expenseMetadata[editingOpExpense.id]?.ownerTxId && (
              <div className="mb-3 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                Terhubung ke <b>Keuangan Owner</b>: perubahan sumber dana &amp; nominal ikut disinkronkan.
              </div>
            )}
            <form onSubmit={handleSaveEditOpExpense} className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700">Nama Pengeluaran</label>
                <input type="text" value={editOpName} onChange={e => setEditOpName(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Kategori</label>
                <select value={editOpCategory} onChange={e => setEditOpCategory(e.target.value)} className="mt-1 w-full p-2 border rounded-md bg-white text-sm">
                  {!OPERATIONAL_CATEGORIES.includes(editOpCategory) && (
                    <option value={editOpCategory}>{editOpCategory}</option>
                  )}
                  {OPERATIONAL_CATEGORIES.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Jumlah (Rp)</label>
                  <input
                    type="number"
                    min="0"
                    value={editOpAmount}
                    onChange={e => setEditOpAmount(e.target.value)}
                    disabled={Boolean(expenseMetadata[editingOpExpense.id]?.purchaseId)}
                    className="mt-1 w-full p-2 border rounded-md text-sm disabled:bg-gray-100"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Tanggal</label>
                  <input
                    type="date"
                    value={editOpDate}
                    onChange={e => {
                      setEditOpDate(e.target.value);
                      setShowEditOpWarningConfirm(false);
                    }}
                    disabled={Boolean(expenseMetadata[editingOpExpense.id]?.purchaseId)}
                    className="mt-1 w-full p-2 border rounded-md text-sm disabled:bg-gray-100"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Sumber Dana</label>
                <select
                  value={editOpFunding}
                  onChange={e => {
                    setEditOpFunding(e.target.value as ExpenseFundingSource);
                    setShowEditOpWarningConfirm(false);
                  }}
                  className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
                >
                  <option value="Kas Laci">Tunai + Kas Awal (Kas Laci) — Memotong Laci</option>
                  <option value="Transfer Bank">Transfer Bank / Non-Laci — Tidak Memotong Laci</option>
                  <option value="Kas Dipegang Owner">Kas Dipegang Owner (Titipan Toko)</option>
                </select>
              </div>
              {editOpFunding === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                <div>
                  <label className="block text-sm font-medium text-gray-700">Pilih Rekening / Dompet Non-Tunai</label>
                  <select
                    value={editOpAccountId}
                    onChange={e => {
                      setEditOpAccountId(e.target.value);
                      setShowEditOpWarningConfirm(false);
                    }}
                    className="mt-1 w-full p-2 border border-indigo-300 bg-indigo-50/40 rounded-md text-sm"
                  >
                    {!expenseMetadata[editingOpExpense.id]?.fundingAccountId && expenseMetadata[editingOpExpense.id]?.fundingSource === 'Transfer Bank' ? (
                      <option value="">-- Data Lama (Rekening Umum) --</option>
                    ) : (
                      <option value="">-- Pilih Rekening / Dompet --</option>
                    )}
                    {nonCashAccounts.map(acc => (
                      <option key={acc.id} value={acc.id}>{acc.name} ({acc.type})</option>
                    ))}
                  </select>
                </div>
              )}
              {renderBalanceHint(
                editOpFunding,
                editOpAccountId,
                expenseMetadata[editingOpExpense.id]?.purchaseId ? editingOpExpense.amount : Number(editOpAmount || 0),
                {
                  fundingSource: expenseMetadata[editingOpExpense.id]?.fundingSource || 'Kas Laci',
                  fundingAccountId: expenseMetadata[editingOpExpense.id]?.fundingAccountId,
                  amount: editingOpExpense.amount,
                  date: editingOpExpense.date,
                },
                expenseMetadata[editingOpExpense.id]?.purchaseId ? editingOpExpense.date : editOpDate
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700">Catatan</label>
                <input type="text" value={editOpNotes} onChange={e => setEditOpNotes(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600">Alasan Koreksi (Opsional — Dicatat ke Log)</label>
                <input type="text" value={editOpReason} onChange={e => setEditOpReason(e.target.value)} placeholder="Contoh: Salah pilih rekening / Kas Laci" className="mt-1 w-full p-2 border rounded-md text-xs" />
              </div>
              {showEditOpWarningConfirm && editOpPeriodWarnings.length > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-900 space-y-2">
                  <p className="font-bold">Perhatian Periode Tertutup / Cut-off:</p>
                  <ul className="list-disc pl-4 space-y-1">
                    {editOpPeriodWarnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowEditOpWarningConfirm(false)}
                      className="px-3 py-1.5 rounded bg-white border border-amber-300 text-amber-900 font-semibold"
                    >
                      Periksa Lagi
                    </button>
                    <button
                      type="button"
                      disabled={isSavingAction}
                      onClick={() => submitEditOpExpense(true)}
                      className="px-3 py-1.5 rounded bg-amber-600 text-white font-bold hover:bg-amber-700 disabled:opacity-50"
                    >
                      Lanjutkan Simpan Koreksi
                    </button>
                  </div>
                </div>
              )}
              <div className="flex justify-end space-x-2 pt-3 border-t">
                <button type="button" onClick={() => setEditingOpExpense(null)} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold">Batal</button>
                <button type="submit" disabled={isSavingAction} className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700 disabled:opacity-50">Simpan Perubahan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT SUPPLIER BILL */}
      {editingBill && (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={() => setEditingBill(null)}>
          <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center border-b pb-3 mb-4">
              <h3 className="text-lg font-bold">Edit Tagihan Pemasok</h3>
              <button onClick={() => setEditingBill(null)} className="text-2xl text-gray-500 leading-none">&times;</button>
            </div>
            {editingBill.purchaseId && (
              <div className="mb-3 p-2.5 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-800">
                Tagihan ini otomatis dari <b>Pembelian / Barang Masuk</b>. Supplier, tanggal faktur, dan nominal total dikunci agar sinkron dengan stok.
              </div>
            )}
            <form onSubmit={handleSaveEditBill} className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700">Pemasok (Supplier)</label>
                <select
                  value={editBillSupplierId}
                  onChange={e => setEditBillSupplierId(e.target.value)}
                  disabled={Boolean(editingBill.purchaseId)}
                  className="mt-1 w-full p-2 border rounded-md bg-white text-sm disabled:bg-gray-100"
                  required
                >
                  {suppliers.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">No. Faktur / Nota</label>
                <input type="text" value={editBillInvoice} onChange={e => setEditBillInvoice(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Keterangan Bahan / Tagihan</label>
                <input type="text" value={editBillDesc} onChange={e => setEditBillDesc(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Tanggal Faktur</label>
                  <input type="date" value={editBillDate} onChange={e => setEditBillDate(e.target.value)} disabled={Boolean(editingBill.purchaseId)} className="mt-1 w-full p-2 border rounded-md text-sm disabled:bg-gray-100" required />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Jatuh Tempo</label>
                  <input type="date" value={editBillDueDate} onChange={e => setEditBillDueDate(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Total Tagihan (Rp)</label>
                <input type="number" min="1" value={editBillAmount} onChange={e => setEditBillAmount(e.target.value)} disabled={Boolean(editingBill.purchaseId)} className="mt-1 w-full p-2 border rounded-md text-sm disabled:bg-gray-100" required />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Catatan</label>
                <input type="text" value={editBillNotes} onChange={e => setEditBillNotes(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" />
              </div>
              <div className="flex justify-end space-x-2 pt-3 border-t">
                <button type="button" onClick={() => setEditingBill(null)} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold">Batal</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700">Simpan Perubahan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT SUPPLIER BILL PAYMENT ROW */}
      {editingBillPayment && (() => {
        const isBillLunas = editingBillParent?.status === 'Lunas';
        return (
          <div className="fixed inset-0 bg-black bg-opacity-70 z-[60] flex justify-center items-center p-4" onClick={() => setEditingBillPayment(null)}>
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <div className="flex justify-between items-center border-b pb-3 mb-4">
                <h3 className="text-lg font-bold">Edit Riwayat Pembayaran Tagihan</h3>
                <button onClick={() => setEditingBillPayment(null)} className="text-2xl text-gray-500 leading-none">&times;</button>
              </div>
              {isBillLunas && (
                <div className="mb-3 p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                  Tagihan berstatus <b>Lunas</b>: nominal dikunci agar status Lunas &amp; laporan tetap konsisten.
                </div>
              )}
              <form onSubmit={handleSaveEditBillPayment} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Tanggal Bayar</label>
                    <input
                      type="date"
                      value={editBillPayDate}
                      onChange={e => {
                        setEditBillPayDate(e.target.value);
                        setShowEditBillPayWarningConfirm(false);
                      }}
                      className="mt-1 w-full p-2 border rounded-md text-sm"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Nominal Bayar (Rp)</label>
                    <input
                      type="number"
                      min="1"
                      value={editBillPayAmount}
                      onChange={e => setEditBillPayAmount(e.target.value)}
                      disabled={isBillLunas}
                      className="mt-1 w-full p-2 border rounded-md text-sm disabled:bg-gray-100"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Sumber Dana</label>
                  <select
                    value={editBillPayFunding}
                    onChange={e => {
                      setEditBillPayFunding(e.target.value as InstallmentFundingSource);
                      setShowEditBillPayWarningConfirm(false);
                    }}
                    className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
                  >
                    <option value="Transfer Bank">Transfer Rekening Usaha</option>
                    <option value="Kas Laci">Tunai + Kas Awal (Kas Laci) — Potong Laci</option>
                    <option value="Kas Dipegang Owner">Kas Dipegang Owner (Titipan Toko)</option>
                    <option value="Dana Owner">Dana Pribadi Owner</option>
                    <option value="Sistem Lama (Sudah Tercatat)">Sistem Lama / Sudah Tercatat (Tidak Potong Kas)</option>
                  </select>
                  {editBillPayFunding === 'Sistem Lama (Sudah Tercatat)' && (
                    <p className="mt-1.5 text-[11px] text-sky-800 bg-sky-50 border border-sky-200 rounded p-2">
                      Tidak memotong Kas Laci, Rekening Bank, Arus Kas, Laba Rugi, maupun Talangan Owner.
                    </p>
                  )}
                </div>
                {editBillPayFunding === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Pilih Rekening / Dompet Non-Tunai</label>
                    <select
                      value={editBillPayAccountId}
                      onChange={e => {
                        setEditBillPayAccountId(e.target.value);
                        setShowEditBillPayWarningConfirm(false);
                      }}
                      className="mt-1 w-full p-2 border border-indigo-300 rounded-md bg-indigo-50/40 text-sm"
                    >
                      {!editingBillPayment.payment.fundingAccountId && editingBillPayment.payment.fundingSource === 'Transfer Bank' ? (
                        <option value="">-- Data Lama (Rekening Umum) --</option>
                      ) : (
                        <option value="">-- Pilih Rekening / Dompet --</option>
                      )}
                      {nonCashAccounts.map(acc => (
                        <option key={acc.id} value={acc.id}>{acc.name} ({acc.type})</option>
                      ))}
                    </select>
                  </div>
                )}
                {renderBalanceHint(
                  editBillPayFunding,
                  editBillPayAccountId,
                  isBillLunas ? editingBillPayment.payment.amount : (parseFloat(editBillPayAmount) || 0),
                  {
                    fundingSource: editingBillPayment.payment.fundingSource,
                    fundingAccountId: editingBillPayment.payment.fundingAccountId,
                    amount: editingBillPayment.payment.amount,
                    date: editingBillPayment.payment.date,
                  },
                  editBillPayDate
                )}
                <div>
                  <label className="block text-sm font-medium text-gray-700">Catatan Pembayaran</label>
                  <input type="text" value={editBillPayNotes} onChange={e => setEditBillPayNotes(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600">Alasan Koreksi (Opsional — Dicatat ke Log)</label>
                  <input type="text" value={editBillPayReason} onChange={e => setEditBillPayReason(e.target.value)} placeholder="Contoh: Ganti rekening / tanggal bayar" className="mt-1 w-full p-2 border rounded-md text-xs" />
                </div>
                {showEditBillPayWarningConfirm && editBillPayPeriodWarnings.length > 0 && (
                  <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-900 space-y-2">
                    <p className="font-bold">Perhatian Periode Tertutup / Cut-off:</p>
                    <ul className="list-disc pl-4 space-y-1">
                      {editBillPayPeriodWarnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowEditBillPayWarningConfirm(false)}
                        className="px-3 py-1.5 rounded bg-white border border-amber-300 text-amber-900 font-semibold"
                      >
                        Periksa Lagi
                      </button>
                      <button
                        type="button"
                        disabled={isSavingAction}
                        onClick={() => submitEditBillPayment(true)}
                        className="px-3 py-1.5 rounded bg-amber-600 text-white font-bold hover:bg-amber-700 disabled:opacity-50"
                      >
                        Lanjutkan Simpan Koreksi
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex justify-end space-x-2 pt-3 border-t">
                  <button type="button" onClick={() => setEditingBillPayment(null)} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold">Batal</button>
                  <button type="submit" disabled={isSavingAction} className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700 disabled:opacity-50">Simpan Perubahan</button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MODAL: EDIT BANK INSTALLMENT */}
      {editingBank && (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={() => setEditingBank(null)}>
          <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-lg max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center border-b pb-3 mb-4">
              <h3 className="text-lg font-bold">Edit Cicilan Bank / Leasing</h3>
              <button onClick={() => setEditingBank(null)} className="text-2xl text-gray-500 leading-none">&times;</button>
            </div>
            <form onSubmit={handleSaveEditBank} className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Tipe Skema Angsuran</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditBankType('flat')}
                    className={`p-2 rounded-lg border text-xs font-semibold ${
                      editBankType === 'flat'
                        ? 'border-pink-600 bg-pink-50 text-pink-900 ring-1 ring-pink-600'
                        : 'border-gray-200 bg-white text-gray-700'
                    }`}
                  >
                    Angsuran Flat (Tetap)
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditBankType('flexible')}
                    className={`p-2 rounded-lg border text-xs font-semibold ${
                      editBankType === 'flexible'
                        ? 'border-pink-600 bg-pink-50 text-pink-900 ring-1 ring-pink-600'
                        : 'border-gray-200 bg-white text-gray-700'
                    }`}
                  >
                    Fleksibel / Non-Flat
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Nama Bank / Leasing</label>
                <input type="text" value={editBankName} onChange={e => setEditBankName(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Pokok Pinjaman Awal (Rp)</label>
                  <input type="number" min="0" value={editBankLimit} onChange={e => setEditBankLimit(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Sisa Pokok Saat Ini (Rp)</label>
                  <input type="number" min="0" value={editBankRemaining} onChange={e => setEditBankRemaining(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Tenor Total (Bulan)</label>
                  <input type="number" min="1" max="360" value={editBankTenor} onChange={e => setEditBankTenor(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" placeholder="e.g., 36" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Mulai Angsuran (JT ke-1)</label>
                  <input type="date" value={editBankStartDate} onChange={e => setEditBankStartDate(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {editBankType === 'flat' ? (
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Angsuran Flat / Bulan (Rp)</label>
                    <input type="number" min="1" value={editBankMonthlyFlat} onChange={e => setEditBankMonthlyFlat(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm font-semibold" required />
                  </div>
                ) : (
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Jatuh Tempo Berikutnya</label>
                    <input type="date" value={editBankNextDue} onChange={e => setEditBankNextDue(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" />
                  </div>
                )}
                <div>
                  <label className="block text-sm font-medium text-gray-700">Sudah Terbayar Sebelumnya</label>
                  <input type="number" min="0" value={editBankPriorPaidCount} onChange={e => setEditBankPriorPaidCount(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" />
                </div>
              </div>
              {editBankType === 'flat' && (
                <div>
                  <label className="block text-sm font-medium text-gray-700">Jatuh Tempo Berikutnya (Opsional/Auto)</label>
                  <input type="date" value={editBankNextDue} onChange={e => setEditBankNextDue(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" />
                </div>
              )}
              {(editBankPreview.flatMetrics || editBankPreview.avgPrincipalPerMonth > 0) && (
                <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-2.5 text-xs space-y-1">
                  {editBankPreview.flatMetrics ? (
                    <>
                      <div className="flex justify-between text-indigo-900">
                        <span>Total Kewajiban ({editBankPreview.flatMetrics.tenorMonths} bln):</span>
                        <b>{formatCurrency(editBankPreview.flatMetrics.totalPayback)}</b>
                      </div>
                      <div className="flex justify-between text-indigo-900">
                        <span>Total Estimasi Bunga:</span>
                        <b>{formatCurrency(editBankPreview.flatMetrics.totalEstimatedInterest)}</b>
                      </div>
                      <div className="flex justify-between text-indigo-800">
                        <span>Est. Pokok/bln: <b>{formatCurrency(editBankPreview.flatMetrics.avgPrincipalPerMonth)}</b></span>
                        <span>Est. Bunga/bln: <b>{formatCurrency(editBankPreview.flatMetrics.avgInterestPerMonth)}</b></span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between text-indigo-900">
                      <span>Acuan Pokok Rata-rata / Bulan:</span>
                      <b>{formatCurrency(editBankPreview.avgPrincipalPerMonth)}</b>
                    </div>
                  )}
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700">Catatan</label>
                <input type="text" value={editBankNotes} onChange={e => setEditBankNotes(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" />
              </div>
              {editingBank.debtId && (
                <p className="text-xs text-indigo-700 bg-indigo-50 p-2 rounded border border-indigo-200">
                  Perubahan nama &amp; sisa pokok akan otomatis disinkronkan ke Laporan <b>Aset dan Hutang</b>.
                </p>
              )}
              <div className="flex justify-end space-x-2 pt-3 border-t">
                <button type="button" onClick={() => setEditingBank(null)} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold">Batal</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700">Simpan Perubahan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT BANK INSTALLMENT PAYMENT ROW */}
      {editingBankPayment && (() => {
        const isBankLunas = editingBankParent?.status === 'Lunas';
        const effectiveTotal = isBankLunas ? editingBankPayment.payment.totalPaid : (parseFloat(editBankPayTotal) || 0);
        const effectivePrincipal = isBankLunas ? editingBankPayment.payment.principalPaid : (parseFloat(editBankPayPrincipal) || 0);
        return (
          <div className="fixed inset-0 bg-black bg-opacity-70 z-[60] flex justify-center items-center p-4" onClick={() => setEditingBankPayment(null)}>
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <div className="flex justify-between items-center border-b pb-3 mb-4">
                <h3 className="text-lg font-bold">Edit Riwayat Angsuran Bank</h3>
                <button onClick={() => setEditingBankPayment(null)} className="text-2xl text-gray-500 leading-none">&times;</button>
              </div>
              {isBankLunas && (
                <div className="mb-3 p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                  Pinjaman berstatus <b>Lunas</b>: total &amp; pokok dikunci agar saldo pinjaman tetap sinkron.
                </div>
              )}
              <form onSubmit={handleSaveEditBankPayment} className="space-y-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Tanggal Bayar</label>
                  <input
                    type="date"
                    value={editBankPayDate}
                    onChange={e => {
                      setEditBankPayDate(e.target.value);
                      setShowEditBankPayWarningConfirm(false);
                    }}
                    className="mt-1 w-full p-2 border rounded-md text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Total Nominal Dibayar (Rp)</label>
                  <input
                    type="number"
                    min="1"
                    value={editBankPayTotal}
                    onChange={e => setEditBankPayTotal(e.target.value)}
                    disabled={isBankLunas}
                    className="mt-1 w-full p-2 border rounded-md text-sm font-bold disabled:bg-gray-100"
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-700">Porsi Pengurang Pokok (Rp)</label>
                    <input
                      type="number"
                      min="0"
                      value={editBankPayPrincipal}
                      onChange={e => setEditBankPayPrincipal(e.target.value)}
                      disabled={isBankLunas}
                      className="mt-1 w-full p-2 border rounded-md text-sm disabled:bg-gray-100"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700">Bunga / Admin (Otomatis)</label>
                    <p className="mt-1 p-2 bg-gray-100 rounded-md text-sm font-semibold text-gray-700">
                      {formatCurrency(Math.max(0, effectiveTotal - effectivePrincipal))}
                    </p>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Sumber Dana</label>
                  <select
                    value={editBankPayFunding}
                    onChange={e => {
                      setEditBankPayFunding(e.target.value as InstallmentFundingSource);
                      setShowEditBankPayWarningConfirm(false);
                    }}
                    className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
                  >
                    <option value="Transfer Bank">Transfer Rekening Usaha</option>
                    <option value="Kas Laci">Tunai + Kas Awal (Kas Laci) — Potong Laci</option>
                    <option value="Kas Dipegang Owner">Kas Dipegang Owner (Titipan Toko)</option>
                    <option value="Dana Owner">Dana Pribadi Owner</option>
                    <option value="Sistem Lama (Sudah Tercatat)">Sistem Lama / Sudah Tercatat (Tidak Potong Kas)</option>
                  </select>
                  {editBankPayFunding === 'Sistem Lama (Sudah Tercatat)' && (
                    <p className="mt-1.5 text-[11px] text-sky-800 bg-sky-50 border border-sky-200 rounded p-2">
                      Tidak memotong Kas Laci, Rekening Bank, Arus Kas, maupun Laba Rugi.
                    </p>
                  )}
                </div>
                {editBankPayFunding === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Pilih Rekening / Dompet Non-Tunai</label>
                    <select
                      value={editBankPayAccountId}
                      onChange={e => {
                        setEditBankPayAccountId(e.target.value);
                        setShowEditBankPayWarningConfirm(false);
                      }}
                      className="mt-1 w-full p-2 border border-indigo-300 rounded-md bg-indigo-50/40 text-sm"
                    >
                      {!editingBankPayment.payment.fundingAccountId && editingBankPayment.payment.fundingSource === 'Transfer Bank' ? (
                        <option value="">-- Data Lama (Rekening Umum) --</option>
                      ) : (
                        <option value="">-- Pilih Rekening / Dompet --</option>
                      )}
                      {nonCashAccounts.map(acc => (
                        <option key={acc.id} value={acc.id}>{acc.name} ({acc.type})</option>
                      ))}
                    </select>
                  </div>
                )}
                {renderBalanceHint(
                  editBankPayFunding,
                  editBankPayAccountId,
                  effectiveTotal,
                  {
                    fundingSource: editingBankPayment.payment.fundingSource,
                    fundingAccountId: editingBankPayment.payment.fundingAccountId,
                    amount: editingBankPayment.payment.totalPaid,
                    date: editingBankPayment.payment.date,
                  },
                  editBankPayDate
                )}
                <div>
                  <label className="block text-sm font-medium text-gray-700">Catatan</label>
                  <input type="text" value={editBankPayNotes} onChange={e => setEditBankPayNotes(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600">Alasan Koreksi (Opsional — Dicatat ke Log)</label>
                  <input type="text" value={editBankPayReason} onChange={e => setEditBankPayReason(e.target.value)} placeholder="Contoh: Ganti rekening pembayar / tanggal debet" className="mt-1 w-full p-2 border rounded-md text-xs" />
                </div>
                {showEditBankPayWarningConfirm && editBankPayPeriodWarnings.length > 0 && (
                  <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-900 space-y-2">
                    <p className="font-bold">Perhatian Periode Tertutup / Cut-off:</p>
                    <ul className="list-disc pl-4 space-y-1">
                      {editBankPayPeriodWarnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowEditBankPayWarningConfirm(false)}
                        className="px-3 py-1.5 rounded bg-white border border-amber-300 text-amber-900 font-semibold"
                      >
                        Periksa Lagi
                      </button>
                      <button
                        type="button"
                        disabled={isSavingAction}
                        onClick={() => submitEditBankPayment(true)}
                        className="px-3 py-1.5 rounded bg-amber-600 text-white font-bold hover:bg-amber-700 disabled:opacity-50"
                      >
                        Lanjutkan Simpan Koreksi
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex justify-end space-x-2 pt-3 border-t">
                  <button type="button" onClick={() => setEditingBankPayment(null)} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold">Batal</button>
                  <button type="submit" disabled={isSavingAction} className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700 disabled:opacity-50">Simpan Perubahan</button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MODAL: EDIT PRIVATE EXPENSE */}
      {editingPrivate && (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={() => setEditingPrivate(null)}>
          <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center border-b pb-3 mb-4">
              <h3 className="text-lg font-bold">Edit Pengeluaran Pribadi / Non-Operasional</h3>
              <button onClick={() => setEditingPrivate(null)} className="text-2xl text-gray-500 leading-none">&times;</button>
            </div>
            <p className="mb-3 text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-2">
              Perubahan sumber dana antara Uang Pribadi Owner &amp; Kas Toko otomatis menyinkronkan arus kas.
            </p>
            <form onSubmit={handleSaveEditPrivate} className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700">Keperluan / Nama Pengeluaran</label>
                <input type="text" value={editPrivName} onChange={e => setEditPrivName(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Kategori Non-Operasional</label>
                <select value={editPrivCat} onChange={e => setEditPrivCat(e.target.value)} className="mt-1 w-full p-2 border rounded-md bg-white text-sm">
                  {!PRIVATE_CATEGORIES.includes(editPrivCat) && (
                    <option value={editPrivCat}>{editPrivCat}</option>
                  )}
                  {PRIVATE_CATEGORIES.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Jumlah (Rp)</label>
                  <input type="number" min="0" value={editPrivAmount} onChange={e => setEditPrivAmount(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" required />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Tanggal</label>
                  <input
                    type="date"
                    value={editPrivDate}
                    onChange={e => {
                      setEditPrivDate(e.target.value);
                      setShowEditPrivWarningConfirm(false);
                    }}
                    className="mt-1 w-full p-2 border rounded-md text-sm"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Sumber Dana</label>
                <select
                  value={editPrivFunding}
                  onChange={e => {
                    setEditPrivFunding(e.target.value as PrivateFundingSource);
                    setShowEditPrivWarningConfirm(false);
                  }}
                  className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
                >
                  <option value="Uang Pribadi Owner">Uang Pribadi Owner (Tidak Potong Kas Toko)</option>
                  <option value="Transfer Bank">Transfer Rekening Usaha</option>
                  <option value="Kas Laci">Tunai + Kas Awal (Kas Laci) — Potong Laci</option>
                  <option value="Kas Dipegang Owner">Kas Dipegang Owner (Titipan Toko)</option>
                </select>
              </div>
              {editPrivFunding === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                <div>
                  <label className="block text-sm font-medium text-gray-700">Pilih Rekening / Dompet Non-Tunai</label>
                  <select
                    value={editPrivAccountId}
                    onChange={e => {
                      setEditPrivAccountId(e.target.value);
                      setShowEditPrivWarningConfirm(false);
                    }}
                    className="mt-1 w-full p-2 border border-indigo-300 bg-indigo-50/40 rounded-md text-sm"
                  >
                    {!editingPrivate.fundingAccountId && editingPrivate.fundingSource === 'Transfer Bank' ? (
                      <option value="">-- Data Lama (Rekening Umum) --</option>
                    ) : (
                      <option value="">-- Pilih Rekening / Dompet --</option>
                    )}
                    {nonCashAccounts.map(acc => (
                      <option key={acc.id} value={acc.id}>{acc.name} ({acc.type})</option>
                    ))}
                  </select>
                </div>
              )}
              {renderBalanceHint(
                editPrivFunding,
                editPrivAccountId,
                Number(editPrivAmount || 0),
                {
                  fundingSource: editingPrivate.fundingSource,
                  fundingAccountId: editingPrivate.fundingAccountId,
                  amount: editingPrivate.amount,
                  date: editingPrivate.date,
                },
                editPrivDate
              )}
              {editPrivFunding === 'Uang Pribadi Owner' && (
                <div className="space-y-2 bg-gray-50 p-2.5 rounded-lg border">
                  <label className="flex items-center space-x-2 text-sm text-gray-700">
                    <input type="checkbox" checked={editPrivNeedsReimburse} onChange={e => setEditPrivNeedsReimburse(e.target.checked)} className="h-4 w-4 text-pink-600 rounded" />
                    <span>Perlu Reimburse / diganti dari kas toko</span>
                  </label>
                  {editPrivNeedsReimburse && (
                    <label className="flex items-center space-x-2 text-sm text-gray-700">
                      <input type="checkbox" checked={editPrivReimbursed} onChange={e => setEditPrivReimbursed(e.target.checked)} className="h-4 w-4 text-green-600 rounded" />
                      <span>Sudah Direimburse</span>
                    </label>
                  )}
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700">Nama Tamu / Klien / Event (Opsional)</label>
                <input type="text" value={editPrivGuest} onChange={e => setEditPrivGuest(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Catatan Tambahan</label>
                <input type="text" value={editPrivNotes} onChange={e => setEditPrivNotes(e.target.value)} className="mt-1 w-full p-2 border rounded-md text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600">Alasan Koreksi (Opsional — Dicatat ke Log)</label>
                <input type="text" value={editPrivReason} onChange={e => setEditPrivReason(e.target.value)} placeholder="Contoh: Koreksi sumber dana ke rekening / uang pribadi" className="mt-1 w-full p-2 border rounded-md text-xs" />
              </div>
              {showEditPrivWarningConfirm && editPrivPeriodWarnings.length > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-900 space-y-2">
                  <p className="font-bold">Perhatian Periode Tertutup / Cut-off:</p>
                  <ul className="list-disc pl-4 space-y-1">
                    {editPrivPeriodWarnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowEditPrivWarningConfirm(false)}
                      className="px-3 py-1.5 rounded bg-white border border-amber-300 text-amber-900 font-semibold"
                    >
                      Periksa Lagi
                    </button>
                    <button
                      type="button"
                      disabled={isSavingAction}
                      onClick={() => submitEditPrivate(true)}
                      className="px-3 py-1.5 rounded bg-amber-600 text-white font-bold hover:bg-amber-700 disabled:opacity-50"
                    >
                      Lanjutkan Simpan Koreksi
                    </button>
                  </div>
                </div>
              )}
              <div className="flex justify-end space-x-2 pt-3 border-t">
                <button type="button" onClick={() => setEditingPrivate(null)} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold">Batal</button>
                <button type="submit" disabled={isSavingAction} className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700 disabled:opacity-50">Simpan Perubahan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PRINT PREVIEW (IFRAME-SAFE, NO WINDOW.OPEN) */}
      {printPreviewDoc && (
        <div className="fixed inset-0 bg-black bg-opacity-70 z-[70] flex justify-center items-center p-4" onClick={() => setPrintPreviewDoc(null)}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex flex-wrap justify-between items-center gap-3 px-6 py-4 border-b bg-gray-50">
              <div>
                <h3 className="text-base font-bold text-gray-900">Preview Cetak: {printPreviewDoc.title}</h3>
                <p className="text-xs text-gray-500">Gunakan tombol Cetak / Simpan PDF untuk mencetak ke printer atau simpan sebagai file PDF.</p>
              </div>
              <div className="flex items-center gap-2">
                {printPreviewDoc.onExportExcel && (
                  <button
                    type="button"
                    onClick={printPreviewDoc.onExportExcel}
                    className="inline-flex items-center px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                  >
                    <ArrowDownTrayIcon className="h-4 w-4 mr-1.5" /> Download Excel
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleTriggerPrint}
                  className="inline-flex items-center px-4 py-2 rounded-lg bg-pink-600 text-white text-xs font-bold hover:bg-pink-700 shadow"
                >
                  <PrinterIcon className="h-4 w-4 mr-1.5" /> Cetak / Simpan PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPrintPreviewDoc(null)}
                  className="px-3 py-2 rounded-lg bg-gray-200 text-gray-700 text-xs font-semibold hover:bg-gray-300"
                >
                  Tutup
                </button>
              </div>
            </div>
            <div className="flex-1 bg-gray-200 p-4 overflow-hidden">
              <iframe
                ref={printIframeRef}
                title={printPreviewDoc.title}
                srcDoc={printPreviewDoc.html}
                className="w-full h-full bg-white rounded-lg shadow border border-gray-300"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Expenses;
