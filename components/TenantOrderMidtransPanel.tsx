import React, { useCallback, useEffect, useState } from 'react';
import type {
  TenantMidtransEnvironment,
  TenantOrderPaymentCheckoutResponse,
  TenantOrderPaymentListResponse,
  TenantOrderPaymentStage,
  TenantOrderPaymentStatus,
  TenantOrderPaymentSyncResponse,
  TenantOrderPaymentTransactionPublic,
} from '../shared/tenantAiTypes';
import {
  isSafeMidtransRedirectUrl,
  loadMidtransSnapScript,
} from '../src/utils/midtransSnap';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  ClipboardIcon,
  ExclamationTriangleIcon,
  QrCodeIcon,
  ShieldCheckIcon,
} from './Icons';

interface TenantOrderMidtransPanelProps {
  orderId: string;
  customerName: string;
  sisaTagihan: number;
  totalPaid: number;
  environment: TenantMidtransEnvironment;
  clientKey: string;
  hasUnsavedPriceEdits?: boolean;
  getAccessToken: () => Promise<string | null>;
  onPaymentSettled: (orderId: string) => Promise<void> | void;
}

const formatRupiah = (amount: number): string =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(Math.max(0, Math.round(Number(amount) || 0)));

const formatDateTimeShort = (iso?: string | null): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const STAGE_LABEL: Record<TenantOrderPaymentStage, string> = {
  full: 'Bayar Penuh',
  settlement: 'Pelunasan',
  dp: 'DP',
  installment: 'Cicilan / Sebagian',
};

const STATUS_BADGE: Record<
  TenantOrderPaymentStatus,
  { label: string; className: string }
