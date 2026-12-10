import React, { useEffect, useMemo, useRef, useState } from 'react';
import { type PlatformBranding } from '../types';
import { CheckCircleIcon, SparklesIcon } from './Icons';
import {
  generateDemoCredentials,
  activateDemoSession,
  getDemoSession,
  type DemoSessionRecord,
} from '../src/demo/demoSessionManager';
import { resetDemoDatabase } from '../src/demo/demoSupabaseAdapter';

interface PublicPlanItem {
  code: string;
  name: string;
  description: string;
  priceMonthly: number;
  maxBranches: number;
  maxUsersPerBranch: number;
  enforceOnePerRole: boolean;
}

interface RegisterPageProps {
  platformBranding?: PlatformBranding;
  onEnterDemoMode?: () => void;
}

const DEFAULT_WHATSAPP_NUMBER = '6282247770012';

const resolveWhatsappNumber = (supportContact?: string): string => {
  const digits = (supportContact || '').replace(/\D/g, '');
  if (!digits) return DEFAULT_WHATSAPP_NUMBER;
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  if (/^62\d{8,14}$/.test(normalized) || /^\d{10,15}$/.test(normalized)) {
    return normalized;
  }
  return DEFAULT_WHATSAPP_NUMBER;
};

const formatWhatsappDisplay = (waDigits: string): string => {
  if (waDigits.startsWith('62') && waDigits.length >= 10) {
    const local = `0${waDigits.slice(2)}`;
    return local.replace(/(\d{4})(\d{4})(\d+)/, '$1-$2-$3');
  }
  return waDigits;
};

const FALLBACK_PLANS: PublicPlanItem[] = [
  {
    code: 'trial',
    name: 'Trial',
    description: 'Uji coba gratis 1 hari untuk mencoba alur operasional inti POS, produksi, dan pembayaran.',
    priceMonthly: 0,
    maxBranches: 1,
    maxUsersPerBranch: 4,
    enforceOnePerRole: true,
  },
  {
    code: 'basic',
    name: 'Basic',
    description: 'Ideal untuk 1 cabang percetakan dengan tim inti, kontrol stok, dan pengaturan lengkap.',
    priceMonthly: 299000,
    maxBranches: 1,
    maxUsersPerBranch: 4,
    enforceOnePerRole: true,
  },
  {
    code: 'pro',
    name: 'Pro',
    description: 'Untuk percetakan berkembang hingga 3 cabang dengan laporan bisnis, kas, payroll, dan layout cetak.',
    priceMonthly: 499000,
    maxBranches: 3,
    maxUsersPerBranch: 15,
    enforceOnePerRole: false,
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    description: 'Skala penuh hingga 5 cabang dengan seluruh modul bisnis, Keuangan Owner, dan Manajemen Data.',
    priceMonthly: 999000,
    maxBranches: 5,
    maxUsersPerBranch: 30,
    enforceOnePerRole: false,
  },
];

const PLAN_FEATURE_MATRIX: Record<string, { description: string; highlights: string[] }> = {
  trial: {
    description: 'Uji coba gratis 1 hari untuk mencoba alur operasional inti POS, produksi, dan pembayaran.',
    highlights: [
      'Dashboard Penjualan & Produksi, Order/Kasir, Status Produksi & Pembayaran',
      'Pengeluaran Operasional, Master Data lengkap, Info Toko & Metode Bayar',
    ],
  },
  basic: {
    description: 'Ideal untuk 1 cabang percetakan dengan tim inti, kontrol stok, dan pengaturan lengkap.',
    highlights: [
      'Semua fitur Trial + Inventori Stok & Pengeluaran Cicilan Bank/Pemasok',
      'Seluruh tab Pengaturan terbuka (Manajemen Tim, Hak Akses, Notifikasi & Backup)',
    ],
  },
  pro: {
    description: 'Untuk percetakan berkembang hingga 3 cabang dengan laporan bisnis, kas, payroll, dan layout cetak.',
    highlights: [
      'Semua fitur Basic + Arus Kas, Pembelian, Layout Cetak, Payroll & Laporan Lengkap',
      'Pengeluaran Pribadi/Non-Operasional & kontrol multi-cabang (tanpa Keuangan Owner)',
    ],
  },
  enterprise: {
    description: 'Skala penuh hingga 5 cabang dengan seluruh modul bisnis, Keuangan Owner, dan Manajemen Data.',
    highlights: [
      '100% seluruh menu & sub-tab terbuka penuh tanpa batasan paket',
      'Termasuk Keuangan Owner (Tutup Buku, Prive, Alokasi) & Manajemen Data Massal',
    ],
  },
};

