import React, { useState, useEffect, useRef } from 'react';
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
} from '@/components/Icons';
import LoginBackgroundShell from '@/components/LoginBackgroundShell';
import type { LoginBackgroundConfig } from '../shared/loginBackgroundConfig';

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
  const [storeIdentifier, setStoreIdentifier] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [phoneLast4, setPhoneLast4] = useState('');
  const [isPrefilledFromLink, setIsPrefilledFromLink] = useState(false);
  const [isPhoneLocked, setIsPhoneLocked] = useState(true);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [trackingData, setTrackingData] = useState<TrackingResponse | null>(null);

  const phoneInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    document.title = 'Cek Status & Riwayat Pesanan';
    const params = new URLSearchParams(window.location.search);
    const tokoParam = (params.get('toko') || params.get('slug') || '').trim();
    const invParam = (params.get('inv') || params.get('nota') || '').trim();

    if (tokoParam) setStoreIdentifier(tokoParam);
    if (invParam) setInvoiceNumber(invParam);

    const hasPrefill = Boolean(tokoParam && invParam);
    setIsPrefilledFromLink(hasPrefill);

    if (hasPrefill) {
      setTimeout(() => {
        setIsPhoneLocked(false);
        phoneInputRef.current?.focus();
      }, 150);
    }
  }, []);

  const handleTrack = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanStore = storeIdentifier.trim();
    const cleanInv = invoiceNumber.trim();
    const cleanPhone = phoneLast4.trim();

    if (!cleanStore || !cleanInv || !/^\d{4}$/.test(cleanPhone)) {
      setErrorMessage(
        'Mohon lengkapi identitas toko, nomor nota, dan tepat 4 digit terakhir nomor HP pelanggan.'
      );
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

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
        throw new Error(data?.message || 'Gagal menghubungi server pelacakan.');
      }

      setTrackingData(data);
      if (!data.found) {
        setErrorMessage(data.message || 'Data pesanan tidak ditemukan.');
      } else if (data.store?.name) {
        document.title = `Cek Order - ${data.store.name}`;
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Terjadi kesalahan koneksi. Silakan coba lagi.');
      setTrackingData(null);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetSearch = () => {
    setTrackingData(null);
    setPhoneLast4('');
    setErrorMessage(null);
    if (typeof document !== 'undefined') {
      document.title = 'Cek Status & Riwayat Pesanan';
    }
    setTimeout(() => {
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
                  onClick={handleResetSearch}
                  className="text-xs font-semibold text-pink-700 hover:text-pink-900 bg-pink-50 hover:bg-pink-100 border border-pink-200 px-3.5 py-2 rounded-xl transition-colors flex-shrink-0"
                >
                  ← Cek Pesanan Lain
                </button>
              </div>
            )}

            {!hasResult && (
              <div className="space-y-5">
                <div className="border-b border-slate-100 pb-4">
                  <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
                    <ShieldCheckIcon className="h-6 w-6 text-pink-600 flex-shrink-0" />
                    <span>Cek Status & Riwayat Pesanan</span>
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Untuk melihat detail status pesanan Anda secara real-time masukkan 4 digit
                    terakhir nomor HP saat pemesanan.
                  </p>
                </div>

                <form
                  onSubmit={handleTrack}
                  className="space-y-4"
                  autoComplete="off"
                  data-form-type="other"
                >
                  {isPrefilledFromLink ? (
                    <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                          Target Toko & Nota
                        </span>
                        <span className="text-xs sm:text-sm font-bold text-slate-800 block mt-0.5 truncate">
                          {storeIdentifier} / <span className="uppercase">{invoiceNumber}</span>
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex-shrink-0">
                        Tautan Aktif
                      </span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Nama / Kode Toko
                        </label>
                        <input
                          type="text"
                          autoComplete="off"
                          data-lpignore="true"
                          data-1p-ignore="true"
                          name="store_slug_ref"
                          value={storeIdentifier}
                          onChange={(e) => setStoreIdentifier(e.target.value)}
                          placeholder="Contoh: nala-media-digital-printing"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-pink-600 focus:ring-1 focus:ring-pink-600"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Nomor Nota / Invoice
                        </label>
                        <input
                          type="text"
                          autoComplete="off"
                          data-lpignore="true"
                          data-1p-ignore="true"
                          name="invoice_code_ref"
                          value={invoiceNumber}
                          onChange={(e) => setInvoiceNumber(e.target.value)}
                          placeholder="Contoh: INV-33281"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 text-sm uppercase focus:outline-none focus:border-pink-600 focus:ring-1 focus:ring-pink-600"
                          required
                        />
                      </div>
                    </div>
                  )}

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
                      Masukkan 4 digit nomor HP yang terdaftar pada nota pesanan.
                    </p>
                  </div>

                  {errorMessage && (
                    <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-1.5">
                      <p className="font-semibold">{errorMessage}</p>
                      <p className="text-[11px] font-semibold text-rose-900 pt-1.5 border-t border-rose-200/70 leading-relaxed">
                        Jika nomor gagal. Segera hubungi admin berapa nomor HP yang di daftarkan di
                        Database
                      </p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <MagnifyingGlassIcon className="h-4 w-4" />
                    <span>{isLoading ? 'Mencari Pesanan...' : 'Cek Status Pesanan'}</span>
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
                            const title =
                              item.product_name?.trim() ||
                              item.description?.trim() ||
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
                            const extraNote =
                              item.description?.trim() &&
                              item.description.trim() !== title
                                ? item.description.trim()
                                : '';
                            const subMeta = [
                              item.category?.trim() || null,
                              finishingLabel ? `Finishing: ${finishingLabel}` : null,
                              extraNote || null,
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
                        onClick={handleResetSearch}
                        className="py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors flex items-center justify-center"
                      >
                        Cek Pesanan Lain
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
            <p>© {new Date().getFullYear()} Layanan Pelacakan Pesanan Mandiri.</p>
          </footer>
        </div>
      )}
    </LoginBackgroundShell>
  );
};