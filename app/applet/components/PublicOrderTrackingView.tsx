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



const PRODUCTION_STEPS = [

{ step: 1, label: 'Belum Diproses' },

{ step: 2, label: 'Dalam Antrian' },

{ step: 3, label: 'Proses Cetak' },

{ step: 4, label: 'Siap Ambil' },

{ step: 5, label: 'Telah Dikirim' },

];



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

<div className="w-full max-w-2xl mx-auto space-y-6 py-6 px-4">

{/* Card Putih Bersih Utama */}

<div

className={`bg-white text-slate-900 rounded-3xl p-6 sm:p-10 space-y-6 ${

hasBackgroundImage ? 'shadow-2xl border border-white/80' : 'shadow-xl border border-slate-200'

}`}

>

{/* Header Informasi Toko & Tombol Reset jika Hasil Ditemukan */}

{hasResult && store && (

<div className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-slate-100 pb-5 gap-3">

<div className="flex items-center gap-3.5">

{store.logo_url ? (

<img src={store.logo_url} alt={store.name || 'Toko'} className="h-12 w-12 object-contain rounded-xl border border-slate-100 bg-slate-50 p-1" />

) : (

<div className="h-12 w-12 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 font-bold text-lg">

{store.name?.charAt(0) || 'N'}

</div>

)}

<div>

<h2 className="text-base sm:text-lg font-extrabold text-slate-900">{store.name}</h2>

{store.branch_name && <p className="text-xs font-semibold text-indigo-600">Cabang: {store.branch_name}</p>}

</div>

</div>

<button

type="button"

onClick={handleResetSearch}

className="text-xs font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-3.5 py-2 rounded-xl transition-all shadow-sm"

>

← Cek Pesanan Lain

</button>

</div>

)}



{/* Sembunyikan form jika hasil sudah muncul */}

{!hasResult && (

<div className="space-y-6">

<div className="border-b border-slate-100 pb-5">

<h1 className="text-xl sm:text-2xl font-black text-slate-900 flex items-center gap-2.5">

<ShieldCheckIcon className="h-7 w-7 text-indigo-600" />

<span>Cek Status &amp; Riwayat Pesanan</span>

</h1>

<p className="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed">

Untuk melihat detail status pesanan Anda secara real-time masukkan 4 digit terakhir nomor HP saat pemesanan.

</p>

</div>



<form onSubmit={handleTrack} className="space-y-4" autoComplete="off">

<div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 flex items-center justify-between">

<div>

<span className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider">Target Toko &amp; Nota</span>

<span className="text-xs sm:text-sm font-black text-slate-800 tracking-wide mt-0.5 block">

{storeIdentifier || '-'} / <span className="uppercase">{invoiceNumber || '-'}</span>

</span>

</div>

<span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">

Terverifikasi Link

</span>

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

className="w-full px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-300 text-slate-900 text-lg tracking-[0.6em] text-center font-black focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"

required

/>

<p className="text-[11px] text-slate-500 mt-1.5 text-center">Masukkan 4 digit nomor HP yang terdaftar pada nota pesanan.</p>

</div>



{errorMessage && (

<div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium space-y-1.5">

<p className="font-bold">{errorMessage}</p>

<p className="text-[11px] font-bold text-rose-900 pt-1.5 border-t border-rose-200/60 leading-relaxed">

Jika nomor gagal. Segera hubungi admin berapa nomor HP yang di daftarkan di Database

</p>

</div>

)}



<button

type="submit"

disabled={isLoading}

className="w-full py-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-pink-600 hover:from-indigo-500 hover:to-pink-500 text-white text-sm font-extrabold shadow-xl shadow-indigo-600/30 transition-all flex items-center justify-center gap-2.5 disabled:opacity-50"

>

<MagnifyingGlassIcon className="h-4 w-4" />

<span>{isLoading ? 'Mencari Pesanan...' : 'Cek Status Pesanan'}</span>

</button>

</form>

</div>

)}



{/* Hasil Pelacakan Pesanan Yang Hidup & Terstruktur */}

