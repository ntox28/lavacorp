import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  type BillingAccountsConfig,
  type BillingEnforcementConfig,
  type BranchItem,
  type PlatformBranding,
  type SubscriptionHistoryItem,
  type SubscriptionInvoiceItem,
  type SubscriptionPlanItem,
  type TenantInfo,
} from '../types';
import { isSafeImageUrl } from './storeBrandingUtils';
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  MagnifyingGlassIcon,
} from './Icons';

interface TenantBillingPanelProps {
  tenantInfo: TenantInfo | null;
  platformBranding?: PlatformBranding;
  usersCount: number;
  branches: BranchItem[];
  storeName: string;
  ownerName?: string;
  getAccessToken: () => Promise<string | null>;
  onRefreshTenant: () => Promise<void>;
  onOpenSuspendedExport?: () => void;
  isDemoMode?: boolean;
}

type PaymentChannel = 'bank_transfer' | 'qris';

const DEFAULT_DEVELOPER_WA = '6282247770012';

const resolveDeveloperWaNumber = (supportContact?: string): string => {
  const digits = (supportContact || '').replace(/\D/g, '');
  if (!digits) return DEFAULT_DEVELOPER_WA;
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  if (/^62\d{8,14}$/.test(normalized) || /^\d{10,15}$/.test(normalized)) {
    return normalized;
  }
  return DEFAULT_DEVELOPER_WA;
};

const formatWaDisplay = (waDigits: string): string => {
  if (waDigits.startsWith('62') && waDigits.length >= 10) {
    const local = `0${waDigits.slice(2)}`;
    return local.replace(/(\d{4})(\d{4})(\d+)/, '$1-$2-$3');
  }
  return waDigits;
};

const formatIdr = (amount: number): string =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(Math.round(amount || 0));

const formatDateId = (iso?: string | null): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const formatDateTimeId = (iso?: string | null): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const INVOICE_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  pending: { label: 'Menunggu Pembayaran', tone: 'text-amber-700' },
  waiting_verification: { label: 'Menunggu Verifikasi Admin', tone: 'text-blue-700' },
  paid: { label: 'Lunas', tone: 'text-emerald-700' },
  rejected: { label: 'Ditolak — Kirim Ulang Bukti', tone: 'text-red-700' },
  expired: { label: 'Kedaluwarsa', tone: 'text-gray-500' },
  cancelled: { label: 'Dibatalkan', tone: 'text-gray-500' },
};

const TENANT_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  trial: { label: 'Masa Percobaan (Trial)', tone: 'text-blue-700' },
  active: { label: 'Aktif', tone: 'text-emerald-700' },
  past_due: { label: 'Menunggu Perpanjangan', tone: 'text-amber-700' },
  suspended: { label: 'Dinonaktifkan', tone: 'text-red-700' },
};

const getChannelLabel = (inv: SubscriptionInvoiceItem): string => {
  if (inv.paymentChannel === 'qris') return 'Pembayaran QRIS';
  const metaChannel =
    inv.metadata && typeof inv.metadata === 'object'
      ? (inv.metadata as Record<string, unknown>).paymentChannel
      : undefined;
  return metaChannel === 'qris' ? 'Pembayaran QRIS' : 'Transfer Manual';
};

const openExternalLink = (url: string) => {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
};

