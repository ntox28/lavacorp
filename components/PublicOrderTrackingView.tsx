import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  MagnifyingGlassIcon,
  CalendarDaysIcon,
  ChatBubbleLeftRightIcon,
  PinIcon,
  ShieldCheckIcon,
  DocumentTextIcon,
  PrinterIcon,
  CubeIcon,
  TruckIcon,
  CreditCardIcon,
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  LockClosedIcon,
} from '@/components/Icons';
import LoginBackgroundShell from '@/components/LoginBackgroundShell';
import type { LoginBackgroundConfig } from '../shared/loginBackgroundConfig';
import {
  DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS,
  TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS,
  calculateCustomerMidtransSurcharge,
  getTenantMidtransMethodLabel,
  type PublicCekOrderOnlinePaymentInfo,
  type PublicCekOrderOrderPaymentSummary,
  type PublicCekOrderPaymentCheckoutResponse,
  type PublicCekOrderPaymentSyncResponse,
  type PublicCekOrderPaymentTransaction,
  type TenantMidtransPaymentMethodCode,
} from '../shared/tenantAiTypes';
import {
  isSafeMidtransRedirectUrl,
  loadMidtransSnapScript,
} from '../src/utils/midtransSnap';

const PRIMARY_CEK_ORDER_REDIRECT_URL = 'https://nalamedia.com/cek-order';
const FALLBACK_CEK_ORDER_REDIRECT_URL = 'https://app.nalamedia.com/register';

const CLIENT_FORBIDDEN_ERROR_PATTERNS = [
  /developer/i,
  /pengembang/i,
  /database/i,
  /\bsql\b/i,
  /supabase/i,
  /postgrest/i,
  /\bpgrst\d*/i,
  /\bschema\b/i,
  /\btable\b/i,
  /\brpc\b/i,
  /server\s*key/i,
  /client\s*key/i,
  /\b(401|403|404|409|422|500|502|503|504)\b/,
  /failed\s+to\s+fetch/i,
  /network\s*error/i,
  /load\s+failed/i,
  /typeerror|syntaxerror|referenceerror/i,
  /unexpected\s+token/i,
  /json/i,
];

const sanitizeCustomerUiError = (raw: unknown, fallback: string): string => {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text || text.length > 260) return fallback;
  if (CLIENT_FORBIDDEN_ERROR_PATTERNS.some((pattern) => pattern.test(text))) {
    return fallback;
  }
  return text;
};

const resolveStandaloneRedirectUrl = (): string | null => {
  if (typeof window === 'undefined') return PRIMARY_CEK_ORDER_REDIRECT_URL;
  const host = (window.location.hostname || '').toLowerCase();
  const normalizedPath = (window.location.pathname || '/').replace(/\/+$/, '').toLowerCase() || '/';

  const isPrimaryHost = host === 'nalamedia.com' || host === 'www.nalamedia.com';
  const isPrimaryPath = normalizedPath === '/cek-order' || normalizedPath.startsWith('/cek-order/');
  if (isPrimaryHost && isPrimaryPath) {
    return FALLBACK_CEK_ORDER_REDIRECT_URL;
  }

  if (host === 'app.nalamedia.com' && normalizedPath === '/register') {
    return null;
  }

  return PRIMARY_CEK_ORDER_REDIRECT_URL;
};

const readInitialLinkParams = (): { toko: string; inv: string; hasValidLink: boolean } => {
  if (typeof window === 'undefined') {
    return { toko: '', inv: '', hasValidLink: false };
  }
  const params = new URLSearchParams(window.location.search);
  const toko = (params.get('toko') || params.get('slug') || '').trim();
  const inv = (params.get('inv') || params.get('nota') || '').trim();
  return {
    toko,
    inv,
    hasValidLink: Boolean(toko && inv),
  };
};

interface TrackingStoreInfo {
  slug?: string;
  name?: string;
  branch_name?: string | null;
  short_title?: string;
  slogan?: string;
  logo_url?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  whatsapp_url?: string | null;
  address?: string | null;
  open_hours?: string | null;
}

interface TrackingOrderItem {
  product_name?: string;
  category?: string;
  unit_type?: string;
  description?: string;
  finishing?: string;
  length?: number | null;
  width?: number | null;
  qty?: number;
  price?: number;
  total?: number;
}

interface TrackingOrderInfo {
  invoice_number: string;
  customer_name_masked: string;
  order_date?: string;
  delivery_date?: string | null;
  status: string;
  status_label: string;
  status_description: string;
  status_step: number;
  total_steps: number;
  is_completed: boolean;
  payment_status: string;
  payment_status_label: string;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  item_summary: string;
  summary?: string;
  item_count: number;
  items: TrackingOrderItem[];
}

interface TrackingResponse {
  found: boolean;
  code: string;
  message: string;
  order: TrackingOrderInfo | null;
  store: TrackingStoreInfo | null;
  online_payment?: PublicCekOrderOnlinePaymentInfo | null;
}

interface PublicOrderTrackingViewProps {
  loginBackground?: LoginBackgroundConfig | null;
}

const ClockStepIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={`h-6 w-6 ${className || ''}`}
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z"
    />
  </svg>
);

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(val);

const formatIndonesianDate = (dateStr?: string | null) => {
  if (!dateStr) return '-';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(d);
  } catch {
    return dateStr;
  }
};

