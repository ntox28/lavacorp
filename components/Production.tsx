

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { type KanbanData, type CardData, type ProductionStatus, type SavedOrder, type ProductData, type CategoryData, type ReceivableItem, type NotificationSettings, type UserLevel } from '../types';
import { ShoppingCartIcon, WrenchScrewdriverIcon, CubeIcon, HomeIcon, MagnifyingGlassIcon } from './Icons';
import Pagination from './Pagination';
import { type HistorySearchSummary } from '../src/utils/supabaseRangeQuery';

const ITEMS_PER_PAGE = 10;

const normalizeProductionSearchQuery = (raw: string): string => {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const entries = Array.from(url.searchParams.entries());
      for (const key of ['inv', 'nota', 'order', 'id']) {
        const matched = entries.find(([k, v]) => k.toLowerCase() === key && v.trim());
        if (matched) return matched[1].trim();
      }
    } catch {
      // Fallback to raw trimmed string
    }
  }
  return trimmed;
};

type QueueQuickFilter = 'all' | 'today' | 'older';
type StageQuickFilter = 'all' | 'deadline_urgent' | 'due_soon' | 'unpaid' | 'order_today' | 'order_older';

const parseYmdToUtcDay = (ymd?: string): number | null => {
  if (!ymd) return null;
  const clean = ymd.slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
};

const getDiffDaysFromToday = (targetYmd: string | undefined, todayYmd: string): number | null => {
  const targetMs = parseYmdToUtcDay(targetYmd);
  const todayMs = parseYmdToUtcDay(todayYmd);
  if (targetMs === null || todayMs === null) return null;
  return Math.round((targetMs - todayMs) / 86400000);
};