const formatIdr = (amount: number): string =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(Math.round(amount || 0));

const RegisterPage: React.FC<RegisterPageProps> = ({ platformBranding, onEnterDemoMode }) => {
  const [plans, setPlans] = useState<PublicPlanItem[]>(FALLBACK_PLANS);
  const [selectedPlanCode, setSelectedPlanCode] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [formError, setFormError] = useState('');
  const [submittedWaUrl, setSubmittedWaUrl] = useState('');
  const [submittedMessage, setSubmittedMessage] = useState('');

  // State khusus tab Uji Cepat Demo 1 Jam
  const [activeTab, setActiveTab] = useState<'plans' | 'demo1h'>('plans');
  const [demoCreds, setDemoCreds] = useState<DemoSessionRecord | null>(null);
  const [demoCopied, setDemoCopied] = useState(false);

  const formSectionRef = useRef<HTMLElement | null>(null);

  const showPlatformName = platformBranding?.visibility?.showPlatformName !== false;
  const showPlatformSlogan = platformBranding?.visibility?.showPlatformSlogan !== false;
  const showPlatformLogo = platformBranding?.visibility?.showPlatformLogo !== false;
  const showSupportContact = platformBranding?.visibility?.showSupportContact !== false;

  const brandName = platformBranding?.platformName?.trim() || 'PrintSaaS';
  const brandSlogan = platformBranding?.platformSlogan?.trim() || 'Sistem POS & Produksi Percetakan';
  const brandLogoUrl = platformBranding?.platformLogoUrl?.trim() || '/logo-full.svg';
  const waNumber = useMemo(
    () => resolveWhatsappNumber(showSupportContact ? platformBranding?.supportContact : undefined),
    [showSupportContact, platformBranding?.supportContact]
  );
  const waDisplay = useMemo(() => formatWhatsappDisplay(waNumber), [waNumber]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/public/plans');
        if (!res.ok) return;
        const body = await res.json().catch(() => ({}));
        if (!cancelled && Array.isArray(body?.plans) && body.plans.length > 0) {
          setPlans(body.plans);
        }
      } catch {
        // Fallback plans already populated
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Cek apakah sudah ada session demo tersimpan saat halaman dimuat
  useEffect(() => {
    const existing = getDemoSession();
    if (existing) {
      setDemoCreds(existing);
    }
  }, []);

  const displayPlans = useMemo(() => {
    const order = new Map<string, number>([
      ['trial', 1],
      ['basic', 2],
      ['pro', 3],
      ['enterprise', 4],
    ]);
    return [...plans]
      .filter((p) => order.has((p.code || '').toLowerCase()))
      .sort((a, b) => (order.get(a.code.toLowerCase()) || 99) - (order.get(b.code.toLowerCase()) || 99));
  }, [plans]);

  const selectedPlan = useMemo(
    () => displayPlans.find((p) => p.code.toLowerCase() === (selectedPlanCode || '').toLowerCase()) || null,
    [displayPlans, selectedPlanCode]
  );

  const handleSelectPlan = (planCode: string) => {
    setActiveTab('plans');
    setSelectedPlanCode(planCode);
    setFormError('');
    setSubmittedWaUrl('');
    setSubmittedMessage('');
    setTimeout(() => {
      formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleGenerateDemo = () => {
    const newCreds = generateDemoCredentials({
      storeName: 'Cetak Cepat Studio Demo',
      ownerName: 'Uji Cepat Tamu',
    });
    resetDemoDatabase(newCreds);
    setDemoCreds(newCreds);
    setDemoCopied(false);
  };

  const handleCopyDemoCreds = () => {
    if (!demoCreds) return;
    const text = `KREDENSIAL DEMO 1 JAM (Aplikasi Digital Printing)\nEmail: ${demoCreds.email}\nPassword: ${demoCreds.password}\nMasa Berlaku: Tepat 1 Jam\nSilakan masuk melalui halaman login aplikasi.`;
    navigator.clipboard.writeText(text).then(() => {
      setDemoCopied(true);
      setTimeout(() => setDemoCopied(false), 3000);
    });
  };

  const handleWhatsappDemo = () => {
    if (!demoCreds) return;
    const msg = `Halo, saya telah men-generate akun demo uji cepat 1 jam untuk mencoba aplikasi digital printing:\n\nEmail: ${demoCreds.email}\nPassword: ${demoCreds.password}\n\nCatatan: AKUN DEMO UJI CEPAT INI HANYA BERLAKU 1 JAM.`;
    const waUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(msg)}`;
    const anchor = document.createElement('a');
    anchor.href = waUrl;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleStartDemoNow = () => {
    if (!demoCreds) return;
    activateDemoSession(demoCreds);
    if (onEnterDemoMode) {
      onEnterDemoMode();
    } else {
      window.location.href = '/';
    }
  };

  const buildWhatsappMessage = (
    plan: PublicPlanItem,
    cleanName: string,
    cleanCity: string,
    cleanBusiness: string
  ): string => {
    const businessPart = cleanBusiness ? ` (${cleanBusiness})` : '';
    const code = plan.code.toLowerCase();
    if (code === 'trial') {
      return `Halo, nama saya ${cleanName} dari kota ${cleanCity}${businessPart} ingin mencoba paket Trial / melihat demo aplikasi digital printing yang saya lihat di nalamedia.com`;
    }
    return `Halo, nama saya ${cleanName} dari kota ${cleanCity}${businessPart} ingin mendaftar dan berlangganan paket ${plan.name} (${formatIdr(plan.priceMonthly)}/bulan) aplikasi digital printing yang saya lihat di nalamedia.com`;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!selectedPlan) {
      setFormError('Silakan pilih salah satu paket terlebih dahulu.');
      return;
    }

    const cleanName = name.trim();
    const cleanCity = city.trim();
    const cleanBusiness = businessName.trim();

    if (cleanName.length < 2) {
      setFormError('Silakan isi nama lengkap Anda.');
      return;
    }
    if (cleanCity.length < 2) {
      setFormError('Silakan isi asal kota Anda.');
      return;
    }

    const message = buildWhatsappMessage(selectedPlan, cleanName, cleanCity, cleanBusiness);
    const waUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`;

    setSubmittedMessage(message);
    setSubmittedWaUrl(waUrl);

    const anchor = document.createElement('a');
    anchor.href = waUrl;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {showPlatformLogo && (
              <img src={brandLogoUrl} alt={brandName} className="h-10 w-auto object-contain" />
            )}
            {(showPlatformName || showPlatformSlogan) && (
              <div>
                {showPlatformName && (
                  <p className="font-bold text-slate-900 leading-tight">{brandName}</p>
                )}
                {showPlatformSlogan && (
                  <p className="text-xs text-slate-500">{brandSlogan}</p>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-3">
            <a
              href="/login"
              className="text-xs sm:text-sm font-semibold text-pink-600 hover:text-pink-700 transition-colors"
            >
              Masuk / Login
            </a>
            <a
              href="https://nalamedia.com/aplikasi"
              className="text-xs sm:text-sm font-semibold text-slate-600 hover:text-slate-900 transition-colors hidden sm:inline"
            >
              nalamedia.com
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-12">
        {/* Intro Hero */}
        <section className="max-w-3xl space-y-4">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-pink-700">
            <SparklesIcon className="h-4 w-4" />
            <span>Pendaftaran &amp; Uji Cepat Sistem POS</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight leading-tight">
            Kelola Kasir, Antrian Produksi, Piutang, hingga Keuangan Percetakan dalam Satu Sistem
          </h1>
          <p className="text-base text-slate-600 leading-relaxed">
            Pilih paket langganan sesuai kebutuhan usaha atau langsung coba simulasi instan melalui fitur{' '}
            <strong>Uji Cepat Demo 1 Jam</strong> tanpa perlu registrasi akun terlebih dahulu.
          </p>

          {/* Toggle Tab Utama: Pendaftaran Paket vs Uji Cepat Demo 1 Jam */}
          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={() => setActiveTab('plans')}
              className={`px-4 py-2.5 rounded-lg text-sm font-bold transition-all ${
                activeTab === 'plans'
                  ? 'bg-slate-900 text-white shadow'
                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Pendaftaran Paket &amp; Trial Resmi
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('demo1h');
                if (!demoCreds) {
                  handleGenerateDemo();
                }
              }}
              className={`px-4 py-2.5 rounded-lg text-sm font-bold transition-all inline-flex items-center gap-2 ${
                activeTab === 'demo1h'
                  ? 'bg-pink-600 text-white shadow'
                  : 'bg-pink-50 border border-pink-300 text-pink-700 hover:bg-pink-100'
              }`}
            >
              <SparklesIcon className="h-4 w-4" />
              <span>Uji Cepat Demo 1 Jam (Tanpa Request)</span>
            </button>
          </div>
        </section>

        {activeTab === 'demo1h' ? (
          /* SECTION KHUSUS UJI CEPAT DEMO 1 JAM */
          <section className="bg-white rounded-2xl border-2 border-pink-500 shadow-lg p-6 sm:p-10 space-y-6">
            <div className="max-w-2xl space-y-2">
              <span className="text-xs font-extrabold uppercase tracking-widest bg-pink-100 text-pink-700 px-3 py-1 rounded-full">
                Simulasi Instan Tanpa Registrasi
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                Generator Akun Demo Uji Cepat 1 Jam
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Coba langsung simulasi kasir, papan produksi, pembayaran piutang, pengeluaran operasional, dan master
                data secara instan langsung di browser Anda.
              </p>
            </div>

            {/* Kotak Peringatan Mencolok */}
            <div className="bg-amber-50 border-2 border-amber-400 rounded-xl p-4 sm:p-5 flex items-start gap-3.5">
              <div className="w-8 h-8 rounded-full bg-amber-400 text-slate-900 font-extrabold flex items-center justify-center flex-shrink-0 text-base">
                !
              </div>
              <div className="space-y-1">
                <p className="font-extrabold text-amber-900 text-sm sm:text-base">
                  AKUN DEMO UJI CEPAT INI HANYA BERLAKU 1 JAM
                </p>
                <p className="text-xs sm:text-sm text-amber-800 leading-relaxed">
                  Seluruh data simulasi, transaksi, dan kredensial berjalan sementara secara lokal di browser Anda.
                  Begitu waktu 1 jam berakhir atau sesi ditutup, data demo otomatis dibersihkan seluruhnya dan tidak
                  memengaruhi data utama sistem.
                </p>
              </div>
            </div>

            {demoCreds && (
              <div className="bg-slate-900 text-slate-100 rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-800">
                  <div>
                    <p className="text-xs text-slate-400 uppercase tracking-wider">Kredensial Demo Anda</p>
                    <p className="text-sm font-semibold text-pink-400">{demoCreds.storeName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerateDemo}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700 transition-colors"
                  >
                    🔄 Generate Kredensial Acak Baru
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-slate-800/80 rounded-lg p-3 border border-slate-700">
                    <span className="block text-xs text-slate-400 mb-1">Email Demo Acak:</span>
                    <span className="font-mono text-sm sm:text-base text-emerald-400 font-bold select-all">
                      {demoCreds.email}
                    </span>
                  </div>
                  <div className="bg-slate-800/80 rounded-lg p-3 border border-slate-700">
                    <span className="block text-xs text-slate-400 mb-1">Password Acak:</span>
                    <span className="font-mono text-sm sm:text-base text-pink-400 font-bold select-all">
                      {demoCreds.password}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleStartDemoNow}
                    className="px-6 py-3 rounded-lg bg-pink-600 hover:bg-pink-700 text-white font-bold text-sm shadow transition-colors flex items-center gap-2"
                  >
                    <span>🚀 Masuk &amp; Mulai Demo Sekarang</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyDemoCreds}
                    className="px-4 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-colors"
                  >
                    {demoCopied ? '✅ Berhasil Disalin!' : '📋 Salin Kredensial'}
                  </button>
                  <button
                    type="button"
                    onClick={handleWhatsappDemo}
                    className="px-4 py-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors flex items-center gap-1.5"
                  >
                    <span>💬 Kirim / Request via WhatsApp</span>
                  </button>
                </div>
              </div>
            )}
          </section>
        ) : (
          <>
            {/* 4 Paket: Trial, Basic, Pro, Enterprise */}
            <section aria-labelledby="paket-heading" className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
                <div>
                  <h2 id="paket-heading" className="text-xl font-bold text-slate-900">
                    Langkah 1: Pilih Paket yang Anda Inginkan
                  </h2>
                  <p className="text-sm text-slate-500">
                    Klik tombol pilih pada salah satu paket (Trial, Basic, Pro, atau Enterprise) untuk melanjutkan.
                  </p>
                </div>
                <p className="text-xs font-medium text-slate-500">Paket tahunan segera hadir</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
                {displayPlans.map((plan) => {
                  const code = plan.code.toLowerCase();
                  const isSelected = selectedPlan?.code.toLowerCase() === code;
                  const isPro = code === 'pro';
                  const isTrial = code === 'trial';
                  const accountLimitText = plan.enforceOnePerRole
                    ? `Maks ${plan.maxUsersPerBranch} akun tim (1 akun per role: Admin, Kasir, Office, Produksi)`
                    : `Maks ${plan.maxUsersPerBranch} akun tim per cabang`;

                  const matrixInfo = PLAN_FEATURE_MATRIX[code];
                  const cardDescription = matrixInfo?.description || plan.description;
                  const featureHighlights = matrixInfo?.highlights || [
                    'Akses operasional POS, produksi, dan master data sesuai paket aktif',
                  ];

                  return (
                    <div
                      key={plan.code}
                      className={`bg-white rounded-xl p-6 flex flex-col justify-between border transition-all ${
                        isSelected
                          ? 'border-pink-600 ring-2 ring-pink-500 shadow-lg'
                          : isPro
                            ? 'border-pink-300 shadow-sm hover:border-pink-500'
                            : 'border-slate-200 shadow-sm hover:border-slate-300'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-lg font-bold text-slate-900">{plan.name}</h3>
                          {isSelected ? (
                            <span className="text-xs font-bold uppercase tracking-wide text-pink-700">
                              Dipilih
                            </span>
                          ) : isPro ? (
                            <span className="text-xs font-bold uppercase tracking-wide text-pink-600">
                              Populer
                            </span>
                          ) : isTrial ? (
                            <span className="text-xs font-bold uppercase tracking-wide text-sky-700">
                              Uji Coba
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs text-slate-500 mt-1.5 min-h-[3.25rem] leading-relaxed">
                          {cardDescription}
                        </p>

                        <div className="mt-5 pb-5 border-b border-slate-100">
                          <span className="text-2xl font-extrabold text-slate-900 tabular-nums">
                            {plan.priceMonthly === 0 ? 'Gratis' : formatIdr(plan.priceMonthly)}
                          </span>
                          <span className="text-xs text-slate-500 font-medium">
                            {plan.priceMonthly === 0 ? ' / 1 hari uji coba' : ' / bulan'}
                          </span>
                        </div>

                        <ul className="mt-5 space-y-2.5 text-xs sm:text-sm text-slate-700">
                          <li className="flex items-start gap-2">
                            <CheckCircleIcon className="h-4 w-4 text-emerald-600 mt-0.5 flex-shrink-0" />
                            <span>
                              {plan.maxBranches === 1
                                ? '1 cabang operasional'
                                : `Hingga ${plan.maxBranches} cabang terintegrasi`}
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <CheckCircleIcon className="h-4 w-4 text-emerald-600 mt-0.5 flex-shrink-0" />
                            <span>{accountLimitText}</span>
                          </li>
                          {featureHighlights.map((highlight, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <CheckCircleIcon className="h-4 w-4 text-emerald-600 mt-0.5 flex-shrink-0" />
                              <span>{highlight}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSelectPlan(plan.code)}
                        className={`mt-6 w-full py-2.5 px-4 rounded-lg text-sm font-semibold transition-colors ${
                          isSelected
                            ? 'bg-pink-600 text-white hover:bg-pink-700'
                            : 'border border-pink-600 text-pink-600 bg-white hover:bg-pink-50'
                        }`}
                      >
                        {isSelected ? `Paket ${plan.name} Dipilih` : `Pilih Paket ${plan.name}`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Langkah 2: Form Permintaan sesuai paket yang dipilih */}
            <section
              ref={formSectionRef}
              aria-labelledby="demo-form-heading"
              className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8"
            >
              {!selectedPlan ? (
                <div className="text-center py-6 space-y-2">
                  <h2 id="demo-form-heading" className="text-lg font-bold text-slate-900">
                    Langkah 2: Formulir Pengajuan WhatsApp
                  </h2>
                  <p className="text-sm text-slate-600 max-w-xl mx-auto">
                    Pilih salah satu paket di atas (<strong>Trial</strong>, <strong>Basic</strong>, <strong>Pro</strong>, atau{' '}
                    <strong>Enterprise</strong>) terlebih dahulu untuk menampilkan formulir dan tombol kirim ke WhatsApp kami.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                  <div className="lg:col-span-5 space-y-3">
                    <p className="text-xs font-bold uppercase tracking-wider text-pink-600">
                      Paket Terpilih: {selectedPlan.name} (
                      {selectedPlan.priceMonthly === 0 ? 'Gratis Uji Coba' : `${formatIdr(selectedPlan.priceMonthly)}/bulan`})
                    </p>
                    <h2 id="demo-form-heading" className="text-2xl font-bold text-slate-900">
                      {selectedPlan.code.toLowerCase() === 'trial'
                        ? 'Ajukan Akun Uji Coba (Trial) & Demo'
                        : `Daftar Paket ${selectedPlan.name}`}
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {selectedPlan.code.toLowerCase() === 'trial'
                        ? 'Isi data singkat di samping untuk meminta akun Trial 1 hari & jadwal demo langsung bersama tim kami via WhatsApp.'
                        : `Isi data singkat di samping untuk mengajukan aktivasi paket ${selectedPlan.name} (${
                            selectedPlan.maxBranches === 1 ? '1 cabang' : `hingga ${selectedPlan.maxBranches} cabang`
                          }) langsung ke WhatsApp tim kami.`}
                    </p>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-600 space-y-1.5">
                      <p className="font-semibold text-slate-800">Alur Aktivasi Calon Member:</p>
                      <p>1. Kirim permintaan paket {selectedPlan.name} melalui formulir ini ke WhatsApp resmi kami.</p>
                      <p>2. Tim kami menyiapkan akun usaha &amp; instruksi aktivasi sesuai paket yang dipilih.</p>
                      <p>3. Akses masuk aplikasi dikirimkan langsung setelah akun siap digunakan.</p>
                    </div>
                  </div>

                  <div className="lg:col-span-7">
                    <form onSubmit={handleSubmit} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="demo-name" className="block text-sm font-semibold text-slate-700 mb-1">
                            Nama Lengkap <span className="text-red-500">*</span>
                          </label>
                          <input
                            id="demo-name"
                            type="text"
                            required
                            maxLength={80}
                            placeholder="Contoh: Budi"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-pink-500"
                          />
                        </div>
                        <div>
                          <label htmlFor="demo-city" className="block text-sm font-semibold text-slate-700 mb-1">
                            Kota <span className="text-red-500">*</span>
                          </label>
                          <input
                            id="demo-city"
                            type="text"
                            required
                            maxLength={80}
                            placeholder="Contoh: Bekasi"
                            value={city}
                            onChange={(e) => setCity(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-pink-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="demo-business" className="block text-sm font-semibold text-slate-700 mb-1">
                          Nama Usaha <span className="text-xs font-normal text-slate-400">(Opsional)</span>
                        </label>
                        <input
                          id="demo-business"
                          type="text"
                          maxLength={100}
                          placeholder="Contoh: Maju Jaya Print"
                          value={businessName}
                          onChange={(e) => setBusinessName(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-pink-500"
                        />
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-600">
                        <span className="font-semibold text-slate-800 block mb-1">Pratinjau Pesan WhatsApp:</span>
                        <span className="italic">
                          &ldquo;
                          {buildWhatsappMessage(
                            selectedPlan,
                            name.trim() || '[Nama Anda]',
                            city.trim() || '[Kota]',
                            businessName.trim()
                          )}
                          &rdquo;
                        </span>
                      </div>

                      {formError && (
                        <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3.5 py-2.5">
                          {formError}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="submit"
                          className="w-full sm:w-auto px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors shadow-sm"
                        >
                          {selectedPlan.code.toLowerCase() === 'trial'
                            ? 'Ajukan Paket Trial via WhatsApp'
                            : `Ajukan Paket ${selectedPlan.name} via WhatsApp`}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPlanCode(null);
                            setSubmittedWaUrl('');
                            setSubmittedMessage('');
                          }}
                          className="px-4 py-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                        >
                          Ganti Paket
                        </button>
                      </div>
                    </form>

                    {submittedWaUrl && (
                      <div className="mt-5 bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-2">
                        <p className="text-xs font-bold text-emerald-900 uppercase tracking-wide">
                          Pesan WhatsApp Siap Dikirim
                        </p>
                        <p className="text-sm text-emerald-950 italic">&ldquo;{submittedMessage}&rdquo;</p>
                        <div className="pt-1">
                          <a
                            href={submittedWaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors"
                          >
                            Buka WhatsApp Sekarang{showSupportContact ? ` (${waDisplay})` : ''}
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
};

export default RegisterPage;
