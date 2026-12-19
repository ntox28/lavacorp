import React, { useEffect, useState } from 'react';
import { type PlatformBranding } from '../types';
import {
  resolveTenantByQuery,
  saveSelectedTenant,
  type SelectedTenant,
} from '../src/utils/tenantSelection';
import LoginBackgroundShell from './LoginBackgroundShell';
import {
  DEFAULT_PLATFORM_APP_NAME,
  DEFAULT_PLATFORM_SLOGAN,
  resolveLoginTopbarRegisterTarget,
  resolvePlatformAssetUrl,
  resolvePlatformLoginLogoUrl,
  resolvePlatformTopbarLogoUrl,
  sanitizeLoginTopbarConfig,
} from '../shared/platformBrandingConfig';
import {
  getPlatformMarketingDomain,
  getPlatformMarketingOrigin,
} from '../shared/platformDomainConfig';

interface TenantSelectorProps {
  platformBranding?: PlatformBranding;
  onTenantSelected: (tenant: SelectedTenant) => void;
  onNavigateToRegister?: (targetPath?: string) => void;
}

const TenantSelector: React.FC<TenantSelectorProps> = ({
  platformBranding,
  onTenantSelected,
  onNavigateToRegister,
}) => {
  const [tenantQuery, setTenantQuery] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [topbarLogoExhausted, setTopbarLogoExhausted] = useState(false);
  const [formLogoExhausted, setFormLogoExhausted] = useState(false);

  const showPlatformLogo = platformBranding?.visibility?.showPlatformLogo !== false;
  const showPlatformName = platformBranding?.visibility?.showPlatformName !== false;
  const showPlatformSlogan = platformBranding?.visibility?.showPlatformSlogan !== false;
  const showSupportContact = platformBranding?.visibility?.showSupportContact !== false;

  const brandName = platformBranding?.platformName?.trim() || DEFAULT_PLATFORM_APP_NAME;
  const brandSlogan = platformBranding?.platformSlogan?.trim() || DEFAULT_PLATFORM_SLOGAN;
  const supportContact = platformBranding?.supportContact?.trim() || '';

  const topbarConfig = sanitizeLoginTopbarConfig(platformBranding?.loginTopbar);
  const topbarLogoUrl = resolvePlatformTopbarLogoUrl(platformBranding);
  const loginDarkLogoUrl = resolvePlatformLoginLogoUrl(platformBranding, {
    hasBackgroundImage: true,
  });
  const brandLogoFallbackUrl = resolvePlatformAssetUrl(platformBranding, 'logoFull');

  const marketingHref = getPlatformMarketingOrigin(platformBranding?.domains);
  const marketingDomain = getPlatformMarketingDomain(platformBranding?.domains);
  const marketingLabel = topbarConfig.marketingLinkLabel?.trim() || marketingDomain;

  const registerTarget = resolveLoginTopbarRegisterTarget(platformBranding);
  const registerLabel = topbarConfig.registerLinkLabel?.trim() || 'Daftar';

  useEffect(() => {
    setTopbarLogoExhausted(false);
  }, [topbarLogoUrl]);

  useEffect(() => {
    setFormLogoExhausted(false);
  }, [loginDarkLogoUrl, topbarLogoUrl]);

  const isDefaultNalaBrand =
    brandName.toUpperCase() === DEFAULT_PLATFORM_APP_NAME &&
    brandSlogan.toLowerCase() === DEFAULT_PLATFORM_SLOGAN.toLowerCase();

  const introProductTitle = isDefaultNalaBrand
    ? 'Nala Digital Printing Management'
    : brandSlogan
      ? `${brandName} — ${brandSlogan}`
      : brandName;

  const handleRegisterNavigation = (e?: React.MouseEvent<HTMLAnchorElement | HTMLButtonElement>) => {
    if (registerTarget.isExternal) {
      return;
    }
    if (e) {
      e.preventDefault();
    }
    if (onNavigateToRegister) {
      onNavigateToRegister(registerTarget.href);
    } else {
      window.location.href = registerTarget.href;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmed = tenantQuery.trim();
    if (!trimmed) {
      setError('Masukkan kode atau nama toko percetakan terlebih dahulu.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await resolveTenantByQuery(trimmed);
      if ('error' in result) {
        setError(result.error);
        setIsSubmitting(false);
        return;
      }

      saveSelectedTenant(result.tenant);
      onTenantSelected(result.tenant);
    } catch {
      setError('Terjadi gangguan koneksi. Silakan coba lagi.');
      setIsSubmitting(false);
    }
  };

  const showTopbarMarketing = topbarConfig.showMarketingLink !== false && Boolean(marketingHref);
  const showTopbarRegister = topbarConfig.showRegisterLink !== false;

  return (
    <LoginBackgroundShell loginBackground={platformBranding?.loginBackground} layout="split">
      {({ accentColor }) => {
        const primaryBtnClass = accentColor
          ? 'bg-pink-600 hover:bg-pink-700 focus:ring-pink-500 text-white'
          : 'bg-[#F08519] hover:bg-[#d97412] focus:ring-[#F08519] text-white';

        const formLogoUrl = loginDarkLogoUrl || topbarLogoUrl || brandLogoFallbackUrl;

        return (
          <div className="min-h-screen w-full flex flex-col">
            {/* Topbar Masuk Toko */}
            <header className="w-full">
              <div className="w-full max-w-[1360px] mx-auto px-5 sm:px-8 lg:px-12 pt-5 sm:pt-7 pb-3 flex items-center justify-between gap-4 sm:gap-8">
                <div className="flex items-center gap-4 sm:gap-7 min-w-0">
                  <a
                    href="/"
                    onClick={(e) => {
                      e.preventDefault();
                      setError('');
                    }}
                    className="inline-flex items-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-md"
                    aria-label={brandName}
                  >
                    {!topbarLogoExhausted ? (
                      <img
                        key={topbarLogoUrl}
                        src={topbarLogoUrl}
                        alt={brandName}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const img = e.currentTarget;
                          const stage = img.dataset.fallbackStage || '0';
                          if (stage === '0' && loginDarkLogoUrl && img.src !== loginDarkLogoUrl) {
                            img.dataset.fallbackStage = '1';
                            img.src = loginDarkLogoUrl;
                          } else if (
                            stage !== '2' &&
                            brandLogoFallbackUrl &&
                            img.src !== brandLogoFallbackUrl
                          ) {
                            img.dataset.fallbackStage = '2';
                            img.src = brandLogoFallbackUrl;
                          } else if (stage !== '3' && !img.src.endsWith('/logo-full.svg')) {
                            img.dataset.fallbackStage = '3';
                            img.src = '/logo-full.svg';
                          } else {
                            setTopbarLogoExhausted(true);
                          }
                        }}
                        className="h-9 sm:h-11 max-w-[170px] sm:max-w-[220px] w-auto object-contain drop-shadow-[0_2px_10px_rgba(0,0,0,0.5)]"
                      />
                    ) : (
                      <span className="text-lg sm:text-xl font-extrabold tracking-tight text-white whitespace-nowrap">
                        {brandName}
                      </span>
                    )}
                  </a>

                  {(showTopbarMarketing || showTopbarRegister) && (
                    <nav
                      aria-label="Navigasi utama"
                      className="flex items-center gap-3 sm:gap-4 text-xs sm:text-sm font-semibold text-white/90 min-w-0"
                    >
                      {showTopbarMarketing && (
                        <a
                          href={marketingHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="whitespace-nowrap truncate max-w-[140px] sm:max-w-[220px] hover:text-[#F08519] transition-colors py-1"
                        >
                          {marketingLabel}
                        </a>
                      )}
                      {showTopbarMarketing && showTopbarRegister && (
                        <span aria-hidden="true" className="text-white/35 select-none">
                          |
                        </span>
                      )}
                      {showTopbarRegister && (
                        <a
                          href={registerTarget.href}
                          onClick={handleRegisterNavigation}
                          className="whitespace-nowrap shrink-0 hover:text-[#F08519] transition-colors py-1"
                        >
                          {registerLabel}
                        </a>
                      )}
                    </nav>
                  )}
                </div>
              </div>
            </header>

            {/* Konten Utama Split-Screen */}
            <main className="flex-1 w-full max-w-[1360px] mx-auto px-5 sm:px-8 lg:px-12 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Sisi Kiri: Headline Sambutan & Deskripsi Singkat */}
              <section className="lg:col-span-7 space-y-5 sm:space-y-6 text-left">
                <h1 className="text-5xl sm:text-6xl lg:text-[4.75rem] xl:text-[5.5rem] font-extrabold tracking-tight leading-[0.98] text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.45)]">
                  Welcome
                  <br />
                  Back
                </h1>
                <p className="max-w-xl text-sm sm:text-base lg:text-[17px] leading-relaxed text-white/90 font-medium drop-shadow-[0_2px_12px_rgba(0,0,0,0.55)]">
                  {introProductTitle} adalah aplikasi untuk mengintegrasikan alur order, proses
                  produksi, dan laporan usaha percetakan. Mulai dari pencatatan transaksi, stok, dan
                  keuangan hingga pemantauan multi-cabang dalam satu sistem terpusat agar
                  operasional lebih efisien dan terukur.
                </p>
              </section>

              {/* Sisi Kanan: Form Masuk Toko (Tanpa Kotak Modal Putih) */}
              <section className="lg:col-span-5 flex justify-center lg:justify-end">
                <div className="w-full max-w-[380px] space-y-5">
                  <div className="flex flex-col items-center text-center space-y-2">
                    {showPlatformLogo && !formLogoExhausted && (
                      <img
                        key={formLogoUrl}
                        src={formLogoUrl}
                        alt={brandName}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const img = e.currentTarget;
                          const stage = img.dataset.fallbackStage || '0';
                          if (stage === '0' && topbarLogoUrl && img.src !== topbarLogoUrl) {
                            img.dataset.fallbackStage = '1';
                            img.src = topbarLogoUrl;
                          } else if (
                            stage !== '2' &&
                            brandLogoFallbackUrl &&
                            img.src !== brandLogoFallbackUrl
                          ) {
                            img.dataset.fallbackStage = '2';
                            img.src = brandLogoFallbackUrl;
                          } else if (stage !== '3' && !img.src.endsWith('/logo-full.svg')) {
                            img.dataset.fallbackStage = '3';
                            img.src = '/logo-full.svg';
                          } else {
                            setFormLogoExhausted(true);
                          }
                        }}
                        className="h-12 sm:h-14 max-w-[230px] w-auto object-contain drop-shadow-[0_4px_14px_rgba(0,0,0,0.55)]"
                      />
                    )}

                    <div className="space-y-1">
                      {showPlatformName && (
                        <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight drop-shadow-[0_2px_8px_rgba(0,0,0,0.5)]">
                          {brandName}
                        </h2>
                      )}
                      {showPlatformSlogan && brandSlogan && (
                        <p
                          className={
                            showPlatformName
                              ? 'text-xs sm:text-sm font-semibold text-white/90 drop-shadow-[0_1px_6px_rgba(0,0,0,0.5)]'
                              : 'text-base sm:text-lg font-bold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.5)]'
                          }
                        >
                          {brandSlogan}
                        </p>
                      )}
                      <p className="text-xs sm:text-sm text-white/80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.5)]">
                        Isi dengan nama toko percetakan Anda.
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleSubmit} className="space-y-4" autoComplete="off">
                    <div>
                      <label
                        htmlFor="tenant-query"
                        className="block text-sm font-semibold text-white mb-1.5 drop-shadow-[0_1px_6px_rgba(0,0,0,0.55)]"
                      >
                        Apa nama toko percetakan Anda?
                      </label>
                      <input
                        id="tenant-query"
                        name="tenantQuery"
                        type="text"
                        required
                        autoFocus
                        placeholder="Contoh: Nala Media atau nala_media"
                        value={tenantQuery}
                        onChange={(e) => {
                          setTenantQuery(e.target.value);
                          if (error) setError('');
                        }}
                        className="w-full min-h-[44px] px-3.5 py-2.5 bg-white text-slate-900 placeholder:text-slate-400 rounded-lg shadow-lg border border-white/20 text-sm focus:outline-none focus:ring-2 focus:ring-[#F08519]/80 focus:border-transparent"
                      />
                    </div>

                    {error && (
                      <div className="text-center text-xs sm:text-sm bg-red-950/80 border border-red-400/50 text-red-100 rounded-lg px-3.5 py-2.5 backdrop-blur-sm">
                        {error}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className={`w-full min-h-[44px] flex justify-center items-center py-2.5 px-4 rounded-lg shadow-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-slate-950 disabled:opacity-60 transition-colors whitespace-nowrap ${primaryBtnClass}`}
                      >
                        {isSubmitting ? 'Memeriksa...' : 'Lanjutkan'}
                      </button>
                      <a
                        href={registerTarget.href}
                        onClick={handleRegisterNavigation}
                        aria-disabled={isSubmitting}
                        className={`w-full min-h-[44px] flex justify-center items-center py-2.5 px-4 rounded-lg border border-white/35 bg-white/10 hover:bg-white/20 text-white text-sm font-semibold backdrop-blur-sm focus:outline-none focus:ring-2 focus:ring-white/60 transition-colors whitespace-nowrap ${
                          isSubmitting ? 'pointer-events-none opacity-60' : ''
                        }`}
                      >
                        Daftar Akun
                      </a>
                    </div>
                  </form>

                  {showSupportContact && supportContact && (
                    <div className="pt-2 text-center">
                      <p className="text-xs text-white/75 truncate drop-shadow-[0_1px_4px_rgba(0,0,0,0.5)]">
                        Bantuan: <span className="font-semibold text-white">{supportContact}</span>
                      </p>
                    </div>
                  )}
                </div>
              </section>
            </main>
          </div>
        );
      }}
    </LoginBackgroundShell>
  );
};

export default TenantSelector;
