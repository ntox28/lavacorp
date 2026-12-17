import React, { useState } from 'react';
import { type PlatformBranding } from '../types';
import { SparklesIcon } from './Icons';
import {
  generateDemoCredentials,
  activateDemoSession,
  getDemoSession,
} from '../src/demo/demoSessionManager';
import { resetDemoDatabase } from '../src/demo/demoSupabaseAdapter';
import { isSafeImageUrl } from './storeBrandingUtils';
import {
  resolveTenantByQuery,
  saveSelectedTenant,
  type SelectedTenant,
} from '../src/utils/tenantSelection';
import LoginBackgroundShell from './LoginBackgroundShell';
import { generatePaletteTriplets, isColorLight } from './themeUtils';

interface TenantSelectorProps {
  platformBranding?: PlatformBranding;
  onTenantSelected: (tenant: SelectedTenant) => void;
  onNavigateToRegister?: () => void;
  onEnterDemoMode?: () => void;
}

const TenantSelector: React.FC<TenantSelectorProps> = ({
  platformBranding,
  onTenantSelected,
  onNavigateToRegister,
  onEnterDemoMode,
}) => {
  const [tenantQuery, setTenantQuery] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const showPlatformLogo = platformBranding?.visibility?.showPlatformLogo !== false;
  const showPlatformName = platformBranding?.visibility?.showPlatformName !== false;
  const showPlatformSlogan = platformBranding?.visibility?.showPlatformSlogan !== false;
  const showSupportContact = platformBranding?.visibility?.showSupportContact !== false;

  const brandName = platformBranding?.platformName?.trim() || 'Aplikasi Digital Printing';
  const brandSlogan = platformBranding?.platformSlogan?.trim() || '';
  const supportContact = platformBranding?.supportContact?.trim() || '';
  const rawCustomLogo = platformBranding?.platformLogoUrl?.trim() || '';
  const hasCustomLogo = Boolean(rawCustomLogo) && isSafeImageUrl(rawCustomLogo);
  const brandLogoUrl = hasCustomLogo ? rawCustomLogo : '/logo-full.svg';

  const handleQuickDemoClick = () => {
    setError('');
    let demo = getDemoSession();
    if (!demo) {
      demo = generateDemoCredentials({
        storeName: 'Cetak Cepat Studio Demo',
        ownerName: 'Pengguna Demo Cepat',
      });
      resetDemoDatabase(demo);
    }
    activateDemoSession(demo);
    if (onEnterDemoMode) {
      onEnterDemoMode();
    } else {
      window.location.href = '/';
    }
  };

  const handleRegisterClick = () => {
    if (onNavigateToRegister) {
      onNavigateToRegister();
    } else {
      window.location.href = '/register';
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

  return (
    <LoginBackgroundShell loginBackground={platformBranding?.loginBackground}>
      {({ hasBackgroundImage, accentColor }) => {
        const accentPalette = accentColor ? generatePaletteTriplets(accentColor) : null;
        const accentIsLight = accentColor ? isColorLight(accentColor) : false;
        return (
        <div className="w-full max-w-md">
          {showPlatformLogo && (
            <div className="flex flex-col items-center mb-6">
              <img
                src={brandLogoUrl}
                alt={brandName}
                referrerPolicy="no-referrer"
                className={`h-16 max-w-[240px] w-auto object-contain transition-all duration-300 ${
                  hasBackgroundImage ? 'drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]' : ''
                }`}
              />
            </div>
          )}

          <div
            className={`bg-white rounded-xl border p-6 sm:p-8 space-y-6 ${
              hasBackgroundImage
                ? 'shadow-2xl border-white/80'
                : 'shadow-lg border-gray-200'
            }`}
          >
          <div className="text-center">
            {showPlatformName && (
              <h1 className="text-xl font-bold text-gray-900">
                {brandName}
              </h1>
            )}
            {showPlatformSlogan && brandSlogan && (
              <p className={`text-xs font-medium text-gray-600 ${showPlatformName ? 'mt-0.5' : ''}`}>
                {brandSlogan}
              </p>
            )}
            <p
              className={
                showPlatformName || (showPlatformSlogan && brandSlogan)
                  ? 'text-sm text-gray-500 mt-1.5'
                  : 'text-base font-semibold text-gray-800'
              }
            >
              Isi Dengan Nama Toko Percetakan Anda.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" autoComplete="off">
            <div>
              <label htmlFor="tenant-query" className="block text-sm font-medium text-gray-700">
                Apa Nama Toko Percetakan Anda?
              </label>
              <div className="mt-1">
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
                  className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm placeholder-gray-400 focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>

            {error && (
              <div className="text-center text-sm bg-red-50 border border-red-200 text-red-700 rounded-md p-2.5">
                {error}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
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
                    ? 'w-full flex justify-center items-center py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-semibold hover:brightness-95 focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:opacity-60 transition-all'
                    : 'w-full flex justify-center items-center py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:bg-blue-300 transition-colors'
                }
              >
                {isSubmitting ? 'Memeriksa...' : 'Lanjutkan'}
              </button>
              <button
                type="button"
                onClick={handleRegisterClick}
                disabled={isSubmitting}
                style={
                  accentPalette
                    ? {
                        borderColor: `rgb(${accentPalette['600']})`,
                        color: `rgb(${accentPalette['700']})`,
                      }
                    : undefined
                }
                className={
                  accentPalette
                    ? 'w-full flex justify-center items-center py-2.5 px-4 border rounded-md shadow-sm text-sm font-semibold bg-white hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:opacity-60 transition-colors'
                    : 'w-full flex justify-center items-center py-2.5 px-4 border border-blue-600 rounded-md shadow-sm text-sm font-semibold text-blue-600 bg-white hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-60 transition-colors'
                }
              >
                Daftar Akun
              </button>
            </div>
          </form>

          {/* Kotak Pintasan Uji Cepat Demo 1 Jam */}
          <div className="pt-4 border-t border-slate-200 space-y-3 text-center">
            <p className="text-xs text-slate-500">Ingin mencoba langsung tanpa mendaftar akun?</p>
            <button
              type="button"
              onClick={handleQuickDemoClick}
              className="w-full py-2.5 px-4 rounded-lg bg-pink-50 hover:bg-pink-100 border border-pink-300 text-pink-700 text-sm font-bold transition-colors flex items-center justify-center gap-2 shadow-sm"
            >
              <SparklesIcon className="h-4 w-4" />
              <span>Coba Demo Cepat (1 Jam)</span>
            </button>
            <p className="text-[11px] text-amber-700 font-medium leading-relaxed">
              Akun uji cepat berlaku tepat 1 jam secara lokal di browser dan tidak memengaruhi data utama.
            </p>
          </div>

          {showSupportContact && supportContact && (
            <div className="pt-3 border-t border-slate-100 text-center">
              <p className="text-[11px] text-slate-500 truncate">
                Bantuan: <span className="font-semibold text-slate-700">{supportContact}</span>
              </p>
            </div>
          )}
        </div>
      </div>
        );
      }}
    </LoginBackgroundShell>
  );
};

export default TenantSelector;
