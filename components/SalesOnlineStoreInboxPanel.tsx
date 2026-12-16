import React, { useState, useEffect, useCallback } from 'react';
import {
  formatOnlineStoreOrderForWhatsapp,
  type OnlineStoreOrderRecord,
  type OnlineStoreOrderStatus,
} from '../shared/onlineStoreTypes';

interface SalesOnlineStoreInboxPanelProps {
  activeBranchId?: string | null;
  storeName: string;
  isDemoMode: boolean;
  getAccessToken?: () => Promise<string | null>;
  onApplyToPosOrder: (order: OnlineStoreOrderRecord) => void;
}

const STATUS_META: Record<
  OnlineStoreOrderStatus,
  { label: string; badgeClass: string }
> = {
  pending_review: {
    label: 'Baru Masuk',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  confirmed: {
    label: 'Dikonfirmasi',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  converted_to_pos: {
    label: 'Masuk POS',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  cancelled: {
    label: 'Dibatalkan',
    badgeClass: 'bg-gray-100 text-gray-600 border-gray-200',
  },
};

const SalesOnlineStoreInboxPanel: React.FC<SalesOnlineStoreInboxPanelProps> = ({
  activeBranchId,
  storeName,
  isDemoMode,
  getAccessToken,
  onApplyToPosOrder,
}) => {
  const [orders, setOrders] = useState<OnlineStoreOrderRecord[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [isEnabled, setIsEnabled] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'pending_review' | 'all'>('pending_review');

  const fetchInbox = useCallback(async () => {
    if (isDemoMode || !getAccessToken) {
      setIsEnabled(false);
      return;
    }
    setIsLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const params = new URLSearchParams();
      if (activeBranchId) params.set('branchId', activeBranchId);
      params.set('status', statusFilter);
      params.set('limit', '30');

      const res = await fetch(`/api/tenant/online-store/orders?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || data.schemaNotReady) {
        setIsEnabled(false);
        return;
      }
      const nextOrders: OnlineStoreOrderRecord[] = Array.isArray(data.orders) ? data.orders : [];
      const nextPending = Number(data.pendingCount || 0);
      setOrders(nextOrders);
      setPendingCount(nextPending);
      setIsEnabled(nextPending > 0 || nextOrders.length > 0);
    } catch {
      // Silent fail so POS flow is never impacted
    } finally {
      setIsLoading(false);
    }
  }, [activeBranchId, getAccessToken, isDemoMode, statusFilter]);

  useEffect(() => {
    void fetchInbox();
  }, [fetchInbox]);

  const handleUpdateStatus = async (orderId: string, nextStatus: OnlineStoreOrderStatus) => {
    if (!getAccessToken || isDemoMode) return;
    setBusyOrderId(orderId);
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
      if (res.ok) {
        await fetchInbox();
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCopyText = async (order: OnlineStoreOrderRecord) => {
    const formatted = formatOnlineStoreOrderForWhatsapp({
      storeName,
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
      // Ignore clipboard error
    }
  };

  if (!isEnabled) return null;

  return (
    <div className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-indigo-50 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full bg-indigo-600 flex-shrink-0" />
          <span className="text-xs font-bold text-indigo-950 truncate">
            Inbox Pesanan Online Store
          </span>
          {pendingCount > 0 && (
            <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-600 text-white tabular-nums">
              {pendingCount} Baru
            </span>
          )}
        </div>
        <span className="text-xs font-semibold text-indigo-700 whitespace-nowrap">
          {isExpanded ? 'Sembunyikan' : 'Lihat Pesanan'}
        </span>
      </button>

      {isExpanded && (
        <div className="px-3.5 pb-3.5 pt-2 border-t border-indigo-100 bg-white space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setStatusFilter('pending_review')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                  statusFilter === 'pending_review'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-gray-600 border-gray-200'
                }`}
              >
                Baru Masuk ({pendingCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                  statusFilter === 'all'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-gray-600 border-gray-200'
                }`}
              >
                Semua
              </button>
            </div>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void fetchInbox()}
              className="text-[11px] font-semibold text-indigo-700 hover:underline disabled:opacity-50"
            >
              {isLoading ? 'Memuat...' : 'Segarkan'}
            </button>
          </div>

          {orders.length === 0 ? (
            <p className="text-xs text-gray-500 py-3 text-center">
              Belum ada pesanan pada filter ini.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {orders.map((order) => {
                const badge = STATUS_META[order.status] || STATUS_META.pending_review;
                return (
                  <div
                    key={order.id}
                    className="rounded-lg border border-gray-200 bg-gray-50/70 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-xs font-bold text-indigo-800">
                            #{order.orderCode}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${badge.badgeClass}`}
                          >
                            {badge.label}
                          </span>
                          {order.paymentStatus === 'paid' && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-emerald-100 text-emerald-900 border-emerald-300">
                              Lunas · Midtrans
                            </span>
                          )}
                          {order.paymentMode === 'midtrans' && order.paymentStatus === 'pending' && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-sky-50 text-sky-800 border-sky-200">
                              Menunggu Midtrans
                            </span>
                          )}
                          {order.linkedPosOrderId && (
                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                              Nota #{order.linkedPosOrderId}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-bold text-gray-900 mt-0.5 truncate">
                          {order.customerName} · {order.customerPhone}
                        </p>
                        <p className="text-[11px] text-gray-500">
                          {order.deliveryMethod === 'delivery'
                            ? `Kirim: ${order.deliveryAddress || '-'}`
                            : 'Ambil di Workshop'}
                        </p>
                      </div>
                      <span className="text-xs font-bold text-gray-900 tabular-nums whitespace-nowrap">
                        Rp {Math.round(order.estimatedTotal).toLocaleString('id-ID')}
                      </span>
                    </div>

                    <div className="text-[11px] text-gray-700 space-y-0.5 border-t border-gray-200/70 pt-1.5">
                      {order.items.map((item, i) => (
                        <div key={`${order.id}-${i}`} className="flex justify-between gap-2">
                          <span className="truncate">
                            {item.itemDescription ? <strong>{item.itemDescription}</strong> : null}
                            {item.itemDescription ? ' · ' : ''}
                            {item.qty}× {item.publicTitle || item.productName}
                            {item.isAreaBased && item.lengthCm && item.widthCm
                              ? ` (${item.lengthCm}×${item.widthCm} cm)`
                              : ''}
                            {item.finishingName && item.finishingName !== 'Tanpa Finishing'
                              ? ` · ${item.finishingName}`
                              : ''}
                          </span>
                          <span className="tabular-nums text-gray-500 flex-shrink-0">
                            Rp {Math.round(item.lineSubtotal).toLocaleString('id-ID')}
                          </span>
                        </div>
                      ))}
                      {order.designLink && (
                        <p className="text-[11px] text-indigo-700 truncate pt-0.5">
                          Desain:{' '}
                          <a
                            href={order.designLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline"
                          >
                            Buka Link File
                          </a>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {!order.linkedPosOrderId &&
                        order.paymentStatus !== 'paid' &&
                        order.status !== 'converted_to_pos' && (
                          <button
                            type="button"
                            onClick={() => {
                              onApplyToPosOrder(order);
                              if (order.status === 'pending_review') {
                                void handleUpdateStatus(order.id, 'confirmed');
                              }
                            }}
                            className="px-2.5 py-1 rounded-md bg-indigo-600 text-white text-[11px] font-semibold hover:bg-indigo-700"
                          >
                            Isi ke Form Order POS
                          </button>
                        )}
                      {!order.linkedPosOrderId &&
                        order.paymentStatus !== 'paid' &&
                        order.status !== 'converted_to_pos' && (
                          <button
                            type="button"
                            onClick={() => void handleCopyText(order)}
                            className="px-2 py-1 rounded-md border border-gray-300 bg-white text-[11px] font-medium text-gray-700 hover:bg-gray-50"
                          >
                            {copiedOrderId === order.id ? 'Tersalin' : 'Salin Teks'}
                          </button>
                        )}
                      {order.status !== 'converted_to_pos' &&
                        !order.linkedPosOrderId &&
                        order.paymentStatus !== 'paid' && (
                          <button
                            type="button"
                            disabled={busyOrderId === order.id}
                            onClick={() => void handleUpdateStatus(order.id, 'converted_to_pos')}
                            className="px-2 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                          >
                            Tandai Selesai
                          </button>
                        )}
                      {order.status !== 'cancelled' &&
                        order.status !== 'converted_to_pos' &&
                        !order.linkedPosOrderId &&
                        order.paymentStatus !== 'paid' && (
                          <button
                            type="button"
                            disabled={busyOrderId === order.id}
                            onClick={() => void handleUpdateStatus(order.id, 'cancelled')}
                            className="px-2 py-1 rounded-md border border-gray-200 bg-white text-[11px] font-medium text-gray-500 hover:text-red-600 disabled:opacity-50"
                          >
                            Tolak
                          </button>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default SalesOnlineStoreInboxPanel;
