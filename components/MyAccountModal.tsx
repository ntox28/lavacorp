import React, { useEffect, useState } from 'react';
import type { BranchItem, Profile } from '../types';
import {
  BuildingStorefrontIcon,
  LockClosedIcon,
  ShieldCheckIcon,
  UserCircleIcon,
  XMarkIcon,
} from './Icons';
import LinkedDevicesPanel from './LinkedDevicesPanel';

export type MyAccountModalTab = 'profile' | 'devices';

interface MyAccountModalProps {
  isOpen: boolean;
  initialTab: MyAccountModalTab;
  onClose: () => void;
  currentUser: Profile | null;
  activeBranch: BranchItem | null;
  storeName: string;
  isTenantOwner: boolean;
  isDemoMode: boolean;
  getAccessToken: () => Promise<string | null>;
  onForceLocalLogout: () => void;
}

const getInitials = (text: string): string => {
  const cleaned = (text || '').trim();
  if (!cleaned) return 'US';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

const MyAccountModal: React.FC<MyAccountModalProps> = ({
  isOpen,
  initialTab,
  onClose,
  currentUser,
  activeBranch,
  storeName,
  isTenantOwner,
  isDemoMode,
  getAccessToken,
  onForceLocalLogout,
}) => {
  const [activeTab, setActiveTab] = useState<MyAccountModalTab>(
    isDemoMode ? 'profile' : initialTab
  );

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(isDemoMode ? 'profile' : initialTab);
  }, [isOpen, initialTab, isDemoMode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !currentUser) return null;

  const initials = getInitials(currentUser.name || 'Pengguna');
  const isNonAdmin = currentUser.level !== 'Admin';
  const branchLabel = isDemoMode
    ? 'Mode Demo Lokal'
    : activeBranch
      ? `${activeBranch.name}${activeBranch.code ? ` (${activeBranch.code})` : ''}${activeBranch.isDefault ? ' · Pusat' : ''}`
      : 'Cabang Pusat';

  return (
    <div
      className="fixed inset-0 z-50 no-print bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="my-account-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-200 max-h-[90dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gray-200 flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-full bg-pink-100 text-pink-700 font-bold text-sm flex items-center justify-center flex-shrink-0">
              {initials}
            </div>
            <div className="min-w-0">
              <h2
                id="my-account-modal-title"
                className="text-base sm:text-lg font-bold text-gray-900 truncate"
              >
                Akun &amp; Perangkat Saya
              </h2>
              <p className="text-xs text-gray-500 truncate">
                {currentUser.name} · {currentUser.level}
                {!isDemoMode && isTenantOwner ? ' · Owner' : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors flex-shrink-0"
            aria-label="Tutup jendela akun"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        {/* Tab Bar */}
        <div
          className="px-5 pt-2.5 border-b border-gray-200 bg-gray-50/70 flex items-center gap-2 flex-shrink-0"
          role="tablist"
          aria-label="Tab Akun Saya"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'profile'}
            onClick={() => setActiveTab('profile')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold border-b-2 transition-colors ${
              activeTab === 'profile'
                ? 'border-pink-600 text-pink-600'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            <UserCircleIcon className="h-4 w-4" />
            <span>Profil Saya</span>
          </button>

          {!isDemoMode && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'devices'}
              onClick={() => setActiveTab('devices')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold border-b-2 transition-colors ${
                activeTab === 'devices'
                  ? 'border-pink-600 text-pink-600'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              <ShieldCheckIcon className="h-4 w-4" />
              <span>Perangkat Tertaut</span>
            </button>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          {activeTab === 'profile' ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-200/80">
                  <div>
                    <h3 className="text-sm font-bold text-gray-900">Informasi Akun</h3>
                    <p className="text-xs text-gray-500">
                      Detail identitas akun aktif Anda di workspace ini.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-pink-50 text-pink-700 border border-pink-200">
                      {currentUser.level}
                    </span>
                    {!isDemoMode && isTenantOwner && (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                        Owner
                      </span>
                    )}
                    {isDemoMode && (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                        Mode Demo
                      </span>
                    )}
                  </div>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-sm">
                  <div className="rounded-lg bg-white border border-gray-200/80 px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
                      Nama Pengguna
                    </dt>
                    <dd className="mt-0.5 font-semibold text-gray-900 break-words">
                      {currentUser.name || '-'}
                    </dd>
                  </div>

                  <div className="rounded-lg bg-white border border-gray-200/80 px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
                      Email Login
                    </dt>
                    <dd className="mt-0.5 font-semibold text-gray-900 break-all">
                      {currentUser.email || '-'}
                    </dd>
                  </div>

                  <div className="rounded-lg bg-white border border-gray-200/80 px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
                      Peran &amp; Jabatan
                    </dt>
                    <dd className="mt-0.5 font-semibold text-gray-900">
                      {currentUser.level}
                      {currentUser.position ? ` · ${currentUser.position}` : ''}
                    </dd>
                  </div>

                  <div className="rounded-lg bg-white border border-gray-200/80 px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
                      Cabang Aktif
                    </dt>
                    <dd className="mt-0.5 font-semibold text-gray-900 flex items-center gap-1.5">
                      <BuildingStorefrontIcon className="h-4 w-4 text-pink-600 flex-shrink-0" />
                      <span className="truncate">{branchLabel}</span>
                    </dd>
                  </div>

                  <div className="sm:col-span-2 rounded-lg bg-white border border-gray-200/80 px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
                      Workspace / Toko
                    </dt>
                    <dd className="mt-0.5 font-semibold text-gray-900 truncate">
                      {storeName || '-'}
                    </dd>
                  </div>
                </dl>
              </div>

              {isDemoMode ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5 leading-relaxed">
                  <LockClosedIcon className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />
                  <span>
                    Anda sedang berada di Mode Demo 1 Jam (terisolasi penuh di browser lokal). Pengelolaan Perangkat Tertaut hanya tersedia pada akun toko produksi.
                  </span>
                </div>
              ) : isNonAdmin ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 leading-relaxed">
                  Informasi profil akun bersifat <strong>hanya-baca</strong>. Silakan hubungi <strong>Admin / Pemilik Toko</strong> jika memerlukan perubahan nama, jabatan, penugasan cabang, atau reset password.
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 leading-relaxed">
                  Untuk mengubah data tim, hak akses menu, atau pengaturan toko lainnya, silakan buka menu <strong>Pengaturan</strong>.
                </div>
              )}
            </div>
          ) : (
            <LinkedDevicesPanel
              getAccessToken={getAccessToken}
              currentUser={currentUser}
              isTenantOwner={isTenantOwner}
              isDemoMode={isDemoMode}
              onForceLocalLogout={() => {
                onClose();
                onForceLocalLogout();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default MyAccountModal;
