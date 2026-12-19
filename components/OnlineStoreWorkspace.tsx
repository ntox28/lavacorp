import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG,
  buildOnlineStorePublicUrl,
  formatOnlineStoreMemberId,
  formatOnlineStoreOrderForWhatsapp,
  formatOnlineStoreTierWithPosLevel,
  normalizeStorefrontCustomerPhone,
  type OnlineStoreMemberCardConfig,
  type OnlineStoreOfflineCustomerCandidate,
  type OnlineStoreOrderFilterBucket,
  type OnlineStoreOrderRecord,
  type OnlineStoreOrdersBucketCounts,
  type OnlineStoreOrderStatus,
  type OnlineStoreTempPasswordDelivery,
  type TenantOnlineStoreConfig,
} from '../shared/onlineStoreTypes';
import { MemberCardView } from './shared/MemberCardView';
import { getPlatformOrderDomain } from '../shared/platformDomainConfig';
import type {
  CategoryData,
  CustomerData,
  FinishingCostMeta,
  FinishingData,
  ProductCostGroup,
  ProductCostMeta,
  ProductData,
  SavedOrder,
} from '../types';
import OnlineStoreProcessModal from './OnlineStoreProcessModal';
import OnlineStoreCustomerVerificationPanel from './OnlineStoreCustomerVerificationPanel';
import {
  buildWorkspaceCacheKey,
  getWorkspaceSessionCache,
  invalidateWorkspaceCacheByPrefix,
  setWorkspaceSessionCache,
} from '../src/utils/workspaceSessionCache';

interface CachedOnlineStoreSummary {
  store: TenantOnlineStoreConfig | null;
  publishedProductCount: number;
  pendingCustomerAccountsCount: number;
  pendingOrdersCount?: number;
  paidUnconfirmedCount?: number;
  schemaNotReady?: boolean;
}

interface CachedOnlineStoreOrders {
  orders: OnlineStoreOrderRecord[];
  counts: OnlineStoreOrdersBucketCounts;
  hasMore: boolean;
  schemaNotReady?: boolean;
}

interface OnlineStoreWorkspaceProps {
  tenantId?: string | null;
  activeBranchId?: string | null;
  activeBranchName?: string;
  storeName: string;
  isTenantOwner: boolean;
  isDemoMode: boolean;
  getAccessToken: () => Promise<string | null>;
  products?: ProductData[];
  categories?: CategoryData[];
  finishings?: FinishingData[];
  customers?: CustomerData[];
  productCostMetadata?: Record<number, ProductCostMeta>;
  productCostGroups?: ProductCostGroup[];
  finishingCostMetadata?: Record<number, FinishingCostMeta>;
  onAddCustomer?: (customer: Omit<CustomerData, 'id' | 'joinDate'>) => Promise<void> | void;
  onSaveOrderToPos?: (
    order: SavedOrder
  ) => Promise<{ ok: boolean; savedId?: string; error?: string }>;
  onSendOrderToPos: (order: OnlineStoreOrderRecord) => void;
  onOpenOnlineStoreSettings: () => void;
  onOpenReceivableByNota?: (notaId: string) => void;
  onPosDataChanged?: () => void;
  onPosCustomerCreated?: (customer: OnlineStoreOfflineCustomerCandidate) => void;
  focusPreset?: {
    query?: string;
    subFilter?: 'action_required' | 'paid_unconfirmed';
    nonce: number;
  } | null;
  onClearFocusPreset?: () => void;
  onAttentionCountChanged?: (nextCount: number) => void;
}

type OrderPrimaryTab = 'action_required' | 'converted' | 'cancelled' | 'all';
type ActionSubFilter = 'action_required' | 'paid_unconfirmed' | 'wa_action' | 'midtrans_pending';

const ORDERS_PAGE_SIZE = 40;

const EMPTY_COUNTS: OnlineStoreOrdersBucketCounts = {
  total: 0,
  actionRequired: 0,
  paidUnconfirmed: 0,
  waAction: 0,
  midtransPending: 0,
  converted: 0,
  cancelled: 0,
};

const formatDateTimeId = (iso: string | null | undefined): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatRp = (val: number | null | undefined): string =>
  `Rp ${Math.round(Number(val) || 0).toLocaleString('id-ID')}`;