{hasResult && order && (

<div className="space-y-6">

{/* Bagian Atas: Nomor Nota, Pemesan, Status Pembayaran */}

<div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-indigo-50/70 border border-indigo-100 p-4.5 rounded-2xl">

<div>

<span className="text-[11px] font-bold text-indigo-600 uppercase tracking-wider">Nota Pesanan</span>

<h3 className="text-base sm:text-lg font-black text-slate-900 uppercase tracking-wide">{order.invoice_number}</h3>

<p className="text-xs font-semibold text-slate-700 mt-0.5">Pemesan: <span className="font-bold text-slate-900">{order.customer_name_masked}</span></p>

</div>

<span className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold shadow-sm ${

order.payment_status === 'paid' ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-amber-100 text-amber-800 border border-amber-200'

}`}>

{order.payment_status_label}

</span>

</div>



{/* 3 Blok Informasi Berdampingan */}

<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">

<div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl space-y-1">

<span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider flex items-center gap-1">

<CalendarDaysIcon className="h-3 w-3 text-indigo-600" />

<span>Tanggal Order Masuk</span>

</span>

<p className="text-xs font-bold text-slate-900">{formatIndonesianDate(order.order_date)}</p>

</div>



<div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl space-y-1">

<span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider flex items-center gap-1">

<CalendarDaysIcon className="h-3 w-3 text-indigo-600" />

<span>Estimasi / Selesai</span>

</span>

<p className="text-xs font-bold text-slate-900">{formatIndonesianDate(order.delivery_date)}</p>

</div>



<div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl space-y-1">

<span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Total Item</span>

<p className="text-xs font-bold text-slate-900">{order.item_count || order.items?.length || 1} Jenis Produk</p>

</div>

</div>



{/* Bagian Progres Produksi (5 Langkah) */}

<div className="bg-slate-900 text-white p-5 rounded-2xl space-y-4 shadow-lg">

<div className="flex items-center justify-between border-b border-slate-800 pb-3">

<div>

<span className="text-[10px] font-extrabold text-indigo-400 uppercase tracking-wider">Progres Produksi Real-time</span>

<h4 className="text-sm sm:text-base font-black text-white flex items-center gap-2 mt-0.5">

<CheckCircleIcon className="h-5 w-5 text-indigo-400 flex-shrink-0" />

<span>{order.status_label}</span>

</h4>

</div>

<span className="text-xs font-bold px-3 py-1 rounded-full bg-indigo-600/40 text-indigo-300 border border-indigo-400/30">

Tahap {order.status_step} / {order.total_steps || 5}

</span>

</div>



<p className="text-xs text-slate-300 leading-relaxed">{order.status_description}</p>



{/* 5 Steps Indicator */}

<div className="grid grid-cols-5 gap-1.5 pt-2">

{PRODUCTION_STEPS.map((st) => {

const isReached = order.status_step >= st.step;

const isCurrent = order.status_step === st.step;

return (

<div key={st.step} className="space-y-1 text-center">

<div className={`h-1.5 rounded-full transition-all ${

isReached ? 'bg-indigo-500 shadow-sm shadow-indigo-500/50' : 'bg-slate-800'

} ${isCurrent ? 'ring-2 ring-white/60' : ''}`} />

<span className={`text-[9px] font-bold block truncate ${isCurrent ? 'text-white' : isReached ? 'text-indigo-300' : 'text-slate-500'}`}>

0{st.step}

</span>

</div>

);

})}

</div>

</div>



{/* Bagian Daftar Item & Tagihan */}

<div className="space-y-3">

<h4 className="text-xs font-black text-slate-400 uppercase tracking-wider">Rincian Item &amp; Tagihan</h4>

<div className="bg-slate-50 border border-slate-200 rounded-2xl p-4.5 space-y-3.5 text-sm">

<div className="space-y-2">

<p className="font-black text-slate-900 text-sm sm:text-base">{order.item_summary}</p>

{order.summary && <p className="text-xs text-slate-600 italic bg-white p-2.5 rounded-xl border border-slate-200/60">{order.summary}</p>}

</div>



<div className="border-t border-slate-200 pt-3 space-y-2 text-xs">

<div className="flex justify-between text-slate-700 font-bold">

<span>Total Tagihan Pesanan</span>

<span className="text-slate-900 text-sm">{formatCurrency(order.total_amount)}</span>

</div>

{order.paid_amount > 0 && (

<div className="flex justify-between text-emerald-700 font-bold">

<span>Sudah Dibayar</span>

<span>{formatCurrency(order.paid_amount)}</span>

</div>

)}

{order.remaining_amount > 0 && (

<div className="flex justify-between text-rose-600 font-extrabold text-sm border-t border-slate-200/60 pt-2">

<span>Sisa Kekurangan Tagihan</span>

<span>{formatCurrency(order.remaining_amount)}</span>

</div>

)}

</div>

</div>

</div>



{/* Info Kontak Toko & Tombol WhatsApp */}

{store && (

<div className="border-t border-slate-100 pt-4 space-y-3.5">

<h4 className="text-xs font-black text-slate-400 uppercase tracking-wider">Informasi Kontak Toko</h4>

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

className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25"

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