> = {
  initiated: {
    label: 'Diinisiasi',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  pending: {
    label: 'Menunggu Bayar',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  settled: {
    label: 'Terbayar (Non-Tunai)',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  expired: {
    label: 'Kedaluwarsa',
    className: 'bg-gray-100 text-gray-600 border-gray-200',
  },
  cancelled: {
    label: 'Dibatalkan',
    className: 'bg-gray-100 text-gray-600 border-gray-200',
  },
  failed: {
    label: 'Gagal',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
  refunded: {
    label: 'Refund',
    className: 'bg-purple-50 text-purple-700 border-purple-200',
  },
};

const TenantOrderMidtransPanel: React.FC<TenantOrderMidtransPanelProps> = ({
  orderId,
  customerName,
  sisaTagihan,
  totalPaid,
  environment,
  clientKey,
  hasUnsavedPriceEdits = false,
  getAccessToken,
  onPaymentSettled,
}) => {
  const [amountInput, setAmountInput] = useState<string>(
    sisaTagihan > 0 ? String(Math.round(sisaTagihan)) : ''
  );
  const [transactions, setTransactions] = useState<TenantOrderPaymentTransactionPublic[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [schemaNotReady, setSchemaNotReady] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [syncingExtId, setSyncingExtId] = useState<string | null>(null);
  const [copiedExtId, setCopiedExtId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Keep input aligned when remaining amount drops after a settlement
  useEffect(() => {
    const parsed = Math.round(Number(amountInput) || 0);
    if (sisaTagihan <= 0) {
      setAmountInput('');
    } else if (!amountInput || parsed > sisaTagihan) {
      setAmountInput(String(Math.round(sisaTagihan)));
    }
  }, [sisaTagihan]);

  const loadOrderTransactions = useCallback(async () => {
    setIsLoadingHistory(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(
        `/api/tenant/order-payments/order/${encodeURIComponent(orderId)}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const json = (await res.json().catch(() => ({}))) as TenantOrderPaymentListResponse;
      if (!res.ok) {
        throw new Error(json?.error || `Gagal memuat riwayat Midtrans (HTTP ${res.status}).`);
      }
      setSchemaNotReady(Boolean(json.schemaNotReady));
      setTransactions(Array.isArray(json.transactions) ? json.transactions : []);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat riwayat transaksi Midtrans.'
      );
    } finally {
      setIsLoadingHistory(false);
    }
  }, [getAccessToken, orderId]);

  useEffect(() => {
    void loadOrderTransactions();
  }, [loadOrderTransactions]);

  const handleSyncStatus = useCallback(
    async (externalOrderId: string, quiet = false) => {
      if (!externalOrderId) return;
      setSyncingExtId(externalOrderId);
      if (!quiet) {
        setErrorMsg('');
        setInfoMsg('');
      }
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sesi login tidak ditemukan.');

        const res = await fetch(
          `/api/tenant/order-payments/${encodeURIComponent(externalOrderId)}/sync`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const json = (await res.json().catch(() => ({}))) as TenantOrderPaymentSyncResponse;
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memeriksa status Midtrans (HTTP ${res.status}).`);
        }

        if (json.transaction) {
          setTransactions((prev) => {
            const exists = prev.some((t) => t.externalOrderId === json.transaction.externalOrderId);
            if (!exists) return [json.transaction, ...prev];
            return prev.map((t) =>
              t.externalOrderId === json.transaction.externalOrderId ? json.transaction : t
            );
          });
        }

        setInfoMsg(json.message || 'Status pembayaran Midtrans diperbarui.');
        if (json.settled) {
          await onPaymentSettled(orderId);
          await loadOrderTransactions();
        }
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal memeriksa status pembayaran Midtrans.'
        );
      } finally {
        setSyncingExtId(null);
      }
    },
    [getAccessToken, loadOrderTransactions, onPaymentSettled, orderId]
  );

  const openSnapForTransaction = useCallback(
    async (tx: TenantOrderPaymentTransactionPublic, pubClientKey?: string) => {
      if (!tx.snapToken) {
        setErrorMsg('Token Snap tidak tersedia. Gunakan tombol Salin Link Bayar.');
        return;
      }
      const keyToUse = (pubClientKey || tx.clientKey || clientKey || '').trim();
      if (!keyToUse) {
        setErrorMsg('Client Key publik Midtrans tidak tersedia.');
        return;
      }

      try {
        const snap = await loadMidtransSnapScript({
          environment: tx.environment || environment,
          clientKey: keyToUse,
        });
        snap.pay(tx.snapToken, {
          onSuccess: () => {
            setInfoMsg('Pembayaran selesai di Midtrans. Menyinkronkan ke piutang nota...');
            void handleSyncStatus(tx.externalOrderId, false);
          },
          onPending: () => {
            setInfoMsg(
              'Instruksi pembayaran telah dibuat. Klik "Cek Status" setelah pelanggan menyelesaikan transfer/QRIS.'
            );
            void handleSyncStatus(tx.externalOrderId, true);
          },
          onError: () => {
            setErrorMsg('Pembayaran di popup Midtrans gagal atau dibatalkan.');
            void handleSyncStatus(tx.externalOrderId, true);
          },
          onClose: () => {
            void handleSyncStatus(tx.externalOrderId, true);
          },
        });
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Gagal membuka popup Midtrans Snap. Silakan gunakan Salin Link Bayar.'
        );
      }
    },
    [clientKey, environment, handleSyncStatus]
  );

  const handleCreateCheckout = async (openPopupImmediately: boolean) => {
    setErrorMsg('');
    setInfoMsg('');

    if (sisaTagihan <= 0) {
      setErrorMsg('Nota ini sudah lunas.');
      return;
    }

    const amountNum = Math.round(Number(amountInput) || 0);
    const minAllowed = Math.min(1000, Math.round(sisaTagihan));
    if (amountNum < minAllowed) {
      setErrorMsg(`Nominal pembayaran minimal ${formatRupiah(minAllowed)}.`);
      return;
    }
    if (amountNum > Math.round(sisaTagihan)) {
      setErrorMsg(`Nominal melebihi sisa tagihan (${formatRupiah(sisaTagihan)}).`);
      return;
    }

    const stage: TenantOrderPaymentStage =
      amountNum >= Math.round(sisaTagihan)
        ? totalPaid > 0
          ? 'settlement'
          : 'full'
        : totalPaid > 0
          ? 'installment'
          : 'dp';

    setIsCreating(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const idemKey = `rec-${orderId}-${stage}-${amountNum}-${Date.now()}`;
      const res = await fetch('/api/tenant/order-payments/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-idempotency-key': idemKey,
        },
        body: JSON.stringify({
          orderId,
          amount: amountNum,
          paymentStage: stage,
          channelSource: 'receivables',
          idempotencyKey: idemKey,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as TenantOrderPaymentCheckoutResponse & {
        schemaNotReady?: boolean;
      };
      if (!res.ok) {
        if (json?.schemaNotReady) setSchemaNotReady(true);
        throw new Error(json?.error || `Gagal membuat transaksi Midtrans (HTTP ${res.status}).`);
      }

      const createdTx = json.transaction;
      setTransactions((prev) => {
        const filtered = prev.filter((t) => t.externalOrderId !== createdTx.externalOrderId);
        return [createdTx, ...filtered];
      });

      if (openPopupImmediately) {
        setInfoMsg(`Transaksi ${createdTx.externalOrderId} dibuat. Membuka Midtrans Snap...`);
        await openSnapForTransaction(createdTx, json.clientKey);
      } else {
        setInfoMsg(
          `Link bayar Midtrans (${formatRupiah(createdTx.amount)}) berhasil dibuat. Salin link untuk dikirim ke pelanggan.`
        );
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal membuat transaksi Midtrans.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleCopyLink = async (tx: TenantOrderPaymentTransactionPublic) => {
    if (!tx.redirectUrl) return;
    try {
      const shareText = `Link Pembayaran Midtrans (${STAGE_LABEL[tx.paymentStage]})\nNota: ${orderId}\nPelanggan: ${customerName}\nNominal: ${formatRupiah(tx.amount)}\nLink: ${tx.redirectUrl}`;
      await navigator.clipboard.writeText(shareText);
      setCopiedExtId(tx.externalOrderId);
      setInfoMsg('Pesan & link pembayaran Midtrans berhasil disalin ke clipboard.');
      window.setTimeout(() => {
        setCopiedExtId((curr) => (curr === tx.externalOrderId ? null : curr));
      }, 2500);
    } catch {
      setErrorMsg('Gagal menyalin ke clipboard.');
    }
  };

  const parsedAmount = Math.round(Number(amountInput) || 0);
  const dp50Amount = Math.max(1000, Math.round(sisaTagihan / 2));

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-100 bg-indigo-50/70 px-3 py-2 text-xs text-indigo-950">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheckIcon className="h-4 w-4 text-indigo-600 shrink-0" />
          <span>
            Pembayaran terverifikasi Midtrans otomatis tercatat sebagai <strong>Non-Tunai</strong>{' '}
            (tidak masuk Kas Laci Tunai).
          </span>
        </div>
        <span
          className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase shrink-0 ${
            environment === 'production'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-amber-50 text-amber-800 border-amber-200'
          }`}
        >
          {environment === 'production' ? 'Production' : 'Sandbox'}
        </span>
      </div>

      {schemaNotReady && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
          <ExclamationTriangleIcon className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Migrasi Fase C Belum Dijalankan</p>
            <p className="mt-0.5">
              Jalankan file{' '}
              <span className="font-mono font-semibold">
                supabase_stage3_23_tenant_order_payments_phase_c.sql
              </span>{' '}
              di Supabase SQL Editor terlebih dahulu.
            </p>
          </div>
        </div>
      )}

      {hasUnsavedPriceEdits && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Perubahan harga item di atas belum disimpan ke database. Nominal Midtrans mengacu pada
          tagihan resmi tersimpan di server.
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 flex items-center justify-between gap-2">
          <span className="break-words">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="font-semibold text-red-700 hover:underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {infoMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <CheckCircleIcon className="h-4 w-4 text-emerald-600 shrink-0" />
            <span className="break-words">{infoMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setInfoMsg('')}
            className="font-semibold text-emerald-700 hover:underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {sisaTagihan > 0 ? (
        <div className="rounded-lg border border-gray-200 bg-white p-3.5 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-6">
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Nominal Tagihan Online (DP / Cicilan / Pelunasan)
              </label>
              <input
                type="number"
                min={Math.min(1000, Math.round(sisaTagihan))}
                max={Math.round(sisaTagihan)}
                step={1000}
                disabled={isCreating || schemaNotReady}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="Masukkan nominal Rp"
                className="w-full p-2 border border-gray-300 rounded-md text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:bg-gray-100"
              />
            </div>
            <div className="md:col-span-6 flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={isCreating || schemaNotReady}
                onClick={() => setAmountInput(String(Math.round(sisaTagihan)))}
                className="px-2.5 py-2 rounded-md border border-cyan-200 bg-cyan-50 text-cyan-800 text-xs font-semibold hover:bg-cyan-100 disabled:opacity-50"
              >
                {totalPaid > 0 ? 'Pelunasan' : 'Penuh'} ({formatRupiah(sisaTagihan)})
              </button>
              {sisaTagihan >= 2000 && (
                <button
                  type="button"
                  disabled={isCreating || schemaNotReady}
                  onClick={() => setAmountInput(String(dp50Amount))}
                  className="px-2.5 py-2 rounded-md border border-gray-200 bg-gray-50 text-gray-700 text-xs font-semibold hover:bg-gray-100 disabled:opacity-50"
                >
                  DP 50% ({formatRupiah(dp50Amount)})
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={isCreating || schemaNotReady || parsedAmount <= 0 || parsedAmount > Math.round(sisaTagihan)}
              onClick={() => void handleCreateCheckout(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-50"
            >
              <QrCodeIcon className="h-4 w-4" />
              <span>{isCreating ? 'Membuat Transaksi...' : 'Bayar Sekarang (Midtrans Snap)'}</span>
            </button>

            <button
              type="button"
              disabled={isCreating || schemaNotReady || parsedAmount <= 0 || parsedAmount > Math.round(sisaTagihan)}
              onClick={() => void handleCreateCheckout(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-800 text-xs font-semibold hover:bg-indigo-100 disabled:opacity-50"
            >
              <ClipboardIcon className="h-3.5 w-3.5" />
              <span>Buat Link Bayar Saja</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
          Tagihan nota ini sudah Lunas.
        </div>
      )}

      {/* Riwayat Transaksi Midtrans Nota Ini */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h5 className="text-xs font-bold text-gray-700">
            Riwayat Transaksi Midtrans Nota Ini ({transactions.length})
          </h5>
          <button
            type="button"
            disabled={isLoadingHistory}
            onClick={() => void loadOrderTransactions()}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-600 hover:text-gray-900 disabled:opacity-50"
          >
            <ArrowPathIcon className={`h-3.5 w-3.5 ${isLoadingHistory ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>

        {isLoadingHistory ? (
          <p className="text-xs text-gray-500 py-2">Memuat transaksi Midtrans...</p>
        ) : transactions.length === 0 ? (
          <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5">
            Belum ada link/transaksi Midtrans untuk nota ini.
          </p>
        ) : (
          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {transactions.map((tx) => {
              const badge = STATUS_BADGE[tx.status] || STATUS_BADGE.pending;
              const isActionable = tx.status === 'pending' || tx.status === 'initiated';
              const safeRedirect = isSafeMidtransRedirectUrl(tx.redirectUrl) ? tx.redirectUrl : null;
              return (
                <div
                  key={tx.id || tx.externalOrderId}
                  className="rounded-lg border border-gray-200 bg-gray-50/80 p-2.5 text-xs space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="font-bold text-gray-900">{formatRupiah(tx.amount)}</span>
                      <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 text-[10px] font-semibold text-gray-700">
                        {STAGE_LABEL[tx.paymentStage]}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <span className="text-[11px] text-gray-500">
                      {formatDateTimeShort(tx.createdAt)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
                    <span className="font-mono truncate max-w-[260px]" title={tx.externalOrderId}>
                      {tx.externalOrderId}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isActionable && tx.snapToken && (
                        <button
                          type="button"
                          onClick={() => void openSnapForTransaction(tx)}
                          className="px-2 py-1 rounded bg-indigo-600 text-white font-semibold hover:bg-indigo-700"
                        >
                          Buka Snap
                        </button>
                      )}
                      {isActionable && safeRedirect && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleCopyLink(tx)}
                            className="px-2 py-1 rounded border border-gray-300 bg-white text-gray-700 font-semibold hover:bg-gray-100"
                          >
                            {copiedExtId === tx.externalOrderId ? 'Tersalin!' : 'Salin Link'}
                          </button>
                          <a
                            href={safeRedirect}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2 py-1 rounded border border-gray-300 bg-white text-gray-700 font-semibold hover:bg-gray-100"
                          >
                            Buka Link
                          </a>
                        </>
                      )}
                      {tx.status !== 'settled' && (
                        <button
                          type="button"
                          disabled={syncingExtId === tx.externalOrderId}
                          onClick={() => void handleSyncStatus(tx.externalOrderId, false)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-300 bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100 disabled:opacity-50"
                        >
                          <ArrowPathIcon
                            className={`h-3 w-3 ${
                              syncingExtId === tx.externalOrderId ? 'animate-spin' : ''
                            }`}
                          />
                          <span>
                            {syncingExtId === tx.externalOrderId ? 'Mengecek...' : 'Cek Status'}
                          </span>
                        </button>
                      )}
                    </div>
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

export default TenantOrderMidtransPanel;