const STATUS_BADGE: Record<OnlineStoreOrderStatus, { label: string; className: string }> = {
  pending_review: {
    label: 'Baru Masuk',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  confirmed: {
    label: 'Dikonfirmasi',
    className: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  converted_to_pos: {
    label: 'Masuk POS',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  cancelled: {
    label: 'Dibatalkan',
    className: 'bg-gray-100 text-gray-600 border-gray-200',
  },
};

const getPaymentBadge = (order: OnlineStoreOrderRecord): { label: string; className: string } => {
  if (order.paymentStatus === 'paid') {
    return {
      label: order.paymentChannel
        ? `Lunas · Midtrans (${order.paymentChannel})`
        : 'Lunas · Midtrans',
      className: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    };
  }
  if (order.paymentMode === 'midtrans') {
    if (order.paymentStatus === 'pending') {
      return {
        label: 'Menunggu Bayar Midtrans',
        className: 'bg-sky-50 text-sky-800 border-sky-200',
      };
    }
    if (order.paymentStatus === 'expired') {
      return {
        label: 'Midtrans Kedaluwarsa',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    }
    if (order.paymentStatus === 'failed' || order.paymentStatus === 'cancelled') {
      return {
        label: 'Midtrans Gagal / Batal',
        className: 'bg-rose-50 text-rose-700 border-rose-200',
      };
    }
  }
  return {
    label: 'Konfirmasi WhatsApp',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  };
};

const OnlineStoreWorkspace: React.FC<OnlineStoreWorkspaceProps> = ({
  tenantId,
  activeBranchId,
  activeBranchName,
  storeName,
  isTenantOwner,
  isDemoMode,
  getAccessToken,
  products = [],
  categories = [],
  finishings = [],
  customers = [],
  productCostMetadata,
  productCostGroups,
  finishingCostMetadata,
  onAddCustomer,
  onSaveOrderToPos,
  onSendOrderToPos,
  onOpenOnlineStoreSettings,
  onOpenReceivableByNota,
  onPosDataChanged,
  onPosCustomerCreated,
  focusPreset = null,
  onClearFocusPreset,
  onAttentionCountChanged,
}) => {
  const initialSummaryCacheKey = buildWorkspaceCacheKey(
    tenantId,
    activeBranchId,
    'onlineStore:summary',
    'default'
  );
  const initialOrdersCacheKey = buildWorkspaceCacheKey(
    tenantId,
    activeBranchId,
    'onlineStore:orders',
    'action_required::'
  );
  const initialCachedSummary = !isDemoMode
    ? getWorkspaceSessionCache<CachedOnlineStoreSummary>(initialSummaryCacheKey)
    : null;
  const initialCachedOrders = !isDemoMode
    ? getWorkspaceSessionCache<CachedOnlineStoreOrders>(initialOrdersCacheKey)
    : null;

  const [store, setStore] = useState<TenantOnlineStoreConfig | null>(
    () => initialCachedSummary?.store ?? null
  );
  const [publishedProductCount, setPublishedProductCount] = useState(
    () => initialCachedSummary?.publishedProductCount ?? 0
  );
  const [hasLoadedSummary, setHasLoadedSummary] = useState(
    () => isDemoMode || Boolean(initialCachedSummary)
  );
  const [orders, setOrders] = useState<OnlineStoreOrderRecord[]>(
    () => initialCachedOrders?.orders ?? []
  );
  const [counts, setCounts] = useState<OnlineStoreOrdersBucketCounts>(
    () => initialCachedOrders?.counts ?? EMPTY_COUNTS
  );
  const [hasMore, setHasMore] = useState(() => initialCachedOrders?.hasMore ?? false);
  const [isLoading, setIsLoading] = useState(() => !isDemoMode && !initialCachedOrders);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [schemaNotReady, setSchemaNotReady] = useState(
    () => Boolean(initialCachedSummary?.schemaNotReady || initialCachedOrders?.schemaNotReady)
  );
  const [activePrimaryTab, setActivePrimaryTab] = useState<OrderPrimaryTab>('action_required');
  const [actionSubFilter, setActionSubFilter] = useState<ActionSubFilter>('action_required');
  const [workspaceSection, setWorkspaceSection] = useState<'orders' | 'customers'>('orders');
  const [visitedCustomersSection, setVisitedCustomersSection] = useState(false);
  const [pendingCustomerCount, setPendingCustomerCount] = useState(
    () => initialCachedSummary?.pendingCustomerAccountsCount ?? 0
  );
  const [tempDelivery, setTempDelivery] = useState<OnlineStoreTempPasswordDelivery | null>(null);
  const [copiedDelivery, setCopiedDelivery] = useState<'message' | 'password' | null>(null);
  const [memberCardConfig, setMemberCardConfig] = useState<OnlineStoreMemberCardConfig>(() => ({
    ...DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG,
  }));
  const [memberCardMeta, setMemberCardMeta] = useState<{
    storeDisplayName: string;
    branchName: string;
    logoUrl: string;
    whatsappNumber: string;
    pickupAddress: string;
    openHours: string;
  } | null>(null);
  const [memberCardLoadedStoreId, setMemberCardLoadedStoreId] = useState<string | null>(null);

  // Lazy load desain Kartu Member HANYA saat modal penyerahan Nomor ID dibuka (zero idle request)
  useEffect(() => {
    if (!tempDelivery || isDemoMode || !store?.id || memberCardLoadedStoreId === store.id) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await getAccessToken();
        if (token) {
          const res = await fetch('/api/tenant/online-store/member-card-config', {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
          });
          const data = await res.json().catch(() => ({}));
          if (!cancelled && res.ok && data?.ok && data.config) {
            setMemberCardConfig(data.config as OnlineStoreMemberCardConfig);
            setMemberCardMeta({
              storeDisplayName: String(data.storeDisplayName || '').trim(),
              branchName: String(data.branchName || '').trim(),
              logoUrl: String(data.logoUrl || '').trim(),
              whatsappNumber: String(data.whatsappNumber || '').trim(),
              pickupAddress: String(data.pickupAddress || '').trim(),
              openHours: String(data.openHours || '').trim(),
            });
            setMemberCardLoadedStoreId(store.id);
            return;
          }
        }
        // Read-only fallback untuk staf non-Admin yang memiliki akses operasional Online Store
        if (store.slug) {
          const pubRes = await fetch(
            `/api/public/store/${encodeURIComponent(store.slug)}/member-card-config`,
            { method: 'GET' }
          );
          const pubData = await pubRes.json().catch(() => ({}));
          if (!cancelled && pubRes.ok && pubData?.ok && pubData.config) {
            setMemberCardConfig(pubData.config as OnlineStoreMemberCardConfig);
            setMemberCardLoadedStoreId(store.id);
          }
        }
      } catch {
        // Fallback silently to default preset
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getAccessToken, isDemoMode, memberCardLoadedStoreId, store?.id, store?.slug, tempDelivery]);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [copiedStoreUrl, setCopiedStoreUrl] = useState(false);
  const [processingModalOrder, setProcessingModalOrder] = useState<OnlineStoreOrderRecord | null>(
    null
  );
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
    notaId?: string;
  } | null>(null);
  const requestSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(Boolean(initialCachedOrders));
  const hasLoadedSummaryRef = useRef(Boolean(initialCachedSummary));
  const lastBranchIdRef = useRef(activeBranchId);
  const lastLocalMutationAtRef = useRef(0);
  const pendingCustomerCountRef = useRef(initialCachedSummary?.pendingCustomerAccountsCount ?? 0);
  const actionRequiredCountRef = useRef(
    initialCachedOrders?.counts.actionRequired ?? initialCachedSummary?.pendingOrdersCount ?? 0
  );
  const countsRef = useRef<OnlineStoreOrdersBucketCounts>(
    initialCachedOrders?.counts ?? EMPTY_COUNTS
  );

  const summaryCacheKey = useMemo(
    () => buildWorkspaceCacheKey(tenantId, activeBranchId, 'onlineStore:summary', 'default'),
    [tenantId, activeBranchId]
  );

  const ordersCachePrefix = useMemo(
    () => buildWorkspaceCacheKey(tenantId, activeBranchId, 'onlineStore:orders', ''),
    [tenantId, activeBranchId]
  );

  const invalidateOrdersCache = useCallback(() => {
    invalidateWorkspaceCacheByPrefix(ordersCachePrefix);
  }, [ordersCachePrefix]);

  const reportCombinedAttention = useCallback(
    (nextActionRequired: number, nextPendingCustomers: number) => {
      actionRequiredCountRef.current = Math.max(0, nextActionRequired);
      pendingCustomerCountRef.current = Math.max(0, nextPendingCustomers);
      onAttentionCountChanged?.(actionRequiredCountRef.current + pendingCustomerCountRef.current);
    },
    [onAttentionCountChanged]
  );

  const handlePendingCustomersChanged = useCallback(
    (nextPending: number) => {
      const normalized = Math.max(0, Number(nextPending) || 0);
      setPendingCustomerCount(normalized);
      reportCombinedAttention(actionRequiredCountRef.current, normalized);
      const existingSummary = getWorkspaceSessionCache<CachedOnlineStoreSummary>(summaryCacheKey);
      if (existingSummary) {
        setWorkspaceSessionCache(summaryCacheKey, {
          ...existingSummary,
          pendingCustomerAccountsCount: normalized,
        });
      }
    },
    [reportCombinedAttention, summaryCacheKey]
  );

  const handleCopyDeliveryText = useCallback(async (text: string, kind: 'message' | 'password') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedDelivery(kind);
      window.setTimeout(() => setCopiedDelivery(null), 2500);
    } catch {
      setFeedback({
        type: 'error',
        text: 'Browser memblokir salin otomatis. Silakan blok lalu salin teks secara manual.',
      });
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (!focusPreset) return;
    setWorkspaceSection('orders');
    setActivePrimaryTab('action_required');
    setActionSubFilter(focusPreset.subFilter || 'paid_unconfirmed');
    if (typeof focusPreset.query === 'string') {
      const q = focusPreset.query.trim();
      setSearchQuery(q);
      setDebouncedSearch(q);
    }
    onClearFocusPreset?.();
  }, [focusPreset, onClearFocusPreset]);

  const effectiveBucket: OnlineStoreOrderFilterBucket = useMemo(() => {
    if (activePrimaryTab === 'action_required') {
      return actionSubFilter;
    }
    return activePrimaryTab;
  }, [activePrimaryTab, actionSubFilter]);

  const ordersCacheKey = useMemo(
    () =>
      buildWorkspaceCacheKey(
        tenantId,
        activeBranchId,
        'onlineStore:orders',
        `${effectiveBucket}::${debouncedSearch.trim().toLowerCase()}`
      ),
    [tenantId, activeBranchId, effectiveBucket, debouncedSearch]
  );

  const loadWorkspaceData = useCallback(
    async (opts?: {
      append?: boolean;
      offsetOverride?: number;
      includeSummary?: boolean;
      silent?: boolean;
      fresh?: boolean;
    }) => {
      if (isDemoMode) {
        setIsLoading(false);
        setIsRefreshing(false);
        setIsLoadingMore(false);
        setHasLoadedSummary(true);
        return;
      }
      const append = Boolean(opts?.append);
      const nextOffset = append ? opts?.offsetOverride ?? orders.length : 0;
      const includeSummary = opts?.includeSummary !== false;
      const silent = Boolean(opts?.silent) || hasLoadedOnceRef.current;
      const forceFresh = Boolean(opts?.fresh);
      const seq = ++requestSeqRef.current;

      if (append) {
        setIsLoadingMore(true);
      } else if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      try {
        const token = await getAccessToken();
        if (!token) {
          setFeedback({ type: 'error', text: 'Sesi login tidak ditemukan. Muat ulang halaman.' });
          return;
        }

        const orderParams = new URLSearchParams();
        if (activeBranchId) orderParams.set('branchId', activeBranchId);
        orderParams.set('bucket', effectiveBucket);
        orderParams.set('limit', String(ORDERS_PAGE_SIZE));
        orderParams.set('offset', String(nextOffset));
        if (debouncedSearch) {
          orderParams.set('search', debouncedSearch);
        }

        const summaryParams = new URLSearchParams();
        if (activeBranchId) summaryParams.set('branchId', activeBranchId);
        if (forceFresh) summaryParams.set('fresh', '1');
        const summaryQuery = summaryParams.toString() ? `?${summaryParams.toString()}` : '';
        const ordersPromise = fetch(`/api/tenant/online-store/orders?${orderParams.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const summaryPromise = includeSummary
          ? fetch(`/api/tenant/online-store/summary${summaryQuery}`, {
              headers: { Authorization: `Bearer ${token}` },
              cache: 'no-store',
            })
          : Promise.resolve(null);

        const [summaryRes, ordersRes] = await Promise.all([summaryPromise, ordersPromise]);

        if (seq !== requestSeqRef.current) return;

        const summaryData = summaryRes ? await summaryRes.json().catch(() => ({})) : null;
        const ordersData = await ordersRes.json().catch(() => ({}));

        const nextSchemaNotReady = Boolean(summaryData?.schemaNotReady || ordersData?.schemaNotReady);
        setSchemaNotReady(nextSchemaNotReady);

        let nextPendingCustomers = pendingCustomerCountRef.current;
        if (summaryRes && summaryRes.ok && summaryData?.ok) {
          const nextStore = summaryData.store || null;
          const nextPublishedCount = Number(summaryData.publishedProductCount || 0);
          nextPendingCustomers = Math.max(0, Number(summaryData.pendingCustomerAccountsCount || 0));
          setStore(nextStore);
          setPublishedProductCount(nextPublishedCount);
          setPendingCustomerCount(nextPendingCustomers);
          setHasLoadedSummary(true);
          hasLoadedSummaryRef.current = true;
          pendingCustomerCountRef.current = nextPendingCustomers;
          setWorkspaceSessionCache<CachedOnlineStoreSummary>(summaryCacheKey, {
            store: nextStore,
            publishedProductCount: nextPublishedCount,
            pendingCustomerAccountsCount: nextPendingCustomers,
            pendingOrdersCount: Number(summaryData.pendingOrdersCount || 0),
            paidUnconfirmedCount: Number(summaryData.paidUnconfirmedCount || 0),
            schemaNotReady: Boolean(summaryData.schemaNotReady),
          });
        }

        if (ordersRes.ok && ordersData?.ok) {
          hasLoadedOnceRef.current = true;
          const nextRows: OnlineStoreOrderRecord[] = Array.isArray(ordersData.orders)
            ? ordersData.orders
            : [];
          const nextHasMore = Boolean(ordersData.hasMore);
          let nextCounts: OnlineStoreOrdersBucketCounts = countsRef.current;
          if (ordersData.counts && typeof ordersData.counts === 'object') {
            const nextActionRequired = Number(ordersData.counts.actionRequired || 0);
            nextCounts = {
              total: Number(ordersData.counts.total || 0),
              actionRequired: nextActionRequired,
              paidUnconfirmed: Number(ordersData.counts.paidUnconfirmed || 0),
              waAction: Number(ordersData.counts.waAction || 0),
              midtransPending: Number(ordersData.counts.midtransPending || 0),
              converted: Number(ordersData.counts.converted || 0),
              cancelled: Number(ordersData.counts.cancelled || 0),
            };
            countsRef.current = nextCounts;
            setCounts(nextCounts);
            reportCombinedAttention(nextActionRequired, nextPendingCustomers);
          }
          setOrders((prev) => {
            if (!append) return nextRows;
            const seen = new Set(prev.map((o) => o.id));
            return [...prev, ...nextRows.filter((o) => !seen.has(o.id))];
          });
          setHasMore(nextHasMore);
          if (!append) {
            setWorkspaceSessionCache<CachedOnlineStoreOrders>(ordersCacheKey, {
              orders: nextRows,
              counts: nextCounts,
              hasMore: nextHasMore,
              schemaNotReady: Boolean(ordersData.schemaNotReady),
            });
          }
        } else if (!ordersData?.schemaNotReady) {
          setFeedback({
            type: 'error',
            text: ordersData?.error || 'Gagal memuat daftar pesanan Online Store.',
          });
        }
      } catch (err: unknown) {
        if (seq !== requestSeqRef.current) return;
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Gagal menghubungi server Online Store.',
        });
      } finally {
        if (seq === requestSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
          setIsLoadingMore(false);
        }
      }
    },
    [
      activeBranchId,
      debouncedSearch,
      effectiveBucket,
      getAccessToken,
      isDemoMode,
      orders.length,
      ordersCacheKey,
      reportCombinedAttention,
      summaryCacheKey,
    ]
  );

  useEffect(() => {
    const branchChanged = lastBranchIdRef.current !== activeBranchId;
    lastBranchIdRef.current = activeBranchId;

    const cachedSummary = !isDemoMode
      ? getWorkspaceSessionCache<CachedOnlineStoreSummary>(summaryCacheKey)
      : null;
    const cachedOrders = !isDemoMode
      ? getWorkspaceSessionCache<CachedOnlineStoreOrders>(ordersCacheKey)
      : null;

    if (cachedSummary) {
      setStore(cachedSummary.store ?? null);
      setPublishedProductCount(cachedSummary.publishedProductCount ?? 0);
      setPendingCustomerCount(cachedSummary.pendingCustomerAccountsCount ?? 0);
      pendingCustomerCountRef.current = cachedSummary.pendingCustomerAccountsCount ?? 0;
      setHasLoadedSummary(true);
      hasLoadedSummaryRef.current = true;
    } else if (branchChanged) {
      setHasLoadedSummary(false);
      hasLoadedSummaryRef.current = false;
    }

    if (cachedOrders) {
      setOrders(cachedOrders.orders);
      setCounts(cachedOrders.counts);
      setHasMore(cachedOrders.hasMore);
      setIsLoading(false);
      hasLoadedOnceRef.current = true;
      actionRequiredCountRef.current = cachedOrders.counts.actionRequired;
    } else if (branchChanged) {
      hasLoadedOnceRef.current = false;
    }

    void loadWorkspaceData({
      append: false,
      offsetOverride: 0,
      includeSummary: branchChanged || !hasLoadedSummaryRef.current || !cachedSummary,
      silent: Boolean(cachedOrders) || hasLoadedOnceRef.current,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBranchId, effectiveBucket, debouncedSearch, isDemoMode, summaryCacheKey, ordersCacheKey]);

  useEffect(() => {
    if (isDemoMode || typeof window === 'undefined') return;
    let debounceTimer: number | null = null;
    const handleOrdersChanged = () => {
      // Hindari double-fetch dari gema Supabase Realtime atas aksi lokal yang baru saja selesai
      if (Date.now() - lastLocalMutationAtRef.current < 1500) {
        return;
      }
      invalidateOrdersCache();
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        void loadWorkspaceData({
          append: false,
          offsetOverride: 0,
          includeSummary: false,
          silent: true,
        });
      }, 350);
    };
    let customerTimer: number | null = null;
    const handleCustomersChanged = () => {
      if (customerTimer !== null) {
        window.clearTimeout(customerTimer);
      }
      customerTimer = window.setTimeout(async () => {
        customerTimer = null;
        try {
          const token = await getAccessToken();
          if (!token) return;
          const summaryQuery = activeBranchId
            ? `?branchId=${encodeURIComponent(activeBranchId)}`
            : '';
          const res = await fetch(`/api/tenant/online-store/summary${summaryQuery}`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.ok) {
            handlePendingCustomersChanged(Number(data.pendingCustomerAccountsCount || 0));
          }
        } catch {
          // Non-blocking
        }
      }, 450);
    };
    window.addEventListener('nalamedia:online-store-orders-changed', handleOrdersChanged);
    window.addEventListener('nalamedia:online-store-customers-changed', handleCustomersChanged);
    return () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      if (customerTimer !== null) {
        window.clearTimeout(customerTimer);
      }
      window.removeEventListener('nalamedia:online-store-orders-changed', handleOrdersChanged);
      window.removeEventListener('nalamedia:online-store-customers-changed', handleCustomersChanged);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode, activeBranchId, effectiveBucket, debouncedSearch, invalidateOrdersCache]);

  const handleAcknowledgePaidOrder = async (order: OnlineStoreOrderRecord) => {
    if (isDemoMode) return;
    setBusyOrderId(order.id);
    setFeedback(null);
    lastLocalMutationAtRef.current = Date.now();
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(`/api/tenant/online-store/orders/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ acknowledgeOnly: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setFeedback({
          type: 'error',
          text: data?.error || 'Gagal mencatat konfirmasi pesanan.',
        });
        return;
      }

      lastLocalMutationAtRef.current = Date.now();
      const updatedOrder: OnlineStoreOrderRecord | null =
        data.order && typeof data.order === 'object' ? (data.order as OnlineStoreOrderRecord) : null;

      // Langsung hilangkan dari daftar Perlu Tindakan (karena pesanan sudah masuk di tab Masuk POS)
      setOrders((prev) => {
        if (activePrimaryTab === 'action_required') {
          return prev.filter((item) => item.id !== order.id);
        }
        return prev.map((item) =>
          item.id === order.id
            ? updatedOrder || { ...item, handledAt: new Date().toISOString() }
            : item
        );
      });

      const nextActionRequired = Math.max(0, counts.actionRequired - 1);
      setCounts((prev) => ({
        ...prev,
        paidUnconfirmed: Math.max(0, prev.paidUnconfirmed - 1),
        actionRequired: Math.max(0, prev.actionRequired - 1),
      }));
      invalidateOrdersCache();
      reportCombinedAttention(nextActionRequired, pendingCustomerCountRef.current);

      setFeedback({
        type: 'success',
        text: `Pesanan #${order.orderCode}${
          order.linkedPosOrderId ? ` (Nota #${order.linkedPosOrderId})` : ''
        } telah dikonfirmasi diterima dan kini berada di tab Masuk POS.`,
        notaId: order.linkedPosOrderId || undefined,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mencatat konfirmasi pesanan.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleUpdateOrderStatus = async (
    orderId: string,
    nextStatus: OnlineStoreOrderStatus
  ) => {
    if (isDemoMode) return;
    setBusyOrderId(orderId);
    setFeedback(null);
    lastLocalMutationAtRef.current = Date.now();
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(`/api/tenant/online-store/orders/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setFeedback({
          type: 'error',
          text: data?.error || 'Gagal memperbarui status pesanan.',
        });
        return;
      }
      lastLocalMutationAtRef.current = Date.now();
      setConfirmCancelOrderId(null);
      setFeedback({
        type: 'success',
        text:
          nextStatus === 'cancelled'
            ? 'Pesanan Online Store ditandai dibatalkan.'
            : nextStatus === 'confirmed'
              ? 'Pesanan ditandai sudah dikonfirmasi dengan pelanggan.'
              : 'Status pesanan berhasil diperbarui.',
      });
      invalidateOrdersCache();
      await loadWorkspaceData({
        append: false,
        offsetOverride: 0,
        includeSummary: false,
        silent: true,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status pesanan.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleLinkOrderConverted = async (
    onlineOrderId: string,
    linkedPosOrderId: string,
    posCustomerName: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (isDemoMode) return { ok: true };
    try {
      const token = await getAccessToken();
      if (!token) return { ok: false, error: 'Sesi login tidak ditemukan.' };
      const res = await fetch(
        `/api/tenant/online-store/orders/${encodeURIComponent(onlineOrderId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            status: 'converted_to_pos',
            linkedPosOrderId,
            posCustomerName,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        return {
          ok: false,
          error: data?.error || 'Gagal memperbarui status Masuk POS pada pesanan Online Store.',
        };
      }
      return { ok: true };
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal menghubungi server Online Store.',
      };
    }
  };

  const handleSyncMidtransPayment = async (order: OnlineStoreOrderRecord) => {
    if (isDemoMode) return;
    setSyncingOrderId(order.id);
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(
        `/api/tenant/online-store/orders/${encodeURIComponent(order.id)}/payment-sync`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setFeedback({
          type: 'error',
          text: data?.error || 'Gagal memeriksa status pembayaran Midtrans.',
        });
        return;
      }

      const syncedPaymentStatus = data.paymentStatus || data.order?.paymentStatus;
      const syncedNotaId = data.linkedPosOrderId || data.order?.linkedPosOrderId || null;

      if (syncedPaymentStatus === 'paid' && syncedNotaId) {
        setFeedback({
          type: 'success',
          text: `Pembayaran #${order.orderCode} LUNAS! Pesanan otomatis masuk antrian POS dengan nomor nota #${syncedNotaId} (Lunas · Non-Tunai Midtrans).`,
          notaId: String(syncedNotaId),
        });
        onPosDataChanged?.();
      } else if (syncedPaymentStatus === 'pending') {
        setFeedback({
          type: 'info',
          text:
            data.message ||
            `Status pembayaran #${order.orderCode} di Midtrans masih menunggu pembayaran pelanggan.`,
        });
      } else {
        setFeedback({
          type: 'info',
          text:
            data.message ||
            `Status pembayaran #${order.orderCode}: ${syncedPaymentStatus || 'belum lunas'}.`,
        });
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('nalamedia:online-store-orders-changed'));
      }
      await loadWorkspaceData({ append: false, offsetOverride: 0, includeSummary: false });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal sinkronisasi pembayaran Midtrans.',
      });
    } finally {
      setSyncingOrderId(null);
    }
  };

  const handleCopyOrderText = async (order: OnlineStoreOrderRecord) => {
    const formatted = formatOnlineStoreOrderForWhatsapp({
      storeName: store?.storeDisplayName || storeName,
      orderCode: order.orderCode,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      deliveryMethod: order.deliveryMethod,
      deliveryAddress: order.deliveryAddress,
      designLink: order.designLink,
      generalNote: order.generalNote,
      items: order.items,
      estimatedTotal: order.estimatedTotal,
    });
    try {
      await navigator.clipboard.writeText(formatted);
      setCopiedOrderId(order.id);
      window.setTimeout(() => setCopiedOrderId(null), 1800);
    } catch {
      setFeedback({
        type: 'info',
        text: 'Browser membatasi salin otomatis. Gunakan tombol Chat WA atau Isi ke Form Order POS.',
      });
    }
  };

  const handleCopyStoreLink = async () => {
    if (!store?.slug) return;
    const url = buildOnlineStorePublicUrl(store.slug);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedStoreUrl(true);
      window.setTimeout(() => setCopiedStoreUrl(false), 1800);
    } catch {
      setFeedback({ type: 'info', text: `Link toko online: ${url}` });
    }
  };

  const displayedOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    // Server sudah memfilter bucket & pencarian teks utama; filter ringan di klien ini menjaga respons instan saat mengetik
    if (!q || q === debouncedSearch.toLowerCase()) {
      return orders;
    }
    return orders.filter((o) => {
      const inItems = (o.items || []).some(
        (it) =>
          (it.itemDescription || '').toLowerCase().includes(q) ||
          (it.publicTitle || '').toLowerCase().includes(q) ||
          (it.productName || '').toLowerCase().includes(q)
      );
      return (
        o.orderCode.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        (o.linkedPosOrderId || '').toLowerCase().includes(q) ||
        (o.posCustomerName || '').toLowerCase().includes(q) ||
        inItems
      );
    });
  }, [debouncedSearch, orders, searchQuery]);

  const canUseInlineProcessModal = Boolean(onSaveOrderToPos && onAddCustomer && !isDemoMode);

  const publicUrl = store?.slug ? buildOnlineStorePublicUrl(store.slug) : '';
  const previewHref = store?.slug ? `/store/${store.slug}?preview=1` : '';

  return (
    <div className="space-y-5">
      {/* Header & Storefront Quick Status */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-extrabold text-gray-900 tracking-tight">
                Online Store — Pusat Pesanan Etalase
              </h2>
              {store ? (
                <span
                  className={`text-xs font-semibold px-2.5 py-0.5 rounded-md border ${
                    store.isPublished
                      ? store.isOpen
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-gray-100 text-gray-700 border-gray-200'
                  }`}
                >
                  {!store.isPublished
                    ? 'Draft (Belum Publik)'
                    : store.isOpen
                      ? 'Toko Tayang · Buka'
                      : 'Toko Tayang · Tutup Sementara'}
                </span>
              ) : !hasLoadedSummary ? (
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-md border bg-gray-100 text-gray-500 border-gray-200">
                  Memuat status...
                </span>
              ) : (
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-md border bg-amber-50 text-amber-800 border-amber-200">
                  Belum Diinisialisasi
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500">
              Pantau pesanan masuk dari etalase publik{' '}
              {activeBranchName ? `untuk cabang ${activeBranchName}` : ''}, sinkronkan status pembayaran
              Midtrans, atau kirim pesanan konfirmasi WhatsApp langsung ke form Order POS.
            </p>
            {store && (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <code className="px-2.5 py-1 rounded-lg bg-gray-50 border border-gray-200 text-xs font-mono text-gray-800">
                  {publicUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyStoreLink()}
                  className="px-2.5 py-1 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  {copiedStoreUrl ? 'Link Tersalin!' : 'Salin Link'}
                </button>
                <a
                  href={previewHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800"
                >
                  Buka Etalase
                </a>
                <span className="text-xs text-gray-500">
                  · <strong className="text-gray-800 tabular-nums">{publishedProductCount}</strong> produk tampil
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isLoading || isRefreshing}
              onClick={() => {
                invalidateOrdersCache();
                void loadWorkspaceData({
                  append: false,
                  offsetOverride: 0,
                  includeSummary: true,
                  silent: hasLoadedOnceRef.current,
                  fresh: true,
                });
              }}
              className="px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {isRefreshing ? 'Menyegarkan...' : isLoading ? 'Memuat...' : 'Segarkan'}
            </button>
            {isTenantOwner && (
              <button
                type="button"
                onClick={onOpenOnlineStoreSettings}
                className="px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
              >
                Pengaturan & Katalog Toko
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Navigasi Satu Pintu Online Store: Pesanan Etalase vs Verifikasi Pelanggan */}
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 pb-2.5">
        <button
          type="button"
          onClick={() => setWorkspaceSection('orders')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors inline-flex items-center gap-2 ${
            workspaceSection === 'orders'
              ? 'bg-gray-900 text-white border-gray-900 shadow-xs'
              : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
          }`}
        >
          <span>Pesanan Etalase</span>
          {counts.actionRequired > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                workspaceSection === 'orders'
                  ? 'bg-white/20 text-white'
                  : 'bg-rose-100 text-rose-700'
              }`}
            >
              {counts.actionRequired}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setVisitedCustomersSection(true);
            setWorkspaceSection('customers');
          }}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors inline-flex items-center gap-2 ${
            workspaceSection === 'customers'
              ? 'bg-gray-900 text-white border-gray-900 shadow-xs'
              : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
          }`}
        >
          <span>Member Online Store</span>
          {pendingCustomerCount > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                workspaceSection === 'customers'
                  ? 'bg-amber-400 text-gray-950'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {pendingCustomerCount}
            </span>
          )}
        </button>
      </div>

      {visitedCustomersSection && (
        <div className={workspaceSection === 'customers' ? '' : 'hidden'}>
          <OnlineStoreCustomerVerificationPanel
            tenantId={tenantId}
            activeBranchId={activeBranchId}
            isTenantOwner={isTenantOwner}
            isDemoMode={isDemoMode}
            getAccessToken={getAccessToken}
            onOpenOnlineStoreSettings={onOpenOnlineStoreSettings}
            onPendingCountChanged={handlePendingCustomersChanged}
            onPosCustomerCreated={onPosCustomerCreated}
            onTempPasswordIssued={(delivery) => {
              setTempDelivery(delivery);
              setCopiedDelivery(null);
            }}
          />
        </div>
      )}

      <div className={workspaceSection === 'orders' ? 'space-y-5' : 'hidden'}>

      {schemaNotReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <strong>Migrasi Database Diperlukan:</strong> Pastikan file migrasi{' '}
          <code className="font-mono bg-white px-1 py-0.5 rounded border border-amber-200">
            supabase_stage3_26_online_store_addon.sql
          </code>
          ,{' '}
          <code className="font-mono bg-white px-1 py-0.5 rounded border border-amber-200">
            supabase_stage3_27_online_store_checkout_payment.sql
          </code>
          , dan{' '}
          <code className="font-mono bg-white px-1 py-0.5 rounded border border-amber-200">
            supabase_stage3_29_online_store_payment_sync_fix.sql
          </code>{' '}
          sudah dijalankan di Supabase SQL Editor.
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex flex-wrap items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : feedback.type === 'info'
                ? 'border-sky-200 bg-sky-50 text-sky-900'
                : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <span>{feedback.text}</span>
          <div className="flex items-center gap-2 shrink-0">
            {feedback.notaId && onOpenReceivableByNota && (
              <button
                type="button"
                onClick={() => onOpenReceivableByNota(feedback.notaId!)}
                className="px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700"
              >
                Lihat Nota #{feedback.notaId}
              </button>
            )}
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs font-bold opacity-70 hover:opacity-100"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setActivePrimaryTab('action_required');
            setActionSubFilter('action_required');
          }}
          className={`text-left bg-white border rounded-xl p-4 transition-colors ${
            counts.actionRequired > 0
              ? 'border-rose-300 ring-1 ring-rose-100 hover:bg-rose-50/40'
              : 'border-amber-200 hover:bg-amber-50/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-amber-800">Perlu Tindakan</p>
            {counts.paidUnconfirmed > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tabular-nums">
                {counts.paidUnconfirmed} Lunas Baru
              </span>
            )}
          </div>
          <p className="text-2xl font-extrabold text-amber-900 mt-1 tabular-nums">
            {counts.actionRequired}
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            setActivePrimaryTab('action_required');
            setActionSubFilter('wa_action');
          }}
          className="text-left bg-white border border-gray-200 rounded-xl p-4 hover:bg-gray-50 transition-colors"
        >
          <p className="text-xs font-medium text-gray-600">Konfirmasi WA</p>
          <p className="text-2xl font-extrabold text-gray-900 mt-1 tabular-nums">
            {counts.waAction}
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            setActivePrimaryTab('action_required');
            setActionSubFilter('midtrans_pending');
          }}
          className="text-left bg-white border border-sky-200 rounded-xl p-4 hover:bg-sky-50/40 transition-colors"
        >
          <p className="text-xs font-medium text-sky-700">Menunggu Midtrans</p>
          <p className="text-2xl font-extrabold text-sky-900 mt-1 tabular-nums">
            {counts.midtransPending}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setActivePrimaryTab('converted')}
          className="text-left bg-white border border-emerald-200 rounded-xl p-4 hover:bg-emerald-50/40 transition-colors"
        >
          <p className="text-xs font-medium text-emerald-700">Masuk POS</p>
          <p className="text-2xl font-extrabold text-emerald-800 mt-1 tabular-nums">
            {counts.converted}
          </p>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  key: 'action_required',
                  label: 'Perlu Tindakan',
                  count: counts.actionRequired,
                  highlight: counts.actionRequired > 0,
                },
                { key: 'converted', label: 'Masuk POS', count: counts.converted, highlight: false },
                { key: 'cancelled', label: 'Dibatalkan', count: counts.cancelled, highlight: false },
                { key: 'all', label: 'Semua', count: counts.total, highlight: false },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setActivePrimaryTab(tab.key);
                  if (tab.key === 'action_required') {
                    setActionSubFilter('action_required');
                  }
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 ${
                  activePrimaryTab === tab.key
                    ? 'bg-gray-900 text-white border-gray-900'
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                    activePrimaryTab === tab.key
                      ? 'bg-white/20 text-white'
                      : tab.highlight
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari #ONL, nama, WA, atau #INV..."
            className="w-full sm:w-72 rounded-lg border border-gray-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:ring-indigo-500"
          />
        </div>

        {/* Sub-filter cepat khusus tab Perlu Tindakan */}
        {activePrimaryTab === 'action_required' && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5 border-t border-gray-100">
            <span className="text-[11px] font-medium text-gray-500 mr-1">Filter cepat:</span>
            {(
              [
                {
                  key: 'action_required',
                  label: `Semua Perlu Tindakan (${counts.actionRequired})`,
                  priority: false,
                },
                {
                  key: 'paid_unconfirmed',
                  label: `Lunas Midtrans · Belum Dikonfirmasi (${counts.paidUnconfirmed})`,
                  priority: counts.paidUnconfirmed > 0,
                },
                { key: 'wa_action', label: `Konfirmasi WA (${counts.waAction})`, priority: false },
                {
                  key: 'midtrans_pending',
                  label: `Menunggu Midtrans (${counts.midtransPending})`,
                  priority: false,
                },
              ] as const
            ).map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setActionSubFilter(chip.key)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                  actionSubFilter === chip.key
                    ? chip.priority
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-amber-100 text-amber-900 border-amber-300'
                    : chip.priority
                      ? 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                      : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {/* Banner perhatian jika ada order lunas otomatis yang belum dikonfirmasi karyawan */}
        {counts.paidUnconfirmed > 0 && (
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex h-5 min-w-[20px] px-1.5 rounded-full bg-rose-600 text-white text-[11px] font-extrabold items-center justify-center tabular-nums flex-shrink-0">
                {counts.paidUnconfirmed}
              </span>
              <span className="font-semibold">
                Pesanan lunas via Midtrans sudah masuk antrian POS dan menunggu konfirmasi karyawan.
              </span>
            </div>
            {!(activePrimaryTab === 'action_required' && actionSubFilter === 'paid_unconfirmed') && (
              <button
                type="button"
                onClick={() => {
                  setActivePrimaryTab('action_required');
                  setActionSubFilter('paid_unconfirmed');
                  setSearchQuery('');
                  setDebouncedSearch('');
                }}
                className="px-2.5 py-1 rounded-md bg-rose-600 text-white text-[11px] font-bold hover:bg-rose-700 flex-shrink-0"
              >
                Tampilkan Pesanan Lunas Baru
              </button>
            )}
          </div>
        )}

        {/* Orders List */}
        {isLoading ? (
          <div className="py-12 text-center text-xs text-gray-500">
            Memuat daftar pesanan Online Store...
          </div>
        ) : hasLoadedSummary && !store ? (
          <div className="py-10 text-center space-y-3 border border-dashed border-gray-200 rounded-xl px-4">
            <p className="text-sm font-bold text-gray-800">
              Toko Online Belum Diinisialisasi
            </p>
            <p className="text-xs text-gray-500 max-w-md mx-auto">
              Buat link toko online permanen (<code className="font-mono">{getPlatformOrderDomain()}/nama-toko-xxxx</code>),
              pilih template ringan, dan tampilkan produk katalog Anda terlebih dahulu.
            </p>
            {isTenantOwner && (
              <button
                type="button"
                onClick={onOpenOnlineStoreSettings}
                className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
              >
                Buka Pengaturan Online Store
              </button>
            )}
          </div>
        ) : displayedOrders.length === 0 ? (
          <div className="py-12 text-center text-xs text-gray-500 border border-dashed border-gray-200 rounded-xl">
            {activePrimaryTab === 'action_required' && !debouncedSearch
              ? 'Semua pesanan aktif sudah tertangani. Tidak ada pesanan yang menunggu tindakan saat ini.'
              : 'Belum ada pesanan Online Store pada filter ini.'}
          </div>
        ) : (
          <div className="space-y-3">
            {displayedOrders.map((order) => {
              const statusMeta = STATUS_BADGE[order.status] || STATUS_BADGE.pending_review;
              const paymentMeta = getPaymentBadge(order);
              const isPaidOrConverted =
                order.paymentStatus === 'paid' ||
                order.status === 'converted_to_pos' ||
                Boolean(order.linkedPosOrderId);
              const isPaidUnconfirmed =
                order.paymentStatus === 'paid' &&
                order.status === 'converted_to_pos' &&
                Boolean(order.linkedPosOrderId) &&
                !order.handledAt;
              const normalizedPhone = normalizeStorefrontCustomerPhone(order.customerPhone);
              const waHref = normalizedPhone.valid
                ? `https://wa.me/${normalizedPhone.whatsapp62}?text=${encodeURIComponent(
                    `Halo Kak ${order.customerName}, kami dari ${
                      store.storeDisplayName || storeName
                    } mengonfirmasi pesanan Online Store #${order.orderCode}.`
                  )}`
                : '';

              return (
                <div
                  key={order.id}
                  className={`rounded-xl border p-4 space-y-3 ${
                    isPaidUnconfirmed
                      ? 'border-rose-300 border-l-4 border-l-rose-600 bg-rose-50/30 shadow-xs'
                      : 'border-gray-200 bg-gray-50/50'
                  }`}
                >
                  {/* Order Top Row */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-extrabold text-indigo-900">
                          #{order.orderCode}
                        </span>
                        {isPaidUnconfirmed && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-rose-600 text-white">
                            Perlu Konfirmasi Karyawan
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${paymentMeta.className}`}
                        >
                          {paymentMeta.label}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${statusMeta.className}`}
                        >
                          {statusMeta.label}
                        </span>
                        {order.linkedPosOrderId && (
                          <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-emerald-600 text-white">
                            Nota POS: #{order.linkedPosOrderId}
                          </span>
                        )}
                        {order.appliedPriceLevel && order.appliedPriceLevel !== 'End Customer' && (
                          <span
                            title={`Level POS: ${order.appliedPriceLevel}`}
                            className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-indigo-50 text-indigo-800 border-indigo-200"
                          >
                            {formatOnlineStoreTierWithPosLevel(order.appliedPriceLevel)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500">
                        Masuk: {formatDateTimeId(order.createdAt)}
                        {order.paidAt ? ` · Dibayar: ${formatDateTimeId(order.paidAt)}` : ''}
                        {isPaidOrConverted && order.handledAt
                          ? ` · Dikonfirmasi: ${order.handledByEmail || 'Karyawan'} (${formatDateTimeId(order.handledAt)})`
                          : ''}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-[11px] text-gray-500">
                        {order.paymentStatus === 'paid' ? 'Total Dibayar' : 'Estimasi Tagihan'}
                      </p>
                      <p className="text-base font-extrabold text-gray-900 tabular-nums">
                        {formatRp(
                          order.paymentStatus === 'paid' && order.paidAmount > 0
                            ? order.paidAmount
                            : order.totalChargedAmount > 0
                              ? order.totalChargedAmount
                              : order.estimatedTotal
                        )}
                      </p>
                      {order.customerFeeAmount > 0 && (
                        <p className="text-[10px] text-gray-500 tabular-nums">
                          Subtotal {formatRp(order.estimatedTotal)} + Biaya Midtrans{' '}
                          {formatRp(order.customerFeeAmount)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Customer & Delivery Row */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs bg-white border border-gray-200/80 rounded-lg p-3">
                    <div className="space-y-0.5">
                      <p className="font-bold text-gray-900">
                        {order.customerName}{' '}
                        <span className="font-mono font-semibold text-gray-600">
                          ({order.customerPhone})
                        </span>
                      </p>
                      {order.posCustomerName && (
                        <p className="text-[11px] text-emerald-800">
                          Terdaftar di POS:{' '}
                          <code className="font-mono bg-emerald-50 px-1 py-0.5 rounded border border-emerald-200">
                            {order.posCustomerName}
                          </code>
                        </p>
                      )}
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-gray-700">
                        <strong>Pengambilan:</strong>{' '}
                        {order.deliveryMethod === 'delivery'
                          ? `Kirim — ${order.deliveryAddress || '-'}`
                          : 'Ambil di Workshop'}
                      </p>
                      {order.designLink && (
                        <p className="text-indigo-700 truncate">
                          <strong>Link Desain:</strong>{' '}
                          <a
                            href={order.designLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline hover:text-indigo-900"
                          >
                            {order.designLink}
                          </a>
                        </p>
                      )}
                      {order.generalNote && (
                        <p className="text-gray-600">
                          <strong>Catatan:</strong> {order.generalNote}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Line Items */}
                  <div className="bg-white border border-gray-200/80 rounded-lg divide-y divide-gray-100">
                    {(order.items || []).map((item, idx) => (
                      <div
                        key={`${order.id}-item-${idx}`}
                        className="px-3 py-2 flex flex-wrap items-start justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="font-bold text-gray-900">
                            {item.itemDescription || item.publicTitle || item.productName}
                          </p>
                          <p className="text-[11px] text-gray-600">
                            {item.qty}× {item.publicTitle || item.productName}
                            {item.isAreaBased && item.lengthCm && item.widthCm
                              ? ` · Ukuran ${item.lengthCm}×${item.widthCm} cm`
                              : ''}
                            {item.finishingName && item.finishingName !== 'Tanpa Finishing'
                              ? ` · Finishing: ${item.finishingName}`
                              : ''}
                          </p>
                          {item.itemNote && (
                            <p className="text-[11px] text-gray-500 italic">
                              Catatan item: {item.itemNote}
                            </p>
                          )}
                        </div>
                        <span className="font-semibold text-gray-900 tabular-nums whitespace-nowrap">
                          {formatRp(item.lineSubtotal)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {order.paymentMode === 'midtrans' &&
                      order.paymentStatus !== 'paid' &&
                      !order.linkedPosOrderId &&
                      order.status !== 'cancelled' && (
                        <button
                          type="button"
                          disabled={syncingOrderId === order.id}
                          onClick={() => void handleSyncMidtransPayment(order)}
                          className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700 disabled:opacity-50"
                        >
                          {syncingOrderId === order.id
                            ? 'Memeriksa Midtrans...'
                            : 'Cek Status Midtrans'}
                        </button>
                      )}

                    {!isPaidOrConverted && order.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (canUseInlineProcessModal) {
                            setProcessingModalOrder(order);
                          } else {
                            onSendOrderToPos(order);
                            if (order.status === 'pending_review') {
                              void handleUpdateOrderStatus(order.id, 'confirmed');
                            }
                          }
                        }}
                        className={
                          order.paymentMode === 'midtrans' && order.paymentStatus === 'pending'
                            ? 'px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-800 hover:bg-indigo-100'
                            : 'px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700'
                        }
                      >
                        Simulasikan / Proses
                      </button>
                    )}

                    {isPaidUnconfirmed && (
                      <button
                        type="button"
                        disabled={busyOrderId === order.id}
                        onClick={() => void handleAcknowledgePaidOrder(order)}
                        className="px-3.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50 shadow-xs"
                      >
                        {busyOrderId === order.id
                          ? 'Menyimpan Konfirmasi...'
                          : 'Konfirmasi Pesanan Diterima'}
                      </button>
                    )}

                    {order.linkedPosOrderId && onOpenReceivableByNota && (
                      <button
                        type="button"
                        onClick={() => onOpenReceivableByNota(order.linkedPosOrderId!)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                      >
                        Lihat Nota #{order.linkedPosOrderId}
                      </button>
                    )}

                    {!isPaidOrConverted && order.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => void handleCopyOrderText(order)}
                        className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
                      >
                        {copiedOrderId === order.id ? 'Format Tersalin!' : 'Salin Format Online Order'}
                      </button>
                    )}

                    {waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        Chat WA Pelanggan
                      </a>
                    )}

                    {order.status === 'pending_review' && !isPaidOrConverted && (
                      <button
                        type="button"
                        disabled={busyOrderId === order.id}
                        onClick={() => void handleUpdateOrderStatus(order.id, 'confirmed')}
                        className="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                      >
                        Tandai Dikonfirmasi
                      </button>
                    )}

                    {!isPaidOrConverted && order.status !== 'cancelled' && (
                      confirmCancelOrderId === order.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyOrderId === order.id}
                            onClick={() => void handleUpdateOrderStatus(order.id, 'cancelled')}
                            className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
                          >
                            {busyOrderId === order.id ? 'Membatalkan...' : 'Ya, Batalkan'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancelOrderId(null)}
                            className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs text-gray-600 hover:bg-gray-50"
                          >
                            Tidak
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmCancelOrderId(order.id)}
                          className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-500 hover:text-red-600 hover:border-red-200"
                        >
                          Batalkan
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}

            {hasMore && (
              <div className="pt-2 flex items-center justify-center">
                <button
                  type="button"
                  disabled={isLoadingMore}
                  onClick={() =>
                    void loadWorkspaceData({
                      append: true,
                      offsetOverride: orders.length,
                      includeSummary: false,
                    })
                  }
                  className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  {isLoadingMore
                    ? 'Memuat pesanan berikutnya...'
                    : `Muat Lebih Banyak (Ditampilkan ${orders.length})`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      </div>

      {processingModalOrder && onSaveOrderToPos && onAddCustomer && (
        <OnlineStoreProcessModal
          order={processingModalOrder}
          storeName={store?.storeDisplayName || storeName}
          products={products}
          categories={categories}
          finishings={finishings}
          customers={customers}
          productCostMetadata={productCostMetadata}
          productCostGroups={productCostGroups}
          finishingCostMetadata={finishingCostMetadata}
          onAddCustomer={onAddCustomer}
          onSaveOrderToPos={onSaveOrderToPos}
          onLinkOrderConverted={handleLinkOrderConverted}
          onClose={() => setProcessingModalOrder(null)}
          onSuccess={({ orderCode, savedNotaId, customerName }) => {
            setProcessingModalOrder(null);
            invalidateOrdersCache();
            setFeedback({
              type: 'success',
              text: `Pesanan #${orderCode} (${customerName}) berhasil disimpan ke POS dengan nomor nota #${savedNotaId} (Belum Lunas · Dalam Antrian) dan dipindahkan ke tab Masuk POS.`,
              notaId: savedNotaId,
            });
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new Event('nalamedia:online-store-orders-changed'));
            }
            void loadWorkspaceData({ append: false, offsetOverride: 0, includeSummary: false, silent: true });
          }}
        />
      )}

      {/* Modal Info Nomor ID Member + Kartu Member Digital 2-Sisi (Ekspor PNG/PDF Khusus Admin) */}
      {tempDelivery && (() => {
        const rawMemberId = tempDelivery.memberId || tempDelivery.tempPassword;
        const formattedCardId = formatOnlineStoreMemberId(rawMemberId, ' • ') || rawMemberId;
        const issuedDateLabel = new Date().toLocaleDateString('id-ID', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        });
        const cardStoreName =
          memberCardMeta?.storeDisplayName || store?.storeDisplayName || storeName || '';
        const cardBranchName =
          memberCardMeta?.branchName || String(activeBranchName || '').trim();
        const cardLogoUrl = memberCardMeta?.logoUrl || store?.logoUrl || '';
        const cardWa = memberCardMeta?.whatsappNumber || store?.whatsappNumber || '';
        const cardAddress = memberCardMeta?.pickupAddress || store?.pickupAddress || '';
        const cardHours = memberCardMeta?.openHours || store?.openHours || '';

        return (
          <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-extrabold text-emerald-900">
                    Kartu &amp; Nomor ID Member Siap Dikirim
                  </h3>
                  <p className="text-xs text-gray-600 mt-0.5">
                    {tempDelivery.displayName} ·{' '}
                    <strong title={`Level POS: ${tempDelivery.approvedLevel}`}>
                      {formatOnlineStoreTierWithPosLevel(tempDelivery.approvedLevel)}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTempDelivery(null)}
                  className="text-xs font-bold text-gray-500 hover:text-gray-800"
                >
                  Tutup
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                <MemberCardView
                  tenantOrStoreName={cardStoreName}
                  branchName={cardBranchName}
                  logoUrl={cardLogoUrl}
                  memberName={tempDelivery.displayName}
                  memberPhone={tempDelivery.phoneNormalized}
                  posLevel={tempDelivery.approvedLevel}
                  memberIdDisplay={formattedCardId}
                  joinedDateLabel={issuedDateLabel}
                  statusLabel="Aktif"
                  cardConfig={memberCardConfig}
                  storeSlug={store?.slug || ''}
                  whatsappNumber={cardWa}
                  pickupAddress={cardAddress}
                  openHours={cardHours}
                  showPosLevelHint={true}
                  enableExport={true}
                  exportFilePrefix={`${cardStoreName || 'member'}-${tempDelivery.displayName}`}
                />
                <p className="text-[11px] text-slate-500">
                  Ekspor PNG / PDF tersedia selama modal ini terbuka (Nomor ID 12 digit hanya tampil 1 kali di memori browser dan tidak disimpan dalam teks biasa di server).
                </p>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold text-amber-800">
                    Nomor ID Member (12 Digit · Hanya Tampil 1 Kali):
                  </p>
                  <p className="font-mono text-xl font-extrabold tracking-wider text-gray-900 mt-0.5 select-all tabular-nums">
                    {formatOnlineStoreMemberId(rawMemberId, ' ') || rawMemberId}
                  </p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    {tempDelivery.expiresAt
                      ? `Berlaku s/d ${formatDateTimeId(tempDelivery.expiresAt)}`
                      : 'Berlaku permanen hingga direset oleh Admin.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyDeliveryText(
                      formatOnlineStoreMemberId(rawMemberId, ' ') || rawMemberId,
                      'password'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-bold text-amber-900 hover:bg-amber-100"
                >
                  {copiedDelivery === 'password' ? 'Nomor ID Tersalin!' : 'Salin Nomor ID'}
                </button>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-bold text-gray-800">Template Pesan WhatsApp:</p>
                <pre className="whitespace-pre-wrap rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-800 font-sans leading-relaxed max-h-48 overflow-y-auto">
                  {tempDelivery.whatsappMessageText}
                </pre>
                <p className="text-[11px] text-gray-500">
                  Demi keamanan, tombol Buka WA tidak menaruh Nomor ID di URL. Klik{' '}
                  <strong>Salin Info</strong> lalu tempelkan langsung di chat pelanggan.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => void handleCopyDeliveryText(tempDelivery.whatsappMessageText, 'message')}
                  className="px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700"
                >
                  {copiedDelivery === 'message' ? 'Info WA Tersalin!' : 'Salin Info'}
                </button>
                <a
                  href={tempDelivery.whatsappDirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                >
                  Buka WA ({tempDelivery.phoneNormalized})
                </a>
                <button
                  type="button"
                  onClick={() => setTempDelivery(null)}
                  className="px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default OnlineStoreWorkspace;
