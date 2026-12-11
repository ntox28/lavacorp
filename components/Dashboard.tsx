import React, { useState, useMemo, useEffect } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  CurrencyDollarIcon,
  ShoppingCartIcon,
  UsersIcon,
  ReceiptTaxIcon,
  WrenchScrewdriverIcon,
  CubeIcon,
  HomeIcon,
  ClipboardIcon,
  CheckIcon,
  PencilIcon,
  ArrowPathIcon,
  ExclamationTriangleIcon,
  PrinterIcon,
  CalendarDaysIcon,
  CircleStackIcon,
} from './Icons';
import {
  type MenuKey,
  type CardData,
  type KanbanData,
  type SavedOrder,
  type ExpenseItem,
  type ExpenseMetadata,
  type PurchaseRecord,
  type ReceivableItem,
  type ProductionStatusDisplay,
  type ProductData,
  type LegacyReceivable,
  type PaymentMethod,
  type WasteRecord,
  type WasteItemProfile,
  type InventoryItem,
  type InventoryItemMeta,
  type StoreInfo,
} from '../types';
import {
  getLocalDateStr,
  isCapexExpense,
  NON_STORE_FUNDING_SOURCES,
} from './cashFlowUtils';
import {
  isDateRangeCovered,
  type DateRangeWindow,
  type PeriodLoadSummary,
} from '../src/utils/supabaseRangeQuery';
import {
  resolveWeeklyPeriodWindow,
  computeWeeklyCashierRecap,
  createEditableFieldsFromRecap,
  buildWeeklyCashierRecapText,
  computeCashierReceivablesTopLists,
  isCancelledProductionStatus,
  formatShortDateIdUtc,
  shiftYmdUtc,
  type WeeklyRecapEditableFields,
} from './weeklyCashierRecapUtils';
import {
  WASTE_GROUP_BADGE_CLASS,
  resolveWasteRecordGroup,
} from './wasteUtils';
import PWAInstallButton from './PWAInstallButton';

const TABS = [
  { key: 'penjualan', label: 'Dasbor Penjualan' },
  { key: 'produksi', label: 'Dasbor Produksi' },
];

const DASHBOARD_TAB_DESCRIPTIONS: Record<string, string> = {
  penjualan:
    'Tampilan kasir seragam: ringkasan transaksi harian, rekap mingguan kasir (Senin–Minggu), pantauan piutang terbanyak & terlama, serta aktivitas pembayaran hari ini.',
  produksi:
    'Tampilan operasional office & produksi (bebas nominal rupiah): pantauan antrean order, proses cetak, siap ambil, pengiriman hari ini, stok bahan, serta log waste/reprint.',
};

interface StatCardProps {
  icon: React.ReactElement<{ className?: string }>;
  title: string;
  value: string;
  subtext?: string;
  onClick?: () => void;
  gradient: string;
  tooltip?: string;
}

const StatCard: React.FC<StatCardProps> = ({ icon, title, value, subtext, onClick, gradient, tooltip }) => (
  <div
    className={`min-w-0 p-2.5 md:p-5 rounded-xl shadow-md text-white ${gradient} transition-all duration-200 ${
      onClick ? 'cursor-pointer hover:shadow-lg hover:-translate-y-0.5' : ''
    }`}
    onClick={onClick}
    title={tooltip}
  >
    {/* Mobile (< md): judul+ikon di baris atas, nominal lebar penuh 1 baris tanpa patah */}
    <div className="md:hidden">
      <div className="flex items-center justify-between gap-1.5">
        <p className="text-[11px] font-medium text-white/90 leading-tight truncate">{title}</p>
        <div className="p-1 rounded-full bg-black/20 flex-shrink-0">
          {React.cloneElement(icon, { className: 'h-3.5 w-3.5 text-white' })}
        </div>
      </div>
      <p
        className="text-[15px] sm:text-lg font-bold text-white mt-1.5 tabular-nums whitespace-nowrap tracking-tight truncate leading-tight"
        title={value}
      >
        {value}
      </p>
      {subtext && (
        <p className="text-[10px] text-white/85 mt-1 leading-snug tabular-nums truncate" title={subtext}>
          {subtext}
        </p>
      )}
    </div>

    {/* Desktop (md: ke atas — 100% utuh seperti semula) */}
    <div className="hidden md:flex justify-between items-start gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-white/90 leading-snug">{title}</p>
        <p className="text-2xl lg:text-3xl font-bold text-white mt-1 tabular-nums break-words leading-tight">
          {value}
        </p>
        {subtext && (
          <p className="text-xs text-white/85 mt-1.5 leading-snug tabular-nums truncate" title={subtext}>
            {subtext}
          </p>
        )}
      </div>
      <div className="p-2.5 rounded-full bg-black/20 flex-shrink-0">
        {React.cloneElement(icon, { className: 'h-6 w-6 text-white' })}
      </div>
    </div>
  </div>
);

interface DashboardProps {
  onNavigate: (menu: MenuKey) => void;
  onOpenReceivableSearch?: (query: string) => void;
  allOrders: SavedOrder[];
  unprocessedOrders?: SavedOrder[];
  boardData: KanbanData;
  menuPermissions: string[];
  expenses: ExpenseItem[];
  expenseMetadata?: Record<number, ExpenseMetadata>;
  purchases?: PurchaseRecord[];
  receivables: ReceivableItem[];
  products: ProductData[];
  legacyReceivables: LegacyReceivable[];
  paymentMethods?: PaymentMethod[];
  wasteRecords?: WasteRecord[];
  wasteItemProfiles?: Record<number, WasteItemProfile>;
  inventory?: InventoryItem[];
  inventoryMetadata?: Record<number, InventoryItemMeta>;
  storeInfo?: StoreInfo;
  branchName?: string;
  isDemoMode?: boolean;
  isFullHistoryLoaded?: boolean;
  loadedCutoffYmd?: string;
  loadedHistoryRanges?: DateRangeWindow[];
  onLoadHistoryPeriod?: (params: {
    month?: string;
    startDate?: string;
    endDate?: string;
    loadAll?: boolean;
  }) => Promise<PeriodLoadSummary>;
}

