import React, { useState, useEffect, useRef } from 'react';
import { MagnifyingGlassIcon, CheckCircleIcon, CalendarDaysIcon, ChatBubbleLeftRightIcon, PinIcon, ShieldCheckIcon } from '@/components/Icons';
import LoginBackgroundShell from '@/components/LoginBackgroundShell';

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

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(val);

const formatIndonesianDate = (dateStr?: string) => {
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

export const PublicOrderTrackingView: React.FC = () => {
  const [storeIdentifier, setStoreIdentifier] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [phoneLast4, setPhoneLast4] = useState('');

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

    if (tokoParam && invParam) {
      setTimeout(() => {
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
      setErrorMessage('Mohon lengkapi identitas toko, nomor nota, dan tepat 4 digit terakhir nomor HP pelanggan.');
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
      phoneInputRef.current?.focus();
    }, 100);
  };

  const store = trackingData?.store;
  const order = trackingData?.order;
  const hasResult = trackingData && trackingData.found && order;

  return (
    <LoginBackgroundShell>
      {({ hasBackgroundImage }) => (
        <div className="w-full max-w-xl mx-auto space-y-6 py-6">
          {/* Card Putih Bersih (Tanpa Logo di Atas Kartu) */}
          <div
            className={`bg-white text-slate-900 rounded-2xl p-6 sm:p-8 space-y-6 ${
              hasBackgroundImage ? 'shadow-2xl border border-white/80' : 'shadow-xl border border-slate-200'
            }`}
          >
            {/* Header Informasi Toko jika Hasil Ditemukan */}
            {hasResult && store && (
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  {store.logo_url && (
                    <img src={store.logo_url} alt={store.name || 'Toko'} className="h-10 w-10 object-contain rounded-lg border border-slate-100" />
                  )}
                  <div>
                    <h2 className="text-base font-bold text-slate-900">{store.name}</h2>
                    {store.branch_name && <p className="text-xs font-semibold text-indigo-600">{store.branch_name}</p>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleResetSearch}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-lg transition-colors"
                >
                  Cek Pesanan Lain
                </button>
              </div>
            )}

            {/* Sembunyikan form jika hasil sudah muncul */}
            {!hasResult && (
              <div className="space-y-5">
                <div className="border-b border-slate-100 pb-4">
                  <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 flex items-center gap-2">
                    <ShieldCheckIcon className="h-6 w-6 text-indigo-600" />
                    <span>Cek Status &amp; Riwayat Pesanan</span>
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Untuk melihat detail status pesanan Anda secara real-time masukkan 4 digit terakhir nomor HP saat pemesanan.
                  </p>
                </div>

                <form onSubmit={handleTrack} className="space-y-4" autoComplete="off">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                      <span className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Toko / Nota</span>
                      <span className="text-xs font-bold text-slate-800 truncate block mt-0.5">
                        {storeIdentifier || '-'} / <span className="uppercase">{invoiceNumber || '-'}</span>
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      4 Digit Terakhir No. HP Pelanggan
                    </label>
                    <input
                      ref={phoneInputRef}
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      autoComplete="off"
                      name="customer_code_pin_4d"
                      id="customer_code_pin_4d"
                      value={phoneLast4}
                      onChange={(e) => setPhoneLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 text-base tracking-[0.5em] text-center font-bold focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
                      required
                    />
                    <p className="text-[11px] text-slate-500 mt-1">Masukkan 4 digit nomor HP yang terdaftar pada nota pesanan.</p>
                  </div>

                  {errorMessage && (
                    <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium space-y-1">
                      <p>{errorMessage}</p>
                      <p className="text-[11px] font-semibold text-rose-900 pt-1 border-t border-rose-200/60">
                        Jika nomor gagal. Segera hubungi admin berapa nomor HP yang di daftarkan di Database
                      </p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3.5 rounded-xl bg-gradient-to-r from-indigo-600 to-pink-600 hover:from-indigo-500 hover:to-pink-500 text-white text-sm font-bold shadow-lg shadow-indigo-600/25 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <MagnifyingGlassIcon className="h-4 w-4" />
                    <span>{isLoading ? 'Mencari Pesanan...' : 'Cek Status Pesanan'}</span>
                  </button>
                </form>
              </div>
            )}

            {/* Hasil Pelacakan Pesanan */}
            {hasResult && order && (
              <div className="space-y-6">
                {/* Status Header */}
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-indigo-50/60 border border-indigo-100 p-4 rounded-xl">
                  <div>
                    <p className="text-xs text-slate-500">Nomor Nota: <span className="font-bold text-slate-900 uppercase">{order.invoice_number}</span></p>
                    <p className="text-xs font-semibold text-slate-700 mt-0.5">Pemesan: {order.customer_name_masked}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                      <CalendarDaysIcon className="h-3.5 w-3.5 text-indigo-600" />
                      <span>Tanggal Order: {formatIndonesianDate(order.order_date)}</span>
                    </p>
                  </div>
                  <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                    order.payment_status === 'paid' ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-amber-100 text-amber-800 border border-amber-200'
                  }`}>
                    {order.payment_status_label}
                  </span>
                </div>

                {/* Status Produksi Badge */}
                <div className="p-4 rounded-xl bg-slate-900 text-white space-y-2 shadow-md">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-indigo-300 font-semibold uppercase tracking-wider">Status Produksi</span>
                    <span className="text-[11px] text-slate-300">Tahap {order.status_step} dari {order.total_steps}</span>
                  </div>
                  <p className="text-lg font-bold text-white flex items-center gap-2">
                    <CheckCircleIcon className="h-5 w-5 text-indigo-400 flex-shrink-0" />
                    <span>{order.status_label}</span>
                  </p>
                  <p className="text-xs text-slate-300 leading-relaxed">{order.status_description}</p>
                </div>

                {/* Rincian Item */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Rincian Pesanan</h3>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5 text-sm">
                    <p className="font-semibold text-slate-900">{order.item_summary}</p>
                    {order.summary && <p className="text-xs text-slate-600 italic">{order.summary}</p>}
                    <div className="border-t border-slate-200 pt-2.5 flex justify-between text-xs text-slate-700 font-bold">
                      <span>Total Tagihan</span>
                      <span className="text-indigo-600">{formatCurrency(order.total_amount)}</span>
                    </div>
                    {order.remaining_amount > 0 && (
                      <div className="flex justify-between text-xs text-rose-600 font-bold">
                        <span>Sisa Tagihan</span>
                        <span>{formatCurrency(order.remaining_amount)}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Info Kontak Toko & Tombol WhatsApp */}
                {store && (
                  <div className="border-t border-slate-100 pt-4 space-y-3">
                    <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Informasi &amp; Kontak Toko</h3>
                    <div className="text-xs text-slate-600 space-y-1.5">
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
                        className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20"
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

          {/* Footer Minimalis */}
          <footer className="text-center py-4 text-xs text-slate-400">
            <p>&copy; {new Date().getFullYear()} Layanan Pelacakan Pesanan Mandiri.</p>
          </footer>
        </div>
      )}
    </LoginBackgroundShell>
  );
};