const PRODUCTION_STEPS = [
  {
    step: 1,
    code: '01',
    label: 'Belum Diproses',
    hint: 'Order dicatat',
    Icon: DocumentTextIcon,
  },
  {
    step: 2,
    code: '02',
    label: 'Dalam Antrian',
    hint: 'Menunggu cetak',
    Icon: ClockStepIcon,
  },
  {
    step: 3,
    code: '03',
    label: 'Proses Cetak',
    hint: 'Cetak & finishing',
    Icon: PrinterIcon,
  },
  {
    step: 4,
    code: '04',
    label: 'Siap Ambil',
    hint: 'Selesai dikerjakan',
    Icon: CubeIcon,
  },
  {
    step: 5,
    code: '05',
    label: 'Telah Dikirim',
    hint: 'Diterima pelanggan',
    Icon: TruckIcon,
  },
];

export const PublicOrderTrackingView: React.FC<PublicOrderTrackingViewProps> = ({
  loginBackground,
}) => {
  const initialLink = useMemo(() => readInitialLinkParams(), []);
  const [storeIdentifier] = useState(initialLink.toko);
  const [invoiceNumber] = useState(initialLink.inv);
  const hasValidLink = initialLink.hasValidLink;
  const standaloneRedirectTarget = useMemo(
    () => (hasValidLink ? null : resolveStandaloneRedirectUrl()),
    [hasValidLink]
  );

  const [phoneLast4, setPhoneLast4] = useState('');
  const [verifiedPhoneLast4, setVerifiedPhoneLast4] = useState('');
  const [isPhoneLocked, setIsPhoneLocked] = useState(true);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [trackingData, setTrackingData] = useState<TrackingResponse | null>(null);

  // State khusus Jalur 1 — Pembayaran Otomatis Midtrans
  const [onlinePayment, setOnlinePayment] = useState<PublicCekOrderOnlinePaymentInfo | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<TenantMidtransPaymentMethodCode>('qris');
  const [isCreatingPayment, setIsCreatingPayment] = useState(false);
  const [isSyncingPayment, setIsSyncingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentInfo, setPaymentInfo] = useState<string | null>(null);
  const [paymentSettledBanner, setPaymentSettledBanner] = useState<string | null>(null);

  const phoneInputRef = useRef<HTMLInputElement>(null);

  // Jalur 2 (Mandiri = OFF): redirect anti-loop keluar ke nalamedia.com/cek-order (fallback app.nalamedia.com/register)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!hasValidLink) {
      document.title = 'Mengalihkan...';
      if (standaloneRedirectTarget) {
        window.location.replace(standaloneRedirectTarget);
      }
      return;
    }

    document.title = 'Cek Status & Riwayat Pesanan';
    const focusTimer = window.setTimeout(() => {
      setIsPhoneLocked(false);
      phoneInputRef.current?.focus();
    }, 150);

    return () => window.clearTimeout(focusTimer);
  }, [hasValidLink, standaloneRedirectTarget]);

  const availableChannels = useMemo(() => {
    const allowedCodes =
      onlinePayment?.allowedPaymentMethods && onlinePayment.allowedPaymentMethods.length > 0
        ? onlinePayment.allowedPaymentMethods
        : DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS;
    const allowedSet = new Set<TenantMidtransPaymentMethodCode>(allowedCodes);
    const filtered = TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS.filter((opt) =>
      allowedSet.has(opt.code)
    );
    return filtered.length > 0 ? filtered : [...TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS];
  }, [onlinePayment?.allowedPaymentMethods]);

  useEffect(() => {
    if (!availableChannels.some((ch) => ch.code === selectedChannel)) {
      setSelectedChannel(availableChannels[0]?.code || 'qris');
    }
  }, [availableChannels, selectedChannel]);

  const applyOrderSummaryUpdate = useCallback((summary?: PublicCekOrderOrderPaymentSummary) => {
    if (!summary) return;
    setTrackingData((prev) => {
      if (!prev || !prev.order) return prev;
      return {
        ...prev,
        order: {
          ...prev.order,
          total_amount: summary.totalAmount,
          paid_amount: summary.paidAmount,
          remaining_amount: summary.remainingAmount,
          payment_status: summary.paymentStatus,
          payment_status_label: summary.paymentStatusLabel,
        },
      };
    });
  }, []);

  const handleTrack = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!hasValidLink) return;

    const cleanStore = storeIdentifier.trim();
    const cleanInv = invoiceNumber.trim();
    const cleanPhone = phoneLast4.trim();

    if (!cleanStore || !cleanInv || !/^\d{4}$/.test(cleanPhone)) {
      setErrorMessage('Mohon masukkan tepat 4 digit terakhir nomor HP pelanggan yang terdaftar.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setPaymentError(null);
    setPaymentInfo(null);
    setPaymentSettledBanner(null);

    try {
      const res = await fetch('/api/public/track-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storeIdentifier: cleanStore,
          invoiceNumber: cleanInv,
          phoneLast4: cleanPhone,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as TrackingResponse;
      if (!res.ok) {
        setErrorMessage(
          sanitizeCustomerUiError(
            data?.message,
            'Layanan pelacakan pesanan sedang sibuk. Silakan coba beberapa saat lagi.'
          )
        );
        setTrackingData(null);
        setOnlinePayment(null);
        return;
      }

      setTrackingData(data);
      if (!data.found) {
        setOnlinePayment(null);
        setVerifiedPhoneLast4('');
        setErrorMessage(
          sanitizeCustomerUiError(
            data.message,
            'Data pesanan tidak ditemukan. Periksa kembali 4 digit terakhir nomor HP Anda.'
          )
        );
      } else {
        setVerifiedPhoneLast4(cleanPhone);
        const payInfo = data.online_payment || null;
        setOnlinePayment(payInfo);
        if (payInfo?.available) {
          const activeChannel = payInfo.activeTransaction?.selectedChannel;
          if (activeChannel && payInfo.allowedPaymentMethods.includes(activeChannel)) {
            setSelectedChannel(activeChannel);
          } else if (payInfo.allowedPaymentMethods.length > 0) {
            setSelectedChannel(payInfo.allowedPaymentMethods[0]);
          }
        }
        if (data.store?.name) {
          document.title = `Cek Order - ${data.store.name}`;
        }
      }
    } catch {
      setErrorMessage('Koneksi internet sedang terganggu. Silakan periksa jaringan Anda dan coba lagi.');
      setTrackingData(null);
      setOnlinePayment(null);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSyncPublicPayment = useCallback(
    async (externalOrderId: string, quiet = false) => {
      if (!externalOrderId || !verifiedPhoneLast4) return;
      setIsSyncingPayment(true);
      if (!quiet) {
        setPaymentError(null);
        setPaymentInfo(null);
      }
      try {
        const res = await fetch('/api/public/cek-order/payment-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            storeIdentifier: storeIdentifier.trim(),
            invoiceNumber: invoiceNumber.trim(),
            phoneLast4: verifiedPhoneLast4,
            externalOrderId,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as PublicCekOrderPaymentSyncResponse;
        if (!res.ok || !json.ok) {
          if (!quiet) {
            setPaymentError(
              sanitizeCustomerUiError(
                json?.error,
                'Status pembayaran belum dapat diperiksa saat ini. Silakan coba beberapa saat lagi.'
              )
            );
          }
          return;
        }

        if (json.orderSummary) {
          applyOrderSummaryUpdate(json.orderSummary);
        }

        if (json.transaction) {
          const isStillActionable =
            json.transaction.status === 'pending' || json.transaction.status === 'initiated';
          setOnlinePayment((prev) =>
            prev
              ? {
                  ...prev,
                  activeTransaction: isStillActionable ? json.transaction : null,
                }
              : prev
          );
        }

        if (json.settled) {
          setPaymentError(null);
          setPaymentInfo(null);
          setPaymentSettledBanner(
            sanitizeCustomerUiError(
              json.message,
              'Pembayaran Anda telah terverifikasi lunas secara otomatis.'
            )
          );
        } else if (!quiet) {
          setPaymentInfo(
            sanitizeCustomerUiError(
              json.message,
              'Status pembayaran berhasil diperbarui.'
            )
          );
        }
      } catch {
        if (!quiet) {
          setPaymentError(
            'Koneksi sedang terganggu saat memeriksa status pembayaran. Silakan coba lagi.'
          );
        }
      } finally {
        setIsSyncingPayment(false);
      }
    },
    [applyOrderSummaryUpdate, invoiceNumber, storeIdentifier, verifiedPhoneLast4]
  );

  const openSnapCheckout = useCallback(
    async (tx: PublicCekOrderPaymentTransaction, env: 'sandbox' | 'production', pubClientKey: string) => {
      if (!tx.snapToken || !pubClientKey) {
        setPaymentError(
          'Jendela pembayaran otomatis belum dapat dibuka. Silakan gunakan tombol Buka Halaman Pembayaran di bawah.'
        );
        return;
      }

      try {
        const snap = await loadMidtransSnapScript({
          environment: env,
          clientKey: pubClientKey,
        });
        snap.pay(tx.snapToken, {
          onSuccess: () => {
            setPaymentError(null);
            setPaymentInfo('Pembayaran selesai. Sedang memverifikasi status nota secara otomatis...');
            void handleSyncPublicPayment(tx.externalOrderId, false);
          },
          onPending: () => {
            setPaymentError(null);
            setPaymentInfo(
              'Instruksi pembayaran sudah dibuat. Setelah menyelesaikan transfer/QRIS, klik "Cek Status Pembayaran".'
            );
            void handleSyncPublicPayment(tx.externalOrderId, true);
          },
          onError: () => {
            setPaymentError(
              'Pembayaran belum berhasil diproses. Anda dapat mencoba kembali atau memilih metode pembayaran lain.'
            );
            void handleSyncPublicPayment(tx.externalOrderId, true);
          },
          onClose: () => {
            void handleSyncPublicPayment(tx.externalOrderId, true);
          },
        });
      } catch {
        setPaymentError(
          'Jendela pembayaran sedang tidak dapat dibuka di browser ini. Silakan klik tombol Buka Halaman Pembayaran di bawah.'
        );
      }
    },
    [handleSyncPublicPayment]
  );

  const handleStartOnlinePayment = async () => {
    if (!onlinePayment?.available || !trackingData?.order || !verifiedPhoneLast4) return;
    const currentRemaining = Math.max(0, Math.round(Number(trackingData.order.remaining_amount || 0)));
    if (currentRemaining <= 0) {
      setPaymentInfo('Tagihan pesanan ini sudah lunas.');
      return;
    }

    setIsCreatingPayment(true);
    setPaymentError(null);
    setPaymentInfo(null);

    try {
      const idemKey = `cek-${invoiceNumber.trim()}-${selectedChannel}-${currentRemaining}-${Date.now()}`;
      const res = await fetch('/api/public/cek-order/payment-checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': idemKey,
        },
        body: JSON.stringify({
          storeIdentifier: storeIdentifier.trim(),
          invoiceNumber: invoiceNumber.trim(),
          phoneLast4: verifiedPhoneLast4,
          selectedChannel,
          idempotencyKey: idemKey,
        }),
      });

      const json = (await res.json().catch(() => ({}))) as PublicCekOrderPaymentCheckoutResponse;
      if (!res.ok || !json.ok || !json.transaction) {
        setPaymentError(
          sanitizeCustomerUiError(
            json?.error,
            'Pembayaran online belum dapat diproses saat ini. Silakan coba beberapa saat lagi atau hubungi toko.'
          )
        );
        return;
      }

      if (json.orderSummary) {
        applyOrderSummaryUpdate(json.orderSummary);
      }

      setOnlinePayment((prev) =>
        prev
          ? {
              ...prev,
              environment: json.environment,
              clientKey: json.clientKey,
              activeTransaction: json.transaction,
            }
          : prev
      );

      setPaymentInfo('Membuka halaman pembayaran otomatis...');
      await openSnapCheckout(json.transaction, json.environment, json.clientKey);
    } catch {
      setPaymentError(
        'Koneksi sedang terganggu saat menyiapkan pembayaran. Silakan periksa jaringan Anda dan coba lagi.'
      );
    } finally {
      setIsCreatingPayment(false);
    }
  };

  const handleLockOrderDetail = () => {
    setTrackingData(null);
    setOnlinePayment(null);
    setPhoneLast4('');
    setVerifiedPhoneLast4('');
    setErrorMessage(null);
    setPaymentError(null);
    setPaymentInfo(null);
    setPaymentSettledBanner(null);
    if (typeof document !== 'undefined') {
      document.title = 'Cek Status & Riwayat Pesanan';
    }
    window.setTimeout(() => {
      setIsPhoneLocked(false);
      phoneInputRef.current?.focus();
    }, 100);
  };

  const store = trackingData?.store;
  const order = trackingData?.order;
  const hasResult = Boolean(trackingData && trackingData.found && order);
  const currentStep = Math.min(Math.max(Number(order?.status_step || 1), 1), 5);
  const totalSteps = Number(order?.total_steps || 5);
  const orderItems = Array.isArray(order?.items) ? order.items : [];
  const remainingAmountRounded = Math.max(0, Math.round(Number(order?.remaining_amount || 0)));

  const surchargePreview = useMemo(
    () =>
      calculateCustomerMidtransSurcharge({
        principalAmount: remainingAmountRounded,
        selectedChannel,
        feeConfig: onlinePayment?.feeConfig,
      }),
    [remainingAmountRounded, selectedChannel, onlinePayment?.feeConfig]
  );

  const activeTx = onlinePayment?.activeTransaction || null;
  const isActiveTxMatchingCurrentSelection = Boolean(
    activeTx &&
      (activeTx.status === 'pending' || activeTx.status === 'initiated') &&
      activeTx.selectedChannel === selectedChannel &&
      activeTx.principalAmount === remainingAmountRounded
  );
  const safeActiveRedirectUrl =
    activeTx && isSafeMidtransRedirectUrl(activeTx.redirectUrl) ? activeTx.redirectUrl : null;

  // Jalur 2 (Mandiri = OFF): tampilkan layar pengalihan bersih tanpa form pencarian mandiri
  if (!hasValidLink) {
    const fallbackHref = standaloneRedirectTarget || FALLBACK_CEK_ORDER_REDIRECT_URL;
    return (
      <LoginBackgroundShell loginBackground={loginBackground}>
        {({ hasBackgroundImage }) => (
          <div className="w-full max-w-md mx-auto py-8 px-4">
            <div
              className={`bg-white text-slate-900 rounded-2xl p-6 sm:p-8 text-center space-y-4 ${
                hasBackgroundImage
                  ? 'shadow-2xl border border-white/80'
                  : 'shadow-lg border border-slate-200'
              }`}
            >
              <div className="h-11 w-11 rounded-full bg-pink-50 border border-pink-200 text-pink-600 flex items-center justify-center mx-auto">
                <ArrowPathIcon className="h-5 w-5 animate-spin" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-lg font-bold text-slate-900">Mengalihkan Halaman...</h1>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Halaman cek pesanan hanya dapat dibuka melalui tautan resmi yang dikirim oleh toko.
                </p>
              </div>
              <a
                href={fallbackHref}
                className="inline-flex items-center justify-center w-full py-2.5 px-4 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs sm:text-sm font-semibold transition-colors"
              >
                Lanjutkan Sekarang
              </a>
            </div>
          </div>
        )}
      </LoginBackgroundShell>
    );
  }

  return (
    <LoginBackgroundShell loginBackground={loginBackground}>
      {({ hasBackgroundImage }) => (
        <div
          className={`w-full mx-auto space-y-5 py-6 px-3 sm:px-4 ${
            hasResult ? 'max-w-3xl' : 'max-w-xl'
          }`}
        >
          <div
            className={`bg-white text-slate-900 rounded-2xl p-5 sm:p-8 space-y-6 ${
              hasBackgroundImage
                ? 'shadow-2xl border border-white/80'
                : 'shadow-lg border border-slate-200'
            }`}
          >
            {hasResult && store && (
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-slate-200/80 pb-4 gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  {store.logo_url ? (
                    <img
                      src={store.logo_url}
                      alt={store.name || 'Toko'}
                      className="h-12 w-12 object-contain rounded-xl border border-slate-200 bg-slate-50 p-1 flex-shrink-0"
                    />
                  ) : (
                    <div className="h-12 w-12 rounded-xl bg-pink-50 border border-pink-200 flex items-center justify-center text-pink-600 font-bold text-lg flex-shrink-0">
                      {(store.name || 'T').charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                      {store.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      {store.branch_name && (
                        <span className="font-semibold text-pink-600">
                          Cabang: {store.branch_name}
                        </span>
                      )}
                      {store.slogan && (
                        <span className="text-slate-500 truncate">{store.slogan}</span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLockOrderDetail}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-pink-700 hover:text-pink-900 bg-pink-50 hover:bg-pink-100 border border-pink-200 px-3.5 py-2 rounded-xl transition-colors flex-shrink-0"
                >
                  <LockClosedIcon className="h-3.5 w-3.5" />
                  <span>Tutup Detail</span>
                </button>
              </div>
            )}

            {!hasResult && (
              <div className="space-y-5">
                <div className="border-b border-slate-100 pb-4">
                  <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
                    <ShieldCheckIcon className="h-6 w-6 text-pink-600 flex-shrink-0" />
                    <span>Cek Status &amp; Pembayaran Pesanan</span>
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Masukkan 4 digit terakhir nomor HP Anda untuk memverifikasi dan membuka status
                    pesanan secara real-time.
                  </p>
                </div>

                <form
                  onSubmit={handleTrack}
                  className="space-y-4"
                  autoComplete="off"
                  data-form-type="other"
                >
                  <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Target Toko &amp; Nota
                      </span>
                      <span className="text-xs sm:text-sm font-bold text-slate-800 block mt-0.5 truncate">
                        {storeIdentifier} / <span className="uppercase">{invoiceNumber}</span>
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex-shrink-0">
                      Tautan Aktif
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      4 Digit Terakhir No. HP Pelanggan
                    </label>
                    <input
                      ref={phoneInputRef}
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      readOnly={isPhoneLocked}
                      data-lpignore="true"
                      data-1p-ignore="true"
                      data-form-type="other"
                      name="digits_pin_verify_only"
                      id="digits_pin_verify_only"
                      value={phoneLast4}
                      onPointerDown={() => setIsPhoneLocked(false)}
                      onFocus={() => setIsPhoneLocked(false)}
                      onChange={(e) =>
                        setPhoneLast4(e.target.value.replace(/\D/g, '').slice(0, 4))
                      }
                      placeholder="••••"
                      className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 text-lg tracking-[0.55em] text-center font-bold focus:outline-none focus:border-pink-600 focus:ring-1 focus:ring-pink-600"
                      required
                    />
                    <p className="text-[11px] text-slate-500 mt-1.5 text-center">
                      Masukkan 4 digit nomor HP yang terdaftar pada nota pesanan Anda.
                    </p>
                  </div>

                  {errorMessage && (
                    <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-1.5">
                      <p className="font-semibold">{errorMessage}</p>
                      <p className="text-[11px] font-medium text-rose-900 pt-1.5 border-t border-rose-200/70 leading-relaxed">
                        Jika verifikasi gagal, silakan hubungi admin toko untuk memastikan 4 digit
                        terakhir nomor HP yang terdaftar pada nota pesanan Anda.
                      </p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <MagnifyingGlassIcon className="h-4 w-4" />
                    <span>{isLoading ? 'Memverifikasi Pesanan...' : 'Lihat Detail Pesanan'}</span>
                  </button>
                </form>
              </div>
            )}

            {hasResult && order && (
              <div className="space-y-6">
                {/* 1. Blok Progres Produksi Real-time (5 Langkah dengan Ikon Lingkaran Berurutan) */}
                <section className="rounded-2xl border border-pink-200/80 bg-gradient-to-br from-pink-50/60 via-white to-slate-50/70 p-4 sm:p-5 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-pink-100 pb-3.5">
                    <div>
                      <span className="text-[11px] font-bold text-pink-600 uppercase tracking-wider">
                        Progres Produksi Real-time
                      </span>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="inline-block h-2.5 w-2.5 rounded-full bg-pink-600 animate-pulse flex-shrink-0" />
                        <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                          {order.status_label}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {order.status_description}
                      </p>
                    </div>
                    <span className="self-start sm:self-center text-xs font-bold px-3 py-1.5 rounded-full bg-pink-600 text-white shadow-sm flex-shrink-0">
                      Tahap 0{currentStep} / 0{totalSteps}
                    </span>
                  </div>

                  {/* Stepper Desktop / Tablet (Horizontal Ikon Lingkaran Berurutan) */}
                  <div className="hidden sm:grid grid-cols-5 gap-2 relative pt-1">
                    {PRODUCTION_STEPS.map((st, index) => {
                      const StepIcon = st.Icon;
                      const isReached = currentStep >= st.step;
                      const isCurrent = currentStep === st.step;
                      const isPast = currentStep > st.step;
                      const isNextReached = currentStep >= st.step + 1;

                      return (
                        <div key={st.step} className="relative flex flex-col items-center text-center">
                          {index < PRODUCTION_STEPS.length - 1 && (
                            <div
                              aria-hidden="true"
                              className={`absolute top-5 left-1/2 w-full h-0.5 transition-colors ${
                                isNextReached ? 'bg-pink-500' : 'bg-slate-200'
                              }`}
                            />
                          )}
                          <div
                            className={`relative z-10 h-11 w-11 rounded-full flex items-center justify-center transition-all ${
                              isCurrent
                                ? 'bg-pink-600 text-white border-2 border-pink-600 ring-4 ring-pink-100 shadow-md shadow-pink-600/25 scale-105'
                                : isPast
                                ? 'bg-pink-50 text-pink-600 border-2 border-pink-500'
                                : 'bg-white text-slate-400 border-2 border-slate-200'
                            }`}
                          >
                            <StepIcon className="h-5 w-5" />
                          </div>
                          <div className="mt-2.5 space-y-0.5 px-1">
                            <span
                              className={`inline-block text-[10px] font-bold tracking-wider px-1.5 py-0.5 rounded ${
                                isCurrent
                                  ? 'bg-pink-100 text-pink-700'
                                  : isReached
                                  ? 'text-pink-600'
                                  : 'text-slate-400'
                              }`}
                            >
                              {st.code}
                            </span>
                            <p
                              className={`text-xs leading-tight ${
                                isCurrent
                                  ? 'font-bold text-pink-700'
                                  : isReached
                                  ? 'font-semibold text-slate-800'
                                  : 'font-medium text-slate-400'
                              }`}
                            >
                              {st.label}
                            </p>
                            <p
                              className={`text-[10px] leading-snug ${
                                isCurrent
                                  ? 'text-slate-700 font-medium'
                                  : isReached
                                  ? 'text-slate-500'
                                  : 'text-slate-400'
                              }`}
                            >
                              {st.hint}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Stepper Mobile (Timeline Vertikal Rapi dengan Ikon Lingkaran) */}
                  <div className="sm:hidden space-y-3">
                    {PRODUCTION_STEPS.map((st, index) => {
                      const StepIcon = st.Icon;
                      const isReached = currentStep >= st.step;
                      const isCurrent = currentStep === st.step;
                      const isPast = currentStep > st.step;

                      return (
                        <div key={st.step} className="relative flex items-start gap-3">
                          {index < PRODUCTION_STEPS.length - 1 && (
                            <div
                              aria-hidden="true"
                              className={`absolute left-4 top-9 bottom-[-12px] w-0.5 ${
                                isPast ? 'bg-pink-500' : 'bg-slate-200'
                              }`}
                            />
                          )}
                          <div
                            className={`relative z-10 h-8 w-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                              isCurrent
                                ? 'bg-pink-600 text-white ring-4 ring-pink-100 shadow-sm'
                                : isPast
                                ? 'bg-pink-50 text-pink-600 border border-pink-400'
                                : 'bg-white text-slate-400 border border-slate-200'
                            }`}
                          >
                            <StepIcon className="h-4 w-4" />
                          </div>
                          <div
                            className={`flex-1 flex items-center justify-between gap-2 py-1 px-2.5 rounded-lg ${
                              isCurrent ? 'bg-pink-50 border border-pink-200/80' : ''
                            }`}
                          >
                            <div>
                              <p
                                className={`text-xs ${
                                  isCurrent
                                    ? 'font-bold text-pink-700'
                                    : isReached
                                    ? 'font-semibold text-slate-800'
                                    : 'font-medium text-slate-400'
                                }`}
                              >
                                {st.code} · {st.label}
                              </p>
                              <p className="text-[11px] text-slate-500">{st.hint}</p>
                            </div>
                            {isCurrent && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-pink-600 text-white flex-shrink-0">
                                Aktif
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* 2. Rincian Pesanan Ala Tampilan Invoice */}
                <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
                  {/* Header Identitas Invoice */}
                  <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row justify-between gap-4">
                    <div className="space-y-1">
                      <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Ditagihkan kepada:
                      </span>
                      <p className="text-base font-bold text-slate-900">
                        {order.customer_name_masked}
                      </p>
                      <div className="pt-0.5">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            order.payment_status === 'paid'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-pink-50 text-pink-700 border border-pink-200'
                          }`}
                        >
                          {order.payment_status_label}
                        </span>
                      </div>
                    </div>

                    <div className="sm:text-right space-y-1">
                      <div className="flex sm:justify-end items-baseline gap-2">
                        <span className="text-xs font-extrabold tracking-widest text-pink-600 uppercase">
                          INVOICE
                        </span>
                        <span className="text-base font-extrabold text-slate-900 uppercase">
                          {order.invoice_number}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        <span className="text-slate-500">Tanggal Order Masuk:</span>{' '}
                        <span className="font-semibold text-slate-900">
                          {formatIndonesianDate(order.order_date)}
                        </span>
                      </p>
                      <p className="text-xs text-slate-600">
                        <span className="text-slate-500">Tanggal Dikirim / Selesai:</span>{' '}
                        <span className="font-semibold text-slate-900">
                          {formatIndonesianDate(order.delivery_date)}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Tabel Item Pesanan */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[540px]">
                      <thead>
                        <tr className="bg-pink-50/60 border-b border-slate-200 text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                          <th className="py-2.5 px-3 text-center w-12">No.</th>
                          <th className="py-2.5 px-3">Deskripsi</th>
                          <th className="py-2.5 px-3 text-center w-28">Ukuran</th>
                          <th className="py-2.5 px-3 text-center w-24">Qty</th>
                          <th className="py-2.5 px-3 text-right w-28">Harga Satuan</th>
                          <th className="py-2.5 px-3 text-right w-28">Jumlah</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {orderItems.length > 0 ? (
                          orderItems.map((item, idx) => {
                            const descriptionText = item.description?.trim() || '';
                            const productNameText = item.product_name?.trim() || '';
                            const categoryText = item.category?.trim() || '';
                            const title =
                              descriptionText ||
                              productNameText ||
                              `Item ${idx + 1}`;
                            const hasDimensions =
                              typeof item.length === 'number' &&
                              item.length > 0 &&
                              typeof item.width === 'number' &&
                              item.width > 0;
                            const dimensionText = hasDimensions
                              ? `${item.length} × ${item.width}`
                              : '-';
                            const finishingLabel =
                              item.finishing &&
                              item.finishing.trim() &&
                              item.finishing.trim().toLowerCase() !== 'tanpa finishing'
                                ? item.finishing.trim()
                                : '';
                            const materialLabel =
                              productNameText &&
                              productNameText.toLowerCase() !== title.toLowerCase()
                                ? productNameText
                                : '';
                            const categoryLabel =
                              categoryText &&
                              categoryText.toLowerCase() !== title.toLowerCase() &&
                              categoryText.toLowerCase() !== materialLabel.toLowerCase()
                                ? categoryText
                                : '';
                            const subMeta = [
                              materialLabel || null,
                              categoryLabel || null,
                              finishingLabel ? `Finishing: ${finishingLabel}` : null,
                            ]
                              .filter(Boolean)
                              .join(' • ');
                            const qtyText =
                              typeof item.qty === 'number'
                                ? `${item.qty}${item.unit_type ? ` ${item.unit_type}` : ''}`
                                : '-';

                            return (
                              <tr key={idx} className="hover:bg-slate-50/60">
                                <td className="py-3 px-3 text-center font-semibold text-slate-500">
                                  {idx + 1}
                                </td>
                                <td className="py-3 px-3">
                                  <p className="font-semibold text-slate-900">{title}</p>
                                  {subMeta && (
                                    <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                                      {subMeta}
                                    </p>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-center text-slate-700 whitespace-nowrap">
                                  {dimensionText}
                                </td>
                                <td className="py-3 px-3 text-center font-semibold text-slate-800 whitespace-nowrap">
                                  {qtyText}
                                </td>
                                <td className="py-3 px-3 text-right text-slate-600 whitespace-nowrap">
                                  {typeof item.price === 'number'
                                    ? formatCurrency(item.price)
                                    : '-'}
                                </td>
                                <td className="py-3 px-3 text-right font-semibold text-slate-900 whitespace-nowrap">
                                  {typeof item.total === 'number'
                                    ? formatCurrency(item.total)
                                    : '-'}
                                </td>
                              </tr>
                            );
                          })
                        ) : (
                          <tr>
                            <td className="py-3 px-3 text-center font-semibold text-slate-500">
                              1
                            </td>
                            <td className="py-3 px-3">
                              <p className="font-semibold text-slate-900">
                                {order.item_summary || 'Pesanan Cetak'}
                              </p>
                              {order.summary && (
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  {order.summary}
                                </p>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center text-slate-500">-</td>
                            <td className="py-3 px-3 text-center font-semibold text-slate-800">
                              {order.item_count || 1}
                            </td>
                            <td className="py-3 px-3 text-right text-slate-500">-</td>
                            <td className="py-3 px-3 text-right font-semibold text-slate-900 whitespace-nowrap">
                              {formatCurrency(order.total_amount)}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Catatan Tambahan Order + Ringkasan Pembayaran ala Invoice */}
                  <div className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50/40 flex flex-col sm:flex-row justify-between gap-4">
                    <div className="sm:max-w-xs space-y-1">
                      <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Ringkasan Pesanan
                      </span>
                      <p className="text-xs font-medium text-slate-800">
                        {order.item_summary || '-'}
                      </p>
                      {order.summary && (
                        <p className="text-[11px] text-slate-500 leading-relaxed">
                          Catatan: {order.summary}
                        </p>
                      )}
                    </div>

                    <div className="w-full sm:w-72 space-y-2 text-xs">
                      <div className="flex justify-between py-1 border-b border-slate-200/80">
                        <span className="text-slate-600 font-medium">Subtotal</span>
                        <span className="font-bold text-slate-900">
                          {formatCurrency(order.total_amount)}
                        </span>
                      </div>
                      <div className="flex justify-between py-1 border-b border-slate-200/80">
                        <span className="text-slate-600 font-medium">Sudah Dibayar</span>
                        <span className="font-bold text-emerald-600">
                          {formatCurrency(order.paid_amount)}
                        </span>
                      </div>
                      <div className="flex justify-between items-center px-3 py-2.5 rounded-xl bg-pink-50 border border-pink-200/80">
                        <span className="font-bold text-slate-900">Sisa Tagihan</span>
                        <span className="text-sm font-extrabold text-pink-600">
                          {formatCurrency(order.remaining_amount)}
                        </span>
                      </div>
                    </div>
                  </div>
                </section>

                {/* 2b. Bayar Otomatis (Midtrans) — Jalur 1 Pelanggan Jauh (Bayar Penuh Sisa Tagihan) */}
                {paymentSettledBanner && (
                  <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3 text-emerald-900">
                    <CheckCircleIcon className="h-5 w-5 text-emerald-600 flex-shrink-0 mt-0.5" />
                    <div className="space-y-0.5 text-xs">
                      <p className="font-bold text-sm text-emerald-950">Pembayaran Terverifikasi Lunas</p>
                      <p className="leading-relaxed">{paymentSettledBanner}</p>
                    </div>
                  </section>
                )}

                {remainingAmountRounded > 0 && onlinePayment?.available && (
                  <section className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/70 via-white to-slate-50/70 p-4 sm:p-5 space-y-4 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-indigo-100 pb-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                            <CreditCardIcon className="h-5 w-5 text-indigo-600 flex-shrink-0" />
                            <span>Bayar Otomatis (Midtrans)</span>
                          </h3>
                          {onlinePayment.environment === 'sandbox' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold">
                              <ExclamationTriangleIcon className="h-3.5 w-3.5 text-amber-700" />
                              <span>Mode Uji Coba (Sandbox)</span>
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 mt-1">
                          Bayar penuh sesuai sisa tagihan — terverifikasi otomatis tanpa perlu kirim bukti transfer.
                        </p>
                      </div>
                    </div>

                    {onlinePayment.environment === 'sandbox' && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 flex items-start gap-2">
                        <ExclamationTriangleIcon className="h-4 w-4 text-amber-700 flex-shrink-0 mt-0.5" />
                        <span>
                          <strong>Mode Uji Coba (Sandbox):</strong> Transaksi pada halaman ini hanya simulasi pengujian, bukan pembayaran uang sungguhan.
                        </span>
                      </div>
                    )}

                    {/* Pilihan Kanal Pembayaran Aktif Toko */}
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-slate-700">
                        Pilih Metode Pembayaran
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {availableChannels.map((ch) => {
                          const isSelected = ch.code === selectedChannel;
                          return (
                            <button
                              key={ch.code}
                              type="button"
                              disabled={isCreatingPayment || isSyncingPayment}
                              onClick={() => {
                                setSelectedChannel(ch.code);
                                setPaymentError(null);
                              }}
                              className={`px-3 py-2.5 rounded-xl border text-left text-xs font-semibold transition-all disabled:opacity-50 ${
                                isSelected
                                  ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                                  : 'border-slate-200 bg-white text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40'
                              }`}
                            >
                              <span className="block truncate">{ch.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Rincian Pokok Tagihan + Biaya Layanan Pembayaran = Total Pembayaran */}
                    <div className="rounded-xl border border-indigo-100 bg-white p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2 text-slate-600">
                        <span>Pokok Tagihan</span>
                        <span className="font-bold text-slate-900">
                          {formatCurrency(surchargePreview.principalAmount)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-slate-600">
                        <span>
                          Biaya Layanan Pembayaran ({getTenantMidtransMethodLabel(selectedChannel)})
                        </span>
                        <span className="font-semibold text-indigo-700">
                          +{formatCurrency(surchargePreview.customerFeeAmount)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2 text-sm font-extrabold text-slate-900">
                        <span>Total Pembayaran</span>
                        <span className="text-indigo-700">
                          {formatCurrency(surchargePreview.totalChargedAmount)}
                        </span>
                      </div>
                    </div>

                    {paymentError && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                        {paymentError}
                      </div>
                    )}

                    {paymentInfo && (
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-xs font-medium text-indigo-900">
                        {paymentInfo}
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <button
                        type="button"
                        disabled={isCreatingPayment || isSyncingPayment}
                        onClick={() => void handleStartOnlinePayment()}
                        className="flex-1 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        <CreditCardIcon className="h-4 w-4" />
                        <span>
                          {isCreatingPayment
                            ? 'Menyiapkan Pembayaran...'
                            : isActiveTxMatchingCurrentSelection
                              ? `Lanjutkan Pembayaran (${formatCurrency(surchargePreview.totalChargedAmount)})`
                              : `Bayar Sekarang (${formatCurrency(surchargePreview.totalChargedAmount)})`}
                        </span>
                      </button>

                      {activeTx && (
                        <button
                          type="button"
                          disabled={isSyncingPayment || isCreatingPayment}
                          onClick={() => void handleSyncPublicPayment(activeTx.externalOrderId, false)}
                          className="py-3 px-4 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          <ArrowPathIcon
                            className={`h-4 w-4 ${isSyncingPayment ? 'animate-spin' : ''}`}
                          />
                          <span>{isSyncingPayment ? 'Mengecek...' : 'Cek Status Pembayaran'}</span>
                        </button>
                      )}
                    </div>

                    {safeActiveRedirectUrl && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-600">
                        <span>Popup pembayaran tidak muncul di perangkat Anda?</span>
                        <a
                          href={safeActiveRedirectUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-bold text-indigo-700 hover:text-indigo-900 underline"
                        >
                          Buka Halaman Pembayaran ↗
                        </a>
                      </div>
                    )}
                  </section>
                )}

                {/* 3. Informasi Kontak Toko & Tombol Aksi */}
                {store && (
                  <section className="border-t border-slate-200/80 pt-4 space-y-3">
                    <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      Informasi Kontak Toko
                    </h4>
                    <div className="text-xs text-slate-600 space-y-1.5">
                      {store.address && (
                        <p className="flex items-start gap-2">
                          <PinIcon className="h-4 w-4 text-pink-600 flex-shrink-0 mt-0.5" />
                          <span>{store.address}</span>
                        </p>
                      )}
                      {store.open_hours && (
                        <p className="flex items-center gap-2">
                          <CalendarDaysIcon className="h-4 w-4 text-pink-600 flex-shrink-0" />
                          <span>Jam Buka: {store.open_hours}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                      {store.whatsapp_url && (
                        <a
                          href={store.whatsapp_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors flex items-center justify-center gap-2 shadow-sm"
                        >
                          <ChatBubbleLeftRightIcon className="h-4 w-4" />
                          <span>Hubungi Toko via WhatsApp</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={handleLockOrderDetail}
                        className="py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
                      >
                        <LockClosedIcon className="h-3.5 w-3.5" />
                        <span>Tutup &amp; Kunci Detail</span>
                      </button>
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>

          <footer
            className={`text-center py-2 text-xs ${
              hasBackgroundImage ? 'text-white/90 drop-shadow-sm' : 'text-slate-500'
            }`}
          >
            <p>© {new Date().getFullYear()} Layanan Pelacakan &amp; Pembayaran Pesanan.</p>
          </footer>
        </div>
      )}
    </LoginBackgroundShell>
  );
};