const TenantBillingPanel: React.FC<TenantBillingPanelProps> = ({
  tenantInfo,
  platformBranding,
  usersCount,
  branches,
  storeName,
  ownerName = '',
  getAccessToken,
  onRefreshTenant,
  onOpenSuspendedExport,
  isDemoMode = false,
}) => {
  const [isLoading, setIsLoading] = useState(true);
  const [overviewTenant, setOverviewTenant] = useState<TenantInfo | null>(tenantInfo);
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([]);
  const [invoices, setInvoices] = useState<SubscriptionInvoiceItem[]>([]);
  const [history, setHistory] = useState<SubscriptionHistoryItem[]>([]);
  const [billingAccounts, setBillingAccounts] = useState<BillingAccountsConfig>({
    accounts: [],
    qrisImageUrl: '',
    instructions: '',
  });
  const [enforcement, setEnforcement] = useState<BillingEnforcementConfig>({
    mode: 'shadow',
    trialDays: 1,
    gracePeriodDays: 1,
    activeProvider: 'manual_transfer',
  });

  // Request Paket / Upgrade Form state
  const [requestPlanCode, setRequestPlanCode] = useState<string | null>(null);
  const [requesterName, setRequesterName] = useState(ownerName);
  const [requesterCity, setRequesterCity] = useState('');
  const [requesterBusiness, setRequesterBusiness] = useState(storeName || '');
  const [selectedChannel, setSelectedChannel] = useState<PaymentChannel>('bank_transfer');

  // Active Invoice & WhatsApp confirmation state
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [paymentNote, setPaymentNote] = useState('');
  const [copiedAccountId, setCopiedAccountId] = useState<string | null>(null);
  const [lastWhatsappUrl, setLastWhatsappUrl] = useState<string | null>(null);
  const [lastWhatsappMessage, setLastWhatsappMessage] = useState<string | null>(null);

  const [isBusy, setIsBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Local UI state for QRIS zoom modal & image download
  const [isQrisPreviewOpen, setIsQrisPreviewOpen] = useState(false);
  const [isDownloadingQris, setIsDownloadingQris] = useState(false);
  const [qrisDownloadStatus, setQrisDownloadStatus] = useState<'idle' | 'done' | 'error'>('idle');

  const requestFormRef = useRef<HTMLDivElement | null>(null);
  const activeInvoiceRef = useRef<HTMLDivElement | null>(null);

  const showSupportContact = platformBranding?.visibility?.showSupportContact !== false;
  const developerWaNumber = useMemo(
    () => resolveDeveloperWaNumber(showSupportContact ? platformBranding?.supportContact : undefined),
    [showSupportContact, platformBranding?.supportContact]
  );
  const developerWaDisplay = useMemo(() => formatWaDisplay(developerWaNumber), [developerWaNumber]);

  const loadBilling = useCallback(async () => {
    if (isDemoMode) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/billing/overview', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal memuat data langganan (HTTP ${res.status}).`);
      }

      if (json.tenant) setOverviewTenant(json.tenant);
      if (Array.isArray(json.plans)) setPlans(json.plans);
      if (Array.isArray(json.invoices)) {
        setInvoices(json.invoices);
        const firstOpen = (json.invoices as SubscriptionInvoiceItem[]).find((inv) =>
          ['pending', 'waiting_verification', 'rejected'].includes(inv.status)
        );
        if (firstOpen) {
          setSelectedInvoiceId((prev) => prev || firstOpen.id);
        }
      }
      if (Array.isArray(json.history)) setHistory(json.history);
      if (json.billingAccounts) setBillingAccounts(json.billingAccounts);
      if (json.enforcement) setEnforcement(json.enforcement);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat informasi langganan.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [getAccessToken, isDemoMode]);

  useEffect(() => {
    if (isDemoMode) {
      setIsLoading(false);
      return;
    }
    void loadBilling();
  }, [loadBilling, isDemoMode]);

  const effectiveTenant = overviewTenant || tenantInfo;
  const planKey = (effectiveTenant?.plan || 'trial').toLowerCase();
  const statusKey = (effectiveTenant?.status || 'trial').toLowerCase();
  const statusMeta = TENANT_STATUS_LABELS[statusKey] || {
    label: effectiveTenant?.status || 'Aktif',
    tone: 'text-gray-700',
  };
  const currentPlanMeta = plans.find((p) => p.code === planKey);

  useEffect(() => {
    if (!requesterName && ownerName) {
      setRequesterName(ownerName);
    }
  }, [ownerName, requesterName]);

  useEffect(() => {
    const defaultBiz = effectiveTenant?.name || storeName;
    if (!requesterBusiness && defaultBiz) {
      setRequesterBusiness(defaultBiz);
    }
  }, [effectiveTenant?.name, storeName, requesterBusiness]);

  const targetEndIso =
    statusKey === 'trial'
      ? effectiveTenant?.trialEndsAt || effectiveTenant?.currentPeriodEnd
      : effectiveTenant?.currentPeriodEnd || effectiveTenant?.trialEndsAt;

  const remainingDays = useMemo(() => {
    if (!targetEndIso) return null;
    return Math.ceil((new Date(targetEndIso).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  }, [targetEndIso]);

  const selectedInvoice = useMemo(
    () => invoices.find((inv) => inv.id === selectedInvoiceId) || null,
    [invoices, selectedInvoiceId]
  );

  const selectedRequestPlan = useMemo(
    () => plans.find((p) => p.code === requestPlanCode) || null,
    [plans, requestPlanCode]
  );

  const activePlatformAccounts = useMemo(
    () => (billingAccounts.accounts || []).filter((a) => a.isActive !== false),
    [billingAccounts.accounts]
  );

  const safeQrisUrl = useMemo(
    () =>
      billingAccounts.qrisImageUrl && isSafeImageUrl(billingAccounts.qrisImageUrl)
        ? billingAccounts.qrisImageUrl
        : '',
    [billingAccounts.qrisImageUrl]
  );

  useEffect(() => {
    if (!isQrisPreviewOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsQrisPreviewOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isQrisPreviewOpen]);

  const handleDownloadQris = useCallback(async () => {
    if (!safeQrisUrl || isDownloadingQris) return;
    setIsDownloadingQris(true);
    setQrisDownloadStatus('idle');

    const safeInvoiceSlug = (selectedInvoice?.invoiceNumber || 'Pembayaran')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 40);

    const resolveExtFromMime = (mime: string): string => {
      const lower = (mime || '').toLowerCase();
      if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
      if (lower.includes('webp')) return 'webp';
      if (lower.includes('svg')) return 'svg';
      return 'png';
    };

    const triggerBlobDownload = (blob: Blob, ext: string) => {
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `QRIS_${safeInvoiceSlug}.${ext}`;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    };

    try {
      if (safeQrisUrl.startsWith('data:')) {
        const mimeMatch = safeQrisUrl.match(/^data:([^;,]+)[;,]/i);
        const mime = mimeMatch ? mimeMatch[1] : 'image/png';
        const ext = resolveExtFromMime(mime);
        const res = await fetch(safeQrisUrl);
        const blob = await res.blob();
        triggerBlobDownload(blob, ext);
        setQrisDownloadStatus('done');
        setTimeout(() => setQrisDownloadStatus('idle'), 2200);
        return;
      }

      const res = await fetch(safeQrisUrl, { mode: 'cors' });
      if (!res.ok) throw new Error('Fetch gagal');
      const blob = await res.blob();
      const ext = resolveExtFromMime(blob.type || '');
      triggerBlobDownload(blob, ext);
      setQrisDownloadStatus('done');
      setTimeout(() => setQrisDownloadStatus('idle'), 2200);
    } catch {
      try {
        const fallbackLink = document.createElement('a');
        fallbackLink.href = safeQrisUrl;
        fallbackLink.download = `QRIS_${safeInvoiceSlug}.png`;
        fallbackLink.target = '_blank';
        fallbackLink.rel = 'noopener noreferrer';
        document.body.appendChild(fallbackLink);
        fallbackLink.click();
        document.body.removeChild(fallbackLink);
        setQrisDownloadStatus('done');
        setTimeout(() => setQrisDownloadStatus('idle'), 2200);
      } catch {
        setQrisDownloadStatus('error');
        setTimeout(() => setQrisDownloadStatus('idle'), 2500);
      }
    } finally {
      setIsDownloadingQris(false);
    }
  }, [safeQrisUrl, isDownloadingQris, selectedInvoice?.invoiceNumber]);

  const buildRequestMessage = useCallback(
    (planCode: string, planName: string, method: PaymentChannel, nameVal: string, cityVal: string, bizVal: string) => {
      const cleanName = nameVal.trim() || ownerName.trim() || 'Pemilik Usaha';
      const cleanCity = cityVal.trim() || '-';
      const cleanBiz = bizVal.trim() || effectiveTenant?.name || storeName;
      const bizPart = cleanBiz ? ` (${cleanBiz})` : '';
      const actionLabel = planCode === planKey ? 'perpanjang' : 'upgrade ke';
      const methodLabel = method === 'qris' ? 'Pembayaran QRIS' : 'Transfer Manual';
      return `Halo, nama saya ${cleanName} dari kota ${cleanCity}${bizPart} ingin ${actionLabel} paket ${planName.toUpperCase()} melalui ${methodLabel}.`;
    },
    [effectiveTenant?.name, ownerName, planKey, storeName]
  );

  const buildInvoiceProofWhatsappMessage = useCallback(
    (inv: SubscriptionInvoiceItem, extraNote?: string): string => {
      const meta = (inv.metadata && typeof inv.metadata === 'object' ? inv.metadata : {}) as Record<string, unknown>;
      const reqName =
        (typeof meta.requesterName === 'string' && meta.requesterName.trim()) ||
        requesterName.trim() ||
        ownerName.trim() ||
        'Pemilik Usaha';
      const reqCity =
        (typeof meta.requesterCity === 'string' && meta.requesterCity.trim()) || requesterCity.trim();
      const reqBiz =
        (typeof meta.businessName === 'string' && meta.businessName.trim()) ||
        requesterBusiness.trim() ||
        effectiveTenant?.name ||
        storeName;
      const cityPart = reqCity ? ` dari kota ${reqCity}` : '';
      const bizPart = reqBiz ? ` (${reqBiz})` : '';
      const actionLabel = inv.planCode.toLowerCase() === planKey ? 'perpanjang' : 'upgrade ke';
      const methodLabel = getChannelLabel(inv);
      const noteText = (extraNote ?? inv.paymentNote ?? '').trim();
      const notePart = noteText ? ` Catatan pengirim: ${noteText}.` : '';

      return `Halo, nama saya ${reqName}${cityPart}${bizPart} ingin ${actionLabel} paket ${inv.planCode.toUpperCase()}. No. Invoice: ${inv.invoiceNumber}, Nominal: ${formatIdr(inv.amount)}, Metode: ${methodLabel}.${notePart} Berikut saya kirimkan bukti pembayarannya.`;
    },
    [effectiveTenant?.name, ownerName, planKey, requesterBusiness, requesterCity, requesterName, storeName]
  );

  const handleOpenRequestForm = (planCode: string) => {
    setFeedback(null);
    setRequestPlanCode(planCode);
    setTimeout(() => {
      requestFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleSubmitPackageRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequestPlan) return;
    setFeedback(null);

    const cleanName = requesterName.trim();
    const cleanCity = requesterCity.trim();
    const cleanBiz = requesterBusiness.trim();

    if (cleanName.length < 2) {
      setFeedback({ type: 'error', text: 'Silakan isi nama lengkap Anda.' });
      return;
    }
    if (cleanCity.length < 2) {
      setFeedback({ type: 'error', text: 'Silakan isi asal kota usaha Anda.' });
      return;
    }

    setIsBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const idempotencyKey = `${effectiveTenant?.id || 't'}-${selectedRequestPlan.code}-${selectedChannel}-${crypto.randomUUID()}`;
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({
          planCode: selectedRequestPlan.code,
          billingCycle: 'monthly',
          provider: 'manual_transfer',
          paymentChannel: selectedChannel,
          requesterName: cleanName,
          requesterCity: cleanCity,
          businessName: cleanBiz,
          idempotencyKey,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal membuat permintaan paket (HTTP ${res.status}).`);
      }

      const createdId = json?.invoice?.id as string | undefined;
      if (createdId) {
        setSelectedInvoiceId(createdId);
      }

      const invNo = json?.invoice?.invoice_number || json?.invoice?.invoiceNumber || '';
      setRequestPlanCode(null);
      setFeedback({
        type: 'success',
        text: `Permintaan paket ${selectedRequestPlan.name} (${invNo}) berhasil dibuat. Silakan lakukan pembayaran dan kirim buktinya ke WhatsApp Developer di bawah.`,
      });
      await loadBilling();
      setTimeout(() => {
        activeInvoiceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat permintaan paket.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleSendProofViaWhatsapp = async (invoice: SubscriptionInvoiceItem, noteValue?: string) => {
    setFeedback(null);
    const cleanNote = (noteValue ?? '').trim();
    const message = buildInvoiceProofWhatsappMessage(invoice, cleanNote);
    const waUrl = `https://wa.me/${developerWaNumber}?text=${encodeURIComponent(message)}`;

    setLastWhatsappMessage(message);
    setLastWhatsappUrl(waUrl);
    openExternalLink(waUrl);

    if (['pending', 'rejected'].includes(invoice.status)) {
      setIsBusy(true);
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sesi login tidak ditemukan.');

        const res = await fetch(`/api/billing/invoices/${encodeURIComponent(invoice.id)}/confirm-whatsapp`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ paymentNote: cleanNote }),
        });

        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal mencatat konfirmasi WhatsApp (HTTP ${res.status}).`);
        }

        setPaymentNote('');
        setFeedback({
          type: 'success',
          text: `Konfirmasi tagihan ${invoice.invoiceNumber} diarahkan ke WhatsApp Developer (${developerWaDisplay}). Status kini menunggu verifikasi admin.`,
        });
        await loadBilling();
      } catch (err: unknown) {
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Gagal memperbarui status tagihan.',
        });
      } finally {
        setIsBusy(false);
      }
    } else {
      setFeedback({
        type: 'success',
        text: `Membuka WhatsApp Developer (${developerWaDisplay}) untuk mengirim bukti tagihan ${invoice.invoiceNumber}.`,
      });
    }
  };

  const handleCancelInvoice = async (invoiceId: string) => {
    setFeedback(null);
    setIsBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(`/api/billing/invoices/${encodeURIComponent(invoiceId)}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Gagal membatalkan tagihan.');
      setFeedback({ type: 'success', text: 'Tagihan berhasil dibatalkan.' });
      await loadBilling();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membatalkan tagihan.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleAutoRenew = async () => {
    if (!effectiveTenant) return;
    setFeedback(null);
    setIsBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');
      const nextVal = !Boolean(effectiveTenant.autoRenew);

      const res = await fetch('/api/billing/subscription/auto-renew', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ autoRenew: nextVal }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Gagal memperbarui preferensi perpanjangan.');

      setFeedback({
        type: 'success',
        text: nextVal
          ? 'Preferensi pengingat perpanjangan bulanan diaktifkan.'
          : 'Preferensi pengingat perpanjangan dinonaktifkan.',
      });
      await Promise.all([loadBilling(), onRefreshTenant()]);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui preferensi.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleRequestCancelSubscription = async () => {
    if (!window.confirm('Hentikan perpanjangan langganan di akhir periode aktif saat ini?')) return;
    setFeedback(null);
    setIsBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/billing/subscription/cancel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason: 'Owner memilih berhenti perpanjang di akhir periode.' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Gagal memproses pembatalan langganan.');

      setFeedback({
        type: 'success',
        text: 'Langganan dijadwalkan berhenti di akhir periode aktif.',
      });
      await Promise.all([loadBilling(), onRefreshTenant()]);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses pembatalan.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleCopyNumber = (id: string, text: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedAccountId(id);
        setTimeout(() => setCopiedAccountId(null), 1500);
      })
      .catch(() => {});
  };

  const selectedInvoiceChannel: PaymentChannel = selectedInvoice
    ? getChannelLabel(selectedInvoice) === 'Pembayaran QRIS'
      ? 'qris'
      : 'bank_transfer'
    : 'bank_transfer';

  if (isDemoMode) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center space-y-2">
        <ExclamationTriangleIcon className="h-8 w-8 text-amber-500 mx-auto" />
        <h3 className="text-base font-bold text-amber-900">Paket &amp; Langganan Hanya Aktif di Akun Trial Resmi / Berbayar</h3>
        <p className="text-sm text-amber-800 max-w-lg mx-auto">
          Pada mode Uji Cepat Demo 1 Jam, fitur langganan dan verifikasi pembayaran dinonaktifkan karena seluruh aktivitas berjalan lokal di browser dan tidak memengaruhi data utama.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Feedback Alert */}
      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-sm flex items-start gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircleIcon className="h-5 w-5 text-emerald-600 flex-shrink-0 mt-0.5" />
          ) : (
            <ExclamationTriangleIcon className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
          )}
          <span className="flex-1">{feedback.text}</span>
        </div>
      )}

      {/* Fallback Link WhatsApp (jika popup diblokir browser) */}
      {lastWhatsappUrl && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wide text-emerald-900">
              Siap Kirim Bukti ke WhatsApp Developer ({developerWaDisplay})
            </p>
            <button
              type="button"
              onClick={() => {
                setLastWhatsappUrl(null);
                setLastWhatsappMessage(null);
              }}
              className="text-xs text-emerald-700 hover:underline font-semibold"
            >
              Tutup
            </button>
          </div>
          {lastWhatsappMessage && (
            <p className="text-xs text-emerald-950 italic">&ldquo;{lastWhatsappMessage}&rdquo;</p>
          )}
          <div>
            <a
              href={lastWhatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors"
            >
              Buka WhatsApp Developer Sekarang
            </a>
          </div>
        </div>
      )}

      {/* Ringkasan Langganan Saat Ini */}
      <div className="border border-gray-200 rounded-xl p-6 bg-white space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-200 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
              <span>{effectiveTenant?.name || storeName || 'Workspace Anda'}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-semibold ${statusMeta.tone}`}>{statusMeta.label}</span>
            </div>
            <h3 className="text-2xl font-bold text-gray-900 mt-1">
              Paket {currentPlanMeta?.name || planKey.toUpperCase()}
            </h3>
            <p className="text-sm text-gray-600 mt-0.5">
              {currentPlanMeta?.description ||
                'Seluruh fitur operasional terbuka sesuai kapasitas cabang & akun paket Anda.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenSuspendedExport && (statusKey === 'suspended' || statusKey === 'past_due') && (
              <button
                type="button"
                onClick={onOpenSuspendedExport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-sm font-semibold text-gray-800 hover:bg-gray-50 whitespace-nowrap shrink-0"
              >
                <ArrowDownTrayIcon className="h-4 w-4" />
                Ekspor Data Toko
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadBilling()}
              disabled={isLoading || isBusy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <ArrowPathIcon className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
              Muat Ulang
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="border border-gray-200 rounded-lg p-3.5 bg-gray-50">
            <p className="text-xs text-gray-500">{statusKey === 'trial' ? 'Akhir Masa Trial' : 'Berlaku Hingga'}</p>
            <p className="text-base font-bold text-gray-900 mt-1 tabular-nums">{formatDateId(targetEndIso)}</p>
          </div>
          <div className="border border-gray-200 rounded-lg p-3.5 bg-gray-50">
            <p className="text-xs text-gray-500">Sisa Masa Aktif</p>
            <p
              className={`text-base font-bold mt-1 tabular-nums ${
                remainingDays !== null && remainingDays <= 1 ? 'text-red-600' : 'text-gray-900'
              }`}
            >
              {remainingDays === null ? '-' : remainingDays <= 0 ? 'Berakhir' : `${remainingDays} hari lagi`}
            </p>
          </div>
          <div className="border border-gray-200 rounded-lg p-3.5 bg-gray-50">
            <p className="text-xs text-gray-500">Kapasitas Cabang</p>
            <p className="text-base font-bold text-gray-900 mt-1 tabular-nums">
              {branches.filter((b) => b.isActive).length} /{' '}
              {effectiveTenant?.maxBranches ?? currentPlanMeta?.maxBranches ?? 1} cabang
            </p>
          </div>
          <div className="border border-gray-200 rounded-lg p-3.5 bg-gray-50">
            <p className="text-xs text-gray-500">Akun Tim</p>
            <p className="text-base font-bold text-gray-900 mt-1 tabular-nums">
              {usersCount} akun terdaftar · maks{' '}
              {effectiveTenant?.maxUsers ?? currentPlanMeta?.maxUsersPerBranch ?? 4}/cabang
            </p>
          </div>
        </div>

        {/* Kontrol Preferensi Perpanjangan */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-gray-200 text-xs text-gray-600">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-gray-800">
              <input
                type="checkbox"
                checked={Boolean(effectiveTenant?.autoRenew)}
                onChange={() => void handleToggleAutoRenew()}
                disabled={isBusy}
                className="h-4 w-4 rounded text-pink-600 focus:ring-pink-500"
              />
              <span>Aktifkan pengingat perpanjangan paket bulanan</span>
            </label>
          </div>
          {planKey !== 'trial' && !effectiveTenant?.cancelAtPeriodEnd && (
            <button
              type="button"
              onClick={() => void handleRequestCancelSubscription()}
              disabled={isBusy}
              className="text-red-600 hover:underline font-semibold whitespace-nowrap shrink-0"
            >
              Berhenti Perpanjang di Akhir Periode
            </button>
          )}
          {effectiveTenant?.cancelAtPeriodEnd && (
            <span className="text-amber-700 font-semibold">Dijadwalkan berhenti pada akhir periode aktif</span>
          )}
        </div>
      </div>

      {/* Pilihan Paket & Request Upgrade */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-gray-900">Pilih Paket &amp; Request Perpanjangan / Upgrade</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Pilih paket yang diinginkan untuk mengisi form pengajuan dan melihat rekening Transfer Manual atau QRIS resmi.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-gray-100 rounded-lg text-xs font-semibold">
            <span className="px-3 py-1.5 rounded-md bg-white text-gray-900 shadow-sm whitespace-nowrap">
              Bulanan
            </span>
            <span
              className="px-3 py-1.5 rounded-md text-gray-400 cursor-not-allowed whitespace-nowrap"
              title="Pembayaran tahunan akan hadir pada pembaruan berikutnya"
            >
              Tahunan (Segera Hadir)
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {plans.map((plan) => {
            const isCurrent = plan.code === planKey;
            const isRequestingThis = plan.code === requestPlanCode;
            const roleRuleText = plan.enforceOnePerRole
              ? `Ketat 1 akun per role (maks ${plan.maxUsersPerBranch} akun)`
              : `Hingga ${plan.maxUsersPerBranch} akun per cabang`;

            return (
              <div
                key={plan.code}
                className={`border rounded-xl p-5 bg-white flex flex-col justify-between space-y-4 transition-all ${
                  isRequestingThis
                    ? 'border-pink-600 ring-2 ring-pink-500/30 shadow-md'
                    : isCurrent
                      ? 'border-pink-600 ring-1 ring-pink-600/20'
                      : 'border-gray-200'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-gray-500">
                      {plan.code === 'trial'
                        ? 'Evaluasi Awal'
                        : plan.code === 'basic'
                          ? 'Toko Tunggal'
                          : plan.code === 'pro'
                            ? 'Multi Cabang'
                            : 'Skala Besar'}
                    </span>
                    {isCurrent && <span className="font-bold text-pink-600">Paket Aktif</span>}
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-gray-900">{plan.name}</h4>
                    <p className="text-xs text-gray-600 mt-1 min-h-[32px]">{plan.description}</p>
                  </div>
                  <div className="pt-2 border-t border-gray-100">
                    <p className="text-2xl font-extrabold text-gray-900 tabular-nums">
                      {plan.priceMonthly === 0 ? 'Gratis' : formatIdr(plan.priceMonthly)}
                    </p>
                    <p className="text-xs text-gray-500">
                      {plan.priceMonthly === 0 ? `${enforcement.trialDays} hari sejak daftar` : 'per bulan'}
                    </p>
                  </div>
                  <ul className="space-y-1.5 text-xs text-gray-700 pt-1">
                    <li>{roleRuleText}</li>
                    <li>Hingga {plan.maxBranches} cabang usaha</li>
                    <li>Semua fitur POS, Produksi &amp; Keuangan terbuka</li>
                  </ul>
                </div>

                {plan.isPurchasable ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleOpenRequestForm(plan.code)}
                    className={`w-full py-2 px-4 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
                      isRequestingThis
                        ? 'bg-pink-700 text-white'
                        : isCurrent
                          ? 'border border-pink-600 text-pink-600 hover:bg-pink-50'
                          : 'bg-pink-600 text-white hover:bg-pink-700'
                    }`}
                  >
                    {isCurrent ? 'Perpanjang Paket Ini' : `Request Paket ${plan.name}`}
                  </button>
                ) : (
                  <div className="text-xs text-center text-gray-500 py-2 border border-gray-200 rounded-lg bg-gray-50">
                    Khusus masa uji coba awal
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Form Request Upgrade / Perpanjangan Paket */}
        {selectedRequestPlan && (
          <div
            ref={requestFormRef}
            className="border border-pink-200 rounded-xl p-6 bg-pink-50/30 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-pink-200/70 pb-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-pink-700">
                  Formulir Request Paket {selectedRequestPlan.name}
                </p>
                <h4 className="text-lg font-bold text-gray-900 mt-0.5">
                  {selectedRequestPlan.code === planKey
                    ? `Perpanjang Paket ${selectedRequestPlan.name}`
                    : `Ajukan Upgrade ke Paket ${selectedRequestPlan.name}`}{' '}
                  — <span className="tabular-nums">{formatIdr(selectedRequestPlan.priceMonthly)}/bulan</span>
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setRequestPlanCode(null)}
                className="text-xs font-semibold text-gray-500 hover:text-gray-800"
              >
                Tutup Form
              </button>
            </div>

            <form onSubmit={handleSubmitPackageRequest} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Nama Lengkap <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={requesterName}
                    onChange={(e) => setRequesterName(e.target.value)}
                    placeholder="Contoh: Budi"
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Kota <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={requesterCity}
                    onChange={(e) => setRequesterCity(e.target.value)}
                    placeholder="Contoh: Bekasi"
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Nama Usaha <span className="font-normal text-gray-400">(Opsional)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={requesterBusiness}
                    onChange={(e) => setRequesterBusiness(e.target.value)}
                    placeholder="Contoh: Maju Jaya Print"
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                  />
                </div>
              </div>

              <div>
                <p className="block text-xs font-semibold text-gray-700 mb-2">
                  Pilih Metode Pembayaran <span className="text-red-500">*</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedChannel('bank_transfer')}
                    className={`p-3.5 rounded-lg border text-left transition-colors ${
                      selectedChannel === 'bank_transfer'
                        ? 'border-pink-600 bg-white ring-2 ring-pink-500/20'
                        : 'border-gray-300 bg-white hover:bg-gray-50'
                    }`}
                  >
                    <p className="text-sm font-bold text-gray-900">1. Transfer Manual (Rekening Bank)</p>
                    <p className="text-xs text-gray-600 mt-0.5">
                      Transfer ke rekening resmi Developer lalu kirim bukti via WhatsApp.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedChannel('qris')}
                    className={`p-3.5 rounded-lg border text-left transition-colors ${
                      selectedChannel === 'qris'
                        ? 'border-pink-600 bg-white ring-2 ring-pink-500/20'
                        : 'border-gray-300 bg-white hover:bg-gray-50'
                    }`}
                  >
                    <p className="text-sm font-bold text-gray-900">2. Pembayaran QRIS</p>
                    <p className="text-xs text-gray-600 mt-0.5">
                      Scan kode QRIS resmi dari Developer lalu kirim bukti bayar via WhatsApp.
                    </p>
                  </button>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-white border border-gray-200 text-xs text-gray-600">
                <span className="font-semibold text-gray-800 block mb-0.5">Ringkasan Request Paket:</span>
                <span className="italic">
                  &ldquo;
                  {buildRequestMessage(
                    selectedRequestPlan.code,
                    selectedRequestPlan.name,
                    selectedChannel,
                    requesterName,
                    requesterCity,
                    requesterBusiness
                  )}
                  &rdquo;
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRequestPlanCode(null)}
                  className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="px-5 py-2.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {isBusy ? 'Membuat Tagihan...' : `Buat Tagihan ${selectedRequestPlan.name}`}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Panel Pembayaran Invoice Aktif */}
      {selectedInvoice && ['pending', 'waiting_verification', 'rejected'].includes(selectedInvoice.status) && (
        <div ref={activeInvoiceRef} className="border border-gray-200 rounded-xl p-3.5 sm:p-6 bg-gray-50/70 space-y-4 sm:space-y-5 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4 border-b border-gray-200 pb-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500">
                <span className="font-mono font-semibold text-gray-800">{selectedInvoice.invoiceNumber}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-gray-700">{getChannelLabel(selectedInvoice)}</span>
                <span aria-hidden="true">·</span>
                <span>Jatuh tempo {formatDateTimeId(selectedInvoice.dueAt)}</span>
              </div>
              <h4 className="text-base sm:text-lg font-bold text-gray-900 mt-1">
                Tagihan Paket {selectedInvoice.planCode.toUpperCase()} —{' '}
                <span className="tabular-nums">{formatIdr(selectedInvoice.amount)}</span>
              </h4>
            </div>
            <div className="flex items-center gap-2">
              {['pending', 'rejected'].includes(selectedInvoice.status) && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleCancelInvoice(selectedInvoice.id)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-100 whitespace-nowrap shrink-0"
                >
                  Batalkan Tagihan
                </button>
              )}
            </div>
          </div>

          {selectedInvoice.status === 'rejected' && selectedInvoice.rejectionReason && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              <strong>Bukti Pembayaran Ditolak:</strong> {selectedInvoice.rejectionReason}
            </div>
          )}

          {selectedInvoice.status === 'waiting_verification' && (
            <div className="p-4 rounded-lg bg-blue-50 border border-blue-200 text-sm text-blue-900 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold">Konfirmasi Pembayaran Telah Dikirim ke WhatsApp Developer</p>
                <p className="text-xs text-blue-800 mt-0.5">
                  Dicatat pada {formatDateTimeId(selectedInvoice.submittedAt)}. Paket akan otomatis aktif segera setelah
                  pembayaran diverifikasi oleh Developer.
                </p>
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleSendProofViaWhatsapp(selectedInvoice)}
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Kirim Ulang Bukti via WhatsApp
              </button>
            </div>
          )}

          {/* Mode Pembayaran Transfer Manual atau QRIS + Kirim Bukti via WhatsApp */}
          {['pending', 'rejected'].includes(selectedInvoice.status) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 min-w-0">
              {/* Kolom Kiri: Rekening Bank atau QRIS */}
              <div className="bg-white border border-gray-200 rounded-xl p-3.5 sm:p-5 space-y-3.5 sm:space-y-4 min-w-0">
                <div>
                  <h5 className="text-sm font-bold text-gray-900">
                    {selectedInvoiceChannel === 'qris'
                      ? 'Pembayaran QRIS Resmi'
                      : 'Rekening Tujuan Transfer Manual'}
                  </h5>
                  {billingAccounts.instructions && (
                    <p className="text-xs text-gray-600 mt-1">{billingAccounts.instructions}</p>
                  )}
                </div>

                {selectedInvoiceChannel === 'qris' ? (
                  <div className="space-y-3 min-w-0">
                    {safeQrisUrl ? (
                      <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 sm:p-4 text-center space-y-3">
                        <div className="space-y-0.5">
                          <p className="text-xs font-semibold text-gray-700">
                            Scan QRIS Pembayaran
                          </p>
                          <p className="text-sm sm:text-base font-bold text-gray-900 tabular-nums">
                            {formatIdr(selectedInvoice.amount)}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setIsQrisPreviewOpen(true)}
                          className="group block w-full max-w-[260px] sm:max-w-[280px] mx-auto rounded-xl border border-gray-200 hover:border-pink-400 bg-white p-2.5 sm:p-3 shadow-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-500"
                          aria-label="Perbesar gambar QRIS pembayaran"
                        >
                          <img
                            src={safeQrisUrl}
                            alt="QRIS Pembayaran Langganan"
                            referrerPolicy="no-referrer"
                            className="w-full max-h-64 sm:max-h-72 mx-auto object-contain rounded-lg"
                          />
                          <span className="mt-2 inline-flex items-center justify-center gap-1 text-[11px] font-medium text-gray-500 group-hover:text-pink-600 transition-colors">
                            <MagnifyingGlassIcon className="h-3.5 w-3.5" />
                            Ketuk gambar untuk memperbesar
                          </span>
                        </button>

                        <div className="grid grid-cols-2 gap-2.5 w-full max-w-[280px] mx-auto pt-0.5">
                          <button
                            type="button"
                            onClick={() => setIsQrisPreviewOpen(true)}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 active:bg-gray-200 text-xs sm:text-sm font-semibold text-gray-800 transition-colors whitespace-nowrap"
                          >
                            <MagnifyingGlassIcon className="h-4 w-4 shrink-0 text-gray-600" />
                            <span>Perbesar</span>
                          </button>
                          <button
                            type="button"
                            disabled={isDownloadingQris}
                            onClick={() => void handleDownloadQris()}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg bg-pink-600 hover:bg-pink-700 active:bg-pink-800 text-xs sm:text-sm font-semibold text-white transition-colors disabled:opacity-60 whitespace-nowrap"
                          >
                            <ArrowDownTrayIcon className="h-4 w-4 shrink-0" />
                            <span>
                              {isDownloadingQris
                                ? 'Mengunduh...'
                                : qrisDownloadStatus === 'done'
                                  ? 'Tersimpan'
                                  : 'Download'}
                            </span>
                          </button>
                        </div>

                        {qrisDownloadStatus === 'error' && (
                          <p className="text-[11px] text-red-600">
                            Gagal mengunduh otomatis. Gunakan tombol Perbesar lalu simpan gambar.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                        Gambar QRIS belum diatur oleh Developer. Silakan hubungi WhatsApp Developer (
                        {developerWaDisplay}) untuk meminta QRIS atau gunakan Transfer Manual ke rekening di bawah.
                      </div>
                    )}

                    {activePlatformAccounts.length > 0 && (
                      <details className="border border-gray-200 rounded-lg p-3 text-xs bg-gray-50">
                        <summary className="font-semibold text-gray-700 cursor-pointer">
                          Lihat Alternatif Rekening Transfer Manual
                        </summary>
                        <div className="space-y-2 mt-3">
                          {activePlatformAccounts.map((acc) => (
                            <div
                              key={acc.id}
                              className="border border-gray-200 rounded-lg p-2.5 bg-white flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-gray-600">{acc.bankName}</p>
                                <p className="font-mono font-bold text-gray-900 tabular-nums">{acc.accountNumber}</p>
                                <p className="text-gray-600">a/n {acc.accountHolder}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleCopyNumber(acc.id, acc.accountNumber)}
                                className="px-2.5 py-1 rounded border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-100 whitespace-nowrap"
                              >
                                {copiedAccountId === acc.id ? 'Tersalin' : 'Salin'}
                              </button>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 min-w-0">
                    {activePlatformAccounts.length === 0 ? (
                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                        Rekening bank platform belum diisi oleh Developer. Hubungi WhatsApp: {developerWaDisplay}.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {activePlatformAccounts.map((acc) => (
                          <div
                            key={acc.id}
                            className="border border-gray-200 rounded-lg p-3 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-gray-500">{acc.bankName}</p>
                              <p className="font-mono text-base font-bold text-gray-900 tabular-nums">
                                {acc.accountNumber}
                              </p>
                              <p className="text-xs text-gray-700">a/n {acc.accountHolder}</p>
                              {acc.notes && <p className="text-[11px] text-gray-500 mt-0.5">{acc.notes}</p>}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyNumber(acc.id, acc.accountNumber)}
                              className="px-3 py-1.5 rounded-md border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-100 whitespace-nowrap shrink-0"
                            >
                              {copiedAccountId === acc.id ? 'Tersalin' : 'Salin'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {safeQrisUrl && (
                      <details className="border border-gray-200 rounded-lg p-3 text-xs bg-gray-50">
                        <summary className="font-semibold text-gray-700 cursor-pointer">
                          Atau Bayar Menggunakan QRIS
                        </summary>
                        <div className="mt-3 text-center space-y-2.5">
                          <button
                            type="button"
                            onClick={() => setIsQrisPreviewOpen(true)}
                            className="block w-full max-w-[230px] mx-auto rounded-lg border border-gray-200 hover:border-pink-400 bg-white p-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-500"
                            aria-label="Perbesar gambar QRIS pembayaran"
                          >
                            <img
                              src={safeQrisUrl}
                              alt="QRIS Pembayaran Langganan"
                              referrerPolicy="no-referrer"
                              className="w-full max-h-56 mx-auto object-contain rounded"
                            />
                          </button>
                          <div className="grid grid-cols-2 gap-2 w-full max-w-[240px] mx-auto">
                            <button
                              type="button"
                              onClick={() => setIsQrisPreviewOpen(true)}
                              className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 text-xs font-semibold text-gray-800 whitespace-nowrap"
                            >
                              <MagnifyingGlassIcon className="h-4 w-4 shrink-0 text-gray-600" />
                              <span>Perbesar</span>
                            </button>
                            <button
                              type="button"
                              disabled={isDownloadingQris}
                              onClick={() => void handleDownloadQris()}
                              className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 rounded-lg bg-pink-600 hover:bg-pink-700 text-xs font-semibold text-white disabled:opacity-60 whitespace-nowrap"
                            >
                              <ArrowDownTrayIcon className="h-4 w-4 shrink-0" />
                              <span>{qrisDownloadStatus === 'done' ? 'Tersimpan' : 'Download'}</span>
                            </button>
                          </div>
                        </div>
                      </details>
                    )}
                  </div>
                )}
              </div>

              {/* Kolom Kanan: Kirim Bukti ke WhatsApp Developer (Tanpa Upload File) */}
              <div className="bg-white border border-gray-200 rounded-xl p-3.5 sm:p-5 space-y-4 min-w-0">
                <div>
                  <h5 className="text-sm font-bold text-gray-900">Kirim Bukti Pembayaran via WhatsApp</h5>
                  <p className="text-xs text-gray-600 mt-1">
                    Setelah melakukan pembayaran ({getChannelLabel(selectedInvoice)}), langsung kirim foto/screenshot
                    bukti pembayaran ke WhatsApp resmi Developer ({developerWaDisplay}).
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Catatan Pengirim (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    placeholder="Contoh: Transfer BCA a/n Budi Santoso"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </div>

                <div className="p-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-600">
                  <span className="font-semibold text-gray-800 block mb-0.5">Pratinjau Pesan WhatsApp:</span>
                  <span className="italic">&ldquo;{buildInvoiceProofWhatsappMessage(selectedInvoice, paymentNote)}&rdquo;</span>
                </div>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSendProofViaWhatsapp(selectedInvoice, paymentNote)}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50"
                >
                  {isBusy ? 'Memproses...' : `Kirim Bukti ke WhatsApp (${developerWaDisplay})`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Riwayat Tagihan & Riwayat Langganan */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 border border-gray-200 rounded-xl bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between">
            <h4 className="font-bold text-gray-900 text-sm">Riwayat Tagihan</h4>
            <span className="text-xs text-gray-500 tabular-nums">{invoices.length} tagihan</span>
          </div>
          {invoices.length === 0 ? (
            <div className="p-8 text-center text-sm text-gray-500">
              Belum ada tagihan berlangganan. Pilih paket di atas untuk mengajukan paket baru.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-gray-50 text-gray-600 uppercase border-b border-gray-200">
                  <tr>
                    <th className="py-2.5 px-4 text-left">No. Invoice</th>
                    <th className="py-2.5 px-4 text-left">Paket</th>
                    <th className="py-2.5 px-4 text-right">Nominal</th>
                    <th className="py-2.5 px-4 text-left">Status</th>
                    <th className="py-2.5 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {invoices.map((inv) => {
                    const st = INVOICE_STATUS_LABELS[inv.status] || { label: inv.status, tone: 'text-gray-700' };
                    const isOpenAction = ['pending', 'waiting_verification', 'rejected'].includes(inv.status);
                    return (
                      <tr key={inv.id} className="hover:bg-gray-50">
                        <td className="py-3 px-4 font-mono font-semibold text-gray-900 whitespace-nowrap">
                          {inv.invoiceNumber}
                          <span className="block font-sans font-normal text-[11px] text-gray-500">
                            {formatDateId(inv.createdAt)} · {getChannelLabel(inv)}
                          </span>
                        </td>
                        <td className="py-3 px-4 uppercase font-semibold text-gray-800 whitespace-nowrap">
                          {inv.planCode}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-gray-900 tabular-nums whitespace-nowrap">
                          {formatIdr(inv.amount)}
                        </td>
                        <td className="py-3 px-4">
                          <span className={`font-semibold ${st.tone}`}>{st.label}</span>
                          {inv.rejectionReason && (
                            <span className="block text-[11px] text-red-600 mt-0.5">{inv.rejectionReason}</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isOpenAction ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSendProofViaWhatsapp(inv)}
                                className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50"
                              >
                                Kirim Bukti
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedInvoiceId(inv.id);
                                  setTimeout(() => {
                                    activeInvoiceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                  }, 60);
                                }}
                                className="text-pink-600 hover:underline font-semibold"
                              >
                                {selectedInvoiceId === inv.id ? 'Dibuka' : 'Detail'}
                              </button>
                            </div>
                          ) : inv.status === 'paid' ? (
                            <span className="text-emerald-700 font-semibold">Lunas</span>
                          ) : (
                            <span className="text-gray-400">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="border border-gray-200 rounded-xl bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between">
            <h4 className="font-bold text-gray-900 text-sm">Riwayat Perubahan Paket</h4>
            <span className="text-xs text-gray-500 tabular-nums">{history.length} catatan</span>
          </div>
          {history.length === 0 ? (
            <div className="p-8 text-center text-sm text-gray-500">Belum ada riwayat perubahan paket.</div>
          ) : (
            <div className="divide-y divide-gray-200 max-h-96 overflow-y-auto">
              {history.map((h) => (
                <div key={h.id} className="p-3.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-gray-900">{h.eventType.replace(/_/g, ' ')}</span>
                    <span className="text-gray-400 tabular-nums">{formatDateId(h.createdAt)}</span>
                  </div>
                  <p className="text-gray-600">
                    {h.fromPlan || '-'} / {h.fromStatus || '-'} &rarr; {h.toPlan || '-'} / {h.toStatus || '-'}
                  </p>
                  {h.notes && <p className="text-gray-500">{h.notes}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Modal Preview Besar QRIS Pembayaran */}
      {isQrisPreviewOpen && safeQrisUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau Besar QRIS Pembayaran"
          onClick={() => setIsQrisPreviewOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal */}
            <div className="px-4 py-3.5 border-b border-gray-200 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h4 className="text-sm sm:text-base font-bold text-gray-900 truncate">
                  QRIS Pembayaran Resmi
                </h4>
                {selectedInvoice && (
                  <p className="text-xs text-gray-500 truncate mt-0.5 tabular-nums">
                    <span className="font-mono font-semibold text-gray-700">{selectedInvoice.invoiceNumber}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-bold text-pink-700">{formatIdr(selectedInvoice.amount)}</span>
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsQrisPreviewOpen(false)}
                aria-label="Tutup preview QRIS"
                className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-gray-500 hover:text-gray-800 hover:bg-gray-100 active:bg-gray-200 transition-colors shrink-0"
              >
                <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Area Gambar QRIS Besar */}
            <div className="p-4 sm:p-5 bg-white flex-1 overflow-y-auto flex flex-col items-center justify-center gap-3">
              {selectedInvoice && (
                <div className="w-full rounded-xl bg-gray-50 border border-gray-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="text-gray-600 font-medium">
                    Paket {selectedInvoice.planCode.toUpperCase()}
                  </span>
                  <span className="text-sm sm:text-base font-extrabold text-gray-900 tabular-nums">
                    {formatIdr(selectedInvoice.amount)}
                  </span>
                </div>
              )}

              <div className="w-full rounded-xl border border-gray-200 bg-white p-3 flex items-center justify-center">
                <img
                  src={safeQrisUrl}
                  alt="QRIS Pembayaran Langganan Ukuran Besar"
                  referrerPolicy="no-referrer"
                  className="w-full max-w-[340px] max-h-[56dvh] object-contain mx-auto"
                />
              </div>

              <p className="text-[11px] text-gray-500 text-center">
                Arahkan kamera aplikasi pembayaran atau simpan gambar QRIS untuk di-scan dari galeri HP Anda.
              </p>
            </div>

            {/* Footer Aksi Modal */}
            <div className="px-4 py-3 border-t border-gray-200 bg-gray-50 flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={isDownloadingQris}
                onClick={() => void handleDownloadQris()}
                className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 active:bg-pink-800 text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                <ArrowDownTrayIcon className="h-4 w-4 shrink-0" />
                <span>
                  {isDownloadingQris
                    ? 'Mengunduh...'
                    : qrisDownloadStatus === 'done'
                      ? 'QRIS Tersimpan'
                      : 'Download QRIS'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setIsQrisPreviewOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-100 text-sm font-semibold text-gray-700 transition-colors shrink-0"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TenantBillingPanel;
