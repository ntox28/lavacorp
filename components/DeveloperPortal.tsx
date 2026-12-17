import React, { useCallback, useEffect, useRef, useState } from 'react';
import { devSupabase, isSupabaseConfigured } from '../supabaseClient';
import {
  type DeveloperPermissions,
  type DeveloperRole,
  type PlatformBranding,
  type TenantInfo,
} from '../types';
import SuperAdminDashboard from './SuperAdminDashboard';
import { EyeIcon, EyeSlashIcon, ShieldCheckIcon, ExclamationTriangleIcon } from './Icons';
import { getPlatformPlaceholderEmail } from '../shared/platformDomainConfig';

interface DeveloperPortalProps {
  platformBranding: PlatformBranding;
  onPlatformBrandingUpdated: (branding: PlatformBranding) => void;
  onPreviewAccentColorChange?: (hex: string | null | undefined) => void;
  currentTenantId?: string | null;
  onCurrentTenantUpdated?: (tenant: TenantInfo) => void;
}

const DeveloperPortal: React.FC<DeveloperPortalProps> = ({
  platformBranding,
  onPlatformBrandingUpdated,
  onPreviewAccentColorChange,
  currentTenantId,
  onCurrentTenantUpdated,
}) => {
  const [isChecking, setIsChecking] = useState(true);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [developerRole, setDeveloperRole] = useState<DeveloperRole>('support_admin');
  const [developerFullName, setDeveloperFullName] = useState<string>('');
  const [developerPermissions, setDeveloperPermissions] = useState<DeveloperPermissions | undefined>(undefined);
  const [deniedReason, setDeniedReason] = useState('');
  const [verifyError, setVerifyError] = useState('');

  const hasInitialCheckDoneRef = useRef(false);
  const verifiedEmailRef = useRef<string | null>(null);
  const isSuperAdminRef = useRef(false);
  const verifySeqRef = useRef(0);

  // Login form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (!devSupabase) return null;
    const { data } = await devSupabase.auth.getSession();
    return data?.session?.access_token || null;
  }, []);

  const verifyDeveloperSession = useCallback(async (silent = false) => {
    const seq = ++verifySeqRef.current;
    if (!isSupabaseConfigured || !devSupabase) {
      hasInitialCheckDoneRef.current = true;
      setIsChecking(false);
      return;
    }
    const shouldShowChecking = !isSuperAdminRef.current && (!silent || !hasInitialCheckDoneRef.current);
    if (shouldShowChecking) {
      setIsChecking(true);
    }
    setVerifyError('');
    setDeniedReason('');
    try {
      const { data, error } = await devSupabase.auth.getSession();
      if (seq !== verifySeqRef.current) return;
      if (error || !data?.session?.user) {
        verifiedEmailRef.current = null;
        isSuperAdminRef.current = false;
        setSessionEmail(null);
        setIsSuperAdmin(false);
        setDeveloperPermissions(undefined);
        return;
      }

      const rawEmail = data.session.user.email || '';
      const normalizedEmail = rawEmail.trim().toLowerCase();

      if (silent && isSuperAdminRef.current && verifiedEmailRef.current === normalizedEmail) {
        return;
      }

      if (!isSuperAdminRef.current) {
        setIsChecking(true);
      }

      const token = data.session.access_token;

      const res = await fetch('/api/super-admin/check', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (seq !== verifySeqRef.current) return;

      if (!res.ok) {
        verifiedEmailRef.current = null;
        isSuperAdminRef.current = false;
        setSessionEmail(rawEmail || null);
        setIsSuperAdmin(false);
        setDeveloperPermissions(undefined);
        setVerifyError(json?.error || `Gagal memverifikasi otoritas Developer (HTTP ${res.status}).`);
        return;
      }

      const allowed = Boolean(json?.isSuperAdmin);
      verifiedEmailRef.current = allowed ? normalizedEmail : null;
      isSuperAdminRef.current = allowed;
      setSessionEmail(rawEmail || null);
      setIsSuperAdmin(allowed);
      if (allowed) {
        setDeveloperRole(json?.role === 'super_admin' ? 'super_admin' : 'support_admin');
        setDeveloperFullName(typeof json?.fullName === 'string' ? json.fullName : '');
        setDeveloperPermissions(json?.permissions || undefined);
      } else {
        setDeveloperPermissions(undefined);
        setDeniedReason(typeof json?.deniedReason === 'string' ? json.deniedReason : '');
      }
    } catch {
      if (seq === verifySeqRef.current && !isSuperAdminRef.current) {
        setIsSuperAdmin(false);
        setVerifyError('Koneksi ke server verifikasi gagal.');
      }
    } finally {
      if (seq === verifySeqRef.current) {
        hasInitialCheckDoneRef.current = true;
        setIsChecking(false);
      }
    }
  }, []);

  useEffect(() => {
    void verifyDeveloperSession(false);
    if (!isSupabaseConfigured || !devSupabase) return;
    const { data: { subscription } } = devSupabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'SIGNED_OUT' || !nextSession?.user) {
        verifySeqRef.current += 1;
        verifiedEmailRef.current = null;
        isSuperAdminRef.current = false;
        setSessionEmail(null);
        setIsSuperAdmin(false);
        setDeveloperPermissions(undefined);
        setDeniedReason('');
        setVerifyError('');
        setIsChecking(false);
        return;
      }

      const nextEmail = (nextSession.user.email || '').trim().toLowerCase();
      if (isSuperAdminRef.current && verifiedEmailRef.current === nextEmail) {
        return;
      }

      void verifyDeveloperSession(false);
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [verifyDeveloperSession]);

  const handleDeveloperLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    if (!isSupabaseConfigured || !devSupabase) {
      setLoginError('Konfigurasi layanan autentikasi belum tersedia.');
      return;
    }
    setIsSubmitting(true);
    try {
      const { error } = await devSupabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        setLoginError('Email atau password developer tidak valid.');
      }
    } catch {
      setLoginError('Terjadi gangguan koneksi.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (!devSupabase) return;
    verifiedEmailRef.current = null;
    isSuperAdminRef.current = false;
    await devSupabase.auth.signOut({ scope: 'local' });
    setSessionEmail(null);
    setIsSuperAdmin(false);
    setDeveloperPermissions(undefined);
    setDeniedReason('');
    setEmail('');
    setPassword('');
  };

  if (isChecking) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 rounded-full border-2 border-slate-700 border-t-pink-500 animate-spin mx-auto" />
          <p className="text-sm text-slate-400">Memverifikasi sesi Developer Console...</p>
        </div>
      </div>
    );
  }

  if (!sessionEmail) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col justify-center items-center p-4">
        <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-6 sm:p-8 text-slate-100">
          <div className="flex items-center justify-center gap-2 text-pink-400 mb-3">
            <ShieldCheckIcon className="h-6 w-6" />
            <span className="text-xs font-bold uppercase tracking-widest">Developer Portal</span>
          </div>
          <h1 className="text-xl font-bold text-center text-white">Portal Tim Developer</h1>
          <p className="text-xs text-slate-400 text-center mt-1 mb-6">
            Akses terisolasi khusus Super Admin &amp; Tim Support {platformBranding.platformName || 'NALAMEDIA'}
          </p>

          <form onSubmit={handleDeveloperLogin} className="space-y-4" autoComplete="off">
            <div>
              <label htmlFor="dev-email" className="block text-xs font-semibold text-slate-300 mb-1">
                Email Tim Developer
              </label>
              <input
                id="dev-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={getPlatformPlaceholderEmail('developer', platformBranding?.domains)}
                className="w-full px-3.5 min-h-[44px] text-sm bg-slate-950 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-pink-500"
              />
            </div>

            <div>
              <label htmlFor="dev-password" className="block text-xs font-semibold text-slate-300 mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  id="dev-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 min-h-[44px] pr-11 text-sm bg-slate-950 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-pink-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-200"
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  {showPassword ? <EyeSlashIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
                </button>
              </div>
            </div>

            {loginError && (
              <div className="bg-red-950/70 border border-red-800 text-red-200 text-xs rounded-lg p-2.5 text-center">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
            >
              {isSubmitting ? 'Memverifikasi...' : 'Masuk Developer Console'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!isSuperAdmin) {
    const isConfigOrServerError = Boolean(verifyError);
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-red-800/70 rounded-2xl p-6 sm:p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-red-950 text-red-400 flex items-center justify-center mx-auto">
            <ExclamationTriangleIcon className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-white">
            {isConfigOrServerError ? 'Verifikasi Server Belum Siap' : 'Akses Developer Ditolak'}
          </h1>
          <p className="text-sm text-slate-300">
            {isConfigOrServerError ? (
              <>
                Login untuk <span className="font-semibold text-white">{sessionEmail}</span> berhasil, tetapi server gagal memverifikasi otoritas Developer:
              </>
            ) : deniedReason ? (
              deniedReason
            ) : (
              <>
                Akun <span className="font-semibold text-white">{sessionEmail}</span> tidak terdaftar dalam otoritas Tim Developer / Super Admin.
              </>
            )}
          </p>
          {verifyError && (
            <p className="text-xs text-red-200 bg-red-950/60 border border-red-800/60 rounded-lg p-3">
              {verifyError}
            </p>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            {isConfigOrServerError && (
              <button
                type="button"
                onClick={() => void verifyDeveloperSession()}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold transition-colors"
              >
                Coba Verifikasi Ulang
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold transition-colors"
            >
              Keluar Akun
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <SuperAdminDashboard
      getAccessToken={getAccessToken}
      currentTenantId={currentTenantId}
      platformBranding={platformBranding}
      onPlatformBrandingUpdated={onPlatformBrandingUpdated}
      onPreviewAccentColorChange={onPreviewAccentColorChange}
      onCurrentTenantUpdated={onCurrentTenantUpdated}
      developerRole={developerRole}
      developerFullName={developerFullName}
      developerPermissions={developerPermissions}
      sessionEmail={sessionEmail}
      onLogout={handleLogout}
    />
  );
};

export default DeveloperPortal;

