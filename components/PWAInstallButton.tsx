import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { usePWAInstall } from '../src/hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant: 'header' | 'drawer' | 'compact';
  onActionComplete?: () => void;
}

const InstallAppIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    className={className}
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4"
    />
  </svg>
);

const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant, onActionComplete }) => {
  const { isInstallable, isInstalled, isIOS, isPrompting, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  // Otomatis sembunyi penuh jika aplikasi sudah berjalan dalam mode standalone (terinstal)
  if (isInstalled) return null;

  // Di header mobile, tampilkan tombol hanya saat prompt resmi siap atau di iOS Safari
  // agar header tetap lapang dan tidak memunculkan tombol panduan pasif yang mengganggu.
  if (variant === 'header' && !isInstallable && !isIOS) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        onActionComplete?.();
      }
      return;
    }
    setGuideOpen(true);
  };

  const guideModal =
    guideOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[70] md:hidden no-print flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-3"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-guide-title"
            onClick={() => setGuideOpen(false)}
          >
            <div
              className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-gray-100">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="h-8 w-8 rounded-lg bg-pink-50 text-pink-600 flex items-center justify-center flex-shrink-0">
                    <InstallAppIcon className="h-4 w-4" />
                  </span>
                  <h3
                    id="pwa-install-guide-title"
                    className="text-sm font-bold text-gray-900 truncate"
                  >
                    {isIOS ? 'Instal di iPhone / iPad' : 'Instal Aplikasi di HP'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
                  aria-label="Tutup panduan instal"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="px-4 py-3.5 text-xs text-gray-700 space-y-2.5 leading-relaxed">
                {isIOS ? (
                  <>
                    <p className="text-gray-600">
                      Buka halaman ini menggunakan <strong>Safari</strong>, lalu ikuti langkah berikut:
                    </p>
                    <ol className="list-decimal list-inside space-y-1.5 font-medium text-gray-800">
                      <li>
                        Ketuk ikon <strong>Bagikan (Share)</strong> di bar bawah Safari.
                      </li>
                      <li>
                        Geser ke bawah lalu pilih <strong>Tambah ke Layar Utama</strong>.
                      </li>
                      <li>
                        Ketuk <strong>Tambah</strong> di pojok kanan atas.
                      </li>
                    </ol>
                  </>
                ) : (
                  <>
                    <p className="text-gray-600">
                      Jika dialog instal otomatis belum muncul di browser ini, Anda tetap dapat memasangnya langsung:
                    </p>
                    <ol className="list-decimal list-inside space-y-1.5 font-medium text-gray-800">
                      <li>
                        Ketuk menu browser (ikon <strong>⋮</strong> di pojok kanan atas Chrome/Edge).
                      </li>
                      <li>
                        Pilih <strong>Instal aplikasi</strong> atau <strong>Tambahkan ke layar utama</strong>.
                      </li>
                      <li>
                        Konfirmasi <strong>Instal</strong> untuk membuka aplikasi layar penuh.
                      </li>
                    </ol>
                  </>
                )}
              </div>

              <div className="px-4 py-3 bg-gray-50 border-t border-gray-100 flex justify-end">
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  className="px-4 py-2 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold transition-colors"
                >
                  Mengerti
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  if (variant === 'header') {
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          disabled={isPrompting}
          className="md:hidden no-print inline-flex items-center justify-center gap-1 min-h-[36px] px-2.5 rounded-lg border border-pink-200 bg-pink-50 hover:bg-pink-100 active:bg-pink-200 text-pink-700 text-xs font-semibold flex-shrink-0 transition-colors disabled:opacity-60"
          title="Instal Aplikasi ke Layar Utama"
          aria-label="Instal Aplikasi"
        >
          <InstallAppIcon className="h-3.5 w-3.5 flex-shrink-0" />
          <span>{isPrompting ? '...' : 'Instal'}</span>
        </button>
        {guideModal}
      </>
    );
  }

  if (variant === 'compact') {
    return (
      <>
        <div className="md:hidden no-print flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-pink-200 bg-pink-50/80 shadow-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-7 w-7 rounded-lg bg-pink-600 text-white flex items-center justify-center flex-shrink-0">
              <InstallAppIcon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-gray-900 leading-tight truncate">
                Instal Aplikasi di HP
              </p>
              <p className="text-[10px] text-gray-600 leading-tight truncate">
                {isInstallable ? 'Buka cepat layar penuh tanpa browser' : 'Tambahkan ke layar utama HP Anda'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClick}
            disabled={isPrompting}
            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-pink-600 hover:bg-pink-700 active:bg-pink-800 text-white text-[11px] font-semibold whitespace-nowrap flex-shrink-0 transition-colors disabled:opacity-60"
          >
            {isPrompting ? '...' : isInstallable ? 'Instal' : 'Panduan'}
          </button>
        </div>
        {guideModal}
      </>
    );
  }

  return (
    <>
      <div className="md:hidden no-print flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border border-pink-200 bg-pink-50/70">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="h-8 w-8 rounded-lg bg-pink-600 text-white flex items-center justify-center flex-shrink-0 shadow-sm">
            <InstallAppIcon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-bold text-gray-900 leading-tight truncate">
              Instal Aplikasi
            </p>
            <p className="text-[11px] text-gray-600 leading-tight truncate mt-0.5">
              Akses cepat layar penuh dari HP
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleClick}
          disabled={isPrompting}
          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-700 active:bg-pink-800 text-white text-xs font-semibold whitespace-nowrap flex-shrink-0 transition-colors disabled:opacity-60"
        >
          {isPrompting ? 'Memproses...' : isInstallable ? 'Instal' : 'Panduan'}
        </button>
      </div>
      {guideModal}
    </>
  );
};

export default PWAInstallButton;
