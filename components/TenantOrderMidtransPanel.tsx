import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS,
  TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS,
  calculateCustomerMidtransSurcharge,
  getTenantMidtransMethodLabel,
  type TenantMidtransEnvironment,
  type TenantMidtransFeeConfig,
  type TenantMidtransPaymentMethodCode,
  type TenantOrderPaymentCheckoutResponse,
  type TenantOrderPaymentListResponse,
  type TenantOrderPaymentStage,
  type TenantOrderPaymentStatus,
  type TenantOrderPaymentSyncResponse,
  type TenantOrderPaymentTransactionPublic,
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
  allowedPaymentMethods?: TenantMidtransPaymentMethodCode[];
  feeConfig?: TenantMidtransFeeConfig;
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
  allowedPaymentMethods,
  feeConfig,
  hasUnsavedPriceEdits = false,
  getAccessToken,
  onPaymentSettled,
}) => {
  const availableChannels = useMemo(() => {
    const allowedSet = new Set<TenantMidtransPaymentMethodCode>(
      Array.isArray(allowedPaymentMethods) && allowedPaymentMethods.length > 0
        ? allowedPaymentMethods
        : DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS
    );
    const filtered = TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS.filter((opt) =>
      allowedSet.has(opt.code)
    );
    return filtered.length > 0 ? filtered : [...TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS];
  }, [allowedPaymentMethods]);

  const [selectedChannel, setSelectedChannel] = useState<TenantMidtransPaymentMethodCode>(
    () => availableChannels[0]?.code || 'qris'
  );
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

  useEffect(() => {
    if (!availableChannels.some((ch) => ch.code === selectedChannel)) {
      setSelectedChannel(availableChannels[0]?.code || 'qris');
    }
  }, [availableChannels, selectedChannel]);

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
        throw new Error(
          json?.error || 'Riwayat transaksi pembayaran online belum dapat dimuat saat ini. Silakan coba lagi.'
        );
      }
      setSchemaNotReady(Boolean(json.schemaNotReady));
      setTransactions(Array.isArray(json.transactions) ? json.transactions : []);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Riwayat transaksi pembayaran online belum dapat dimuat saat ini.'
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
        if (!token) throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');

        const res = await fetch(
          `/api/tenant/order-payments/${encodeURIComponent(externalOrderId)}/sync`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const json = (await res.json().catch(() => ({}))) as TenantOrderPaymentSyncResponse;
        if (!res.ok) {
          throw new Error(
            json?.error || 'Status pembayaran belum dapat diperbarui saat ini. Silakan coba beberapa saat lagi.'
          );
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

        setInfoMsg(json.message || 'Status pembayaran online berhasil diperbarui.');
        if (json.settled) {
          await onPaymentSettled(orderId);
          await loadOrderTransactions();
        }
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Status pembayaran belum dapat diperbarui saat ini. Silakan coba lagi.'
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
        setErrorMsg('Popup pembayaran belum tersedia untuk transaksi ini. Silakan gunakan tombol Salin Link.');
        return;
      }
      const keyToUse = (pubClientKey || tx.clientKey || clientKey || '').trim();
      if (!keyToUse) {
        setErrorMsg('Popup pembayaran belum dapat dibuka saat ini. Silakan gunakan tombol Salin Link.');
        return;
      }

      try {
        const snap = await loadMidtransSnapScript({
          environment: tx.environment || environment,
          clientKey: keyToUse,
        });
        snap.pay(tx.snapToken, {
          onSuccess: () => {
            setInfoMsg('Pembayaran selesai. Sedang memperbarui status piutang nota...');
            void handleSyncStatus(tx.externalOrderId, false);
          },
          onPending: () => {
            setInfoMsg(
              'Instruksi pembayaran telah dibuat. Klik "Cek Status" setelah pelanggan menyelesaikan pembayaran.'
            );
            void handleSyncStatus(tx.externalOrderId, true);
          },
          onError: () => {
            setErrorMsg('Pembayaran di jendela pembayaran gagal atau dibatalkan.');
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
            : 'Popup pembayaran sedang tidak dapat dibuka. Silakan gunakan tombol Salin Link.'
        );
      }
    },
    [clientKey, environment, handleSyncStatus]
  );

  const parsedAmount = Math.round(Number(amountInput) || 0);
  const dp50Amount = Math.max(1000, Math.round(sisaTagihan / 2));

  const surchargePreview = useMemo(
    () =>
      calculateCustomerMidtransSurcharge({
        principalAmount: parsedAmount > 0 ? parsedAmount : 0,
        selectedChannel,
        feeConfig,
      }),
    [parsedAmount, selectedChannel, feeConfig]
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
      setErrorMsg(`Nominal pokok pembayaran minimal ${formatRupiah(minAllowed)}.`);
      return;
    }
    if (amountNum > Math.round(sisaTagihan)) {
      setErrorMsg(`Nominal pokok melebihi sisa tagihan (${formatRupiah(sisaTagihan)}).`);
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
      if (!token) throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');

      const idemKey = `rec-${orderId}-${stage}-${selectedChannel}-${amountNum}-${Date.now()}`;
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
          selectedChannel,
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
        throw new Error(
          json?.error || 'Link pembayaran online belum dapat dibuat saat ini. Silakan coba lagi.'
        );
      }

      const createdTx = json.transaction;
      setTransactions((prev) => {
        const filtered = prev.filter((t) => t.externalOrderId !== createdTx.externalOrderId);
        return [createdTx, ...filtered];
      });

      const principalShown = createdTx.principalAmount ?? amountNum;
      const serviceFeeShown = createdTx.customerFeeAmount ?? 0;
      const channelLabel = getTenantMidtransMethodLabel(createdTx.selectedChannel || selectedChannel);

      if (openPopupImmediately) {
        setInfoMsg(
          serviceFeeShown > 0
            ? `Transaksi ${channelLabel} dibuat: Pokok ${formatRupiah(principalShown)} + Biaya Layanan Pembayaran ${formatRupiah(serviceFeeShown)} = Total ${formatRupiah(createdTx.amount)}. Membuka jendela pembayaran...`
            : `Transaksi ${channelLabel} sebesar ${formatRupiah(createdTx.amount)} dibuat. Membuka jendela pembayaran...`
        );
        await openSnapForTransaction(createdTx, json.clientKey);
      } else {
        setInfoMsg(
          serviceFeeShown > 0
            ? `Link pembayaran ${channelLabel} berhasil dibuat (Pokok ${formatRupiah(principalShown)} + Biaya Layanan Pembayaran ${formatRupiah(serviceFeeShown)} = Total ${formatRupiah(createdTx.amount)}). Klik Salin Link untuk mengirim rincian ke pelanggan.`
            : `Link pembayaran ${channelLabel} (${formatRupiah(createdTx.amount)}) berhasil dibuat. Klik Salin Link untuk dikirim ke pelanggan.`
        );
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Link pembayaran online belum dapat dibuat saat ini. Silakan coba lagi.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleCopyLink = async (tx: TenantOrderPaymentTransactionPublic) => {
    if (!tx.redirectUrl) return;
    try {
      const isCustomerBorne = tx.feeBorneBy === 'customer';
      const principalVal = isCustomerBorne ? tx.principalAmount ?? tx.amount : tx.amount;
      const serviceFeeVal = isCustomerBorne ? tx.customerFeeAmount ?? 0 : 0;
      const channelLabel = tx.selectedChannel
        ? getTenantMidtransMethodLabel(tx.selectedChannel)
        : '';

      const lines = [
        `Link Pembayaran Online (${STAGE_LABEL[tx.paymentStage]})`,
        `Nota: ${orderId}`,
        `Pelanggan: ${customerName}`,
        ...(channelLabel ? [`Kanal Pembayaran: ${channelLabel}`] : []),
        `Pokok Tagihan: ${formatRupiah(principalVal)}`,
        ...(serviceFeeVal > 0
          ? [
              `Biaya Layanan Pembayaran: ${formatRupiah(serviceFeeVal)}`,
              `Total Pembayaran: ${formatRupiah(tx.amount)}`,
              `(Total sudah termasuk Biaya Layanan Pembayaran sesuai kanal terpilih)`,
            ]
          : [`Total Pembayaran: ${formatRupiah(tx.amount)}`]),
        `Link Pembayaran: ${tx.redirectUrl}`,
      ];

      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedExtId(tx.externalOrderId);
      setInfoMsg('Pesan rincian tagihan & link pembayaran berhasil disalin ke clipboard.');
      window.setTimeout(() => {
        setCopiedExtId((curr) => (curr === tx.externalOrderId ? null : curr));
      }, 2500);
    } catch {
      setErrorMsg('Gagal menyalin pesan ke clipboard. Silakan salin link secara manual.');
    }
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-100 bg-indigo-50/70 px-3 py-2 text-xs text-indigo-950">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheckIcon className="h-4 w-4 text-indigo-600 shrink-0" />
          <span>
            Pembayaran online masuk <strong>Non-Tunai</strong> ke{' '}
            <strong>Saldo Midtrans (Gateway)</strong> sesuai <strong>Pokok Tagihan</strong> nota
            (terpisah dari Kas Laci Tunai); <strong>Biaya Layanan Pembayaran</strong> ditanggung
            pelanggan sesuai kanal terpilih.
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
            <p className="font-bold">Layanan Pembayaran Online Sedang Disiapkan</p>
            <p className="mt-0.5">
              Sistem pembayaran online sedang dalam tahap penyiapan pembaruan. Silakan gunakan tab
              Pembayaran Manual terlebih dahulu atau hubungi pengembang.
            </p>
          </div>
        </div>
      )}

      {hasUnsavedPriceEdits && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Perubahan harga item di atas belum disimpan. Nominal pembayaran online mengacu pada
          tagihan resmi yang sudah tersimpan.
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
            <div className="md:col-span-5">
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Pokok Tagihan Nota (DP / Cicilan / Pelunasan)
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

            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Kanal Pembayaran Pelanggan
              </label>
              <select
                value={selectedChannel}
                disabled={isCreating || schemaNotReady}
                onChange={(e) =>
                  setSelectedChannel(e.target.value as TenantMidtransPaymentMethodCode)
                }
                className="w-full p-2 border border-gray-300 bg-white rounded-md text-xs font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-gray-100"
              >
                {availableChannels.map((ch) => (
                  <option key={ch.code} value={ch.code}>
                    {ch.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3 flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={isCreating || schemaNotReady}
                onClick={() => setAmountInput(String(Math.round(sisaTagihan)))}
                className="px-2.5 py-2 rounded-md border border-cyan-200 bg-cyan-50 text-cyan-800 text-xs font-semibold hover:bg-cyan-100 disabled:opacity-50"
              >
                {totalPaid > 0 ? 'Pelunasan' : 'Penuh'}
              </button>
              {sisaTagihan >= 2000 && (
                <button
                  type="button"
                  disabled={isCreating || schemaNotReady}
                  onClick={() => setAmountInput(String(dp50Amount))}
                  className="px-2.5 py-2 rounded-md border border-gray-200 bg-gray-50 text-gray-700 text-xs font-semibold hover:bg-gray-100 disabled:opacity-50"
                >
                  DP 50%
                </button>
              )}
            </div>
          </div>

          {parsedAmount > 0 && (
            <div className="rounded-lg border border-indigo-100 bg-slate-50 px-3 py-2 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-gray-700">
                <span>Pokok Tagihan Nota</span>
                <span className="font-semibold text-gray-900">
                  {formatRupiah(surchargePreview.principalAmount)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-gray-700">
                <span>
                  Biaya Layanan Pembayaran ({getTenantMidtransMethodLabel(selectedChannel)})
                </span>
                <span className="font-semibold text-indigo-700">
                  +{formatRupiah(surchargePreview.customerFeeAmount)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-1 text-gray-900 font-bold">
                <span>Total Pembayaran Pelanggan</span>
                <span className="text-indigo-700">
                  {formatRupiah(surchargePreview.totalChargedAmount)}
                </span>
              </div>
              <p className="text-[11px] text-gray-500 pt-0.5">
                Halaman pembayaran terkunci ke kanal <strong>{getTenantMidtransMethodLabel(selectedChannel)}</strong>. Pemasukan Arus Kas &amp; pelunasan piutang tetap tercatat sebesar Pokok Tagihan ({formatRupiah(surchargePreview.principalAmount)}).
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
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
              const isCustomerBorne = tx.feeBorneBy === 'customer';
              const txPrincipal = isCustomerBorne ? tx.principalAmount ?? tx.amount : tx.amount;
              const txCustomerFee = isCustomerBorne ? tx.customerFeeAmount ?? 0 : 0;
              const channelDisplay = tx.selectedChannel
                ? getTenantMidtransMethodLabel(tx.selectedChannel)
                : tx.paymentType
                  ? tx.paymentType.replace(/_/g, ' ')
                  : null;
              return (
                <div
                  key={tx.id || tx.externalOrderId}
                  className="rounded-lg border border-gray-200 bg-gray-50/80 p-2.5 text-xs space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="font-bold text-gray-900">
                        {formatRupiah(isCustomerBorne ? txPrincipal : tx.amount)}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 text-[10px] font-semibold text-gray-700">
                        {STAGE_LABEL[tx.paymentStage]}
                      </span>
                      {channelDisplay && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-semibold text-indigo-800">
                          {channelDisplay}
                        </span>
                      )}
                      {tx.channelSource === 'public_cek_order' && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[10px] font-semibold text-sky-800">
                          Cek Order
                        </span>
                      )}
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

                  {isCustomerBorne ? (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md bg-indigo-50/70 border border-indigo-100 px-2 py-1 text-[11px] text-indigo-950">
                      <span>
                        Pokok: <strong>{formatRupiah(txPrincipal)}</strong>
                      </span>
                      <span className="text-indigo-300">•</span>
                      <span>
                        Biaya Layanan: <strong>+{formatRupiah(txCustomerFee)}</strong>
                      </span>
                      <span className="text-indigo-300">•</span>
                      <span className="text-indigo-900">
                        Total Bayar: <strong>{formatRupiah(tx.amount)}</strong>
                      </span>
                    </div>
                  ) : (
                    tx.status === 'settled' && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md bg-emerald-50/80 border border-emerald-100 px-2 py-1 text-[11px] text-emerald-950">
                        <span>
                          Kotor: <strong>{formatRupiah(tx.amount)}</strong>
                        </span>
                        <span className="text-emerald-300">•</span>
                        <span className="text-rose-700">
                          Fee Midtrans: <strong>-{formatRupiah(tx.feeAmount || 0)}</strong>
                        </span>
                        <span className="text-emerald-300">•</span>
                        <span className="text-emerald-800">
                          Bersih:{' '}
                          <strong>
                            {formatRupiah(
                              tx.netAmount ?? Math.max(0, tx.amount - (tx.feeAmount || 0))
                            )}
                          </strong>
                        </span>
                      </div>
                    )
                  )}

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
