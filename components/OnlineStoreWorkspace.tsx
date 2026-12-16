import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  buildOnlineStorePublicUrl,
  formatOnlineStoreOrderForWhatsapp,
  normalizeStorefrontCustomerPhone,
  type OnlineStoreOrderRecord,
  type OnlineStoreOrderStatus,
  type TenantOnlineStoreConfig,
} from '../shared/onlineStoreTypes';

interface OnlineStoreWorkspaceProps {
  activeBranchId?: string | null;
  activeBranchName?: string;
  storeName: string;
  isTenantOwner: boolean;
  isDemoMode: boolean;
  getAccessToken: () => Promise<string | null>;
  onSendOrderToPos: (order: OnlineStoreOrderRecord) => void;
  onOpenOnlineStoreSettings: () => void;
  onOpenReceivableByNota?: (notaId: string) => void;
  onPosDataChanged?: () => void;
}

type OrderFilterTab = 'all' | 'wa_action' | 'midtrans_pending' | 'converted' | 'cancelled';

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
  activeBranchId,
  activeBranchName,
  storeName,
  isTenantOwner,
  isDemoMode,
  getAccessToken,
  onSendOrderToPos,
  onOpenOnlineStoreSettings,
  onOpenReceivableByNota,
  onPosDataChanged,
}) => {
  const [store, setStore] = useState<TenantOnlineStoreConfig | null>(null);
  const [publishedProductCount, setPublishedProductCount] = useState(0);
  const [orders, setOrders] = useState<OnlineStoreOrderRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [schemaNotReady, setSchemaNotReady] = useState(false);
  const [activeFilter, setActiveFilter] = useState<OrderFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [copiedStoreUrl, setCopiedStoreUrl] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    if (isDemoMode) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setFeedback({ type: 'error', text: 'Sesi login tidak ditemukan. Muat ulang halaman.' });
        return;
      }

      const orderParams = new URLSearchParams();
      if (activeBranchId) orderParams.set('branchId', activeBranchId);
      orderParams.set('status', 'all');
      orderParams.set('limit', '100');

      const [summaryRes, ordersRes] = await Promise.all([
        fetch('/api/tenant/online-store/summary', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
        fetch(`/api/tenant/online-store/orders?${orderParams.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
      ]);

      const summaryData = await summaryRes.json().catch(() => ({}));
      const ordersData = await ordersRes.json().catch(() => ({}));

      if (summaryData?.schemaNotReady || ordersData?.schemaNotReady) {
        setSchemaNotReady(true);
      } else {
        setSchemaNotReady(false);
      }

      if (summaryRes.ok && summaryData?.ok) {
        setStore(summaryData.store || null);
        setPublishedProductCount(Number(summaryData.publishedProductCount || 0));
      }

      if (ordersRes.ok && ordersData?.ok) {
        setOrders(Array.isArray(ordersData.orders) ? ordersData.orders : []);
      } else if (!ordersData?.schemaNotReady) {
        setFeedback({
          type: 'error',
          text: ordersData?.error || 'Gagal memuat daftar pesanan Online Store.',
        });
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghubungi server Online Store.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [activeBranchId, getAccessToken, isDemoMode]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const handleUpdateOrderStatus = async (
    orderId: string,
    nextStatus: OnlineStoreOrderStatus
  ) => {
    if (isDemoMode) return;
    setBusyOrderId(orderId);
    setFeedback(null);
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
      await loadWorkspaceData();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status pesanan.',
      });
    } finally {
      setBusyOrderId(null);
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

      if (data.paymentStatus === 'paid' && data.linkedPosOrderId) {
        setFeedback({
          type: 'success',
          text: `Pembayaran #${order.orderCode} LUNAS! Pesanan otomatis masuk antrian POS dengan nomor nota #${data.linkedPosOrderId} (Lunas · Non-Tunai Midtrans).`,
        });
        onPosDataChanged?.();
      } else if (data.paymentStatus === 'pending') {
        setFeedback({
          type: 'info',
          text: `Status pembayaran #${order.orderCode} di Midtrans masih menunggu pembayaran pelanggan.`,
        });
      } else {
        setFeedback({
          type: 'info',
          text: `Status pembayaran #${order.orderCode}: ${data.paymentStatus || 'belum lunas'}.`,
        });
      }

      await loadWorkspaceData();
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

  const stats = useMemo(() => {
    let waAction = 0;
    let midtransPending = 0;
    let converted = 0;
    let cancelled = 0;
    for (const o of orders) {
      if (o.status === 'cancelled') {
        cancelled += 1;
      } else if (o.paymentStatus === 'paid' || o.status === 'converted_to_pos' || Boolean(o.linkedPosOrderId)) {
        converted += 1;
      } else if (o.paymentMode === 'midtrans' && o.paymentStatus === 'pending') {
        midtransPending += 1;
      } else {
        waAction += 1;
      }
    }
    return {
      total: orders.length,
      waAction,
      midtransPending,
      converted,
      cancelled,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      const isConverted =
        o.paymentStatus === 'paid' ||
        o.status === 'converted_to_pos' ||
        Boolean(o.linkedPosOrderId);
      const isMidtransPending =
        !isConverted &&
        o.status !== 'cancelled' &&
        o.paymentMode === 'midtrans' &&
        o.paymentStatus === 'pending';
      const isWaAction = !isConverted && !isMidtransPending && o.status !== 'cancelled';

      if (activeFilter === 'wa_action' && !isWaAction) return false;
      if (activeFilter === 'midtrans_pending' && !isMidtransPending) return false;
      if (activeFilter === 'converted' && !isConverted) return false;
      if (activeFilter === 'cancelled' && o.status !== 'cancelled') return false;

      if (!q) return true;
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
  }, [activeFilter, orders, searchQuery]);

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
              disabled={isLoading}
              onClick={() => void loadWorkspaceData()}
              className="px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {isLoading ? 'Memuat...' : 'Segarkan'}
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

      {schemaNotReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <strong>Migrasi Database Diperlukan:</strong> Pastikan file migrasi{' '}
          <code className="font-mono bg-white px-1 py-0.5 rounded border border-amber-200">
            supabase_stage3_26_online_store_addon.sql
          </code>{' '}
          dan{' '}
          <code className="font-mono bg-white px-1 py-0.5 rounded border border-amber-200">
            supabase_stage3_27_online_store_checkout_payment.sql
          </code>{' '}
          sudah dijalankan di Supabase SQL Editor.
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : feedback.type === 'info'
                ? 'border-sky-200 bg-sky-50 text-sky-900'
                : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100"
          >
            Tutup
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <p className="text-xs font-medium text-gray-500">Total Pesanan Etalase</p>
          <p className="text-2xl font-extrabold text-gray-900 mt-1 tabular-nums">{stats.total}</p>
        </div>
        <div className="bg-white border border-amber-200 rounded-xl p-4">
          <p className="text-xs font-medium text-amber-700">Perlu Konfirmasi WA</p>
          <p className="text-2xl font-extrabold text-amber-800 mt-1 tabular-nums">
            {stats.waAction}
          </p>
        </div>
        <div className="bg-white border border-sky-200 rounded-xl p-4">
          <p className="text-xs font-medium text-sky-700">Menunggu Bayar Midtrans</p>
          <p className="text-2xl font-extrabold text-sky-900 mt-1 tabular-nums">
            {stats.midtransPending}
          </p>
        </div>
        <div className="bg-white border border-emerald-200 rounded-xl p-4">
          <p className="text-xs font-medium text-emerald-700">Lunas · Masuk POS</p>
          <p className="text-2xl font-extrabold text-emerald-800 mt-1 tabular-nums">
            {stats.converted}
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'all', label: `Semua (${stats.total})` },
                { key: 'wa_action', label: `Konfirmasi WA (${stats.waAction})` },
                { key: 'midtrans_pending', label: `Menunggu Midtrans (${stats.midtransPending})` },
                { key: 'converted', label: `Masuk POS (${stats.converted})` },
                { key: 'cancelled', label: `Dibatalkan (${stats.cancelled})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveFilter(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  activeFilter === tab.key
                    ? 'bg-gray-900 text-white border-gray-900'
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari #ONL, nama, WA, deskripsi, atau #INV..."
            className="w-full sm:w-72 rounded-lg border border-gray-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:ring-indigo-500"
          />
        </div>

        {/* Orders List */}
        {isLoading ? (
          <div className="py-12 text-center text-xs text-gray-500">
            Memuat daftar pesanan Online Store...
          </div>
        ) : !store ? (
          <div className="py-10 text-center space-y-3 border border-dashed border-gray-200 rounded-xl px-4">
            <p className="text-sm font-bold text-gray-800">
              Toko Online Belum Diinisialisasi
            </p>
            <p className="text-xs text-gray-500 max-w-md mx-auto">
              Buat link toko online permanen (<code className="font-mono">order.nalamedia.com/nama-toko-xxxx</code>),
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
        ) : filteredOrders.length === 0 ? (
          <div className="py-12 text-center text-xs text-gray-500 border border-dashed border-gray-200 rounded-xl">
            Belum ada pesanan Online Store pada filter ini.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredOrders.map((order) => {
              const statusMeta = STATUS_BADGE[order.status] || STATUS_BADGE.pending_review;
              const paymentMeta = getPaymentBadge(order);
              const isPaidOrConverted =
                order.paymentStatus === 'paid' ||
                order.status === 'converted_to_pos' ||
                Boolean(order.linkedPosOrderId);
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
                  className="rounded-xl border border-gray-200 bg-gray-50/50 p-4 space-y-3"
                >
                  {/* Order Top Row */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-extrabold text-indigo-900">
                          #{order.orderCode}
                        </span>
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
                      </div>
                      <p className="text-xs text-gray-500">
                        Masuk: {formatDateTimeId(order.createdAt)}
                        {order.paidAt ? ` · Dibayar: ${formatDateTimeId(order.paidAt)}` : ''}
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
                          onSendOrderToPos(order);
                          if (order.status === 'pending_review') {
                            void handleUpdateOrderStatus(order.id, 'confirmed');
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                      >
                        Kirim ke Form Order POS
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

                    <button
                      type="button"
                      onClick={() => void handleCopyOrderText(order)}
                      className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
                    >
                      {copiedOrderId === order.id ? 'Format Tersalin!' : 'Salin Format Online Order'}
                    </button>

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
          </div>
        )}
      </div>
    </div>
  );
};

export default OnlineStoreWorkspace;
