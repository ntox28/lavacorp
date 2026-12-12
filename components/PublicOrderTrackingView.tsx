import React, { useState, useEffect, useRef } from 'react';
import {
  MagnifyingGlassIcon,
  CheckCircleIcon,
  CalendarDaysIcon,
  ChatBubbleLeftRightIcon,
  PinIcon,
  ShieldCheckIcon,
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
  description?: string;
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
  { step: 1, label: 'Belum Diproses' },
  { step: 2, label: 'Dalam Antrian' },
  { step: 3, label: 'Proses Cetak' },
  { step: 4, label: 'Siap Ambil' },
  { step: 5, label: 'Telah Dikirim' },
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

  return (
    <LoginBackgroundShell loginBackground={loginBackground}>
      {({ hasBackgroundImage }) => (
        <div className="w-full max-w-2xl mx-auto space-y-5 py-6 px-4">
          <div
            className={`bg-white text-slate-900 rounded-2xl p-6 sm:p-8 space-y-6 ${
              hasBackgroundImage
                ? 'shadow-2xl border border-white/80'
                : 'shadow-lg border border-slate-200'
            }`}
          >
            {hasResult && store && (
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-slate-100 pb-4 gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {store.logo_url ? (
                    <img
                      src={store.logo_url}
                      alt={store.name || 'Toko'}
                      className="h-11 w-11 object-contain rounded-xl border border-slate-200 bg-slate-50 p-1 flex-shrink-0"
                    />
                  ) : (
                    <div className="h-11 w-11 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 font-bold text-base flex-shrink-0">
                      {(store.name || 'T').charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                      {store.name}
                    </h2>
                    {store.branch_name && (
                      <p className="text-xs font-medium text-indigo-600 truncate">
                        Cabang: {store.branch_name}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleResetSearch}
                  className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/70 px-3.5 py-2 rounded-xl transition-colors flex-shrink-0"
                >
                  ← Cek Pesanan Lain
                </button>
              </div>
            )}

            {!hasResult && (
              <div className="space-y-5">
                <div className="border-b border-slate-100 pb-4">
                  <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
                    <ShieldCheckIcon className="h-6 w-6 text-indigo-600 flex-shrink-0" />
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
                          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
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
                          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 text-sm uppercase focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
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
                      onFocus={() => setIsPhoneLocked(false)}
                      onChange={(e) =>
                        setPhoneLast4(e.target.value.replace(/\D/g, '').slice(0, 4))
                      }
                      placeholder="••••"
                      className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 text-lg tracking-[0.55em] text-center font-bold focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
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
                    className="w-full py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <MagnifyingGlassIcon className="h-4 w-4" />
                    <span>{isLoading ? 'Mencari Pesanan...' : 'Cek Status Pesanan'}</span>
                  </button>
                </form>
              </div>
            )}

            {hasResult && order && (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-slate-50 border border-slate-200/80 p-4 rounded-xl">
                  <div>
                    <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Nota Pesanan
                    </span>
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 uppercase">
                      {order.invoice_number}
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Pelanggan:{' '}
                      <span className="font-semibold text-slate-900">
                        {order.customer_name_masked}
                      </span>
                    </p>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-semibold ${
                      order.payment_status === 'paid'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {order.payment_status_label}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="bg-white border border-slate-200 p-3.5 rounded-xl space-y-1">
                    <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                      <CalendarDaysIcon className="h-3.5 w-3.5 text-indigo-600" />
                      <span>Tanggal Order Masuk</span>
                    </span>
                    <p className="text-xs font-bold text-slate-900">
                      {formatIndonesianDate(order.order_date)}
                    </p>
                  </div>

                  <div className="bg-white border border-slate-200 p-3.5 rounded-xl space-y-1">
                    <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                      <CalendarDaysIcon className="h-3.5 w-3.5 text-indigo-600" />
                      <span>Estimasi / Selesai</span>
                    </span>
                    <p className="text-xs font-bold text-slate-900">
                      {formatIndonesianDate(order.delivery_date)}
                    </p>
                  </div>

                  <div className="bg-white border border-slate-200 p-3.5 rounded-xl space-y-1">
                    <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                      Total Item
                    </span>
                    <p className="text-xs font-bold text-slate-900">
                      {order.item_count || order.items?.length || 1} Jenis Produk
                    </p>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 p-4 sm:p-5 rounded-xl space-y-4">
                  <div className="flex items-start justify-between border-b border-slate-200/80 pb-3 gap-3">
                    <div>
                      <span className="text-[11px] font-semibold text-indigo-600 uppercase tracking-wider">
                        Progres Produksi Real-time
                      </span>
                      <h4 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2 mt-0.5">
                        <CheckCircleIcon className="h-5 w-5 text-indigo-600 flex-shrink-0" />
                        <span>{order.status_label}</span>
                      </h4>
                    </div>
                    <span className="text-xs font-semibold px-3 py-1 rounded-full bg-white text-indigo-700 border border-indigo-200 flex-shrink-0">
                      Tahap {currentStep} / {totalSteps}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    {order.status_description}
                  </p>

                  <div className="grid grid-cols-5 gap-2 pt-1">
                    {PRODUCTION_STEPS.map((st) => {
                      const isReached = currentStep >= st.step;
                      const isCurrent = currentStep === st.step;
                      return (
                        <div key={st.step} className="space-y-1.5 text-center">
                          <div
                            className={`h-2 rounded-full transition-colors ${
                              isReached ? 'bg-indigo-600' : 'bg-slate-200'
                            } ${isCurrent ? 'ring-2 ring-indigo-200' : ''}`}
                          />
                          <span
                            className={`text-[10px] font-semibold block truncate ${
                              isCurrent
                                ? 'text-indigo-700 font-bold'
                                : isReached
                                ? 'text-slate-700'
                                : 'text-slate-400'
                            }`}
                          >
                            0{st.step} · {st.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Rincian Item & Tagihan
                  </h4>
                  <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-sm">
                    <div className="space-y-2">
                      <p className="font-bold text-slate-900 text-sm sm:text-base">
                        {order.item_summary}
                      </p>
                      {order.summary && (
                        <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                          {order.summary}
                        </p>
                      )}
                      {Array.isArray(order.items) && order.items.length > 0 && (
                        <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg bg-slate-50/60 px-3">
                          {order.items.map((item, idx) => (
                            <div
                              key={idx}
                              className="py-2 flex items-center justify-between gap-3 text-xs"
                            >
                              <span className="text-slate-700 font-medium">
                                {item.description || `Item ${idx + 1}`}
                                {typeof item.qty === 'number' ? ` (${item.qty}x)` : ''}
                              </span>
                              {typeof item.total === 'number' && (
                                <span className="font-semibold text-slate-900 flex-shrink-0">
                                  {formatCurrency(item.total)}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="border-t border-slate-200 pt-3 space-y-2 text-xs">
                      <div className="flex justify-between text-slate-700 font-semibold">
                        <span>Total Tagihan Pesanan</span>
                        <span className="text-slate-900 text-sm font-bold">
                          {formatCurrency(order.total_amount)}
                        </span>
                      </div>
                      {order.paid_amount > 0 && (
                        <div className="flex justify-between text-emerald-700 font-semibold">
                          <span>Sudah Dibayar</span>
                          <span>{formatCurrency(order.paid_amount)}</span>
                        </div>
                      )}
                      {order.remaining_amount > 0 && (
                        <div className="flex justify-between text-rose-600 font-bold text-sm border-t border-slate-100 pt-2">
                          <span>Sisa Kekurangan Tagihan</span>
                          <span>{formatCurrency(order.remaining_amount)}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {store && (
                  <div className="border-t border-slate-100 pt-4 space-y-3">
                    <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      Informasi Kontak Toko
                    </h4>
                    <div className="text-xs text-slate-600 space-y-2">
                      {store.address && (
                        <p className="flex items-start gap-2">
                          <PinIcon className="h-4 w-4 text-indigo-600 flex-shrink-0 mt-0.5" />
                          <span>{store.address}</span>
                        </p>
                      )}
                      {store.open_hours && (
                        <p className="flex items-center gap-2">
                          <CalendarDaysIcon className="h-4 w-4 text-indigo-600 flex-shrink-0" />
                          <span>Jam Buka: {store.open_hours}</span>
                        </p>
                      )}
                    </div>

                    {store.whatsapp_url && (
                      <a
                        href={store.whatsapp_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors flex items-center justify-center gap-2 shadow-sm"
                      >
                        <ChatBubbleLeftRightIcon className="h-4 w-4" />
                        <span>Hubungi Toko via WhatsApp</span>
                      </a>
                    )}
                  </div>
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