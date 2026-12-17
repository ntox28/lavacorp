import React, { useState, useEffect, useCallback } from 'react';
import type { OnlineStoreOrderRecord } from '../shared/onlineStoreTypes';

interface SalesOnlineStoreInboxPanelProps {
  activeBranchId?: string | null;
  storeName: string;
  isDemoMode: boolean;
  getAccessToken?: () => Promise<string | null>;
  onApplyToPosOrder?: (order: OnlineStoreOrderRecord) => void;
  onOpenOnlineStoreOrder?: (preset?: {
    query?: string;
    subFilter?: 'action_required' | 'paid_unconfirmed';
  }) => void;
  onUnconfirmedNotaIdsChange?: (notaIds: string[]) => void;
}

const formatRp = (val: number | null | undefined): string =>
  `Rp ${Math.round(Number(val) || 0).toLocaleString('id-ID')}`;

const formatShortTime = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
};

const SalesOnlineStoreInboxPanel: React.FC<SalesOnlineStoreInboxPanelProps> = ({
  activeBranchId,
  isDemoMode,
  getAccessToken,
  onOpenOnlineStoreOrder,
  onUnconfirmedNotaIdsChange,
}) => {
  const [paidOrders, setPaidOrders] = useState<OnlineStoreOrderRecord[]>([]);
  const [paidUnconfirmedCount, setPaidUnconfirmedCount] = useState(0);
  const [isExpanded, setIsExpanded] = useState(true);
  const [isLoading, setIsLoading] = useState(false);

  const fetchPriorityPaidOrders = useCallback(async () => {
    if (isDemoMode || !getAccessToken) {
      setPaidOrders([]);
      setPaidUnconfirmedCount(0);
      onUnconfirmedNotaIdsChange?.([]);
      return;
    }
    setIsLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const params = new URLSearchParams();
      if (activeBranchId) params.set('branchId', activeBranchId);
      params.set('bucket', 'paid_unconfirmed');
      params.set('limit', '30');

      const res = await fetch(`/api/tenant/online-store/orders?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || data.schemaNotReady) {
        setPaidOrders([]);
        setPaidUnconfirmedCount(0);
        onUnconfirmedNotaIdsChange?.([]);
        return;
      }

      const nextOrders: OnlineStoreOrderRecord[] = Array.isArray(data.orders) ? data.orders : [];
      const nextCount = Number(data.counts?.paidUnconfirmed ?? nextOrders.length);
      setPaidOrders(nextOrders);
      setPaidUnconfirmedCount(nextCount);
      onUnconfirmedNotaIdsChange?.(
        nextOrders
          .map((o) => o.linkedPosOrderId)
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      );
    } catch {
      // Silent fail so POS flow is never impacted
    } finally {
      setIsLoading(false);
    }
  }, [activeBranchId, getAccessToken, isDemoMode, onUnconfirmedNotaIdsChange]);

  useEffect(() => {
    void fetchPriorityPaidOrders();
  }, [fetchPriorityPaidOrders]);

  useEffect(() => {
    if (isDemoMode || typeof window === 'undefined') return;
    let debounceTimer: number | null = null;
    const handleRefreshEvent = () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        void fetchPriorityPaidOrders();
      }, 350);
    };
    window.addEventListener('nalamedia:online-store-orders-changed', handleRefreshEvent);
    return () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      window.removeEventListener('nalamedia:online-store-orders-changed', handleRefreshEvent);
    };
  }, [fetchPriorityPaidOrders, isDemoMode]);

  const totalCount = Math.max(paidUnconfirmedCount, paidOrders.length);
  if (isDemoMode || totalCount <= 0) return null;

  return (
    <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50/70 shadow-xs overflow-hidden">
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-amber-100/70 border-b border-amber-200/80">
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="flex items-center gap-2 min-w-0 text-left flex-1"
        >
          <span className="relative flex h-2.5 w-2.5 flex-shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-600" />
          </span>
          <span className="text-xs font-extrabold text-amber-950 truncate">
            Order Online Lunas (Midtrans)
          </span>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-600 text-white tabular-nums flex-shrink-0">
            {totalCount} Belum Dikonfirmasi
          </span>
        </button>

        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void fetchPriorityPaidOrders()}
            className="text-[11px] font-semibold text-amber-900 hover:underline disabled:opacity-50"
          >
            {isLoading ? 'Memuat...' : 'Segarkan'}
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="text-[11px] font-bold text-amber-900 hover:text-amber-950"
          >
            {isExpanded ? 'Tutup' : 'Buka'}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="px-3.5 py-2.5 bg-white space-y-2">
          <p className="text-[11px] text-amber-900 leading-snug">
            Pesanan berikut sudah lunas via Midtrans dan masuk antrian otomatis. Buka detail di{' '}
            <strong>Online Store</strong> untuk cek file/catatan lalu klik konfirmasi.
          </p>

          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {paidOrders.map((order) => {
              const firstItem = order.items?.[0];
              const extraCount = Math.max(0, (order.items?.length || 0) - 1);
              const paidTime = formatShortTime(order.paidAt || order.posAutoCreatedAt || order.createdAt);
              const paidAmount =
                order.paidAmount > 0
                  ? order.paidAmount
                  : order.totalChargedAmount > 0
                    ? order.totalChargedAmount
                    : order.estimatedTotal;

              return (
                <div
                  key={order.id}
                  className="rounded-lg border border-emerald-200 bg-emerald-50/40 px-3 py-2.5 flex flex-col gap-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {order.linkedPosOrderId && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-mono text-[10px] font-bold">
                            {order.linkedPosOrderId}
                          </span>
                        )}
                        <span className="font-mono text-[11px] font-bold text-indigo-800">
                          #{order.orderCode}
                        </span>
                        <span className="px-1.5 py-0.5 rounded border border-emerald-300 bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                          Lunas Midtrans{paidTime ? ` · ${paidTime}` : ''}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-gray-900 truncate mt-1">
                        {order.customerName}{' '}
                        <span className="font-normal text-gray-500">({order.customerPhone})</span>
                      </p>
                      {firstItem && (
                        <p className="text-[11px] text-gray-600 truncate">
                          {firstItem.itemDescription || firstItem.publicTitle || firstItem.productName}
                          {extraCount > 0 ? ` (+${extraCount} item)` : ''}
                        </p>
                      )}
                    </div>
                    <span className="text-xs font-extrabold text-emerald-800 tabular-nums whitespace-nowrap">
                      {formatRp(paidAmount)}
                    </span>
                  </div>

                  {onOpenOnlineStoreOrder && (
                    <div className="flex items-center justify-end pt-1 border-t border-emerald-200/60">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenOnlineStoreOrder({
                            query: order.orderCode,
                            subFilter: 'paid_unconfirmed',
                          })
                        }
                        className="px-2.5 py-1 rounded-md bg-indigo-600 text-white text-[11px] font-bold hover:bg-indigo-700 transition-colors"
                      >
                        Lihat &amp; Konfirmasi di Online Store &rarr;
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default SalesOnlineStoreInboxPanel;