const formatShortDayMonth = (ymd?: string): string => {
  if (!ymd) return '-';
  const parts = ymd.slice(0, 10).split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}`;
};

const formatCurrencyCompact = (value: number): string =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(value);

const getReceivableRemaining = (rec: ReceivableItem): number => {
  const paid = rec.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;
  return Math.max(0, rec.amount - (rec.discount || 0) - paid);
};

// --- START: MODAL COMPONENTS ---

const ReusableModal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; maxWidth?: string }> = ({ title, onClose, children, maxWidth = 'max-w-lg' }) => (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
        <div className={`bg-white rounded-xl shadow-2xl p-6 w-full ${maxWidth} max-h-[90vh] flex flex-col`} onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center border-b pb-3 mb-5">
                <h3 className="text-xl font-bold text-gray-800">{title}</h3>
                <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
            </div>
            <div className="flex-1 overflow-y-auto pr-2">{children}</div>
        </div>
    </div>
);

const OrderDetailModal: React.FC<{ order: SavedOrder; onClose: () => void; }> = ({ order, onClose }) => (
    <ReusableModal title={`Detail Order: ${order.id}`} onClose={onClose} maxWidth="max-w-2xl">
        <div className="space-y-4">
            <div className="flex justify-between text-sm">
                <div><p className="text-gray-500">Pelanggan</p><p className="font-semibold">{order.customer}</p></div>
                <div className="text-right"><p className="text-gray-500">Tanggal Order</p><p className="font-semibold">{new Date(order.orderDate).toLocaleDateString('id-ID')}</p></div>
            </div>
            <div>
                <h4 className="font-semibold text-gray-700 mb-2">Item Pesanan</h4>
                <div className="space-y-2">
                    {order.orderItems.map(item => (
                        <div key={item.id} className="bg-gray-50 p-3 rounded-md border text-sm">
                            <p className="font-semibold">{item.description}</p>
                            <p className="text-xs text-gray-600">Ukuran: {item.length}x{item.width}m | Qty: {item.qty} | Finishing: {item.finishing}</p>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    </ReusableModal>
);

const DeliveryNoteModal: React.FC<{ order: CardData; onClose: () => void; onConfirm: (orderId: string, note: string) => Promise<void> | void; }> = ({ order, onClose, onConfirm }) => {
    const [note, setNote] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting) return;
        setIsSubmitting(true);
        try {
            await onConfirm(order.id, note);
        } finally {
            setIsSubmitting(false);
        }
    };
    return (
        <ReusableModal title={`Catatan Penyerahan: ${order.id}`} onClose={isSubmitting ? () => {} : onClose}>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <label className="block text-sm font-medium text-gray-700">Catatan</label>
                    <textarea value={note} disabled={isSubmitting} onChange={e => setNote(e.target.value)} rows={4} className="mt-1 w-full p-2 border rounded-md disabled:opacity-60" placeholder="Contoh: Diambil oleh pelanggan / Dikirim oleh Adnan." required />
                </div>
                <div className="border-t pt-4 flex justify-end">
                    <button type="submit" disabled={isSubmitting} className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700 disabled:bg-pink-300">
                        {isSubmitting ? 'Menyimpan...' : 'Konfirmasi Penyerahan'}
                    </button>
                </div>
            </form>
        </ReusableModal>
    );
};

const DeliveredDetailsModal: React.FC<{ receivable: ReceivableItem; fullOrder?: SavedOrder; onClose: () => void; }> = ({ receivable, fullOrder, onClose }) => (
    <ReusableModal title={`Detail Order: ${receivable.id}`} onClose={onClose} maxWidth="max-w-2xl">
        <div className="space-y-4">
            <div className="flex justify-between text-sm">
                <div><p className="text-gray-500">Pelanggan</p><p className="font-semibold">{receivable.customer}</p></div>
                <div className="text-right"><p className="text-gray-500">Tanggal Diserahkan</p><p className="font-semibold">{new Date(receivable.deliveryDate!).toLocaleDateString('id-ID')}</p></div>
            </div>
            <div>
                <h4 className="font-semibold text-gray-700 mb-2">Item Pesanan</h4>
                <div className="space-y-2">
                    {fullOrder?.orderItems.map(item => (
                        <div key={item.id} className="bg-gray-50 p-3 rounded-md border text-sm">
                            <p className="font-semibold">{item.description}</p>
                            <p className="text-xs text-gray-600">Ukuran: {item.length}x{item.width}m | Qty: {item.qty} | Finishing: {item.finishing}</p>
                        </div>
                    ))}
                </div>
            </div>
            {receivable.deliveryNote && (
                 <div>
                    <h4 className="font-semibold text-gray-700 mb-2">Catatan Penyerahan</h4>
                    <div className="bg-amber-50 border-l-4 border-amber-400 p-3 rounded-r-lg">
                        <p className="text-sm text-amber-800">{receivable.deliveryNote}</p>
                    </div>
                </div>
            )}
        </div>
    </ReusableModal>
);

// --- END: MODAL COMPONENTS ---

const PRODUCTION_TAB_DESCRIPTIONS: Record<ProductionStatus, string> = {
  queue: 'Daftar order yang menunggu masuk ke tahap proses produksi.',
  printing: 'Daftar order yang sedang dikerjakan oleh tim produksi.',
  warehouse: 'Daftar item pesanan yang sudah selesai dan siap diserahkan ke pelanggan.',
  delivered: 'Riwayat order yang telah diserahkan atau dikirim ke pelanggan.',
};

interface StatCardProps {
  icon: React.ReactElement<{ className?: string }>;
  title: string;
  value: string;
  onClick: () => void;
  gradient: string;
  tooltip?: string;
}

const StatCard: React.FC<StatCardProps> = ({ icon, title, value, onClick, gradient, tooltip }) => (
  <div 
    className={`min-w-0 p-2.5 md:p-6 rounded-xl shadow-md md:shadow-lg text-white ${gradient} transition-all duration-300 cursor-pointer hover:shadow-xl hover:-translate-y-1`}
    onClick={onClick}
    title={tooltip}
  >
    {/* Mobile (< md): ringkas 2 kolom dengan nilai lebar penuh 1 baris */}
    <div className="md:hidden">
      <div className="flex items-center justify-between gap-1.5">
        <p className="text-[11px] font-medium text-white/90 leading-tight truncate">{title}</p>
        <div className="p-1 rounded-full bg-black/20 flex-shrink-0">
          {React.cloneElement(icon, { className: "h-3.5 w-3.5 text-white" })}
        </div>
      </div>
      <p className="text-base font-bold text-white mt-1.5 whitespace-nowrap tabular-nums truncate leading-tight">
        {value}
      </p>
    </div>

    {/* Desktop (md: ke atas — 100% utuh seperti semula) */}
    <div className="hidden md:flex justify-between items-start">
        <div>
          <p className="text-lg font-medium text-white/90">{title}</p>
          <p className="text-3xl lg:text-4xl font-bold text-white mt-1">{value}</p>
        </div>
        <div className="p-3 rounded-full bg-black/20">
          {React.cloneElement(icon, { className: "h-7 w-7 text-white" })}
        </div>
    </div>
  </div>
);


interface ProductionProps {
  boardData: KanbanData;
  allOrders: SavedOrder[];
  unprocessedOrders: SavedOrder[];
  receivables: ReceivableItem[];
  products: ProductData[];
  categories: CategoryData[];
  onProductionMove: (orderId: string, from: ProductionStatus, to: ProductionStatus) => Promise<void> | void;
  onDeliverOrder: (orderId: string, deliveryNote: string) => Promise<void> | void;
  onCancelQueue: (orderId: string) => Promise<void> | void;
  isDemoMode?: boolean;
  isFullHistoryLoaded?: boolean;
  notificationSettings?: NotificationSettings;
  userLevel?: UserLevel;
  isTenantOwner?: boolean;
  externalSearchPreset?: {
    query: string;
    tab?: ProductionStatus;
    nonce: number;
  } | null;
  onSearchDeliveredHistory?: (params: {
    query?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
  }) => Promise<HistorySearchSummary>;
}

const TABS: { key: ProductionStatus; label: string }[] = [
  { key: 'queue', label: 'Antrian Cetak' },
  { key: 'printing', label: 'Proses Cetak' },
  { key: 'warehouse', label: 'Gudang (Siap Ambil)' },
  { key: 'delivered', label: 'Delivered (Telah Dikirim)' },
];

const Production: React.FC<ProductionProps> = ({
  boardData,
  allOrders,
  unprocessedOrders,
  receivables,
  products,
  categories,
  onProductionMove,
  onDeliverOrder,
  onCancelQueue,
  isDemoMode = false,
  isFullHistoryLoaded = false,
  notificationSettings,
  userLevel,
  isTenantOwner = false,
  externalSearchPreset = null,
  onSearchDeliveredHistory,
}) => {
  const canViewBillingInfo = Boolean(isTenantOwner || userLevel === 'Admin' || userLevel === 'Kasir');
  const [activeTab, setActiveTab] = useState<ProductionStatus>('queue');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [queueQuickFilter, setQueueQuickFilter] = useState<QueueQuickFilter>('all');
  const [stageQuickFilter, setStageQuickFilter] = useState<StageQuickFilter>('all');
  const [deliveryModal, setDeliveryModal] = useState<{ isOpen: boolean; order?: CardData }>({ isOpen: false });
  const [detailsModal, setDetailsModal] = useState<{ isOpen: boolean; receivable?: ReceivableItem }>({ isOpen: false });
  const [detailModalOrder, setDetailModalOrder] = useState<SavedOrder | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [isSearchingDelivered, setIsSearchingDelivered] = useState(false);
  const [deliveredSearchStatus, setDeliveredSearchStatus] = useState<{
    tone: 'info' | 'success' | 'empty' | 'error';
    message: string;
  } | null>(null);
  const lastHandledPresetNonceRef = useRef<number | null>(null);

  // Filters for Delivered tab
  const today = new Date().toISOString().substring(0, 10);
  const dueSoonThresholdDays = Math.max(1, Number(notificationSettings?.receivableDueSoonDays ?? 3));
  const [filterStartDate, setFilterStartDate] = useState(today);
  const [filterEndDate, setFilterEndDate] = useState(today);

  const handleSelectTab = useCallback((nextTab: ProductionStatus) => {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    setCurrentPage(1);
    setSearchQuery('');
    setQueueQuickFilter('all');
    setStageQuickFilter('all');
    setDeliveredSearchStatus(null);
  }, [activeTab]);

  const resolveOrderTabFromLocalData = useCallback((rawQuery: string): ProductionStatus | null => {
    const clean = normalizeProductionSearchQuery(rawQuery);
    if (!clean) return null;
    const upper = clean.toUpperCase();

    // Exact match across all production stages first
    if (boardData.printing.some(c => c.id.toUpperCase() === upper)) return 'printing';
    if (boardData.warehouse.some(c => c.id.toUpperCase() === upper)) return 'warehouse';
    if (
      receivables.some(r => r.id.toUpperCase() === upper && r.productionStatus === 'Telah Dikirim') ||
      boardData.delivered.some(c => c.id.toUpperCase() === upper)
    ) {
      return 'delivered';
    }
    if (
      unprocessedOrders.some(o => o.id.toUpperCase() === upper) ||
      boardData.queue.some(c => c.id.toUpperCase() === upper)
    ) {
      return 'queue';
    }

    const exactRec = receivables.find(r => r.id.toUpperCase() === upper);
    if (exactRec) {
      switch (exactRec.productionStatus) {
        case 'Proses Cetak': return 'printing';
        case 'Siap Ambil': return 'warehouse';
        case 'Telah Dikirim': return 'delivered';
        default: return 'queue';
      }
    }

    // Substring fallback if exact invoice ID was not matched
    if (boardData.printing.some(c => c.id.toUpperCase().includes(upper))) return 'printing';
    if (boardData.warehouse.some(c => c.id.toUpperCase().includes(upper))) return 'warehouse';
    if (
      receivables.some(r => r.id.toUpperCase().includes(upper) && r.productionStatus === 'Telah Dikirim') ||
      boardData.delivered.some(c => c.id.toUpperCase().includes(upper))
    ) {
      return 'delivered';
    }
    if (
      unprocessedOrders.some(o => o.id.toUpperCase().includes(upper)) ||
      boardData.queue.some(c => c.id.toUpperCase().includes(upper))
    ) {
      return 'queue';
    }

    return null;
  }, [boardData.printing, boardData.warehouse, boardData.delivered, boardData.queue, receivables, unprocessedOrders]);

  useEffect(() => {
    if (!canViewBillingInfo && (stageQuickFilter === 'deadline_urgent' || stageQuickFilter === 'due_soon' || stageQuickFilter === 'unpaid')) {
      setStageQuickFilter('all');
    } else if (canViewBillingInfo && (stageQuickFilter === 'order_today' || stageQuickFilter === 'order_older')) {
      setStageQuickFilter('all');
    }
  }, [canViewBillingInfo, stageQuickFilter]);
  
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, filterStartDate, filterEndDate, queueQuickFilter, stageQuickFilter]);

  const handleSearchDeliveredAcrossHistory = useCallback(async (
    overrideQuery?: string,
    options?: { skipArchiveIfLocalMatch?: boolean; autoSwitchToDeliveredOnFound?: boolean }
  ) => {
    const rawQuery = (overrideQuery !== undefined ? overrideQuery : searchQuery).trim();
    const trimmed = normalizeProductionSearchQuery(rawQuery);
    if (trimmed && (overrideQuery !== undefined || trimmed !== rawQuery)) {
      setSearchQuery(trimmed);
    }

    if (options?.skipArchiveIfLocalMatch && trimmed) {
      const lower = trimmed.toLowerCase();
      const localDelivered = receivables.filter(
        r =>
          r.productionStatus === 'Telah Dikirim' &&
          Boolean(r.deliveryDate) &&
          (r.id.toLowerCase().includes(lower) || r.customer.toLowerCase().includes(lower))
      );
      if (localDelivered.length > 0) {
        setFilterStartDate('');
        setFilterEndDate('');
        if (options.autoSwitchToDeliveredOnFound) {
          setActiveTab('delivered');
        }
        return;
      }
    }

    if (isDemoMode || !onSearchDeliveredHistory) {
      setDeliveredSearchStatus({
        tone: 'info',
        message: 'Mode Demo sudah memuat seluruh data produksi simulasi secara lokal.',
      });
      return;
    }

    setIsSearchingDelivered(true);
    setDeliveredSearchStatus({
      tone: 'info',
      message: trimmed
        ? `Mencari nota terkirim "${trimmed}" di seluruh riwayat database...`
        : 'Memuat riwayat nota terkirim untuk rentang tanggal terpilih...',
    });
    try {
      const res = await onSearchDeliveredHistory({
        query: trimmed || undefined,
        startDate: trimmed ? undefined : (filterStartDate || undefined),
        endDate: trimmed ? undefined : (filterEndDate || undefined),
        limit: 200,
      });
      if (trimmed) {
        setFilterStartDate('');
        setFilterEndDate('');
      }
      if (options?.autoSwitchToDeliveredOnFound && res.foundCount > 0) {
        setActiveTab('delivered');
      }
      setDeliveredSearchStatus({
        tone: res.foundCount > 0 ? 'success' : 'empty',
        message: res.message,
      });
    } catch (err) {
      console.error('Error searching delivered production history:', err);
      setDeliveredSearchStatus({
        tone: 'error',
        message: 'Gagal memuat riwayat penyerahan dari database. Silakan coba lagi.',
      });
    } finally {
      setIsSearchingDelivered(false);
    }
  }, [searchQuery, receivables, isDemoMode, onSearchDeliveredHistory, filterStartDate, filterEndDate]);

  useEffect(() => {
    if (!externalSearchPreset?.query) return;
    if (lastHandledPresetNonceRef.current === externalSearchPreset.nonce) return;
    lastHandledPresetNonceRef.current = externalSearchPreset.nonce;

    const cleanQuery = normalizeProductionSearchQuery(externalSearchPreset.query);
    if (!cleanQuery) return;

    const localTab = resolveOrderTabFromLocalData(cleanQuery);
    const targetTab: ProductionStatus = localTab || externalSearchPreset.tab || 'queue';

    setActiveTab(targetTab);
    setSearchQuery(cleanQuery);
    setCurrentPage(1);
    setQueueQuickFilter('all');
    setStageQuickFilter('all');
    setDeliveredSearchStatus(null);

    if (targetTab === 'delivered') {
      setFilterStartDate('');
      setFilterEndDate('');
    }

    if (!localTab && !isDemoMode && onSearchDeliveredHistory) {
      void handleSearchDeliveredAcrossHistory(cleanQuery, {
        skipArchiveIfLocalMatch: true,
        autoSwitchToDeliveredOnFound: true,
      });
    }
  }, [
    externalSearchPreset,
    resolveOrderTabFromLocalData,
    isDemoMode,
    onSearchDeliveredHistory,
    handleSearchDeliveredAcrossHistory,
  ]);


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

  const productsMap = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
  const categoriesMap = useMemo(() => new Map(categories.map(c => [c.name, c])), [categories]);

  const getItemsCount = (cards: CardData[]): number => {
    return cards.reduce((sum, card) => {
        const order = ordersMap.get(card.id);
        return sum + (order?.orderItems.length || 0);
    }, 0);
  };
  
  const unprocessedItemsCount = useMemo(() => {
    return unprocessedOrders.reduce((sum, order) => sum + (order.orderItems.length || 0), 0);
  }, [unprocessedOrders]);

  const printingItemsCount = useMemo(() => getItemsCount(boardData.printing), [boardData.printing, ordersMap]);

  const readyForPickupTodayCount = useMemo(() => {
    return boardData.warehouse.reduce((sum, card) => {
      const order = ordersMap.get(card.id);
      if (!order || order.orderDate !== today) return sum;
      return sum + (order.orderItems.length || 0);
    }, 0);
  }, [boardData.warehouse, ordersMap, today]);

  const deliveredTodayCount = useMemo(
    () => receivables.filter(r => r.deliveryDate === today).length,
    [receivables, today]
  );

  const handleConfirmDelivery = async (orderId: string, note: string) => {
    await onDeliverOrder(orderId, note);
    setDeliveryModal({ isOpen: false });
  };

  const handleMoveClick = async (orderId: string, from: ProductionStatus, to: ProductionStatus) => {
    if (busyOrderId) return;
    setBusyOrderId(orderId);
    try {
      await onProductionMove(orderId, from, to);
    } finally {
      setBusyOrderId(null);
    }
  };

  const queueQuickCounts = useMemo(() => {
    const lowerCaseQuery = normalizeProductionSearchQuery(searchQuery).toLowerCase();
    let all = 0;
    let todayCount = 0;
    let older = 0;

    for (let i = 0; i < unprocessedOrders.length; i += 1) {
      const order = unprocessedOrders[i];
      if (lowerCaseQuery && !order.id.toLowerCase().includes(lowerCaseQuery) && !order.customer.toLowerCase().includes(lowerCaseQuery)) {
        continue;
      }
      all += 1;
      if (order.orderDate === today) {
        todayCount += 1;
      } else if (order.orderDate < today) {
        older += 1;
      }
    }
    return { all, today: todayCount, older };
  }, [unprocessedOrders, searchQuery, today]);

  const stageQuickCounts = useMemo(() => {
    if (activeTab !== 'printing' && activeTab !== 'warehouse') {
      return { all: 0, deadlineUrgent: 0, dueSoon: 0, unpaid: 0, orderToday: 0, orderOlder: 0 };
    }
    const lowerCaseQuery = normalizeProductionSearchQuery(searchQuery).toLowerCase();
    const cards = activeTab === 'printing' ? boardData.printing : boardData.warehouse;
    let all = 0;
    let deadlineUrgent = 0;
    let dueSoon = 0;
    let unpaid = 0;
    let orderToday = 0;
    let orderOlder = 0;

    for (let i = 0; i < cards.length; i += 1) {
      const card = cards[i];
      if (lowerCaseQuery && !card.id.toLowerCase().includes(lowerCaseQuery) && !card.customer.toLowerCase().includes(lowerCaseQuery)) {
        continue;
      }
      all += 1;
      const fullOrder = ordersMap.get(card.id);
      if (fullOrder?.orderDate === today) {
        orderToday += 1;
      } else if (fullOrder?.orderDate && fullOrder.orderDate < today) {
        orderOlder += 1;
      }
      if (canViewBillingInfo) {
        const rec = receivablesMap.get(card.id);
        const diffDays = getDiffDaysFromToday(rec?.due, today);
        if (diffDays !== null) {
          if (diffDays <= 0) deadlineUrgent += 1;
          else if (diffDays <= dueSoonThresholdDays) dueSoon += 1;
        }
        if (rec?.paymentStatus === 'Belum Lunas') {
          unpaid += 1;
        }
      }
    }
    return { all, deadlineUrgent, dueSoon, unpaid, orderToday, orderOlder };
  }, [activeTab, boardData.printing, boardData.warehouse, ordersMap, receivablesMap, searchQuery, today, dueSoonThresholdDays, canViewBillingInfo]);

  const filteredData = useMemo(() => {
    const lowerCaseQuery = normalizeProductionSearchQuery(searchQuery).toLowerCase();
    let data: (CardData | ReceivableItem | SavedOrder)[] = [];

    switch(activeTab) {
        case 'queue':
            data = [...unprocessedOrders]
              .filter(order => {
                if (queueQuickFilter === 'today') return order.orderDate === today;
                if (queueQuickFilter === 'older') return order.orderDate < today;
                return true;
              })
              .sort((a,b) => b.id.localeCompare(a.id));
            break;
        case 'printing':
        case 'warehouse': {
            const sourceCards = activeTab === 'printing' ? boardData.printing : boardData.warehouse;
            let stageList = sourceCards.filter(card => {
              if (stageQuickFilter === 'all') return true;
              if (!canViewBillingInfo) {
                const fullOrder = ordersMap.get(card.id);
                if (stageQuickFilter === 'order_today') return fullOrder?.orderDate === today;
                if (stageQuickFilter === 'order_older') return Boolean(fullOrder?.orderDate && fullOrder.orderDate < today);
                return true;
              }
              const rec = receivablesMap.get(card.id);
              if (stageQuickFilter === 'unpaid') return rec?.paymentStatus === 'Belum Lunas';
              const diffDays = getDiffDaysFromToday(rec?.due, today);
              if (stageQuickFilter === 'deadline_urgent') return diffDays !== null && diffDays <= 0;
              if (stageQuickFilter === 'due_soon') return diffDays !== null && diffDays > 0 && diffDays <= dueSoonThresholdDays;
              return true;
            });
            if (canViewBillingInfo && (stageQuickFilter === 'deadline_urgent' || stageQuickFilter === 'due_soon')) {
              stageList = [...stageList].sort((a, b) => {
                const dueA = receivablesMap.get(a.id)?.due || '9999-12-31';
                const dueB = receivablesMap.get(b.id)?.due || '9999-12-31';
                return dueA.localeCompare(dueB);
              });
            } else if (!canViewBillingInfo && stageQuickFilter === 'order_older') {
              stageList = [...stageList].sort((a, b) => {
                const dateA = ordersMap.get(a.id)?.orderDate || '9999-12-31';
                const dateB = ordersMap.get(b.id)?.orderDate || '9999-12-31';
                return dateA.localeCompare(dateB);
              });
            }
            data = stageList;
            break;
        }
        case 'delivered':
            data = receivables.filter(r => 
                r.productionStatus === 'Telah Dikirim' && 
                Boolean(r.deliveryDate) &&
                (!filterStartDate || r.deliveryDate! >= filterStartDate) &&
                (!filterEndDate || r.deliveryDate! <= filterEndDate)
            ).sort((a,b) => new Date(b.deliveryDate!).getTime() - new Date(a.deliveryDate!).getTime());
            break;
    }

    if (lowerCaseQuery) {
        return data.filter(item => 
            item.id.toLowerCase().includes(lowerCaseQuery) ||
            item.customer.toLowerCase().includes(lowerCaseQuery)
        );
    }
    return data;
  }, [activeTab, searchQuery, boardData, unprocessedOrders, receivables, ordersMap, receivablesMap, filterStartDate, filterEndDate, queueQuickFilter, stageQuickFilter, today, dueSoonThresholdDays, canViewBillingInfo]);

  const paginatedData = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredData.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [filteredData, currentPage]);


  const renderActionButtons = (order: CardData, status: ProductionStatus) => {
    const isBusy = busyOrderId === order.id;
    switch (status) {
      case 'printing':
        return (
          <div className="flex flex-col items-start space-y-2">
            <button
              onClick={() => void handleMoveClick(order.id, 'printing', 'warehouse')}
              disabled={busyOrderId !== null}
              className="bg-cyan-600 text-white px-3 py-1 rounded-md text-xs font-semibold hover:bg-cyan-700 disabled:bg-cyan-300 w-full text-center"
            >
              {isBusy ? 'Memproses...' : 'Selesai'}
            </button>
            <button
              onClick={() => void handleMoveClick(order.id, 'printing', 'queue')}
              disabled={busyOrderId !== null}
              className="bg-white text-gray-700 border border-gray-300 px-3 py-1 rounded-md text-xs font-semibold hover:bg-gray-100 disabled:opacity-50 w-full text-center"
            >
              Batal Proses
            </button>
          </div>
        );
      case 'warehouse':
        return (
          <button
            onClick={() => setDeliveryModal({ isOpen: true, order })}
            disabled={busyOrderId !== null}
            className="bg-teal-600 text-white px-3 py-1 rounded-md text-xs font-semibold hover:bg-teal-700 disabled:bg-teal-300 w-full text-center"
          >
            Serahkan
          </button>
        );
      default:
        return null;
    }
  };

  return (
    <>
      {deliveryModal.isOpen && deliveryModal.order && (
          <DeliveryNoteModal order={deliveryModal.order} onClose={() => setDeliveryModal({ isOpen: false })} onConfirm={handleConfirmDelivery} />
      )}
      {detailsModal.isOpen && detailsModal.receivable && (
          <DeliveredDetailsModal receivable={detailsModal.receivable} fullOrder={ordersMap.get(detailsModal.receivable.id)} onClose={() => setDetailsModal({ isOpen: false })} />
      )}
      {detailModalOrder && <OrderDetailModal order={detailModalOrder} onClose={() => setDetailModalOrder(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-6 mb-4 md:mb-8">
           <StatCard icon={<ShoppingCartIcon />} title="Antrian Cetak" value={`${unprocessedItemsCount} Item`} onClick={() => handleSelectTab('queue')} gradient="bg-gradient-to-br from-blue-500 to-sky-500" tooltip="Jumlah item pesanan yang menunggu masuk ke proses cetak" />
           <StatCard icon={<WrenchScrewdriverIcon />} title="Proses Cetak" value={`${printingItemsCount} Item`} onClick={() => handleSelectTab('printing')} gradient="bg-gradient-to-br from-amber-500 to-yellow-500" tooltip="Jumlah item pesanan yang sedang dikerjakan oleh tim produksi" />
           <StatCard icon={<CubeIcon />} title="Siap Ambil Hari Ini" value={`${readyForPickupTodayCount} Item`} onClick={() => handleSelectTab('warehouse')} gradient="bg-gradient-to-br from-teal-500 to-cyan-500" tooltip="Jumlah item pesanan yang sudah selesai dan siap diambil pelanggan hari ini" />
           <StatCard icon={<HomeIcon />} title="Terkirim Hari Ini" value={`${deliveredTodayCount} Nota`} onClick={() => handleSelectTab('delivered')} gradient="bg-gradient-to-br from-pink-500 to-rose-500" tooltip="Jumlah nota pesanan yang telah diserahkan atau dikirim pada hari ini" />
      </div>
      <div className="bg-white p-3.5 sm:p-6 rounded-xl shadow-md min-w-0">
        <div className="mb-3">
          <h2 className="text-xl font-bold text-gray-900">Status Produksi / Order</h2>
          <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
            Pantau alur pengerjaan pesanan mulai dari antrian cetak hingga siap diambil atau terkirim.
          </p>
        </div>
        
        {/* Mobile Tabs (< md): 2x2 grid bebas terpotong & bebas scroll horizontal */}
        <div className="md:hidden grid grid-cols-2 gap-1.5 pb-2.5 border-b border-gray-200" role="tablist" aria-label="Tabs Produksi">
          {TABS.map(tab => {
            const mobileLabel =
              tab.key === 'warehouse'
                ? 'Siap Ambil'
                : tab.key === 'delivered'
                  ? 'Terkirim'
                  : tab.label;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                onClick={() => handleSelectTab(tab.key)}
                title={PRODUCTION_TAB_DESCRIPTIONS[tab.key]}
                className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold text-center leading-tight transition-colors ${
                  activeTab === tab.key
                    ? 'bg-pink-600 text-white border-pink-600 shadow-sm'
                    : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                }`}
              >
                {mobileLabel}
              </button>
            );
          })}
        </div>

        {/* Desktop Tabs (md: ke atas — 100% utuh seperti semula) */}
        <div className="hidden md:block border-b border-gray-200"><nav className="-mb-px flex space-x-6 overflow-x-auto" aria-label="Tabs">{TABS.map(tab => (<button key={tab.key} onClick={() => handleSelectTab(tab.key)} title={PRODUCTION_TAB_DESCRIPTIONS[tab.key]} className={`${ activeTab === tab.key ? 'border-pink-500 text-pink-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300' } whitespace-nowrap py-3.5 px-1 border-b-2 font-medium text-sm transition-colors`}>{tab.label}</button>))} </nav></div>
        <p className="text-xs text-gray-500 mt-2.5">{PRODUCTION_TAB_DESCRIPTIONS[activeTab]}</p>

        <div className="mt-4">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
              <div className="relative w-full md:w-auto flex-1 min-w-0 sm:min-w-[220px] max-w-md">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none"><MagnifyingGlassIcon className="h-5 w-5 text-gray-400" /></div>
                <input
                  type="text"
                  placeholder={activeTab === 'delivered' ? 'Cari No. Nota (mis. INV-1234) / pelanggan...' : 'Cari order...'}
                  value={searchQuery}
                  onChange={(e) => {
                    const rawVal = e.target.value;
                    if (/^https?:\/\//i.test(rawVal.trim())) {
                      const extracted = normalizeProductionSearchQuery(rawVal);
                      if (extracted && extracted !== rawVal.trim()) {
                        setSearchQuery(extracted);
                        setCurrentPage(1);
                        setQueueQuickFilter('all');
                        setStageQuickFilter('all');
                        const matchedTab = resolveOrderTabFromLocalData(extracted);
                        if (matchedTab) {
                          setActiveTab(matchedTab);
                          if (matchedTab === 'delivered') {
                            setFilterStartDate('');
                            setFilterEndDate('');
                          }
                        } else if (!isDemoMode && onSearchDeliveredHistory) {
                          void handleSearchDeliveredAcrossHistory(extracted, {
                            skipArchiveIfLocalMatch: true,
                            autoSwitchToDeliveredOnFound: true,
                          });
                        }
                        return;
                      }
                    }
                    setSearchQuery(rawVal);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const cleaned = normalizeProductionSearchQuery(searchQuery);
                      if (!cleaned) return;
                      const matchedTab = resolveOrderTabFromLocalData(cleaned);
                      if (matchedTab && (matchedTab !== activeTab || matchedTab === 'delivered')) {
                        e.preventDefault();
                        setSearchQuery(cleaned);
                        setActiveTab(matchedTab);
                        setCurrentPage(1);
                        setQueueQuickFilter('all');
                        setStageQuickFilter('all');
                        if (matchedTab === 'delivered') {
                          setFilterStartDate('');
                          setFilterEndDate('');
                        }
                        return;
                      }
                      if (activeTab === 'delivered' && !isDemoMode && onSearchDeliveredHistory) {
                        e.preventDefault();
                        void handleSearchDeliveredAcrossHistory(cleaned);
                      } else if (!matchedTab && !isDemoMode && onSearchDeliveredHistory) {
                        e.preventDefault();
                        void handleSearchDeliveredAcrossHistory(cleaned, {
                          skipArchiveIfLocalMatch: true,
                          autoSwitchToDeliveredOnFound: true,
                        });
                      }
                    }
                  }}
                  className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-pink-500 focus:border-pink-500"
                />
              </div>
              {activeTab === 'delivered' && (
                  <div className="w-full md:w-auto flex flex-wrap items-center gap-2 text-sm">
                      <input type="date" value={filterStartDate} onChange={e => setFilterStartDate(e.target.value)} className="flex-1 min-w-[130px] md:flex-none md:min-w-0 p-2 border rounded-md text-gray-600"/>
                      <span>-</span>
                      <input type="date" value={filterEndDate} onChange={e => setFilterEndDate(e.target.value)} className="flex-1 min-w-[130px] md:flex-none md:min-w-0 p-2 border rounded-md text-gray-600"/>
                      {!isDemoMode && onSearchDeliveredHistory && (
                        <button
                          type="button"
                          onClick={() => void handleSearchDeliveredAcrossHistory()}
                          disabled={isSearchingDelivered}
                          className="w-full md:w-auto justify-center inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:bg-pink-300 whitespace-nowrap"
                        >
                          {isSearchingDelivered ? (
                            <span className="h-3.5 w-3.5 rounded-full border-2 border-white/40 border-t-white animate-spin" aria-hidden="true" />
                          ) : (
                            <MagnifyingGlassIcon className="h-3.5 w-3.5" />
                          )}
                          <span>{isSearchingDelivered ? 'Mencari...' : 'Cari Riwayat Terkirim'}</span>
                        </button>
                      )}
                  </div>
              )}
          </div>
          {activeTab === 'delivered' && deliveredSearchStatus && (
            <div
              className={`mb-4 px-3 py-2 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2 border ${
                deliveredSearchStatus.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : deliveredSearchStatus.tone === 'error'
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : deliveredSearchStatus.tone === 'empty'
                      ? 'bg-amber-50 border-amber-200 text-amber-800'
                      : 'bg-blue-50 border-blue-200 text-blue-800'
              }`}
            >
              <div className="flex items-center gap-2">
                {isSearchingDelivered && (
                  <span className="h-3.5 w-3.5 rounded-full border-2 border-blue-300 border-t-blue-700 animate-spin shrink-0" aria-hidden="true" />
                )}
                <span>{deliveredSearchStatus.message}</span>
              </div>
              {!isSearchingDelivered && (
                <button
                  type="button"
                  onClick={() => setDeliveredSearchStatus(null)}
                  className="font-semibold underline opacity-80 hover:opacity-100"
                >
                  Tutup
                </button>
              )}
            </div>
          )}
          {activeTab === 'delivered' && !isDemoMode && !isFullHistoryLoaded && !deliveredSearchStatus && (
            <p className="text-xs text-gray-500 mb-3">
              Untuk nota terkirim lebih dari 30 hari lalu, ketik No. Nota / pilih tanggal lalu klik <b>Cari Riwayat Terkirim</b>.
            </p>
          )}
          {activeTab === 'queue' && (
            <div className="flex flex-wrap md:flex-nowrap items-center gap-1.5 md:gap-2 md:overflow-x-auto md:whitespace-nowrap pb-1.5 mb-3">
              {([
                {
                  key: 'all' as QueueQuickFilter,
                  label: 'Semua',
                  count: queueQuickCounts.all,
                  activeClass: 'bg-gray-800 text-white border-gray-800',
                  idleClass: 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200',
                  badgeActive: 'bg-white/20 text-white',
                  badgeIdle: 'bg-gray-200 text-gray-700',
                },
                {
                  key: 'today' as QueueQuickFilter,
                  label: 'Order Hari Ini',
                  count: queueQuickCounts.today,
                  activeClass: 'bg-blue-600 text-white border-blue-600',
                  idleClass: queueQuickCounts.today > 0 ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
                  badgeActive: 'bg-white/20 text-white',
                  badgeIdle: queueQuickCounts.today > 0 ? 'bg-blue-100 text-blue-800' : 'bg-gray-200 text-gray-600',
                },
                {
                  key: 'older' as QueueQuickFilter,
                  label: 'Antre > 1 Hari',
                  count: queueQuickCounts.older,
                  activeClass: 'bg-amber-600 text-white border-amber-600',
                  idleClass: queueQuickCounts.older > 0 ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
                  badgeActive: 'bg-white/20 text-white',
                  badgeIdle: queueQuickCounts.older > 0 ? 'bg-amber-100 text-amber-900' : 'bg-gray-200 text-gray-600',
                },
              ]).map(chip => {
                const isActive = queueQuickFilter === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setQueueQuickFilter(prev => (prev === chip.key ? 'all' : chip.key))}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors shrink-0 ${
                      isActive ? chip.activeClass : chip.idleClass
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${isActive ? chip.badgeActive : chip.badgeIdle}`}>
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {(activeTab === 'printing' || activeTab === 'warehouse') && (
            <div className="flex flex-wrap md:flex-nowrap items-center gap-1.5 md:gap-2 md:overflow-x-auto md:whitespace-nowrap pb-1.5 mb-3">
              {(canViewBillingInfo
                ? [
                    {
                      key: 'all' as StageQuickFilter,
                      label: 'Semua',
                      count: stageQuickCounts.all,
                      activeClass: 'bg-gray-800 text-white border-gray-800',
                      idleClass: 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200',
                      badgeActive: 'bg-white/20 text-white',
                      badgeIdle: 'bg-gray-200 text-gray-700',
                    },
                    {
                      key: 'deadline_urgent' as StageQuickFilter,
                      label: 'Deadline Hari Ini / Lewat',
                      count: stageQuickCounts.deadlineUrgent,
                      activeClass: 'bg-rose-600 text-white border-rose-600',
                      idleClass: stageQuickCounts.deadlineUrgent > 0 ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
                      badgeActive: 'bg-white/20 text-white',
                      badgeIdle: stageQuickCounts.deadlineUrgent > 0 ? 'bg-rose-100 text-rose-800' : 'bg-gray-200 text-gray-600',
                    },
                    {
                      key: 'due_soon' as StageQuickFilter,
                      label: `Mepet (≤${dueSoonThresholdDays}h)`,
                      count: stageQuickCounts.dueSoon,
                      activeClass: 'bg-amber-600 text-white border-amber-600',
                      idleClass: stageQuickCounts.dueSoon > 0 ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
                      badgeActive: 'bg-white/20 text-white',
                      badgeIdle: stageQuickCounts.dueSoon > 0 ? 'bg-amber-100 text-amber-900' : 'bg-gray-200 text-gray-600',
                    },
                    {
                      key: 'unpaid' as StageQuickFilter,
                      label: activeTab === 'warehouse' ? 'Siap Ambil & Belum Lunas' : 'Belum Lunas',
                      count: stageQuickCounts.unpaid,
                      activeClass: 'bg-pink-600 text-white border-pink-600',
                      idleClass: stageQuickCounts.unpaid > 0 ? 'bg-pink-50 text-pink-700 border-pink-200 hover:bg-pink-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
                      badgeActive: 'bg-white/20 text-white',
                      badgeIdle: stageQuickCounts.unpaid > 0 ? 'bg-pink-100 text-pink-800' : 'bg-gray-200 text-gray-600',
                    },
                  ]
                : [
                    {
                      key: 'all' as StageQuickFilter,
                      label: 'Semua',
                      count: stageQuickCounts.all,
                      activeClass: 'bg-gray-800 text-white border-gray-800',
                      idleClass: 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200',
                      badgeActive: 'bg-white/20 text-white',
                      badgeIdle: 'bg-gray-200 text-gray-700',
                    },
                    {
                      key: 'order_today' as StageQuickFilter,
                      label: 'Order Hari Ini',
                      count: stageQuickCounts.orderToday,
                      activeClass: 'bg-blue-600 text-white border-blue-600',
                      idleClass: stageQuickCounts.orderToday > 0 ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
                      badgeActive: 'bg-white/20 text-white',
                      badgeIdle: stageQuickCounts.orderToday > 0 ? 'bg-blue-100 text-blue-800' : 'bg-gray-200 text-gray-600',
                    },
                    {
                      key: 'order_older' as StageQuickFilter,
                      label: 'Masuk > 1 Hari',
                      count: stageQuickCounts.orderOlder,
                      activeClass: 'bg-amber-600 text-white border-amber-600',
                      idleClass: stageQuickCounts.orderOlder > 0 ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
                      badgeActive: 'bg-white/20 text-white',
                      badgeIdle: stageQuickCounts.orderOlder > 0 ? 'bg-amber-100 text-amber-900' : 'bg-gray-200 text-gray-600',
                    },
                  ]
              ).map(chip => {
                const isActive = stageQuickFilter === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setStageQuickFilter(prev => (prev === chip.key ? 'all' : chip.key))}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors shrink-0 ${
                      isActive ? chip.activeClass : chip.idleClass
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${isActive ? chip.badgeActive : chip.badgeIdle}`}>
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Mobile Card List (< md) — bebas scroll horizontal & patuh canViewBillingInfo */}
          <div className="md:hidden space-y-2.5">
            {activeTab === 'queue' ? (
              paginatedData.length > 0 ? (
                (paginatedData as SavedOrder[]).map(order => {
                  const orderDiff = getDiffDaysFromToday(order.orderDate, today);
                  return (
                    <div
                      key={order.id}
                      className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-gray-900 truncate">{order.id}</p>
                          <p className="text-sm font-semibold text-gray-800 break-words mt-0.5">
                            {order.customer}
                          </p>
                        </div>
                        <span className="px-2 py-0.5 inline-flex text-[11px] leading-4 font-semibold rounded-full bg-fuchsia-100 text-fuchsia-800 flex-shrink-0">
                          Dalam Antrian
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
                        <span>Tgl {formatShortDayMonth(order.orderDate)}</span>
                        {orderDiff !== null && orderDiff < 0 && (
                          <span className="px-1.5 py-0.5 rounded font-semibold bg-amber-100 text-amber-800">
                            Antre {Math.abs(orderDiff)}h
                          </span>
                        )}
                        {orderDiff === 0 && (
                          <span className="px-1.5 py-0.5 rounded font-semibold bg-blue-100 text-blue-700">
                            Hari ini
                          </span>
                        )}
                        <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 font-semibold">
                          {order.orderItems.length} Item
                        </span>
                      </div>
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => setDetailModalOrder(order)}
                          className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold text-center"
                        >
                          Lihat Detail Order
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-10 text-sm text-gray-500 bg-gray-50 rounded-xl border border-gray-200">
                  Tidak ada order di antrian.
                </div>
              )
            ) : activeTab !== 'delivered' ? (
              paginatedData.length > 0 ? (
                (paginatedData as CardData[]).map(data => {
                  const fullOrder = ordersMap.get(data.id);
                  if (!fullOrder) return null;
                  const rec = canViewBillingInfo ? receivablesMap.get(fullOrder.id) : undefined;
                  const dueDiff = canViewBillingInfo ? getDiffDaysFromToday(rec?.due, today) : null;
                  const remaining =
                    canViewBillingInfo && rec && rec.paymentStatus === 'Belum Lunas'
                      ? getReceivableRemaining(rec)
                      : 0;
                  const orderDateDiff = !canViewBillingInfo
                    ? getDiffDaysFromToday(fullOrder.orderDate, today)
                    : null;
                  const isBusy = busyOrderId === data.id;

                  return (
                    <div
                      key={fullOrder.id}
                      className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-gray-900 truncate">{fullOrder.id}</p>
                          <p className="text-sm font-semibold text-gray-800 break-words mt-0.5">
                            {fullOrder.customer}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 flex-shrink-0">
                          {canViewBillingInfo ? (
                            <>
                              {rec?.due && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    dueDiff !== null && dueDiff < 0
                                      ? 'bg-rose-100 text-rose-700'
                                      : dueDiff === 0
                                        ? 'bg-orange-100 text-orange-700'
                                        : dueDiff !== null && dueDiff > 0 && dueDiff <= dueSoonThresholdDays
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-gray-100 text-gray-600'
                                  }`}
                                >
                                  {dueDiff !== null && dueDiff < 0
                                    ? `JT Lewat ${Math.abs(dueDiff)}h`
                                    : dueDiff === 0
                                      ? 'JT Hari Ini'
                                      : dueDiff !== null && dueDiff > 0 && dueDiff <= dueSoonThresholdDays
                                        ? `JT H-${dueDiff} (${formatShortDayMonth(rec.due)})`
                                        : `JT ${formatShortDayMonth(rec.due)}`}
                                </span>
                              )}
                              {rec &&
                                (rec.paymentStatus === 'Lunas' ? (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-700">
                                    Lunas
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-yellow-100 text-yellow-800">
                                    Sisa {formatCurrencyCompact(remaining)}
                                  </span>
                                ))}
                            </>
                          ) : (
                            <>
                              <span className="text-[11px] font-medium text-gray-500">
                                Tgl {formatShortDayMonth(fullOrder.orderDate)}
                              </span>
                              {orderDateDiff !== null && orderDateDiff < 0 && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800">
                                  Masuk {Math.abs(orderDateDiff)}h
                                </span>
                              )}
                              {orderDateDiff === 0 && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-700">
                                  Hari ini
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {/* Daftar Item Pesanan */}
                      <div className="space-y-1.5">
                        {fullOrder.orderItems.map(item => {
                          const product = productsMap.get(item.productId);
                          const category = product ? categoriesMap.get(product.category) : undefined;
                          const isAreaBased = category?.unitType === 'Per Luas';
                          return (
                            <div
                              key={item.id}
                              className="bg-gray-50 rounded-lg px-2.5 py-2 border border-gray-100 space-y-1"
                            >
                              {item.description ? (
                                <>
                                  <p className="text-xs font-semibold text-gray-900 break-words">
                                    {item.description}
                                  </p>
                                  <p className="text-[11px] text-gray-500 break-words">
                                    {product?.name || 'N/A'}
                                  </p>
                                </>
                              ) : (
                                <p className="text-xs font-semibold text-gray-900 break-words">
                                  {product?.name || 'N/A'}
                                </p>
                              )}
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
                                {isAreaBased && (
                                  <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200">
                                    {item.length} x {item.width} m
                                  </span>
                                )}
                                <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 font-medium">
                                  {item.qty} Pcs
                                </span>
                                {item.finishing && (
                                  <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200">
                                    {item.finishing}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Tombol Aksi Mobile */}
                      {activeTab === 'printing' && (
                        <div className="grid grid-cols-2 gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => void handleMoveClick(data.id, 'printing', 'warehouse')}
                            disabled={busyOrderId !== null}
                            className="min-h-[38px] bg-cyan-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-cyan-700 disabled:bg-cyan-300 text-center"
                          >
                            {isBusy ? 'Memproses...' : 'Selesai'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMoveClick(data.id, 'printing', 'queue')}
                            disabled={busyOrderId !== null}
                            className="min-h-[38px] bg-white text-gray-700 border border-gray-300 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-gray-100 disabled:opacity-50 text-center"
                          >
                            Batal Proses
                          </button>
                        </div>
                      )}
                      {activeTab === 'warehouse' && (
                        <div className="pt-0.5">
                          <button
                            type="button"
                            onClick={() => setDeliveryModal({ isOpen: true, order: data })}
                            disabled={busyOrderId !== null}
                            className="w-full min-h-[38px] bg-teal-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-teal-700 disabled:bg-teal-300 text-center"
                          >
                            Serahkan
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-10 text-sm text-gray-500 bg-gray-50 rounded-xl border border-gray-200">
                  Tidak ada pesanan dalam status ini.
                </div>
              )
            ) : paginatedData.length > 0 ? (
              (paginatedData as ReceivableItem[]).map(receivable => {
                const fullOrder = ordersMap.get(receivable.id);
                return (
                  <div
                    key={receivable.id}
                    className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-gray-900 truncate">{receivable.id}</p>
                        <p className="text-sm font-semibold text-gray-800 break-words mt-0.5">
                          {receivable.customer}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gray-100 text-gray-700 flex-shrink-0">
                        {fullOrder?.orderItems.length || 0} Item
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500">
                      Diserahkan: {new Date(receivable.deliveryDate!).toLocaleDateString('id-ID')}
                    </p>
                    <div className="pt-0.5">
                      <button
                        type="button"
                        onClick={() => setDetailsModal({ isOpen: true, receivable })}
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold text-center"
                      >
                        Lihat Detail Penyerahan
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="text-center py-10 text-sm text-gray-500 bg-gray-50 rounded-xl border border-gray-200">
                Tidak ada data penyerahan pada periode ini.
              </div>
            )}
          </div>

          {/* Desktop Tables (md: ke atas — 100% utuh seperti semula) */}
          <div className="hidden md:block overflow-x-auto">
            {activeTab === 'queue' ? (
                 <table className="min-w-full bg-white"><thead className="bg-gray-50"><tr><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Pelanggan</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">No. Nota</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Jumlah Item</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Status</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Aksi</th></tr></thead><tbody className="divide-y divide-gray-200">{paginatedData.length > 0 ? (paginatedData as SavedOrder[]).map(order => { const orderDiff = getDiffDaysFromToday(order.orderDate, today); return (<tr key={order.id} className="hover:bg-gray-50"><td className="py-4 px-4 text-sm">{order.customer}</td><td className="py-4 px-4 text-sm font-medium"><div>{order.id}</div><div className="mt-1 flex items-center gap-1.5 text-[11px] text-gray-500"><span>Tgl {formatShortDayMonth(order.orderDate)}</span>{orderDiff !== null && orderDiff < 0 && (<span className="px-1.5 py-0.5 rounded font-semibold bg-amber-100 text-amber-800">Antre {Math.abs(orderDiff)}h</span>)}{orderDiff === 0 && (<span className="px-1.5 py-0.5 rounded font-semibold bg-blue-100 text-blue-700">Hari ini</span>)}</div></td><td className="py-4 px-4 text-sm">{order.orderItems.length} Item</td><td className="py-4 px-4 text-sm"><span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-fuchsia-100 text-fuchsia-800">Dalam Antrian</span></td><td className="py-4 px-4 text-sm"><button onClick={() => setDetailModalOrder(order)} className="text-blue-600 hover:underline">Lihat Detail</button></td></tr>); }) : (<tr><td colSpan={5} className="text-center py-16 text-gray-500">Tidak ada order di antrian.</td></tr>)}</tbody></table>
            ) : activeTab !== 'delivered' ? (
                <table className="min-w-full bg-white"><thead className="bg-gray-50"><tr><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">No. Nota</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Pelanggan</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Deskripsi</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Ukuran</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Qty</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Finishing</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Aksi</th></tr></thead><tbody className="divide-y divide-gray-200">{paginatedData.length > 0 ? (paginatedData.flatMap(data => { const fullOrder = ordersMap.get(data.id); if (!fullOrder) return []; const rec = canViewBillingInfo ? receivablesMap.get(fullOrder.id) : undefined; const dueDiff = canViewBillingInfo ? getDiffDaysFromToday(rec?.due, today) : null; const remaining = canViewBillingInfo && rec && rec.paymentStatus === 'Belum Lunas' ? getReceivableRemaining(rec) : 0; const orderDateDiff = !canViewBillingInfo ? getDiffDaysFromToday(fullOrder.orderDate, today) : null; return fullOrder.orderItems.map((item, index) => { const product = productsMap.get(item.productId); const category = product ? categoriesMap.get(product.category) : undefined; const isAreaBased = category?.unitType === 'Per Luas'; const isFirstItem = index === 0; return (<tr key={`${fullOrder.id}-${item.id}`} className="hover:bg-gray-50">{isFirstItem && (<td rowSpan={fullOrder.orderItems.length} className="py-4 px-4 whitespace-nowrap text-sm font-medium text-gray-900 align-top border-r"><div>{fullOrder.id}</div>{canViewBillingInfo ? (<div className="mt-1.5 flex flex-col items-start gap-1">{rec?.due && (<span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${dueDiff !== null && dueDiff < 0 ? 'bg-rose-100 text-rose-700' : dueDiff === 0 ? 'bg-orange-100 text-orange-700' : dueDiff !== null && dueDiff > 0 && dueDiff <= dueSoonThresholdDays ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-600'}`}>{dueDiff !== null && dueDiff < 0 ? `JT Lewat ${Math.abs(dueDiff)}h` : dueDiff === 0 ? 'JT Hari Ini' : dueDiff !== null && dueDiff > 0 && dueDiff <= dueSoonThresholdDays ? `JT H-${dueDiff} (${formatShortDayMonth(rec.due)})` : `JT ${formatShortDayMonth(rec.due)}`}</span>)}{rec && (rec.paymentStatus === 'Lunas' ? (<span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-700">Lunas</span>) : (<span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-yellow-100 text-yellow-800">Sisa {formatCurrencyCompact(remaining)}</span>))}</div>) : (<div className="mt-1.5 flex flex-col items-start gap-1"><span className="text-[11px] font-normal text-gray-500">Tgl {formatShortDayMonth(fullOrder.orderDate)}</span>{orderDateDiff !== null && orderDateDiff < 0 && (<span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800">Masuk {Math.abs(orderDateDiff)}h</span>)}{orderDateDiff === 0 && (<span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-700">Hari ini</span>)}</div>)}</td>)}{isFirstItem && (<td rowSpan={fullOrder.orderItems.length} className="py-4 px-4 whitespace-nowrap text-sm text-gray-600 align-top border-r">{fullOrder.customer}</td>)}<td className="py-4 px-4 text-sm text-gray-700 max-w-xs">{item.description ? (<><p className="font-semibold">{item.description}</p><p className="text-xs text-gray-500">{product?.name || 'N/A'}</p></>) : (<p className="font-semibold">{product?.name || 'N/A'}</p>)}</td><td className="py-4 px-4 whitespace-nowrap text-sm text-gray-500">{isAreaBased ? `${item.length} x ${item.width} m` : '-'}</td><td className="py-4 px-4 whitespace-nowrap text-sm text-gray-500">{item.qty} Pcs</td><td className="py-4 px-4 whitespace-nowrap text-sm text-gray-500">{item.finishing}</td>{isFirstItem && (<td rowSpan={fullOrder.orderItems.length} className="py-4 px-4 whitespace-nowrap text-sm align-top border-l">{renderActionButtons(data as CardData, activeTab)}</td>)}</tr>);});})) : (<tr><td colSpan={7} className="text-center py-16 text-gray-500">Tidak ada pesanan dalam status ini.</td></tr>)}</tbody></table>
            ) : (
                <table className="min-w-full bg-white"><thead className="bg-gray-50"><tr><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Pelanggan</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">No. Nota</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Jumlah Item</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Tanggal Diserahkan</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Aksi</th></tr></thead><tbody className="divide-y divide-gray-200">{paginatedData.length > 0 ? ((paginatedData as ReceivableItem[]).map(receivable => { const fullOrder = ordersMap.get(receivable.id); return (<tr key={receivable.id} className="hover:bg-gray-50"><td className="py-4 px-4 text-sm">{receivable.customer}</td><td className="py-4 px-4 text-sm font-medium">{receivable.id}</td><td className="py-4 px-4 text-sm">{fullOrder?.orderItems.length || 0} Item</td><td className="py-4 px-4 text-sm">{new Date(receivable.deliveryDate!).toLocaleDateString('id-ID')}</td><td className="py-4 px-4 text-sm"><button onClick={() => setDetailsModal({ isOpen: true, receivable })} className="text-blue-600 hover:underline">Lihat Detail</button></td></tr>);})) : (<tr><td colSpan={5} className="text-center py-16 text-gray-500">Tidak ada data penyerahan pada periode ini.</td></tr>)}</tbody></table>
            )}
          </div>
           <Pagination
            totalItems={filteredData.length}
            itemsPerPage={ITEMS_PER_PAGE}
            currentPage={currentPage}
            onPageChange={setCurrentPage}
          />
        </div>
      </div>
    </>
  );
};

export default Production;