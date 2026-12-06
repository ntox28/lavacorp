import React from 'react';
import { ArrowPathIcon, ExclamationTriangleIcon } from './Icons';

export interface WorkspaceLoadProgress {
  title: string;
  subtitle: string;
  completedModules: number;
  totalModules: number;
  loadedRecords: number;
}

export const INITIAL_WORKSPACE_PROGRESS: WorkspaceLoadProgress = {
  title: 'Menyiapkan workspace toko...',
  subtitle: 'Memeriksa sesi masuk dan profil pengguna Anda.',
  completedModules: 0,
  totalModules: 0,
  loadedRecords: 0,
};

interface WorkspaceInitOverlayProps {
  logoUrl?: string;
  storeName?: string;
  branchName?: string | null;
  progress: WorkspaceLoadProgress;
  errorMessage?: string | null;
  isDemoMode?: boolean;
  onRetry?: () => void;
  onLogout?: () => void;
}

export const WorkspaceInitOverlay: React.FC<WorkspaceInitOverlayProps> = React.memo(({
  logoUrl,
  storeName,
  branchName,
  progress,
  errorMessage,
  isDemoMode = false,
  onRetry,
  onLogout,
}) => {
  const effectiveLogo = logoUrl || '/logo-square.svg';
  const hasModuleProgress = progress.totalModules > 0;
  const percent = hasModuleProgress
    ? Math.min(100, Math.max(8, Math.round((progress.completedModules / progress.totalModules) * 100)))
    : 18;

  if (errorMessage) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
        <div
          role="alert"
          className="bg-white rounded-2xl shadow-lg border border-gray-200 max-w-md w-full p-6 sm:p-8 text-center space-y-5"
        >
          <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
            <ExclamationTriangleIcon className="h-6 w-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-lg font-bold text-gray-900">
              Pemuatan Data Toko Terkendala
            </h1>
            <p className="text-sm text-gray-600 leading-relaxed">
              {errorMessage}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold shadow-sm transition-colors"
              >
                <ArrowPathIcon className="h-4 w-4" />
                <span>Coba Muat Ulang</span>
              </button>
            )}
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="flex-1 py-2.5 px-4 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-sm font-semibold transition-colors"
              >
                Keluar Akun
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-gray-100 flex flex-col items-center justify-center p-4 sm:p-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="w-full max-w-2xl space-y-5">
        {/* Status Card */}
        <div className="bg-white rounded-2xl shadow-md border border-gray-200/90 p-6 sm:p-8 text-center space-y-5">
          <div className="flex flex-col items-center gap-3">
            <div className="relative flex items-center justify-center">
              <div className="h-16 w-16 rounded-2xl bg-pink-50 border border-pink-100 flex items-center justify-center p-2 shadow-sm">
                <img
                  src={effectiveLogo}
                  alt={storeName || 'Memuat workspace'}
                  className="h-12 w-12 object-contain"
                />
              </div>
              <span
                className="absolute -bottom-1 -right-1 h-5 w-5 rounded-full bg-white border border-pink-200 flex items-center justify-center shadow-sm"
                aria-hidden="true"
              >
                <span className="h-3 w-3 rounded-full border-2 border-pink-200 border-t-pink-600 animate-spin" />
              </span>
            </div>

            {(storeName || branchName || isDemoMode) && (
              <div className="space-y-0.5">
                {storeName && (
                  <p className="text-base font-bold text-gray-900">{storeName}</p>
                )}
                {isDemoMode ? (
                  <p className="text-xs font-semibold text-amber-700">
                    Mode Uji Cepat Demo 1 Jam
                  </p>
                ) : branchName ? (
                  <p className="text-xs font-medium text-pink-700">
                    Cabang Aktif: {branchName}
                  </p>
                ) : null}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <h1 className="text-base sm:text-lg font-bold text-gray-900">
              {progress.title}
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 max-w-md mx-auto leading-relaxed">
              {progress.subtitle}
            </p>
          </div>

          {/* Progress Bar */}
          <div className="max-w-md mx-auto space-y-2">
            <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden border border-gray-200/70">
              <div
                className="h-full bg-gradient-to-r from-pink-500 to-rose-500 rounded-full transition-all duration-300 ease-out"
                style={{ width: `${percent}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] sm:text-xs text-gray-500 tabular-nums">
              <span>
                {hasModuleProgress
                  ? `${progress.completedModules} dari ${progress.totalModules} bagian operasional siap`
                  : 'Menyiapkan ruang kerja toko...'}
              </span>
              <span className="font-semibold text-pink-700">
                {hasModuleProgress ? `${percent}%` : 'Mohon tunggu'}
              </span>
            </div>
            {progress.loadedRecords > 0 && (
              <p className="text-[11px] text-gray-400 tabular-nums">
                {progress.loadedRecords.toLocaleString('id-ID')} catatan transaksi &amp; master data telah disiapkan
              </p>
            )}
          </div>

          <p className="text-[11px] text-gray-400 pt-1">
            Toko dengan riwayat transaksi besar memerlukan beberapa detik agar seluruh angka &amp; laporan tampil akurat.
          </p>
        </div>

        {/* Calming Dashboard Skeleton Preview */}
        <div className="hidden sm:block space-y-4 opacity-70 pointer-events-none select-none" aria-hidden="true">
          <div className="grid grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="bg-white rounded-xl border border-gray-200/80 p-4 space-y-2.5 shadow-sm">
                <div className="h-3 w-20 bg-gray-200 rounded animate-pulse" />
                <div className="h-6 w-28 bg-gray-200 rounded animate-pulse" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2 bg-white rounded-xl border border-gray-200/80 p-4 h-36 space-y-3 shadow-sm">
              <div className="h-3.5 w-44 bg-gray-200 rounded animate-pulse" />
              <div className="h-24 w-full bg-gray-100 rounded-lg animate-pulse" />
            </div>
            <div className="bg-white rounded-xl border border-gray-200/80 p-4 h-36 space-y-3 shadow-sm">
              <div className="h-3.5 w-32 bg-gray-200 rounded animate-pulse" />
              <div className="h-24 w-24 mx-auto bg-gray-100 rounded-full animate-pulse" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
WorkspaceInitOverlay.displayName = 'WorkspaceInitOverlay';

interface WorkspaceSyncCardProps {
  title: string;
  subtitle: string;
  branchName?: string | null;
  progress?: WorkspaceLoadProgress;
}

export const WorkspaceSyncCard: React.FC<WorkspaceSyncCardProps> = React.memo(({
  title,
  subtitle,
  branchName,
  progress,
}) => {
  const hasModuleProgress = Boolean(progress && progress.totalModules > 0);
  const percent = hasModuleProgress && progress
    ? Math.min(100, Math.max(8, Math.round((progress.completedModules / progress.totalModules) * 100)))
    : 22;

  return (
    <div className="space-y-6" role="status" aria-live="polite" aria-busy="true">
      <div className="max-w-lg mx-auto mt-6 sm:mt-10 bg-white rounded-2xl shadow-sm border border-gray-200 p-6 sm:p-8 text-center space-y-4">
        <div className="w-10 h-10 rounded-full border-2 border-gray-200 border-t-pink-600 animate-spin mx-auto" />
        <div className="space-y-1">
          <p className="text-base font-bold text-gray-900">{title}</p>
          {branchName && (
            <p className="text-xs font-semibold text-pink-700">Cabang: {branchName}</p>
          )}
          <p className="text-xs sm:text-sm text-gray-500 leading-relaxed">{subtitle}</p>
        </div>

        <div className="space-y-1.5 pt-1">
          <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden border border-gray-200/70">
            <div
              className="h-full bg-gradient-to-r from-pink-500 to-rose-500 rounded-full transition-all duration-300 ease-out"
              style={{ width: `${percent}%` }}
            />
          </div>
          {hasModuleProgress && progress && (
            <div className="flex items-center justify-between text-[11px] text-gray-500 tabular-nums">
              <span>
                {progress.completedModules}/{progress.totalModules} bagian siap
              </span>
              <span className="font-semibold text-pink-700">{percent}%</span>
            </div>
          )}
          {progress && progress.loadedRecords > 0 && (
            <p className="text-[11px] text-gray-400 tabular-nums">
              {progress.loadedRecords.toLocaleString('id-ID')} data termuat...
            </p>
          )}
        </div>
      </div>

      {/* Skeleton cards below so workspace never flashes Rp 0 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 opacity-60 pointer-events-none select-none" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="bg-white rounded-xl border border-gray-200 p-5 space-y-3 shadow-sm">
            <div className="h-3.5 w-28 bg-gray-200 rounded animate-pulse" />
            <div className="h-7 w-36 bg-gray-200 rounded animate-pulse" />
          </div>
        ))}
      </div>
    </div>
  );
});
WorkspaceSyncCard.displayName = 'WorkspaceSyncCard';

interface ModuleLazyLoadingCardProps {
  moduleName: string;
  details?: string;
  errorMessage?: string | null;
  onRetry?: () => void;
}

export const ModuleLazyLoadingCard: React.FC<ModuleLazyLoadingCardProps> = React.memo(({
  moduleName,
  details,
  errorMessage,
  onRetry,
}) => {
  if (errorMessage) {
    return (
      <div
        role="alert"
        className="max-w-lg mx-auto mt-6 sm:mt-10 bg-white rounded-2xl shadow-sm border border-amber-200 p-6 text-center space-y-4"
      >
        <div className="w-11 h-11 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
          <ExclamationTriangleIcon className="h-5 w-5" />
        </div>
        <div className="space-y-1">
          <p className="text-base font-bold text-gray-900">Gagal memuat data {moduleName}</p>
          <p className="text-xs sm:text-sm text-gray-500 leading-relaxed">{errorMessage}</p>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center justify-center gap-2 py-2 px-4 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold shadow-sm transition-colors"
          >
            <ArrowPathIcon className="h-4 w-4" />
            <span>Coba Muat Ulang</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5" role="status" aria-live="polite" aria-busy="true">
      <div className="max-w-md mx-auto mt-6 sm:mt-10 bg-white rounded-2xl shadow-sm border border-gray-200 p-6 text-center space-y-3">
        <div className="w-9 h-9 rounded-full border-2 border-gray-200 border-t-pink-600 animate-spin mx-auto" />
        <div className="space-y-1">
          <p className="text-sm sm:text-base font-bold text-gray-900">
            Memuat data {moduleName}...
          </p>
          {details && (
            <p className="text-xs text-gray-500 leading-relaxed">{details}</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 opacity-60 pointer-events-none select-none" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="bg-white rounded-xl border border-gray-200 p-4 space-y-2.5 shadow-sm">
            <div className="h-3.5 w-28 bg-gray-200 rounded animate-pulse" />
            <div className="h-6 w-36 bg-gray-200 rounded animate-pulse" />
          </div>
        ))}
      </div>
    </div>
  );
});
ModuleLazyLoadingCard.displayName = 'ModuleLazyLoadingCard';

