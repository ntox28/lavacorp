import React, { useState } from 'react';
import { supabase, isSupabaseConfigured } from '../supabaseClient';
import { type PlatformBranding } from '../types';
import { EyeIcon, EyeSlashIcon, SparklesIcon } from './Icons';
import {
  generateDemoCredentials,
  activateDemoSession,
  validateDemoLogin,
  getDemoSession,
  clearAllDemoStorage,
} from '../src/demo/demoSessionManager';
import { resetDemoDatabase } from '../src/demo/demoSupabaseAdapter';
import { isSafeImageUrl } from './storeBrandingUtils';

interface LoginProps {
  platformBranding?: PlatformBranding;
  onEnterDemoMode?: () => void;
}

const Login: React.FC<LoginProps> = ({ platformBranding, onEnterDemoMode }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotInfo, setShowForgotInfo] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const brandName = platformBranding?.platformName?.trim() || 'Aplikasi Digital Printing';
  const brandSlogan = platformBranding?.platformSlogan?.trim() || 'Terpadu';
  const rawCustomLogo = platformBranding?.platformLogoUrl?.trim() || '';
  const hasCustomLogo = Boolean(rawCustomLogo) && isSafeImageUrl(rawCustomLogo);
  const brandLogoUrl = hasCustomLogo ? rawCustomLogo : '/logo-full.svg';

  // Fungsi untuk pintasan "Coba Demo Cepat (1 Jam)" langsung di halaman login
  const handleQuickDemoClick = () => {
    setError('');
    // Cek apakah sudah ada demo aktif, jika belum buatkan baru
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);

    const cleanEmail = email.trim();

    // 1. Cek terlebih dahulu apakah kredensial yang dimasukkan cocok dengan demo lokal (tanpa Supabase)
    const demoValidation = validateDemoLogin(cleanEmail, password);
    if (demoValidation.ok && demoValidation.session) {
      activateDemoSession(demoValidation.session);
      if (onEnterDemoMode) {
        onEnterDemoMode();
      } else {
        window.location.href = '/';
      }
      return;
    }

    // Jika pesan error demo adalah karena sudah kedaluwarsa, tampilkan peringatan tersebut
    if (demoValidation.expired) {
      setError(demoValidation.error || 'Masa berlaku akun demo 1 jam telah habis.');
      setIsSubmitting(false);
      return;
    }

    // 2. Pastikan sisa data/kredensial demo lokal dibersihkan sebelum masuk ke akun produksi
    clearAllDemoStorage();
    resetDemoDatabase();

    // 3. Lanjutkan ke autentikasi Supabase produksi
    if (!isSupabaseConfigured || !supabase) {
      setError('Email atau password salah (atau gunakan tombol Coba Demo Cepat di bawah).');
      setIsSubmitting(false);
      return;
    }

    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (signInError) {
        setError('Email atau password salah.');
        setIsSubmitting(false);
      }
    } catch {
      setError('Terjadi gangguan koneksi. Silakan coba lagi.');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-6">
          <img
            src={brandLogoUrl}
            alt={brandName}
            referrerPolicy="no-referrer"
            className="h-16 max-w-[240px] w-auto object-contain"
          />
          {hasCustomLogo && (
            <p className="text-sm font-bold text-gray-800 mt-2">{brandName}</p>
          )}
        </div>

        <div className="bg-white rounded-xl shadow-lg border border-gray-200 p-6 sm:p-8 space-y-6">
          <div>
            <h1 className="text-xl font-bold text-center text-gray-900 mb-1">
              Masuk Aplikasi
            </h1>
            <p className="text-center text-sm text-gray-500">
              {brandName} — {brandSlogan}
            </p>
          </div>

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
                  className="text-xs font-medium text-pink-600 hover:text-pink-700"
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

            {error && (
              <div className="text-center text-sm bg-red-50 border border-red-200 text-red-700 rounded-md p-2.5">
                {error}
              </div>
            )}

            <div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-semibold text-white bg-pink-600 hover:bg-pink-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-pink-500 disabled:bg-pink-300 transition-colors"
              >
                {isSubmitting ? 'Memproses...' : 'Masuk'}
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
        </div>
      </div>
    </div>
  );
};

export default Login;
