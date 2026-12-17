import React, { useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../supabaseClient';
import { type PlatformBranding } from '../types';
import { EyeIcon, EyeSlashIcon } from './Icons';
import { clearAllDemoStorage } from '../src/demo/demoSessionManager';
import { resetDemoDatabase } from '../src/demo/demoSupabaseAdapter';
import { isSafeImageUrl } from './storeBrandingUtils';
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
import { generatePaletteTriplets, isColorLight } from './themeUtils';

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
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);

  useEffect(() => {
    setLogoLoadFailed(false);
  }, [selectedTenant.id, selectedTenant.logo_url]);

  const showPlatformLogo = platformBranding?.visibility?.showPlatformLogo !== false;
  const rawPlatformLogo = platformBranding?.platformLogoUrl?.trim() || '';
  const defaultPlatformLogoUrl = showPlatformLogo
    ? Boolean(rawPlatformLogo) && isSafeImageUrl(rawPlatformLogo)
      ? rawPlatformLogo
      : '/logo-full.svg'
    : '';

  const safeTenantLogo = sanitizeTenantLogoUrl(selectedTenant.logo_url);
  const displayedLogoUrl =
    safeTenantLogo && !logoLoadFailed ? safeTenantLogo : defaultPlatformLogoUrl;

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
    <LoginBackgroundShell loginBackground={platformBranding?.loginBackground}>
      {({ hasBackgroundImage, accentColor }) => {
        const accentPalette = accentColor ? generatePaletteTriplets(accentColor) : null;
        const accentIsLight = accentColor ? isColorLight(accentColor) : false;
        return (
        <div className="w-full max-w-md">
          <div
            className={`bg-white rounded-xl border p-6 sm:p-8 space-y-6 ${
              hasBackgroundImage
                ? 'shadow-2xl border-white/80'
                : 'shadow-lg border-gray-200'
            }`}
          >
          <div className="flex items-center justify-start">
            <button
              type="button"
              onClick={handleSwitchTenant}
              className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-gray-800 transition-colors"
            >
              <span>← Ganti Toko</span>
            </button>
          </div>

          <div className="flex flex-col items-center text-center space-y-2">
            {displayedLogoUrl && (
              <img
                src={displayedLogoUrl}
                alt={selectedTenant.name}
                referrerPolicy="no-referrer"
                onError={() => setLogoLoadFailed(true)}
                className="h-16 max-w-[240px] w-auto object-contain"
              />
            )}
            <div>
              <h1 className="text-xl font-bold text-gray-900">
                {selectedTenant.name}
              </h1>
              <p className="text-sm text-gray-500 mt-0.5">
                Masuk menggunakan akun staf atau admin toko
              </p>
            </div>
          </div>

          {sessionNotice && !error && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-900 leading-relaxed">
              {sessionNotice}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" autoComplete="off">
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-gray-700">
                Email
              </label>
              <div className="mt-1">
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="nama@percetakan.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm placeholder-gray-400 focus:outline-none focus:ring-pink-500 focus:border-pink-500"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="password" className="block text-sm font-medium text-gray-700">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowForgotInfo((prev) => !prev)}
                  style={accentPalette ? { color: `rgb(${accentPalette['700']})` } : undefined}
                  className={
                    accentPalette
                      ? 'text-xs font-medium hover:underline'
                      : 'text-xs font-medium text-pink-600 hover:text-pink-700'
                  }
                >
                  Lupa Password?
                </button>
              </div>
              <div className="relative mt-1">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 pr-10 border border-gray-300 rounded-md shadow-sm placeholder-gray-400 focus:outline-none focus:ring-pink-500 focus:border-pink-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600"
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  {showPassword ? <EyeSlashIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
                </button>
              </div>
              {showForgotInfo && (
                <div className="mt-2.5 rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 leading-relaxed">
                  Silahkan hubungi CS Aplikasi Printing Digital untuk mendapatkan password kembali.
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
                  style={accentPalette ? { accentColor: `rgb(${accentPalette['600']})` } : undefined}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-pink-600 focus:ring-pink-500"
                />
                <span className="text-xs leading-snug text-gray-700">
                  <span className="font-semibold text-gray-800">Ingat perangkat ini</span>{' '}
                  <span className="text-gray-500">
                    — Tetap masuk saat aplikasi ditutup. Jangan aktifkan di perangkat bersama.
                  </span>
                </span>
              </label>
            </div>

            {error && (
              <div className="text-center text-sm bg-red-50 border border-red-200 text-red-700 rounded-md p-2.5">
                {error}
              </div>
            )}

            <div className="space-y-2">
              <button
                type="submit"
                disabled={isSubmitting}
                style={
                  accentPalette
                    ? {
                        backgroundColor: `rgb(${accentPalette['600']})`,
                        color: accentIsLight ? '#0f172a' : '#ffffff',
                      }
                    : undefined
                }
                className={
                  accentPalette
                    ? 'w-full flex justify-center items-center gap-2 py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-semibold hover:brightness-95 focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:opacity-60 transition-all'
                    : 'w-full flex justify-center items-center gap-2 py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-semibold text-white bg-pink-600 hover:bg-pink-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-pink-500 disabled:bg-pink-400 transition-colors'
                }
              >
                {isSubmitting && (
                  <span
                    className={`h-4 w-4 rounded-full border-2 animate-spin ${
                      accentPalette && accentIsLight
                        ? 'border-slate-900/30 border-t-slate-900'
                        : 'border-white/40 border-t-white'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span>{isSubmitting ? submitStage : 'Masuk'}</span>
              </button>
              {isSubmitting && (
                <p className="text-center text-xs text-gray-500">
                  Mohon tunggu sebentar, kami sedang menyiapkan workspace toko Anda.
                </p>
              )}
            </div>
          </form>
        </div>
      </div>
        );
      }}
    </LoginBackgroundShell>
  );
};

export default Login;
