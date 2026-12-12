import React, { useState, useEffect, useRef } from 'react';
import { BuildingStorefrontIcon, MagnifyingGlassIcon, CheckCircleIcon, CalendarDaysIcon, ChatBubbleLeftRightIcon, PinIcon, ShieldCheckIcon } from './Icons';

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

export const PublicOrderTrackingView: React.FC = () => {
  const [storeIdentifier, setStoreIdentifier] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [phoneLast4, setPhoneLast4] = useState('');

  const [isEditableStore, setIsEditableStore] = useState(false);
  const [isEditableInvoice, setIsEditableInvoice] = useState(false);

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
      setIsEditableStore(false);
      setIsEditableInvoice(false);
      setTimeout(() => {
        phoneInputRef.current?.focus();
      }, 150);
    } else {
      setIsEditableStore(true);
      setIsEditableInvoice(true);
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

  const store = trackingData?.store;
  const order = trackingData?.order;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 text-slate-100 flex flex-col justify-between py-8 px-4 sm:px-6 lg:px-8 selection:bg-pink-500 selection:text-white">
      <div className="max-w-xl w-full mx-auto space-y-6">
        {/* Header Toko / Branding */}
        <div className="text-center space-y-2">
          {store?.logo_url ? (
            <div className="inline-block p-2 bg-white/10 backdrop-blur rounded-2xl shadow-inner mb-1">
              <img src={store.logo_url} alt={store.name || 'Logo Toko'} className="h-16 w-16 object-contain rounded-xl mx-auto" />
            </div>
          ) : (
            <div className="inline-flex items-center justify-center h-16 w-16 rounded-2xl bg-indigo-600/30 border border-indigo-400/30 text-indigo-300 mb-1">
              <BuildingStorefrontIcon className="h-8 w-8" />
            </div>
          )}
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {store?.name || 'Pelacakan Pesanan'}
          </h1>
          {store?.branch_name && (
            <p className="text-xs font-semibold text-indigo-300 uppercase tracking-wider">
              Cabang: {store.branch_name}
            </p>
          )}
          {store?.slogan && <p className="text-sm text-slate-300 italic">{store.slogan}</p>}
        </div>

        {/* Form Input / Kartu Pelacakan */}
        <div className="bg-white/10 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl p-6 sm:p-8 space-y-5">
          <div className="border-b border-white/10 pb-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <ShieldCheckIcon className="h-5 w-5 text-indigo-400" />
              <span>Cek Status &amp; Riwayat Pesanan</span>
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              Masukkan nomor nota dan 4 digit terakhir nomor HP Anda untuk melihat status cetak secara real-time.
            </p>
          </div>

          <form onSubmit={handleTrack} className="space-y-4">
            {/* Toko / Slug */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Nama / Kode Toko</label>
              {isEditableStore ? (
                <input
                  type="text"
                  value={storeIdentifier}
                  onChange={(e) => setStoreIdentifier(e.target.value)}
                  placeholder="Contoh: percetakan-maju atau Nama Toko"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/60 border border-slate-700 text-white text-sm focus:outline-none focus:border-indigo-500"
                  required
                />
              ) : (
                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-900/40 border border-slate-700 text-slate-200 text-sm">
                  <span className="font-semibold">{storeIdentifier}</span>
                  <button
                    type="button"
                    onClick={() => setIsEditableStore(true)}
                    className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 underline"
                  >
                    Ubah
                  </button>
                </div>
              )}
            </div>

            {/* Nomor Invoice */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Nomor Nota / Invoice</label>
              {isEditableInvoice ? (
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="Contoh: INV-00123"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/60 border border-slate-700 text-white text-sm focus:outline-none focus:border-indigo-500 uppercase"
                  required
                />
              ) : (
                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-900/40 border border-slate-700 text-slate-200 text-sm">
                  <span className="font-semibold uppercase">{invoiceNumber}</span>
                  <button
                    type="button"
                    onClick={() => setIsEditableInvoice(true)}
                    className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 underline"
                  >
                    Ubah
                  </button>
                </div>
              )}
            </div>

            {/* 4 Digit Terakhir No HP */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">4 Digit Terakhir No. HP Pelanggan</label>
              <input
                ref={phoneInputRef}
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={phoneLast4}
                onChange={(e) => setPhoneLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/60 border border-slate-700 text-white text-sm tracking-widest text-center focus:outline-none focus:border-indigo-500 font-bold"
                required
              />
              <p className="text-[11px] text-slate-400 mt-1">Demi keamanan privasi, masukkan 4 digit terakhir nomor HP saat pemesanan.</p>
            </div>

            {errorMessage && (
              <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs font-medium text-center">
                {errorMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-pink-600 hover:from-indigo-500 hover:to-pink-500 text-white text-sm font-bold shadow-lg shadow-indigo-600/30 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <MagnifyingGlassIcon className="h-4 w-4" />
              <span>{isLoading ? 'Mencari Pesanan...' : 'Cek Status Pesanan'}</span>
            </button>
          </form>
        </div>

        {/* Hasil Pelacakan Pesanan */}
        {trackingData && trackingData.found && order && (
          <div className="bg-white/10 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl p-6 sm:p-8 space-y-6">
            {/* Status Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-white/10 pb-4">
              <div>
                <p className="text-xs text-slate-400">Nota: <span className="font-bold text-white">{order.invoice_number}</span></p>
                <p className="text-sm font-semibold text-slate-200 mt-0.5">Pelanggan: {order.customer_name_masked}</p>
              </div>
              <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                order.payment_status === 'paid' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
              }`}>
                {order.payment_status_label}
              </span>
            </div>

            {/* Status Produksi Badge */}
            <div className="p-4 rounded-xl bg-indigo-950/60 border border-indigo-500/30 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-indigo-300 font-semibold uppercase tracking-wider">Status Produksi</span>
                <span className="text-xs text-slate-300">Tahap {order.status_step} dari {order.total_steps}</span>
              </div>
              <p className="text-lg font-bold text-white flex items-center gap-2">
                <CheckCircleIcon className="h-5 w-5 text-indigo-400 flex-shrink-0" />
                <span>{order.status_label}</span>
              </p>
              <p className="text-xs text-slate-300 leading-relaxed">{order.status_description}</p>
            </div>

            {/* Rincian Item */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Rincian Pesanan</h3>
              <div className="bg-slate-900/50 border border-slate-700/60 rounded-xl p-4 space-y-2 text-sm">
                <p className="font-medium text-white">{order.item_summary}</p>
                {order.summary && <p className="text-xs text-slate-300 italic">{order.summary}</p>}
                <div className="border-t border-slate-800 pt-2 flex justify-between text-xs text-slate-300 font-semibold">
                  <span>Total Tagihan</span>
                  <span className="text-indigo-300">{formatCurrency(order.total_amount)}</span>
                </div>
                {order.remaining_amount > 0 && (
                  <div className="flex justify-between text-xs text-rose-300 font-semibold">
                    <span>Sisa Tagihan</span>
                    <span>{formatCurrency(order.remaining_amount)}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Info Kontak Toko & Tombol WhatsApp */}
            {store && (
              <div className="border-t border-white/10 pt-5 space-y-3">
                <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Informasi &amp; Kontak Toko</h3>
                <div className="text-xs text-slate-300 space-y-1.5">
                  {store.address && (
                    <p className="flex items-start gap-2">
                      <PinIcon className="h-4 w-4 text-indigo-400 flex-shrink-0 mt-0.5" />
                      <span>{store.address}</span>
                    </p>
                  )}
                  {store.open_hours && (
                    <p className="flex items-center gap-2">
                      <CalendarDaysIcon className="h-4 w-4 text-indigo-400 flex-shrink-0" />
                      <span>Jam Buka: {store.open_hours}</span>
                    </p>
                  )}
                </div>

                {store.whatsapp_url && (
                  <a
                    href={store.whatsapp_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20"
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
      <footer className="text-center py-6 text-xs text-slate-500">
        <p>&copy; {new Date().getFullYear()} Layanan Pelacakan Pesanan Mandiri.</p>
      </footer>
    </div>
  );
};