const Dashboard: React.FC<DashboardProps> = ({
  onNavigate,
  onOpenReceivableSearch,
  allOrders,
  unprocessedOrders = [],
  boardData,
  menuPermissions,
  expenses,
  expenseMetadata = {},
  purchases = [],
  receivables,
  legacyReceivables,
  paymentMethods = [],
  wasteRecords = [],
  wasteItemProfiles = {},
  inventory = [],
  inventoryMetadata = {},
  storeInfo,
  branchName,
  isDemoMode = false,
  isFullHistoryLoaded = true,
  loadedCutoffYmd = '',
  loadedHistoryRanges = [],
  onLoadHistoryPeriod,
}) => {
  const accessibleTabs = useMemo(
    () => TABS.filter(tab => menuPermissions.includes(`dashboard/${tab.key}`)),
    [menuPermissions]
  );

  const [activeTab, setActiveTab] = useState(accessibleTabs.length > 0 ? accessibleTabs[0].key : '');
  // Fase C: Mode Ringkas Monitoring khusus layar kecil (< md); di Desktop (md: ke atas) semua panel selalu tampil utuh.
  const [showMobileWeeklyRecap, setShowMobileWeeklyRecap] = useState(false);
  const [showMobileSalesCharts, setShowMobileSalesCharts] = useState(false);
  const [showMobileProdCharts, setShowMobileProdCharts] = useState(false);

  useEffect(() => {
    if (accessibleTabs.length > 0 && !accessibleTabs.some(t => t.key === activeTab)) {
      setActiveTab(accessibleTabs[0].key);
    }
  }, [accessibleTabs, activeTab]);

  const canAccessMenu = (menu: MenuKey): boolean =>
    menuPermissions.includes(menu) || menuPermissions.some(p => p.startsWith(`${menu}/`));

  const safeNavigate = (menu: MenuKey) => {
    if (canAccessMenu(menu)) {
      onNavigate(menu);
    }
  };

  const handleOpenReceivableQuery = (query: string) => {
    if (!canAccessMenu('receivables')) return;
    if (onOpenReceivableSearch && query.trim()) {
      onOpenReceivableSearch(query.trim());
    } else {
      onNavigate('receivables');
    }
  };

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(Math.round(value || 0));

  // Cut-off hari bisnis seragam 07:00 WIB (= 00:00 UTC)
  const today = getLocalDateStr();

  const ordersMap = useMemo(() => {
    const map = new Map<string, SavedOrder>();
    for (let i = 0; i < allOrders.length; i += 1) {
      map.set(allOrders[i].id, allOrders[i]);
    }
    return map;
  }, [allOrders]);

  const receivablesMap = useMemo(() => {
    const map = new Map<string, ReceivableItem>();
    for (let i = 0; i < receivables.length; i += 1) {
      map.set(receivables[i].id, receivables[i]);
    }
    return map;
  }, [receivables]);

  const cashMethodIds = useMemo(
    () => new Set(paymentMethods.filter(m => m.type === 'Tunai').map(m => String(m.id))),
    [paymentMethods]
  );
  const cashMethodNames = useMemo(
    () => new Set(paymentMethods.filter(m => m.type === 'Tunai').map(m => m.name.trim().toLowerCase())),
    [paymentMethods]
  );

  // =========================================================
  // 1. KALKULASI DASBOR PENJUALAN (MURNI TAMPILAN KASIR)
  // =========================================================

  const incomeTodayBreakdown = useMemo(() => {
    let cash = 0;
    let nonCash = 0;
    let refunds = 0;

    receivables.forEach(receivable => {
      if (isCancelledProductionStatus(receivable.productionStatus)) return;
      (receivable.payments || []).forEach(p => {
        if (String(p.date || '').slice(0, 10) !== today) return;
        const amt = Number(p.amount || 0);
        if (amt < 0) {
          refunds += Math.abs(amt);
          return;
        }
        const lowerName = String(p.methodName || '').trim().toLowerCase();
        const isCash =
          (p.methodId && cashMethodIds.has(String(p.methodId))) ||
          cashMethodNames.has(lowerName) ||
          lowerName.includes('tunai') ||
          lowerName.includes('cash') ||
          lowerName.includes('laci');
        if (isCash) cash += amt;
        else nonCash += amt;
      });
    });

    return {
      cash,
      nonCash,
      refunds,
      total: cash + nonCash - refunds,
    };
  }, [receivables, today, cashMethodIds, cashMethodNames]);

  const transactionsToday = useMemo(
    () =>
      allOrders.filter(o => {
        if (String(o.orderDate || '').slice(0, 10) !== today) return false;
        const rec = receivablesMap.get(o.id);
        return !isCancelledProductionStatus(rec?.productionStatus);
      }).length,
    [allOrders, receivablesMap, today]
  );

  const activeReceivablesTodayAmount = useMemo(() => {
    return allOrders
      .filter(o => String(o.orderDate || '').slice(0, 10) === today)
      .reduce((sum, order) => {
        const receivable = receivablesMap.get(order.id);
        if (receivable) {
          if (isCancelledProductionStatus(receivable.productionStatus)) return sum;
          if (receivable.paymentStatus !== 'Belum Lunas') return sum;
          const totalPaid = receivable.payments?.reduce((pSum, p) => pSum + p.amount, 0) || 0;
          const remaining = receivable.amount - (receivable.discount || 0) - totalPaid;
          return sum + (remaining > 0 ? remaining : 0);
        }
        return sum + (order.totalPrice > 0 ? order.totalPrice : 0);
      }, 0);
  }, [allOrders, receivablesMap, today]);

  // Pengeluaran operasional kasir hari ini (mengecualikan CapEx, Gaji Owner, dan Uang Pribadi Owner)
  const cashierExpensesToday = useMemo(() => {
    return expenses.reduce((sum, e) => {
      if (String(e.date || '').slice(0, 10) !== today) return sum;
      if (isCapexExpense(e) || e.category === 'Gaji Owner') return sum;
      const meta = expenseMetadata[e.id];
      const src = meta?.fundingSource || 'Kas Laci';
      if (NON_STORE_FUNDING_SOURCES.has(src)) return sum;
      return sum + Number(e.amount || 0);
    }, 0);
  }, [expenses, expenseMetadata, today]);

  const financialFlowData = useMemo(() => {
    const totalRevenueToday = allOrders
      .filter(o => {
        if (String(o.orderDate || '').slice(0, 10) !== today) return false;
        const rec = receivablesMap.get(o.id);
        return !isCancelledProductionStatus(rec?.productionStatus);
      })
      .reduce((sum, order) => sum + Number(order.totalPrice || 0), 0);

    return [
      { name: 'Omzet Nota Hari Ini', value: totalRevenueToday },
      { name: 'Dibayar Hari Ini', value: Math.max(0, incomeTodayBreakdown.total) },
      { name: 'Piutang Nota Hari Ini', value: activeReceivablesTodayAmount },
      { name: 'Pengeluaran Kasir', value: cashierExpensesToday },
    ].filter(item => item.value > 0);
  }, [allOrders, receivablesMap, incomeTodayBreakdown.total, activeReceivablesTodayAmount, cashierExpensesToday, today]);

  const PIE_COLORS_FINANCE = ['#3b82f6', '#22c55e', '#f97316', '#ef4444'];

  const recentPayments = useMemo(() => {
    const paymentsToday: Array<{
      orderId: string;
      customer: string;
      source: string;
      amount: number;
    }> = [];
    receivables.forEach(receivable => {
      if (isCancelledProductionStatus(receivable.productionStatus)) return;
      if (receivable.payments) {
        receivable.payments.forEach(payment => {
          if (String(payment.date || '').slice(0, 10) === today) {
            paymentsToday.push({
              orderId: receivable.id,
              customer: receivable.customer,
              source: payment.methodName,
              amount: payment.amount,
            });
          }
        });
      }
    });
    return paymentsToday.sort((a, b) => b.orderId.localeCompare(a.orderId)).slice(0, 10);
  }, [receivables, today]);

  // 10 Pengeluaran Operasional Terakhir lintas hari (privasi kasir seragam: tanpa CapEx, Gaji Owner, ownerTxId, dan Uang Pribadi Owner)
  const recentOperationalExpenses = useMemo(() => {
    return expenses
      .filter(exp => {
        if (isCapexExpense(exp) || exp.category === 'Gaji Owner') return false;
        const meta = expenseMetadata[exp.id];
        if (meta?.ownerTxId) return false;
        const funding = meta?.fundingSource || 'Kas Laci';
        if (NON_STORE_FUNDING_SOURCES.has(funding)) return false;
        return true;
      })
      .sort((a, b) => {
        const dateCmp = String(b.date || '').slice(0, 10).localeCompare(String(a.date || '').slice(0, 10));
        if (dateCmp !== 0) return dateCmp;
        return b.id - a.id;
      })
      .slice(0, 10);
  }, [expenses, expenseMetadata]);

  // Top 10 Piutang Terbanyak & Top 10 Piutang Terlama (Sistem + Legacy)
  const receivablesTopSummary = useMemo(
    () =>
      computeCashierReceivablesTopLists({
        receivables,
        legacyReceivables,
        allOrders,
        limit: 10,
      }),
    [receivables, legacyReceivables, allOrders]
  );

  // --- Rekap Mingguan Kasir (Senin–Minggu, default Minggu Lalu) ---
  const [weekOffsetFromLastWeek, setWeekOffsetFromLastWeek] = useState<number>(0);
  const weeklyPeriod = useMemo(
    () => resolveWeeklyPeriodWindow(weekOffsetFromLastWeek, today),
    [weekOffsetFromLastWeek, today]
  );

  const weeklyRecap = useMemo(
    () =>
      computeWeeklyCashierRecap({
        period: weeklyPeriod,
        allOrders,
        receivables,
        expenses,
        expenseMetadata,
        purchases,
        paymentMethods,
      }),
    [weeklyPeriod, allOrders, receivables, expenses, expenseMetadata, purchases, paymentMethods]
  );

  const [isEditingWeeklyRecap, setIsEditingWeeklyRecap] = useState(false);
  const [showRecapPreview, setShowRecapPreview] = useState(false);
  const [weeklyRecapDraft, setWeeklyRecapDraft] = useState<WeeklyRecapEditableFields>(() =>
    createEditableFieldsFromRecap(weeklyRecap)
  );
  const [copiedRecapNotice, setCopiedRecapNotice] = useState(false);
  const [isLoadingWeekHistory, setIsLoadingWeekHistory] = useState(false);

  // Sinkronkan draft saat pindah minggu atau data sistem berubah selama tidak sedang mengedit manual
  const weeklySystemKey = `${weeklyPeriod.startYmd}_${weeklyRecap.orderCount}_${Math.round(
    weeklyRecap.grossOrderSales
  )}_${Math.round(weeklyRecap.cashIncome)}_${Math.round(weeklyRecap.nonCashIncome)}_${Math.round(
    weeklyRecap.orderRefunds
  )}_${Math.round(weeklyRecap.materialExpenses)}_${Math.round(weeklyRecap.otherOperationalExpenses)}`;

  useEffect(() => {
    setWeeklyRecapDraft(createEditableFieldsFromRecap(weeklyRecap));
    setIsEditingWeeklyRecap(false);
  }, [weeklyPeriod.startYmd]);

  // Jika data baru selesai dimuat (misal setelah klik "Muat Data Minggu Ini") dan belum ada edit manual, perbarui draft
  const [lastSyncedSystemKey, setLastSyncedSystemKey] = useState(weeklySystemKey);
  useEffect(() => {
    if (weeklySystemKey !== lastSyncedSystemKey) {
      setLastSyncedSystemKey(weeklySystemKey);
      if (!isEditingWeeklyRecap) {
        setWeeklyRecapDraft(createEditableFieldsFromRecap(weeklyRecap));
      }
    }
  }, [weeklySystemKey, lastSyncedSystemKey, isEditingWeeklyRecap, weeklyRecap]);

  const weeklyRecapOutput = useMemo(
    () =>
      buildWeeklyCashierRecapText({
        systemRecap: weeklyRecap,
        draft: weeklyRecapDraft,
        storeName: storeInfo?.name,
        branchName,
      }),
    [weeklyRecap, weeklyRecapDraft, storeInfo?.name, branchName]
  );

  const isSelectedWeekCoveredByLoadedData = useMemo(() => {
    if (isDemoMode || isFullHistoryLoaded) return true;
    return isDateRangeCovered(
      weeklyPeriod.startYmd,
      weeklyPeriod.endYmd,
      loadedCutoffYmd,
      loadedHistoryRanges
    );
  }, [isDemoMode, isFullHistoryLoaded, weeklyPeriod.startYmd, weeklyPeriod.endYmd, loadedCutoffYmd, loadedHistoryRanges]);

  const handleLoadSelectedWeekHistory = async () => {
    if (!onLoadHistoryPeriod || isLoadingWeekHistory) return;
    setIsLoadingWeekHistory(true);
    try {
      await onLoadHistoryPeriod({
        startDate: weeklyPeriod.startYmd,
        endDate: weeklyPeriod.endYmd,
      });
    } finally {
      setIsLoadingWeekHistory(false);
    }
  };

  const handleCopyWeeklyRecap = async () => {
    const textToCopy = weeklyRecapOutput.text;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const ta = document.createElement('textarea');
        ta.value = textToCopy;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedRecapNotice(true);
      setTimeout(() => setCopiedRecapNotice(false), 2500);
    } catch {
      setShowRecapPreview(true);
    }
  };

  const handleResetWeeklyRecapToSystem = () => {
    setWeeklyRecapDraft(createEditableFieldsFromRecap(weeklyRecap));
    setIsEditingWeeklyRecap(false);
  };

  const updateDraftNumber = (
    key: Exclude<keyof WeeklyRecapEditableFields, 'notes'>,
    rawVal: string
  ) => {
    const parsed = Math.max(0, Math.round(Number(rawVal.replace(/[^0-9]/g, '')) || 0));
    setWeeklyRecapDraft(prev => ({ ...prev, [key]: parsed }));
  };

  // --- Grafik 30 Hari ---
  const salesChartData = useMemo(() => {
    const last30Days: { [key: string]: number } = {};
    for (let i = 29; i >= 0; i--) {
      const key = shiftYmdUtc(today, -i);
      last30Days[key] = 0;
    }

    allOrders.forEach(order => {
      const dKey = String(order.orderDate || '').slice(0, 10);
      if (last30Days[dKey] !== undefined) {
        const rec = receivablesMap.get(order.id);
        if (!isCancelledProductionStatus(rec?.productionStatus)) {
          last30Days[dKey] += Number(order.totalPrice || 0);
        }
      }
    });

    return Object.entries(last30Days).map(([date, total]) => ({
      name: new Date(`${date}T00:00:00Z`).toLocaleDateString('id-ID', {
        day: '2-digit',
        month: '2-digit',
        timeZone: 'UTC',
      }),
      Penjualan: total,
    }));
  }, [allOrders, receivablesMap, today]);

  const productionOrdersChartData = useMemo(() => {
    const last30Days: { [key: string]: number } = {};
    for (let i = 29; i >= 0; i--) {
      const key = shiftYmdUtc(today, -i);
      last30Days[key] = 0;
    }

    allOrders.forEach(order => {
      const dKey = String(order.orderDate || '').slice(0, 10);
      if (last30Days[dKey] !== undefined) {
        const rec = receivablesMap.get(order.id);
        if (!isCancelledProductionStatus(rec?.productionStatus)) {
          last30Days[dKey] += 1;
        }
      }
    });

    return Object.entries(last30Days).map(([date, count]) => ({
      name: new Date(`${date}T00:00:00Z`).toLocaleDateString('id-ID', {
        day: '2-digit',
        month: '2-digit',
        timeZone: 'UTC',
      }),
      'Order Masuk': count,
    }));
  }, [allOrders, receivablesMap, today]);

  // =========================================================
  // 2. KALKULASI DASBOR PRODUKSI (100% BEBAS NOMINAL RUPIAH)
  // =========================================================
  const getItemsCount = (cards: CardData[]): number =>
    cards.reduce((sum, card) => {
      const order = ordersMap.get(card.id);
      return sum + (order?.orderItems.length || 0);
    }, 0);

  const todayOrdersNonCancelled = useMemo(
    () =>
      allOrders.filter(o => {
        if (String(o.orderDate || '').slice(0, 10) !== today) return false;
        const rec = receivablesMap.get(o.id);
        return !isCancelledProductionStatus(rec?.productionStatus);
      }),
    [allOrders, receivablesMap, today]
  );

  const totalItemsToday = useMemo(
    () => todayOrdersNonCancelled.reduce((sum, order) => sum + order.orderItems.length, 0),
    [todayOrdersNonCancelled]
  );

  const unprocessedItemsCount = useMemo(
    () => unprocessedOrders.reduce((sum, order) => sum + (order.orderItems?.length || 0), 0),
    [unprocessedOrders]
  );

  const itemsInQueue = useMemo(() => getItemsCount(boardData.queue), [boardData.queue, ordersMap]);
  const itemsInPrinting = useMemo(() => getItemsCount(boardData.printing), [boardData.printing, ordersMap]);
  const itemsReadyTotal = useMemo(() => getItemsCount(boardData.warehouse), [boardData.warehouse, ordersMap]);

  const itemsFinishedToday = useMemo(
    () =>
      boardData.warehouse.reduce((sum, card) => {
        const order = ordersMap.get(card.id);
        if (!order || String(order.orderDate || '').slice(0, 10) !== today) return sum;
        return sum + (order.orderItems.length || 0);
      }, 0),
    [boardData.warehouse, ordersMap, today]
  );

  const itemsDeliveredToday = useMemo(() => {
    const deliveredTodayIds = new Set(
      receivables
        .filter(r => r.productionStatus === 'Telah Dikirim' && String(r.deliveryDate || '').slice(0, 10) === today)
        .map(r => r.id)
    );
    return allOrders
      .filter(o => deliveredTodayIds.has(o.id))
      .reduce((sum, order) => sum + order.orderItems.length, 0);
  }, [receivables, allOrders, today]);

  const pieChartData = useMemo(
    () =>
      [
        { name: 'Belum Masuk Produksi', value: unprocessedItemsCount },
        { name: 'Dalam Antrian', value: itemsInQueue },
        { name: 'Proses Cetak', value: itemsInPrinting },
        { name: 'Siap Ambil', value: itemsReadyTotal },
        { name: 'Terkirim Hari Ini', value: itemsDeliveredToday },
      ].filter(item => item.value > 0),
    [unprocessedItemsCount, itemsInQueue, itemsInPrinting, itemsReadyTotal, itemsDeliveredToday]
  );

  const PIE_COLORS_PRODUCTION = ['#94a3b8', '#f472b6', '#a78bfa', '#2dd4bf', '#fb7185'];

  // Stok bahan baku perlu perhatian (non-nominal, hanya jumlah item)
  const lowStockInventoryItems = useMemo(() => {
    return inventory.filter(item => {
      const meta = inventoryMetadata[item.id];
      const cond = meta?.condition;
      return (
        Number(item.stock || 0) <= 5 ||
        cond === 'Perlu Restock' ||
        cond === 'Rusak / Perlu Ganti'
      );
    });
  }, [inventory, inventoryMetadata]);

  const inventoryMap = useMemo(() => {
    const map = new Map<number, InventoryItem>();
    inventory.forEach(item => map.set(item.id, item));
    return map;
  }, [inventory]);

  // Ringkasan Waste / Reprint (100% BEBAS nominal estimatedLoss)
  const wasteProductionSummary = useMemo(() => {
    const cutoff7d = shiftYmdUtc(today, -6);
    const currentYm = today.slice(0, 7);
    const sorted = [...wasteRecords].sort((a, b) =>
      String(b.date || '').localeCompare(String(a.date || ''))
    );
    const last7DaysCount = sorted.filter(w => String(w.date || '').slice(0, 10) >= cutoff7d).length;
    const thisMonthCount = sorted.filter(w => String(w.date || '').startsWith(currentYm)).length;
    return {
      last7DaysCount,
      thisMonthCount,
      recentList: sorted.slice(0, 5),
    };
  }, [wasteRecords, today]);

  const recentProductionActivity = useMemo(() => {
    const activity: Array<{
      orderId: string;
      customer: string;
      description: string;
      length: number;
      width: number;
      qty: number;
      finishing: string;
      status: ProductionStatusDisplay | 'Belum Diproses';
    }> = [];

    todayOrdersNonCancelled.forEach(order => {
      const receivable = receivablesMap.get(order.id);
      order.orderItems.forEach(item => {
        activity.push({
          orderId: order.id,
          customer: order.customer,
          description: item.description,
          length: item.length,
          width: item.width,
          qty: item.qty,
          finishing: item.finishing,
          status: receivable?.productionStatus || 'Belum Diproses',
        });
      });
    });

    return activity.sort((a, b) => b.orderId.localeCompare(a.orderId)).slice(0, 10);
  }, [todayOrdersNonCancelled, receivablesMap]);

  const getProductionStatusColor = (status: ProductionStatusDisplay | 'Belum Diproses') => {
    switch (status) {
      case 'Telah Dikirim':
        return 'bg-gray-100 text-gray-800';
      case 'Siap Ambil':
        return 'bg-teal-100 text-teal-800';
      case 'Proses Cetak':
        return 'bg-pink-100 text-pink-800';
      case 'Dalam Antrian':
        return 'bg-fuchsia-100 text-fuchsia-800';
      default:
        return 'bg-amber-100 text-amber-800';
    }
  };

  const TabButton: React.FC<{ label: string; tabKey: string }> = ({ label, tabKey }) => (
    <button
      type="button"
      onClick={() => setActiveTab(tabKey)}
      title={DASHBOARD_TAB_DESCRIPTIONS[tabKey]}
      className={`w-full md:w-auto text-center px-2.5 py-1.5 md:px-3.5 md:py-2 text-xs md:text-sm font-semibold rounded-lg border whitespace-nowrap flex-shrink-0 transition-colors duration-200 ${
        activeTab === tabKey
          ? 'bg-pink-600 text-white border-pink-600 shadow-sm'
          : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
      }`}
    >
      {label}
    </button>
  );

  const ShortcutLink: React.FC<{ menu: MenuKey; label: string }> = ({ menu, label }) => {
    if (!canAccessMenu(menu)) return null;
    return (
      <button
        type="button"
        onClick={() => safeNavigate(menu)}
        className="text-xs font-semibold text-pink-600 hover:text-pink-700 hover:underline whitespace-nowrap"
      >
        {label} &rarr;
      </button>
    );
  };

  // Hitungan efektif untuk tampilan kartu Rekap Mingguan (mengikuti draft edit bila diedit manual)
  const displayedWeeklyCashIn =
    weeklyRecapDraft.cashIncome + weeklyRecapDraft.nonCashIncome - weeklyRecapDraft.orderRefunds;
  const displayedWeeklyExpenses =
    weeklyRecapDraft.materialExpenses + weeklyRecapDraft.otherOperationalExpenses;
  const displayedWeeklyNet = displayedWeeklyCashIn - displayedWeeklyExpenses;

  return (
    <div className="space-y-3 md:space-y-6 min-w-0">
      {/* Tombol Instal Resmi PWA khusus mobile (< md) — otomatis tersembunyi saat mode standalone */}
      <PWAInstallButton variant="compact" />

      <div
        className={`${
          accessibleTabs.length > 1 ? 'block' : 'hidden md:block'
        } bg-white rounded-xl shadow-sm border border-gray-200 px-2.5 py-2 md:px-6 md:py-4`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 md:gap-3">
          <div className="hidden md:block min-w-0">
            <h2 className="text-xl font-bold text-gray-900">Dashboard</h2>
            <p className="text-xs sm:text-sm text-gray-600 mt-0.5">
              Pantau aktivitas kasir, piutang, dan alur produksi harian secara ringkas sesuai peran operasional.
            </p>
          </div>
          {accessibleTabs.length > 1 && (
            <div className="grid grid-cols-2 md:flex md:flex-wrap items-center gap-1.5 md:gap-2">
              {accessibleTabs.map(tab => (
                <TabButton key={tab.key} label={tab.label} tabKey={tab.key} />
              ))}
            </div>
          )}
        </div>
        {DASHBOARD_TAB_DESCRIPTIONS[activeTab] && (
          <p className="hidden md:block text-xs text-gray-500 mt-2.5 pt-2.5 border-t border-gray-100">
            {DASHBOARD_TAB_DESCRIPTIONS[activeTab]}
          </p>
        )}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: DASBOR PENJUALAN (MURNI TAMPILAN KASIR — SERAGAM SEMUA ROLE) */}
      {/* ================================================================= */}
      {activeTab === 'penjualan' && (
        <div className="space-y-3.5 md:space-y-6 min-w-0">
          {/* 4 Kartu Ringkasan Kasir */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-5">
            <StatCard
              icon={<CurrencyDollarIcon />}
              title="Pemasukan Hari Ini"
              value={formatCurrency(incomeTodayBreakdown.total)}
              subtext={`Tunai ${formatCurrency(incomeTodayBreakdown.cash)} · Non-Tunai ${formatCurrency(incomeTodayBreakdown.nonCash)}`}
              onClick={canAccessMenu('receivables') ? () => safeNavigate('receivables') : undefined}
              gradient="bg-gradient-to-br from-cyan-500 to-blue-600"
              tooltip="Pembayaran pelanggan yang diterima hari ini berdasarkan tanggal bayar riil"
            />
            <StatCard
              icon={<ShoppingCartIcon />}
              title="Transaksi Hari Ini"
              value={`${transactionsToday} Nota`}
              subtext={`Piutang nota hari ini: ${formatCurrency(activeReceivablesTodayAmount)}`}
              onClick={canAccessMenu('sales') ? () => safeNavigate('sales') : undefined}
              gradient="bg-gradient-to-br from-violet-500 to-purple-600"
              tooltip="Total nota aktif yang dibuat hari ini"
            />
            <StatCard
              icon={<UsersIcon />}
              title="Total Piutang Aktif"
              value={formatCurrency(receivablesTopSummary.totalActiveReceivablesAmount)}
              subtext={`${receivablesTopSummary.totalActiveReceivablesCount} nota belum lunas (Sistem + Legacy)`}
              onClick={canAccessMenu('receivables') ? () => safeNavigate('receivables') : undefined}
              gradient="bg-gradient-to-br from-amber-500 to-orange-600"
              tooltip="Total sisa seluruh piutang pelanggan yang belum lunas"
            />
            <StatCard
              icon={<ReceiptTaxIcon />}
              title="Pengeluaran Kasir Hari Ini"
              value={formatCurrency(cashierExpensesToday)}
              subtext="Operasional kasir hari ini (bahan & biaya harian)"
              onClick={canAccessMenu('expenses') ? () => safeNavigate('expenses') : undefined}
              gradient="bg-gradient-to-br from-rose-500 to-red-600"
              tooltip="Total pengeluaran operasional harian yang tercatat pada hari ini"
            />
          </div>

          {/* Mode Ringkas Monitoring (< md): tombol buka-tutup panel besar agar HP langsung fokus ke daftar pembayaran & piutang */}
          <div className="md:hidden grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setShowMobileWeeklyRecap(prev => !prev)}
              aria-expanded={showMobileWeeklyRecap}
              className={`min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-1.5 transition-colors ${
                showMobileWeeklyRecap
                  ? 'bg-pink-50 border-pink-300 text-pink-700'
                  : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
              }`}
            >
              <span className="truncate">Rekap Mingguan</span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/5 flex-shrink-0">
                {showMobileWeeklyRecap ? 'Tutup' : 'Lihat'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowMobileSalesCharts(prev => !prev)}
              aria-expanded={showMobileSalesCharts}
              className={`min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-1.5 transition-colors ${
                showMobileSalesCharts
                  ? 'bg-pink-50 border-pink-300 text-pink-700'
                  : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
              }`}
            >
              <span className="truncate">Grafik &amp; Arus Kas</span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/5 flex-shrink-0">
                {showMobileSalesCharts ? 'Tutup' : 'Lihat'}
              </span>
            </button>
          </div>

          {/* Rekap Mingguan Kasir (Senin–Minggu, default Minggu Lalu) — tersembunyi default di < md, selalu tampil di Desktop */}
          <div className={showMobileWeeklyRecap ? 'block' : 'hidden md:block'}>
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CalendarDaysIcon className="h-5 w-5 text-pink-600 flex-shrink-0" />
                  <h3 className="text-base font-bold text-gray-900">Rekap Mingguan Kasir (Senin–Minggu)</h3>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-pink-50 text-pink-700 border border-pink-200">
                    {weeklyPeriod.shortTag}
                  </span>
                  {weeklyRecapOutput.hasManualEdits && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                      [Diedit manual]
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Periode: <strong className="text-gray-800">{weeklyPeriod.label}</strong> · Cut-off 07:00 WIB (UTC) · Khusus aktivitas kasir (tanpa saldo rekening/kas, aset, tagihan pemasok, maupun tutup buku).
                </p>
              </div>

              {/* Navigasi Pindah Minggu */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWeekOffsetFromLastWeek(prev => prev - 1)}
                  className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                  title="Mundur 1 minggu"
                >
                  &lsaquo; Sebelumnya
                </button>
                <button
                  type="button"
                  onClick={() => setWeekOffsetFromLastWeek(0)}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border ${
                    weeklyPeriod.isLastWeek
                      ? 'bg-pink-600 text-white border-pink-600'
                      : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  Minggu Lalu
                </button>
                <button
                  type="button"
                  onClick={() => setWeekOffsetFromLastWeek(1)}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border ${
                    weeklyPeriod.isCurrentWeek
                      ? 'bg-pink-600 text-white border-pink-600'
                      : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  Minggu Ini
                </button>
                <button
                  type="button"
                  disabled={weekOffsetFromLastWeek >= 1}
                  onClick={() => setWeekOffsetFromLastWeek(prev => Math.min(1, prev + 1))}
                  className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Maju 1 minggu (maksimal minggu berjalan)"
                >
                  Berikutnya &rsaquo;
                </button>
              </div>
            </div>

            {!isSelectedWeekCoveredByLoadedData && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">
                <span>
                  Data termuat baru mencakup mulai <strong>{loadedCutoffYmd || '30 hari terakhir'}</strong>. Muat periode minggu ini agar angka rekap lengkap.
                </span>
                {onLoadHistoryPeriod && (
                  <button
                    type="button"
                    disabled={isLoadingWeekHistory}
                    onClick={handleLoadSelectedWeekHistory}
                    className="px-2.5 py-1 rounded-md bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    {isLoadingWeekHistory ? 'Memuat...' : 'Muat Data Minggu Ini'}
                  </button>
                )}
              </div>
            )}

            {/* 4 Kartu Ringkasan Rekap Mingguan Kasir */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 text-xs tabular-nums">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <p className="text-slate-500 font-medium">Nota Terbit (Sen–Min)</p>
                <p className="text-base font-bold text-slate-900 mt-1">
                  {formatCurrency(weeklyRecapDraft.grossOrderSales)}
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  {weeklyRecapDraft.orderCount} nota · Sisa piutang minggu ini: {formatCurrency(weeklyRecap.orderUnpaidInPeriod)}
                </p>
              </div>

              <div className="bg-emerald-50/60 border border-emerald-200 rounded-lg p-3">
                <p className="text-emerald-900 font-medium">Pemasukan Kasir (Tgl Bayar)</p>
                <p className="text-base font-bold text-emerald-700 mt-1">
                  {formatCurrency(displayedWeeklyCashIn)}
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Tunai {formatCurrency(weeklyRecapDraft.cashIncome)} · Non-Tunai {formatCurrency(weeklyRecapDraft.nonCashIncome)}
                  {weeklyRecapDraft.orderRefunds > 0 ? ` · Refund -${formatCurrency(weeklyRecapDraft.orderRefunds)}` : ''}
                </p>
              </div>

              <div className="bg-rose-50/60 border border-rose-200 rounded-lg p-3">
                <p className="text-rose-900 font-medium">Pengeluaran Operasional Kasir</p>
                <p className="text-base font-bold text-rose-700 mt-1">
                  {formatCurrency(displayedWeeklyExpenses)}
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Bahan {formatCurrency(weeklyRecapDraft.materialExpenses)} · Ops Lain {formatCurrency(weeklyRecapDraft.otherOperationalExpenses)}
                </p>
              </div>

              <div className="bg-indigo-50/60 border border-indigo-200 rounded-lg p-3">
                <p className="text-indigo-900 font-medium">Selisih Arus Kasir Periode Ini</p>
                <p
                  className={`text-base font-bold mt-1 ${
                    displayedWeeklyNet >= 0 ? 'text-indigo-700' : 'text-rose-700'
                  }`}
                >
                  {formatCurrency(displayedWeeklyNet)}
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Pemasukan dikurangi pengeluaran kasir minggu ini (bukan saldo kas)
                </p>
              </div>
            </div>

            {/* Aksi Rekap: Salin Teks, Edit Manual, Preview, Reset */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-gray-100">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyWeeklyRecap}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-pink-600 text-white hover:bg-pink-700 transition-colors"
                >
                  {copiedRecapNotice ? (
                    <>
                      <CheckIcon className="h-4 w-4" />
                      <span>Teks Rekap Tersalin!</span>
                    </>
                  ) : (
                    <>
                      <ClipboardIcon className="h-4 w-4" />
                      <span>Salin Teks Rekap</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingWeeklyRecap(prev => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    isEditingWeeklyRecap
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  <PencilIcon className="h-3.5 w-3.5" />
                  <span>{isEditingWeeklyRecap ? 'Tutup Edit Manual' : 'Edit Manual / Catatan'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowRecapPreview(prev => !prev)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                >
                  {showRecapPreview ? 'Sembunyikan Teks' : 'Lihat Format Teks'}
                </button>
                {weeklyRecapOutput.hasManualEdits && (
                  <button
                    type="button"
                    onClick={handleResetWeeklyRecapToSystem}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100"
                  >
                    <ArrowPathIcon className="h-3.5 w-3.5" />
                    <span>Reset ke Sistem</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <ShortcutLink menu="sales" label="Penjualan" />
                <ShortcutLink menu="receivables" label="Piutang" />
                <ShortcutLink menu="expenses" label="Pengeluaran" />
                <ShortcutLink menu="reports" label="Laporan" />
              </div>
            </div>

            {/* Panel Edit Manual (Wajib Tag [Diedit manual] bila ada angka berbeda dari sistem) */}
            {isEditingWeeklyRecap && (
              <div className="bg-amber-50/60 border border-amber-200 rounded-lg p-3.5 space-y-3">
                <p className="text-[11px] text-amber-900 leading-snug">
                  <strong>Mode Edit Manual Kasir:</strong> Perubahan angka apa pun dibandingkan hitungan sistem akan otomatis diberi penanda <strong>[Diedit manual]</strong> pada teks salinan (tidak mengubah data database).
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                  <label className="space-y-1">
                    <span className="font-medium text-gray-700">Jumlah Nota</span>
                    <input
                      type="number"
                      min={0}
                      value={weeklyRecapDraft.orderCount}
                      onChange={e => updateDraftNumber('orderCount', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white tabular-nums"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-gray-700">Omzet Nota Terbit (Rp)</span>
                    <input
                      type="number"
                      min={0}
                      value={weeklyRecapDraft.grossOrderSales}
                      onChange={e => updateDraftNumber('grossOrderSales', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white tabular-nums"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-gray-700">Pemasukan Tunai (Rp)</span>
                    <input
                      type="number"
                      min={0}
                      value={weeklyRecapDraft.cashIncome}
                      onChange={e => updateDraftNumber('cashIncome', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white tabular-nums"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-gray-700">Pemasukan Transfer/Non-Tunai (Rp)</span>
                    <input
                      type="number"
                      min={0}
                      value={weeklyRecapDraft.nonCashIncome}
                      onChange={e => updateDraftNumber('nonCashIncome', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white tabular-nums"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-gray-700">Belanja Bahan Lunas (Rp)</span>
                    <input
                      type="number"
                      min={0}
                      value={weeklyRecapDraft.materialExpenses}
                      onChange={e => updateDraftNumber('materialExpenses', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white tabular-nums"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-gray-700">Pengeluaran Operasional Lain (Rp)</span>
                    <input
                      type="number"
                      min={0}
                      value={weeklyRecapDraft.otherOperationalExpenses}
                      onChange={e => updateDraftNumber('otherOperationalExpenses', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white tabular-nums"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-gray-700">Refund Pembayaran (Rp)</span>
                    <input
                      type="number"
                      min={0}
                      value={weeklyRecapDraft.orderRefunds}
                      onChange={e => updateDraftNumber('orderRefunds', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white tabular-nums"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-gray-700">Catatan Kasir (Opsional)</span>
                    <input
                      type="text"
                      value={weeklyRecapDraft.notes}
                      onChange={e => setWeeklyRecapDraft(prev => ({ ...prev, notes: e.target.value }))}
                      placeholder="Misal: selisih receh / info setoran..."
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* Preview Teks Siap Salin */}
            {showRecapPreview && (
              <div className="bg-slate-900 text-slate-100 rounded-lg p-3.5 text-xs font-mono whitespace-pre-wrap leading-relaxed overflow-x-auto max-h-96 overflow-y-auto">
                {weeklyRecapOutput.text}
              </div>
            )}
          </div>
          </div>

          {/* Grafik Penjualan 30 Hari & Pie Arus Keuangan Hari Ini — tersembunyi default di < md, selalu tampil di Desktop */}
          <div className={showMobileSalesCharts ? 'block' : 'hidden md:block'}>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6 min-w-0">
            <div className="min-w-0 lg:col-span-2 bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-gray-200 h-80 sm:h-96 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3
                  className="font-bold text-base text-gray-800"
                  title="Pergerakan nilai penjualan harian selama 30 hari terakhir"
                >
                  Grafik Penjualan (30 Hari Terakhir)
                </h3>
                <div className="flex items-center gap-3">
                  <ShortcutLink menu="sales" label="Input Order" />
                  <ShortcutLink menu="reports" label="Laporan" />
                </div>
              </div>
              <div className="flex-1 min-h-0 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={salesChartData} margin={{ top: 5, right: 12, left: -12, bottom: 5 }}>
                    <defs>
                      <linearGradient id="salesGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ec4899" stopOpacity={0.8} />
                        <stop offset="95%" stopColor="#ec4899" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: '#6B7280', fontSize: 11 }} axisLine={{ stroke: '#D1D5DB' }} />
                    <YAxis
                      tickFormatter={value => `Rp ${Number(value) / 1000000} Jt`}
                      tick={{ fill: '#6B7280', fontSize: 11 }}
                      axisLine={{ stroke: '#D1D5DB' }}
                    />
                    <Tooltip
                      cursor={{ stroke: '#ec4899', strokeWidth: 1, strokeDasharray: '3 3' }}
                      contentStyle={{
                        backgroundColor: 'rgba(255, 255, 255, 0.94)',
                        border: '1px solid #ddd',
                        borderRadius: '0.5rem',
                      }}
                      formatter={(value: number) => formatCurrency(value)}
                    />
                    <Area
                      type="monotone"
                      dataKey="Penjualan"
                      stroke="#ec4899"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#salesGradient)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="min-w-0 bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-gray-200 h-80 sm:h-96 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3
                  className="font-bold text-base text-gray-800 flex items-center"
                  title="Proporsi omzet, pembayaran diterima, piutang baru, dan pengeluaran kasir pada hari ini"
                >
                  <CurrencyDollarIcon className="mr-1.5 h-5 w-5 text-pink-600 flex-shrink-0" />
                  <span>Arus Kasir Hari Ini</span>
                </h3>
                <ShortcutLink menu="expenses" label="Pengeluaran" />
              </div>
              {financialFlowData.length > 0 ? (
                <div className="flex-1 min-h-0 min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={financialFlowData}
                        cx="50%"
                        cy="45%"
                        labelLine={false}
                        outerRadius={70}
                        fill="#8884d8"
                        dataKey="value"
                        nameKey="name"
                      >
                        {financialFlowData.map((_, index) => (
                          <Cell key={`cell-${index}`} fill={PIE_COLORS_FINANCE[index % PIE_COLORS_FINANCE.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(value: number) => [formatCurrency(value), '']} />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="flex items-center justify-center h-full text-center text-sm text-gray-500">
                  <p>Belum ada aktivitas transaksi hari ini.</p>
                </div>
              )}
            </div>
          </div>
          </div>

          {/* Grid 2x2 Simetris: Pembayaran & Pengeluaran Operasional (Baris 1), Piutang Terbanyak & Terlama (Baris 2) */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 sm:gap-6 min-w-0">
            {/* Baris 1 Kiri: 10 Aktivitas Pembayaran Terbaru Hari Ini (4 Kolom Ringkas) */}
            <div className="min-w-0 bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-gray-200 flex flex-col">
              <div className="flex flex-wrap items-start sm:items-center justify-between gap-2 mb-3">
                <div className="min-w-0 flex-1">
                  <h3
                    className="font-bold text-base text-gray-800"
                    title="Catatan pembayaran masuk terbaru yang baru saja diproses hari ini"
                  >
                    10 Aktivitas Pembayaran Terbaru
                  </h3>
                  <p className="text-xs text-gray-500">
                    Pembayaran masuk hari ini. Klik baris untuk buka nota di menu Piutang.
                  </p>
                </div>
                <ShortcutLink menu="receivables" label="Riwayat Pembayaran" />
              </div>
              {recentPayments.length > 0 ? (
                <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                  <table className="min-w-full text-xs sm:text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="py-2 px-2 sm:px-2.5 text-left font-medium text-gray-600">No. Nota</th>
                        <th className="py-2 px-2 sm:px-2.5 text-left font-medium text-gray-600">Pelanggan</th>
                        <th className="py-2 px-2 sm:px-2.5 text-left font-medium text-gray-600">Sumber Dana</th>
                        <th className="py-2 px-2 sm:px-2.5 text-right font-medium text-gray-600">Nominal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 tabular-nums">
                      {recentPayments.map((payment, index) => (
                        <tr
                          key={`${payment.orderId}-${index}`}
                          onClick={() => handleOpenReceivableQuery(payment.orderId)}
                          className={
                            canAccessMenu('receivables')
                              ? 'hover:bg-pink-50/70 cursor-pointer transition-colors'
                              : ''
                          }
                          title={
                            canAccessMenu('receivables')
                              ? `Buka ${payment.orderId} (${payment.customer}) di menu Piutang`
                              : undefined
                          }
                        >
                          <td className="py-2 px-2 sm:px-2.5 font-semibold text-gray-800 whitespace-nowrap">
                            {payment.orderId}
                          </td>
                          <td className="py-2 px-2 sm:px-2.5">
                            <p className="text-gray-800 truncate max-w-[110px] sm:max-w-[160px]" title={payment.customer}>
                              {payment.customer}
                            </p>
                          </td>
                          <td className="py-2 px-2 sm:px-2.5 whitespace-nowrap text-gray-600">
                            {payment.source || '-'}
                          </td>
                          <td
                            className={`py-2 px-2 sm:px-2.5 text-right font-semibold whitespace-nowrap ${
                              payment.amount < 0 ? 'text-rose-600' : 'text-emerald-600'
                            }`}
                          >
                            {formatCurrency(payment.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center text-sm text-gray-500 py-8">
                  <p>Tidak ada pembayaran yang diterima hari ini.</p>
                </div>
              )}
            </div>

            {/* Baris 1 Kanan: 10 Pengeluaran Operasional Terakhir (Seragam Kasir, Tanpa Aksi & Tanpa Saldo) */}
            <div className="min-w-0 bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-gray-200 flex flex-col">
              <div className="flex flex-wrap items-start sm:items-center justify-between gap-2 mb-3">
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold text-base text-gray-800">10 Pengeluaran Operasional Terakhir</h3>
                  <p className="text-xs text-gray-500">
                    Riwayat operasional terbaru dari data termuat (tanpa saldo &amp; transaksi khusus Owner).
                  </p>
                </div>
                <ShortcutLink menu="expenses" label="Buka Pengeluaran" />
              </div>
              {recentOperationalExpenses.length > 0 ? (
                <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                  <table className="min-w-full text-xs sm:text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="py-2 px-2 sm:px-2.5 text-left font-medium text-gray-600">Tanggal</th>
                        <th className="py-2 px-2 sm:px-2.5 text-left font-medium text-gray-600">Nama</th>
                        <th className="hidden sm:table-cell py-2 px-2.5 text-left font-medium text-gray-600">Kategori &amp; Sumber</th>
                        <th className="py-2 px-2 sm:px-2.5 text-right font-medium text-gray-600">Jumlah</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 tabular-nums">
                      {recentOperationalExpenses.map(exp => {
                        const meta = expenseMetadata[exp.id];
                        const funding = meta?.fundingSource || 'Kas Laci';
                        const expYmd = String(exp.date || '').slice(0, 10);
                        return (
                          <tr key={exp.id} className="hover:bg-gray-50/70 transition-colors">
                            <td className="py-2 px-2 sm:px-2.5 whitespace-nowrap text-gray-500">
                              {formatShortDateIdUtc(expYmd)}
                            </td>
                            <td className="py-2 px-2 sm:px-2.5 min-w-0">
                              <p className="font-medium text-gray-900 truncate max-w-[140px] sm:max-w-[170px]" title={exp.name}>
                                {exp.name}
                              </p>
                              {meta?.purchaseId && (
                                <span className="inline-block text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded font-semibold mt-0.5">
                                  Otomatis dari Barang Masuk
                                </span>
                              )}
                              {meta?.notes && (
                                <p className="text-[11px] text-gray-400 truncate max-w-[140px] sm:max-w-[170px]" title={meta.notes}>
                                  {meta.notes}
                                </p>
                              )}
                            </td>
                            <td className="hidden sm:table-cell py-2 px-2.5">
                              <p className="text-gray-700 truncate max-w-[160px]" title={exp.category}>
                                {exp.category}
                              </p>
                              <span
                                className={`inline-block mt-0.5 px-2 py-0.5 text-[10px] font-semibold rounded-full ${
                                  funding === 'Kas Laci'
                                    ? 'bg-amber-100 text-amber-800'
                                    : funding === 'Kas Dipegang Owner'
                                    ? 'bg-fuchsia-100 text-fuchsia-800'
                                    : 'bg-indigo-100 text-indigo-800'
                                }`}
                              >
                                {funding}
                                {meta?.fundingAccountName ? ` • ${meta.fundingAccountName}` : ''}
                              </span>
                            </td>
                            <td className="py-2 px-2 sm:px-2.5 text-right font-semibold text-red-600 whitespace-nowrap">
                              {formatCurrency(exp.amount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center text-sm text-gray-500 py-8">
                  <p>Belum ada pengeluaran operasional yang tercatat.</p>
                </div>
              )}
            </div>

            {/* Baris 2 Kiri: 10 Piutang Terbanyak per Pelanggan */}
            <div className="min-w-0 bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-gray-200 flex flex-col">
              <div className="flex flex-wrap items-start sm:items-center justify-between gap-2 mb-3">
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold text-base text-gray-800">10 Daftar Piutang Terbanyak</h3>
                  <p className="text-xs text-gray-500">
                    Akumulasi seluruh piutang belum lunas per pelanggan (Sistem + Legacy). Klik baris untuk buka di Piutang.
                  </p>
                </div>
                <ShortcutLink menu="receivables" label="Buka Piutang" />
              </div>
              {receivablesTopSummary.topCustomers.length > 0 ? (
                <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                  <table className="min-w-full text-xs sm:text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="py-2 px-2 sm:px-2.5 text-left font-medium text-gray-600 w-7 sm:w-8">#</th>
                        <th className="py-2 px-2 sm:px-2.5 text-left font-medium text-gray-600">Pelanggan</th>
                        <th className="py-2 px-2 sm:px-2.5 text-right font-medium text-gray-600">Total Piutang</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 tabular-nums">
                      {receivablesTopSummary.topCustomers.map((row, idx) => (
                        <tr
                          key={`${row.customer}-${idx}`}
                          onClick={() => handleOpenReceivableQuery(row.customer)}
                          className={
                            canAccessMenu('receivables')
                              ? 'hover:bg-pink-50/70 cursor-pointer transition-colors'
                              : ''
                          }
                          title={
                            canAccessMenu('receivables')
                              ? `Cari piutang atas nama ${row.customer} di menu Piutang`
                              : undefined
                          }
                        >
                          <td className="py-2 px-2 sm:px-2.5 text-gray-500 font-medium">{idx + 1}</td>
                          <td className="py-2 px-2 sm:px-2.5 min-w-0">
                            <p className="font-semibold text-gray-800 truncate max-w-[155px] sm:max-w-[220px]">{row.customer}</p>
                            <p className="text-[11px] text-gray-500">
                              {row.invoiceCount} nota aktif
                              {row.legacyCount > 0 ? ` (${row.legacyCount} legacy)` : ''}
                            </p>
                          </td>
                          <td className="py-2 px-2 sm:px-2.5 text-right font-bold text-amber-700 whitespace-nowrap">
                            {formatCurrency(row.totalRemaining)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center text-sm text-gray-500 py-8">
                  <p>Tidak ada piutang aktif saat ini.</p>
                </div>
              )}
            </div>

            {/* Baris 2 Kanan: 10 Piutang Terlama per Nota */}
            <div className="min-w-0 bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-gray-200 flex flex-col">
              <div className="flex flex-wrap items-start sm:items-center justify-between gap-2 mb-3">
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold text-base text-gray-800">10 Daftar Piutang Terlama</h3>
                  <p className="text-xs text-gray-500">
                    Nota belum lunas paling lama berdasarkan tanggal pemesanan (Sistem + Legacy). Klik baris untuk buka di Piutang.
                  </p>
                </div>
                <ShortcutLink menu="receivables" label="Kelola Piutang" />
              </div>
              {receivablesTopSummary.oldestInvoices.length > 0 ? (
                <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                  <table className="min-w-full text-xs sm:text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="py-2 px-2 sm:px-2.5 text-left font-medium text-gray-600">Pelanggan</th>
                        <th className="py-2 px-2 sm:px-2.5 text-left font-medium text-gray-600">Tgl Pesan</th>
                        <th className="py-2 px-2 sm:px-2.5 text-right font-medium text-gray-600">Total Tagihan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 tabular-nums">
                      {receivablesTopSummary.oldestInvoices.map((row, idx) => (
                        <tr
                          key={`${row.orderId}-${idx}`}
                          onClick={() => handleOpenReceivableQuery(row.isLegacy ? row.customer : row.orderId)}
                          className={
                            canAccessMenu('receivables')
                              ? 'hover:bg-pink-50/70 cursor-pointer transition-colors'
                              : ''
                          }
                          title={
                            canAccessMenu('receivables')
                              ? `Buka ${row.orderId} (${row.customer}) di menu Piutang`
                              : undefined
                          }
                        >
                          <td className="py-2 px-2 sm:px-2.5 min-w-0">
                            <p className="font-semibold text-gray-800 truncate max-w-[140px] sm:max-w-[200px]">{row.customer}</p>
                            <p className="text-[11px] text-gray-500 flex items-center gap-1.5">
                              <span>{row.orderId}</span>
                              {row.isLegacy && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                                  Legacy
                                </span>
                              )}
                            </p>
                          </td>
                          <td className="py-2 px-2 sm:px-2.5 whitespace-nowrap">
                            <p className="text-gray-700 font-medium">
                              {row.orderDate ? formatShortDateIdUtc(row.orderDate) : '-'}
                            </p>
                            {row.isDueFallback && (
                              <p className="text-[10px] text-gray-400">Tgl jatuh tempo</p>
                            )}
                          </td>
                          <td className="py-2 px-2 sm:px-2.5 text-right font-bold text-rose-700 whitespace-nowrap">
                            {formatCurrency(row.remainingAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center text-sm text-gray-500 py-8">
                  <p>Tidak ada piutang aktif saat ini.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: DASBOR PRODUKSI (MURNI OFFICE & PRODUKSI — 0 NOMINAL RUPIAH) */}
      {/* ================================================================= */}
      {activeTab === 'produksi' && (
        <div className="space-y-3.5 md:space-y-6 min-w-0">
          {/* 4 Kartu Operasional Produksi (Bebas Rupiah, semua klik ke menu Produksi) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-5">
            <StatCard
              icon={<ShoppingCartIcon />}
              title="Order Masuk Hari Ini"
              value={`${totalItemsToday} Item`}
              subtext={`${todayOrdersNonCancelled.length} nota masuk hari ini`}
              onClick={canAccessMenu('production') ? () => safeNavigate('production') : undefined}
              gradient="bg-gradient-to-br from-blue-500 to-sky-600"
              tooltip="Total item pesanan yang tercatat pada hari ini"
            />
            <StatCard
              icon={<WrenchScrewdriverIcon />}
              title="Antrian & Belum Diproses"
              value={`${itemsInQueue + unprocessedItemsCount} Item`}
              subtext={`Antrian: ${itemsInQueue} item · Belum masuk: ${unprocessedOrders.length} nota`}
              onClick={canAccessMenu('production') ? () => safeNavigate('production') : undefined}
              gradient="bg-gradient-to-br from-amber-500 to-yellow-600"
              tooltip="Gabungan item di antrian cetak dan order yang belum masuk ke papan produksi"
            />
            <StatCard
              icon={<PrinterIcon />}
              title="Sedang Proses Cetak"
              value={`${itemsInPrinting} Item`}
              subtext={`${boardData.printing.length} nota sedang dikerjakan`}
              onClick={canAccessMenu('production') ? () => safeNavigate('production') : undefined}
              gradient="bg-gradient-to-br from-fuchsia-500 to-pink-600"
              tooltip="Item pesanan yang sedang berada di tahap proses cetak"
            />
            <StatCard
              icon={<CubeIcon />}
              title="Siap Ambil & Terkirim"
              value={`${itemsReadyTotal} Siap`}
              subtext={`Siap hari ini: ${itemsFinishedToday} · Terkirim hari ini: ${itemsDeliveredToday} item`}
              onClick={canAccessMenu('production') ? () => safeNavigate('production') : undefined}
              gradient="bg-gradient-to-br from-teal-500 to-emerald-600"
              tooltip="Item siap diambil pelanggan serta item yang sudah diserahkan hari ini"
            />
          </div>

          {/* Strip Pantauan Operasional Produksi & Pintasan Cepat (100% Bebas Nominal Uang) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-gray-200 rounded-xl p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-gray-500">Antrean Belum Masuk Produksi</p>
                <p className="text-lg font-bold text-gray-900 mt-0.5 tabular-nums">
                  {unprocessedOrders.length} Nota{' '}
                  <span className="text-xs font-medium text-gray-500">({unprocessedItemsCount} item)</span>
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5">Order menunggu konfirmasi masuk papan cetak</p>
              </div>
              <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
                <ShortcutLink menu="production" label="Papan Produksi" />
                <ShortcutLink menu="printLayout" label="Print Layout" />
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-xl p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-gray-500 flex items-center gap-1.5">
                  <ExclamationTriangleIcon className="h-4 w-4 text-rose-500 flex-shrink-0" />
                  <span>Log Waste / Reprint</span>
                </p>
                <p className="text-lg font-bold text-gray-900 mt-0.5 tabular-nums">
                  {wasteProductionSummary.last7DaysCount} Kejadian{' '}
                  <span className="text-xs font-medium text-gray-500">(7 hari)</span>
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5 tabular-nums">
                  Bulan ini: {wasteProductionSummary.thisMonthCount} kejadian tercatat
                </p>
              </div>
              <div className="flex-shrink-0">
                <ShortcutLink menu="inventory" label="Catat Waste" />
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-xl p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-gray-500 flex items-center gap-1.5">
                  <CircleStackIcon className="h-4 w-4 text-amber-500 flex-shrink-0" />
                  <span>Stok Bahan Perlu Cek</span>
                </p>
                <p className="text-lg font-bold text-gray-900 mt-0.5 tabular-nums">
                  {lowStockInventoryItems.length} Item
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Stok &le; 5 atau ditandai perlu restock/ganti
                </p>
              </div>
              <div className="flex-shrink-0">
                <ShortcutLink menu="inventory" label="Cek Inventori" />
              </div>
            </div>
          </div>

          {/* Mode Ringkas Monitoring Produksi (< md): sembunyikan grafik besar secara default agar langsung fokus ke antrean & log waste */}
          <div className="md:hidden">
            <button
              type="button"
              onClick={() => setShowMobileProdCharts(prev => !prev)}
              aria-expanded={showMobileProdCharts}
              className={`w-full min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                showMobileProdCharts
                  ? 'bg-pink-50 border-pink-300 text-pink-700'
                  : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
              }`}
            >
              <span>Grafik Order 30 Hari &amp; Sebaran Status Produksi</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-black/5 flex-shrink-0">
                {showMobileProdCharts ? 'Sembunyikan' : 'Tampilkan'}
              </span>
            </button>
          </div>

          {/* Grafik Order Produksi 30 Hari & Status Produksi — tersembunyi default di < md, selalu tampil di Desktop */}
          <div className={showMobileProdCharts ? 'block' : 'hidden md:block'}>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6 min-w-0">
            <div className="min-w-0 lg:col-span-2 bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-gray-200 h-80 sm:h-96 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3
                  className="font-bold text-base text-gray-800"
                  title="Tren jumlah nota order produksi harian selama 30 hari terakhir"
                >
                  Grafik Order Produksi (30 Hari Terakhir)
                </h3>
                <div className="flex items-center gap-3">
                  <ShortcutLink menu="production" label="Buka Produksi" />
                  <ShortcutLink menu="printLayout" label="Print Layout" />
                </div>
              </div>
              <div className="flex-1 min-h-0 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={productionOrdersChartData} margin={{ top: 5, right: 12, left: -12, bottom: 5 }}>
                    <defs>
                      <linearGradient id="productionGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.8} />
                        <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: '#6B7280', fontSize: 11 }} axisLine={{ stroke: '#D1D5DB' }} />
                    <YAxis
                      tickFormatter={value => `${value} order`}
                      tick={{ fill: '#6B7280', fontSize: 11 }}
                      axisLine={{ stroke: '#D1D5DB' }}
                    />
                    <Tooltip
                      cursor={{ stroke: '#3b82f6', strokeWidth: 1, strokeDasharray: '3 3' }}
                      contentStyle={{
                        backgroundColor: 'rgba(255, 255, 255, 0.94)',
                        border: '1px solid #ddd',
                        borderRadius: '0.5rem',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="Order Masuk"
                      stroke="#3b82f6"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#productionGradient)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="min-w-0 bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-gray-200 h-80 sm:h-96 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3
                  className="font-bold text-base text-gray-800 flex items-center gap-1.5"
                  title="Sebaran jumlah item pada setiap tahap produksi"
                >
                  <HomeIcon className="h-5 w-5 text-pink-600 flex-shrink-0" />
                  <span>Sebaran Status Produksi</span>
                </h3>
                <ShortcutLink menu="production" label="Detail" />
              </div>
              {pieChartData.length > 0 ? (
                <div className="flex-1 min-h-0 min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieChartData}
                        cx="50%"
                        cy="45%"
                        labelLine={false}
                        outerRadius={70}
                        fill="#8884d8"
                        dataKey="value"
                        nameKey="name"
                      >
                        {pieChartData.map((_, index) => (
                          <Cell
                            key={`cell-${index}`}
                            fill={PIE_COLORS_PRODUCTION[index % PIE_COLORS_PRODUCTION.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip formatter={(value: number) => `${value} item`} />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="flex items-center justify-center h-full text-center text-sm text-gray-500">
                  <p>Tidak ada data produksi aktif.</p>
                </div>
              )}
            </div>
          </div>
          </div>

          {/* Aktivitas Order Produksi Hari Ini & Log Waste / Reprint Terbaru (Bebas Nominal Rupiah) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 min-w-0">
            <div className="xl:col-span-8 min-w-0 bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-gray-200">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3
                  className="font-bold text-base text-gray-800"
                  title="Daftar order masuk dan pembaruan status produksi terbaru hari ini"
                >
                  Aktivitas Order Produksi Terbaru Hari Ini
                </h3>
                <ShortcutLink menu="production" label="Kelola Antrian" />
              </div>
              {recentProductionActivity.length > 0 ? (
                <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                  <table className="min-w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="py-2 px-3 text-left font-medium text-gray-600">No. Nota</th>
                        <th className="py-2 px-3 text-left font-medium text-gray-600">Pelanggan</th>
                        <th className="py-2 px-3 text-left font-medium text-gray-600">Deskripsi</th>
                        <th className="py-2 px-3 text-left font-medium text-gray-600">Ukuran</th>
                        <th className="py-2 px-3 text-center font-medium text-gray-600">Qty</th>
                        <th className="py-2 px-3 text-left font-medium text-gray-600">Finishing</th>
                        <th className="py-2 px-3 text-left font-medium text-gray-600">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {recentProductionActivity.map((activity, index) => (
                        <tr
                          key={`${activity.orderId}-${index}`}
                          onClick={canAccessMenu('production') ? () => safeNavigate('production') : undefined}
                          className={
                            canAccessMenu('production') ? 'hover:bg-pink-50/50 cursor-pointer' : ''
                          }
                        >
                          <td className="py-2 px-3 font-semibold whitespace-nowrap">{activity.orderId}</td>
                          <td className="py-2 px-3">{activity.customer}</td>
                          <td className="py-2 px-3">{activity.description}</td>
                          <td className="py-2 px-3 whitespace-nowrap">{`${activity.length}x${activity.width}`}</td>
                          <td className="py-2 px-3 text-center tabular-nums">{activity.qty}</td>
                          <td className="py-2 px-3">{activity.finishing}</td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span
                              className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${getProductionStatusColor(
                                activity.status
                              )}`}
                            >
                              {activity.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center text-sm text-gray-500 py-8">
                  <p>Tidak ada aktivitas order baru hari ini.</p>
                </div>
              )}
            </div>

            {/* Log Waste / Reprint Terbaru (100% Tanpa Nominal Rupiah) */}
            <div className="xl:col-span-4 min-w-0 bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-gray-200 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="font-bold text-base text-gray-800">Log Waste / Reprint Terbaru</h3>
                  <p className="text-xs text-gray-500">Catatan cetak ulang &amp; bahan rusak (non-nominal).</p>
                </div>
                <ShortcutLink menu="inventory" label="Kelola Waste" />
              </div>
              {wasteProductionSummary.recentList.length > 0 ? (
                <div className="space-y-2.5">
                  {wasteProductionSummary.recentList.map(w => {
                    const grp = resolveWasteRecordGroup(w, inventoryMap, inventoryMetadata, wasteItemProfiles);
                    return (
                      <div
                        key={w.id}
                        onClick={canAccessMenu('inventory') ? () => safeNavigate('inventory') : undefined}
                        className={`p-2.5 rounded-lg border border-gray-200 bg-gray-50/70 text-xs space-y-1 ${
                          canAccessMenu('inventory') ? 'hover:bg-pink-50/60 cursor-pointer transition-colors' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-gray-800 truncate">{w.itemName}</span>
                          <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-semibold whitespace-nowrap">
                            {w.reason}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-gray-600">
                          <span>
                            {formatShortDateIdUtc(w.date)} · {w.qtyLabel}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${WASTE_GROUP_BADGE_CLASS[grp]}`}>
                            {grp}
                          </span>
                        </div>
                        {(w.orderId || w.notes) && (
                          <p className="text-[11px] text-gray-500 truncate">
                            {w.orderId ? `${w.orderId}${w.notes ? ' · ' : ''}` : ''}
                            {w.notes || ''}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center text-center text-sm text-gray-500 py-8">
                  <p>Belum ada catatan waste / reprint.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
