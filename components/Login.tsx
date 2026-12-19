import React, { useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../supabaseClient';
import { type PlatformBranding } from '../types';
import { EyeIcon, EyeSlashIcon } from './Icons';
import { clearAllDemoStorage } from '../src/demo/demoSessionManager';
import { resetDemoDatabase } from '../src/demo/demoSupabaseAdapter';
import {
  clearSelectedTenant,
  sanitizeTenantLogoUrl,
  type SelectedTenant,
} from '../src/utils/tenantSelection';
import {
  clearDeviceAuthSession,
  setRememberDevicePreference,
} from '../src/utils/authStorageAdapter';
import { registerCurrentDeviceSession } from '../src/utils/linkedDevicesClient';
import LoginBackgroundShell from './LoginBackgroundShell';
import { NALA_ORANGE_ACCENT_COLOR } from '../shared/loginBackgroundConfig';
import {
  DEFAULT_PLATFORM_APP_NAME,
  resolvePlatformAssetUrl,
  resolvePlatformLoginLogoUrl,
  resolvePlatformTopbarLogoUrl,
} from '../shared/platformBrandingConfig';

interface LoginProps {
  selectedTenant: SelectedTenant;
  platformBranding?: PlatformBranding;
  sessionNotice?: string | null;
  onChangeTenant: () => void;
  onSignInStart?: () => void;
  onSignInComplete?: (success: boolean, session?: any) => void;
}

const Login: React.FC<LoginProps> = ({
  selectedTenant,
  platformBranding,
  sessionNotice,
  onChangeTenant,
  onSignInStart,
  onSignInComplete,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberDevice, setRememberDevice] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotInfo, setShowForgotInfo] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitStage, setSubmitStage] = useState('Memeriksa akun...');
  const [logoStage, setLogoStage] = useState(0);

  const showPlatformLogo = platformBranding?.visibility?.showPlatformLogo !== false;
  const platformName = platformBranding?.platformName?.trim() || DEFAULT_PLATFORM_APP_NAME;

  const safeTenantLogo = sanitizeTenantLogoUrl(selectedTenant.logo_url);
  const activeTopbarLogoUrl = showPlatformLogo
    ? resolvePlatformTopbarLogoUrl(platformBranding)
    : '';
  const activeLoginDarkLogoUrl = showPlatformLogo
    ? resolvePlatformLoginLogoUrl(platformBranding, { hasBackgroundImage: true })
    : '';
  const fallbackLogoFullUrl = showPlatformLogo
    ? resolvePlatformAssetUrl(platformBranding, 'logoFull')
    : '';

  const logoCandidates = Array.from(
    new Set(
      [
        safeTenantLogo || '',
        activeTopbarLogoUrl,
        activeLoginDarkLogoUrl,
        fallbackLogoFullUrl,
        showPlatformLogo ? '/logo-full.svg' : '',
      ].filter((u): u is string => Boolean(u))
    )
  );

  useEffect(() => {
    setLogoStage(0);
  }, [selectedTenant.id, selectedTenant.logo_url, activeTopbarLogoUrl, activeLoginDarkLogoUrl]);

  const displayedLogoUrl = logoCandidates[logoStage] || '';

  const handleSwitchTenant = () => {
    clearSelectedTenant();
    onChangeTenant();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);
    setSubmitStage('Memeriksa email & password...');

    const cleanEmail = email.trim();

    // Pastikan sisa data/kredensial demo lokal dibersihkan sebelum masuk ke akun produksi
    clearAllDemoStorage();
    resetDemoDatabase();

    if (!isSupabaseConfigured || !supabase) {
      setError('Koneksi layanan autentikasi belum tersedia. Silakan hubungi tim pengelola sistem.');
      setIsSubmitting(false);
      return;
    }

    // Atur target storage auth (localStorage bila Ingat Perangkat ON, sessionStorage bila OFF)
    // sebelum signInWithPassword agar Supabase menulis token ke storage yang tepat.
    setRememberDevicePreference(rememberDevice);

    onSignInStart?.();
    let didSucceed = false;

    try {
      const { data: authData, error: signInError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (signInError || !authData?.user) {
        clearDeviceAuthSession();
        onSignInComplete?.(false);
        setError('Email atau password salah.');
        return;
      }

      setSubmitStage(`Memverifikasi akses ke ${selectedTenant.name}...`);

      // Validasi keanggotaan user terhadap tenant_id yang dipilih
      const { data: userProfile, error: profileError } = await supabase
        .from('profiles')
        .select('tenant_id, branch_id')
        .eq('uuid', authData.user.id)
        .maybeSingle();

      if (
        profileError ||
        !userProfile ||
        !userProfile.tenant_id ||
        userProfile.tenant_id !== selectedTenant.id
      ) {
        await supabase.auth.signOut({ scope: 'local' });
        clearDeviceAuthSession();
        onSignInComplete?.(false);
        setError(
          `Akun Anda tidak terdaftar pada toko "${selectedTenant.name}". Pastikan Anda memilih toko percetakan yang benar.`
        );
        return;
      }

      if (authData.session?.access_token) {
        setSubmitStage('Mencatat perangkat...');
        await registerCurrentDeviceSession({
          accessToken: authData.session.access_token,
          userId: authData.user.id,
          rememberDevice,
          branchId: userProfile.branch_id || null,
        }).catch(() => {
          // Graceful fallback: jangan pernah blokir login jika pencatatan perangkat gagal
        });
      }

      setSubmitStage('Membuka workspace toko...');
      didSucceed = true;
      onSignInComplete?.(true, authData.session);
    } catch {
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // Abaikan error signOut saat koneksi terputus
      }
      clearDeviceAuthSession();
      onSignInComplete?.(false);
      setError('Terjadi gangguan koneksi. Silakan coba lagi.');
    } finally {
      if (!didSucceed) {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <LoginBackgroundShell loginBackground={platformBranding?.loginBackground} layout="split">
      {() => {
        const secondaryOrangeBtnClass =
          'bg-[#F08519] hover:bg-[#d97412] active:bg-[#c2630c] focus:ring-[#F08519] text-white disabled:opacity-60 disabled:cursor-not-allowed';

        return (
          <main className="flex-1 w-full max-w-[1360px] mx-auto px-5 sm:px-8 lg:px-12 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Sisi Kiri: Ruang Latar Workshop Gelap */}
            <div className="hidden lg:block lg:col-span-7" aria-hidden="true" />

            {/* Sisi Kanan: Panel Form Login Staf/Admin (Tanpa Kotak Modal Putih) */}
            <section className="lg:col-span-5 flex justify-center lg:justify-end">
              <div className="w-full max-w-[390px] space-y-5">
                <div className="flex items-center justify-start">
                  <button
                    type="button"
                    onClick={handleSwitchTenant}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-white/80 hover:text-white transition-colors py-1 drop-shadow-[0_1px_4px_rgba(0,0,0,0.5)]"
                  >
                    <span>← Ganti Toko</span>
                  </button>
                </div>

                <div className="flex flex-col items-center text-center space-y-3">
                  {displayedLogoUrl && (
                    <img
                      key={displayedLogoUrl}
                      src={displayedLogoUrl}
                      alt={selectedTenant.name}
                      referrerPolicy="no-referrer"
                      onError={() => {
                        setLogoStage((prev) =>
                          prev + 1 < logoCandidates.length ? prev + 1 : logoCandidates.length
                        );
                      }}
                      className="h-14 sm:h-16 max-w-[230px] w-auto object-contain rounded-xl drop-shadow-[0_4px_16px_rgba(0,0,0,0.55)]"
                    />
                  )}
                  <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.5)]">
                      {selectedTenant.name}
                    </h1>
                    <p className="text-sm text-white/80 mt-1 drop-shadow-[0_1px_6px_rgba(0,0,0,0.5)]">
                      Masuk menggunakan akun staf atau admin toko
                    </p>
                  </div>
                </div>

                {sessionNotice && !error && (
                  <div className="rounded-lg bg-amber-950/75 border border-amber-400/45 px-3.5 py-2.5 text-xs text-amber-100 leading-relaxed backdrop-blur-sm">
                    {sessionNotice}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4" autoComplete="off">
                  <div>
                    <label
                      htmlFor="email"
                      className="block text-sm font-semibold text-white mb-1.5 drop-shadow-[0_1px_6px_rgba(0,0,0,0.55)]"
                    >
                      Email
                    </label>
                    <input
                      id="email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      placeholder="Contoh: email@percetakan.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 bg-white text-slate-900 placeholder:text-slate-400 rounded-lg shadow-lg border border-white/20 text-sm focus:outline-none focus:ring-2 focus:ring-[#F08519]/80 focus:border-transparent"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="password"
                        className="block text-sm font-semibold text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.55)]"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowForgotInfo((prev) => !prev)}
                        className="text-xs sm:text-sm font-semibold text-white/90 hover:text-[#F08519] hover:underline transition-colors whitespace-nowrap drop-shadow-[0_1px_6px_rgba(0,0,0,0.55)]"
                      >
                        Lupa Kata Sandi?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 pr-11 bg-white text-slate-900 placeholder:text-slate-400 rounded-lg shadow-lg border border-white/20 text-sm focus:outline-none focus:ring-2 focus:ring-[#F08519]/80 focus:border-transparent"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 transition-colors"
                        aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                      >
                        {showPassword ? (
                          <EyeSlashIcon className="h-5 w-5" />
                        ) : (
                          <EyeIcon className="h-5 w-5" />
                        )}
                      </button>
                    </div>
                    {showForgotInfo && (
                      <div className="mt-2.5 rounded-lg bg-amber-950/75 border border-amber-400/45 p-3 text-xs text-amber-100 leading-relaxed backdrop-blur-sm">
                        Silakan hubungi CS {platformName} untuk mendapatkan kata sandi kembali.
                      </div>
                    )}
                  </div>

                  <div className="pt-0.5">
                    <label
                      htmlFor="remember-device"
                      className="flex items-start gap-2.5 cursor-pointer select-none"
                    >
                      <input
                        id="remember-device"
                        name="remember-device"
                        type="checkbox"
                        checked={rememberDevice}
                        onChange={(e) => setRememberDevice(e.target.checked)}
                        style={{ accentColor: NALA_ORANGE_ACCENT_COLOR }}
                        className="mt-0.5 h-4 w-4 rounded border-white/40 bg-white text-[#F08519] focus:ring-[#F08519]"
                      />
                      <span className="text-xs leading-relaxed text-white/85 drop-shadow-[0_1px_4px_rgba(0,0,0,0.55)]">
                        <strong className="font-semibold text-white">Ingat perangkat ini</strong> —
                        Tetap masuk saat aplikasi ditutup. Jangan aktifkan di perangkat bersama.
                      </span>
                    </label>
                  </div>

                  {error && (
                    <div className="text-center text-xs sm:text-sm bg-red-950/80 border border-red-400/50 text-red-100 rounded-lg px-3.5 py-2.5 backdrop-blur-sm">
                      {error}
                    </div>
                  )}

                  <div className="space-y-2 pt-1">
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className={`w-full min-h-[44px] flex justify-center items-center gap-2 py-2.5 px-6 rounded-lg shadow-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-slate-950 transition-colors ${secondaryOrangeBtnClass}`}
                    >
                      {isSubmitting && (
                        <span
                          className="h-4 w-4 rounded-full border-2 border-current/35 border-t-current animate-spin"
                          aria-hidden="true"
                        />
                      )}
                      <span>{isSubmitting ? submitStage : 'Masuk'}</span>
                    </button>
                    {isSubmitting && (
                      <p className="text-center text-xs text-white/75">
                        Mohon tunggu sebentar, kami sedang menyiapkan workspace toko Anda.
                      </p>
                    )}
                  </div>
                </form>
              </div>
            </section>
          </main>
        );
      }}
    </LoginBackgroundShell>
  );
};

export default Login;
