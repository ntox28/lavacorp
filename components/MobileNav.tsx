import React, { useEffect, useMemo, useState } from 'react';
import { ALL_BRANCHES_REPORT_MENU_ITEM, MENU_ITEMS, SETTINGS_MENU_ITEM } from '../constants';
import { type BranchItem, type MenuItem, type MenuKey, type MenuPermissions, type Profile, type StoreInfo, type TenantMenuOverrides } from '../types';
import {
  ArrowPathIcon,
  BuildingStorefrontIcon,
  CreditCardIcon,
  HomeIcon,
  LockClosedIcon,
  MagnifyingGlassIcon,
  QrCodeIcon,
  ShoppingCartIcon,
  Squares2X2Icon,
  SunIcon,
  WrenchScrewdriverIcon,
} from './Icons';
import { resolveStoreBranding } from './storeBrandingUtils';
import {
  getLockedBadgeLabel,
  getLockedTooltip,
  isMenuAllowed,
  isMenuHiddenByDeveloper,
} from '../src/utils/planAccess';
import PWAInstallButton from './PWAInstallButton';

interface MobileNavProps {
  activeMenu: MenuKey;
  onMenuClick: (menu: MenuKey) => void;
  currentUser: Profile | null;
  onLogout?: () => void;
  menuPermissions: MenuPermissions;
  storeInfo?: StoreInfo | null;
  resolvedLogoUrl?: string;
  isDemoMode?: boolean;
  plan?: string | null;
  menuOverrides?: TenantMenuOverrides;
  isTenantOwner?: boolean;
  branches?: BranchItem[];
  activeBranch?: BranchItem | null;
  isSwitchingBranch?: boolean;
  isSyncingWorkspace?: boolean;
  onSwitchBranch?: (branchId: string) => void;
  onSyncWorkspace?: () => void;
  onOpenQRScanner?: () => void;
  isWakeLockSupported?: boolean;
  isWakeLockActive?: boolean;
  onToggleWakeLock?: () => void;
  isOnlineStoreAddonActive?: boolean;
  onlineStoreAttentionCount?: number;
}

const getInitials = (text: string, fallback = 'TC'): string => {
  const cleaned = (text || '').trim();
  if (!cleaned) return fallback;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

const SHORTCUT_KEYS_ORDER: MenuKey[] = [
  'onlineStore',
  'expenses',
  'purchases',
  'cashFlow',
  'inventory',
  'printLayout',
  'ownerFinance',
  'reports',
  'masterData',
];

const SHORTCUT_SHORT_LABELS: Partial<Record<MenuKey, string>> = {
  onlineStore: 'Online Store',
  receivables: 'Pembayaran',
  inventory: 'Stok',
  expenses: 'Pengeluaran',
  purchases: 'Pembelian Barang',
  printLayout: 'Layout Otomatis',
  ownerFinance: 'Owner Dashboard',
  reports: 'Laporan',
  masterData: 'Data Master',
  cashFlow: 'Arus Kas',
};

const MobileNav: React.FC<MobileNavProps> = ({
  activeMenu,
  onMenuClick,
  currentUser,
  menuPermissions,
  storeInfo,
  resolvedLogoUrl,
  isDemoMode = false,
  plan,
  menuOverrides,
  isTenantOwner = false,
  branches = [],
  activeBranch = null,
  isSwitchingBranch = false,
  isSyncingWorkspace = false,
  onSwitchBranch,
  onSyncWorkspace,
  onOpenQRScanner,
  isWakeLockSupported = false,
  isWakeLockActive = false,
  onToggleWakeLock,
  isOnlineStoreAddonActive = false,
  onlineStoreAttentionCount = 0,
}) => {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');

  const accessCtx = useMemo(() => ({ isDemoMode, plan, menuOverrides }), [isDemoMode, plan, menuOverrides]);

  useEffect(() => {
    if (!isDrawerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDrawerOpen]);

  const currentUserLevel = currentUser?.level;
  const accessibleMenuKeys = useMemo(
    () => (currentUserLevel ? menuPermissions[currentUserLevel] || [] : []),
    [currentUserLevel, menuPermissions]
  );

  const accessibleMenuItems = useMemo(
    () =>
      isDemoMode
        ? MENU_ITEMS.filter((item) => item.key !== 'onlineStore')
        : MENU_ITEMS.filter((item) => {
            if (isMenuHiddenByDeveloper(item.key, accessCtx)) return false;
            if (item.key === 'ownerFinance' && !isTenantOwner) return false;
            if (item.key === 'onlineStore') {
              if (!isOnlineStoreAddonActive) return false;
              return (
                isTenantOwner ||
                accessibleMenuKeys.includes('onlineStore') ||
                accessibleMenuKeys.includes('sales')
              );
            }
            return accessibleMenuKeys.includes(item.key);
          }),
    [accessibleMenuKeys, accessCtx, isDemoMode, isOnlineStoreAddonActive, isTenantOwner]
  );

  const canSeeSettings = isDemoMode ? true : accessibleMenuKeys.includes(SETTINGS_MENU_ITEM.key);

  const allDrawerItems = useMemo<MenuItem[]>(() => {
    const items = [...accessibleMenuItems];
    if (isTenantOwner && !isDemoMode && !isMenuHiddenByDeveloper('allBranchesReport', accessCtx)) {
      items.push(ALL_BRANCHES_REPORT_MENU_ITEM);
    }
    if (canSeeSettings) {
      items.push(SETTINGS_MENU_ITEM);
    }
    return items;
  }, [accessibleMenuItems, accessCtx, canSeeSettings, isTenantOwner, isDemoMode]);

  const primaryBottomItems = useMemo(() => {
    const items: Array<{ key: MenuKey; label: string; icon: React.ReactNode }> = [];
    const canUse = (key: MenuKey) =>
      isMenuAllowed(key, accessCtx) && (isDemoMode || accessibleMenuKeys.includes(key));

    if (canUse('dashboard')) {
      items.push({ key: 'dashboard', label: 'Dashboard', icon: <HomeIcon className="h-6 w-6" /> });
    }
    if (canUse('sales')) {
      items.push({ key: 'sales', label: 'Order', icon: <ShoppingCartIcon className="h-6 w-6" /> });
    }
    if (canUse('production')) {
      items.push({ key: 'production', label: 'Produksi', icon: <WrenchScrewdriverIcon className="h-6 w-6" /> });
    }
    if (canUse('receivables')) {
      items.push({ key: 'receivables', label: 'Pembayaran', icon: <CreditCardIcon className="h-6 w-6" /> });
    }

    return items.slice(0, 4);
  }, [accessibleMenuKeys, accessCtx, isDemoMode]);

  const primaryBottomKeySet = useMemo(
    () => new Set<MenuKey>(primaryBottomItems.map((item) => item.key)),
    [primaryBottomItems]
  );

  const quickShortcuts = useMemo(() => {
    const list: MenuItem[] = [];
    for (const key of SHORTCUT_KEYS_ORDER) {
      if (key === 'ownerFinance' && !isDemoMode && !isTenantOwner) continue;
      if (key === 'onlineStore') {
        if (isDemoMode || !isOnlineStoreAddonActive) continue;
        if (
          !isTenantOwner &&
          !accessibleMenuKeys.includes('onlineStore') &&
          !accessibleMenuKeys.includes('sales')
        ) {
          continue;
        }
      } else if (!isDemoMode && !accessibleMenuKeys.includes(key)) {
        continue;
      }
      if (!isMenuAllowed(key, accessCtx)) continue;
      if (primaryBottomKeySet.has(key)) continue;
      const found = MENU_ITEMS.find((m) => m.key === key);
      if (found) list.push(found);
      if (list.length >= 6) break;
    }
    return list;
  }, [accessibleMenuKeys, accessCtx, isDemoMode, isOnlineStoreAddonActive, isTenantOwner, primaryBottomKeySet]);

  const normalizedQuery = menuSearch.trim().toLowerCase();

  const filteredDrawerItems = useMemo(() => {
    if (!normalizedQuery) return allDrawerItems;
    return allDrawerItems.filter((item) => {
      if (item.label.toLowerCase().includes(normalizedQuery)) return true;
      if (item.tabs?.some((tab) => tab.label.toLowerCase().includes(normalizedQuery))) return true;
      return false;
    });
  }, [allDrawerItems, normalizedQuery]);

  if (!currentUser) return null;

  const resolvedBranding = resolveStoreBranding(storeInfo);
  const brandTitle = resolvedBranding.displayShortTitle;
  const effectiveLogoUrl = resolvedLogoUrl || resolvedBranding.logoUrl;
  const storeInitials = getInitials(brandTitle, 'TC');
  const userInitials = getInitials(currentUser.name || 'User', 'US');

  const isMenuButtonActive = isDrawerOpen || !primaryBottomKeySet.has(activeMenu);

  const handleSelectMenu = (key: MenuKey) => {
    if (!isMenuAllowed(key, accessCtx)) return;
    onMenuClick(key);
    setIsDrawerOpen(false);
    setMenuSearch('');
  };

  return (
    <>
      {/* Mobile Menu / Lainnya Bottom Sheet Drawer */}
      {isDrawerOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden no-print flex flex-col justify-end bg-black/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Navigasi"
          onClick={() => setIsDrawerOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-2xl shadow-2xl max-h-[86dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Grab handle */}
            <div className="flex justify-center pt-2.5 pb-1 flex-shrink-0">
              <span className="w-10 h-1.5 rounded-full bg-gray-300" aria-hidden="true" />
            </div>

            {/* Sheet Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-gray-100 flex-shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                {effectiveLogoUrl ? (
                  <img
                    src={effectiveLogoUrl}
                    alt={brandTitle}
                    className="h-10 w-10 rounded-lg object-contain bg-gray-50 border border-gray-100 flex-shrink-0"
                  />
                ) : (
                  <div className="h-10 w-10 rounded-lg bg-pink-600 text-white font-bold text-sm flex items-center justify-center flex-shrink-0">
                    {storeInitials}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p
                    title={brandTitle}
                    className={`${brandTitle.length > 11 ? 'text-sm' : 'text-base'} font-bold text-gray-900 truncate leading-tight`}
                  >
                    {brandTitle}
                  </p>
                  <p className="text-xs text-gray-500 truncate mt-0.5">
                    Pilih menu aplikasi
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-gray-500 hover:text-gray-800 hover:bg-gray-100 active:bg-gray-200 transition-colors flex-shrink-0"
                aria-label="Tutup menu"
              >
                <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Mobile Branch Switcher (Owner) / Static Branch Info (Non-Owner) */}
            {!isDemoMode && isTenantOwner && branches.length > 0 && onSwitchBranch ? (
              <div className="px-4 py-2.5 border-b border-pink-100 bg-pink-50/70 flex items-center gap-2.5 flex-shrink-0">
                {isSwitchingBranch ? (
                  <ArrowPathIcon className="h-5 w-5 text-pink-600 flex-shrink-0 animate-spin" />
                ) : (
                  <BuildingStorefrontIcon className="h-5 w-5 text-pink-600 flex-shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <label htmlFor="mobile-branch-switcher" className="block text-[10px] font-semibold uppercase tracking-wider text-pink-700">
                    {isSwitchingBranch ? 'Memuat Data Cabang...' : 'Cabang Aktif (Owner)'}
                  </label>
                  <select
                    id="mobile-branch-switcher"
                    value={activeBranch?.id || branches[0]?.id || ''}
                    disabled={isSwitchingBranch || isSyncingWorkspace}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      if (nextId && nextId !== activeBranch?.id) {
                        setIsDrawerOpen(false);
                        onSwitchBranch(nextId);
                      }
                    }}
                    className="w-full mt-0.5 bg-white border border-pink-200 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:opacity-60"
                  >
                    {branches
                      .filter((b) => b.isActive || b.id === activeBranch?.id)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}{b.isDefault ? ' (Pusat)' : ''}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            ) : !isDemoMode && activeBranch ? (
              <div className="px-4 py-2 border-b border-gray-100 bg-gray-50 flex items-center justify-between gap-2 text-xs text-gray-700 flex-shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <BuildingStorefrontIcon className="h-4 w-4 text-pink-600 flex-shrink-0" />
                  <span className="text-gray-500">Cabang Anda:</span>
                  <span className="font-semibold text-gray-900 truncate">{activeBranch.name}</span>
                </div>
                {onSyncWorkspace && (
                  <button
                    type="button"
                    disabled={isSyncingWorkspace || isSwitchingBranch}
                    onClick={() => {
                      setIsDrawerOpen(false);
                      onSyncWorkspace();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-gray-200 bg-white text-gray-700 text-[11px] font-semibold disabled:opacity-60 flex-shrink-0"
                  >
                    <ArrowPathIcon className={`h-3.5 w-3.5 ${isSyncingWorkspace ? 'animate-spin text-pink-600' : ''}`} />
                    <span>{isSyncingWorkspace ? 'Memuat...' : 'Sinkronkan'}</span>
                  </button>
                )}
              </div>
            ) : null}

            {/* Instant Search / Filter Menu */}
            <div className="px-4 py-3 border-b border-gray-100 bg-white flex-shrink-0">
              <div className="relative">
                <MagnifyingGlassIcon className="h-5 w-5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  placeholder="Cari menu cepat (mis. Stok, Laporan, Gaji)..."
                  className="w-full min-h-[44px] pl-10 pr-10 py-2.5 text-sm text-gray-900 bg-gray-100 border border-gray-200 rounded-xl placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-pink-500 focus:bg-white focus:border-pink-500"
                  aria-label="Filter daftar menu"
                />
                {menuSearch && (
                  <button
                    type="button"
                    onClick={() => setMenuSearch('')}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-gray-400 hover:text-gray-700 rounded-lg"
                    aria-label="Hapus pencarian"
                  >
                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                )}
              </div>
            </div>

            {/* Scrollable Drawer Content */}
            <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-5">
              {/* Tombol Instal Resmi PWA (otomatis tersembunyi saat sudah standalone) */}
              {!normalizedQuery && (
                <PWAInstallButton
                  variant="drawer"
                  onActionComplete={() => setIsDrawerOpen(false)}
                />
              )}

              {/* Alat Cepat HP: Scan QR/Barcode & Screen Wake Lock */}
              {!normalizedQuery && (onOpenQRScanner || onToggleWakeLock) && (
                <section>
                  <h2 className="text-xs font-semibold text-gray-500 mb-2 px-0.5">
                    Alat Cepat Perangkat
                  </h2>
                  <div className="grid grid-cols-2 gap-2.5">
                    {onOpenQRScanner && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsDrawerOpen(false);
                          onOpenQRScanner();
                        }}
                        className="min-h-[52px] px-3 py-2.5 rounded-xl border border-pink-200 bg-pink-50 text-pink-800 hover:bg-pink-100 active:bg-pink-200 flex items-center gap-2.5 text-left transition-colors"
                      >
                        <QrCodeIcon className="h-5 w-5 text-pink-600 flex-shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold leading-tight truncate">Scan QR / SKU</p>
                          <p className="text-[10px] text-pink-700/80 truncate">Nota &amp; SPK</p>
                        </div>
                      </button>
                    )}
                    {onToggleWakeLock && (
                      <button
                        type="button"
                        onClick={onToggleWakeLock}
                        disabled={!isWakeLockSupported}
                        className={`min-h-[52px] px-3 py-2.5 rounded-xl border flex items-center gap-2.5 text-left transition-colors ${
                          !isWakeLockSupported
                            ? 'border-gray-200 bg-gray-50 text-gray-400 cursor-not-allowed'
                            : isWakeLockActive
                            ? 'border-amber-300 bg-amber-50 text-amber-900 shadow-xs'
                            : 'border-gray-200 bg-gray-50 text-gray-800 hover:bg-gray-100'
                        }`}
                        title={
                          !isWakeLockSupported
                            ? 'Browser perangkat ini belum mendukung layar tetap menyala'
                            : isWakeLockActive
                            ? 'Matikan mode layar tetap menyala'
                            : 'Jaga layar tetap menyala saat kasir/produksi'
                        }
                      >
                        <SunIcon
                          className={`h-5 w-5 flex-shrink-0 ${
                            !isWakeLockSupported
                              ? 'text-gray-400'
                              : isWakeLockActive
                              ? 'text-amber-500'
                              : 'text-gray-500'
                          }`}
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold leading-tight truncate">Layar Menyala</p>
                          <p className="text-[10px] truncate opacity-80">
                            {!isWakeLockSupported
                              ? 'Tidak didukung'
                              : isWakeLockActive
                              ? 'Aktif (Tetap Nyala)'
                              : 'Mati (Normal)'}
                          </p>
                        </div>
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* Pintasan Cepat */}
              {!normalizedQuery && quickShortcuts.length > 0 && (
                <section>
                  <h2 className="text-xs font-semibold text-gray-500 mb-2.5 px-0.5">
                    Pintasan Cepat
                  </h2>
                  <div className="grid grid-cols-2 gap-2.5">
                    {quickShortcuts.map((item) => {
                      const isActive = activeMenu === item.key;
                      const shortLabel = SHORTCUT_SHORT_LABELS[item.key] || item.label;
                      const shortcutBadge =
                        item.key === 'onlineStore' && onlineStoreAttentionCount > 0
                          ? onlineStoreAttentionCount > 99
                            ? '99+'
                            : String(onlineStoreAttentionCount)
                          : '';
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => handleSelectMenu(item.key)}
                          className={`min-h-[52px] px-3.5 py-2.5 rounded-xl border flex items-center gap-3 text-left transition-colors ${
                            isActive
                              ? 'bg-pink-600 border-pink-600 text-white shadow-sm'
                              : 'bg-gray-50 border-gray-200 text-gray-800 hover:bg-pink-50 hover:border-pink-200 active:bg-pink-100'
                          }`}
                        >
                          <span className={`h-6 w-6 flex-shrink-0 ${isActive ? 'text-white' : 'text-pink-600'}`}>
                            {item.icon}
                          </span>
                          <span className="text-sm font-semibold leading-tight truncate flex-1">
                            {shortLabel}
                          </span>
                          {shortcutBadge && (
                            <span
                              className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-extrabold leading-none inline-flex items-center justify-center flex-shrink-0 tabular-nums ${
                                isActive ? 'bg-white text-pink-700' : 'bg-rose-600 text-white'
                              }`}
                            >
                              {shortcutBadge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Semua Menu Navigasi */}
              <section>
                <h2 className="text-xs font-semibold text-gray-500 mb-2 px-0.5">
                  {normalizedQuery ? `Hasil Pencarian (${filteredDrawerItems.length})` : 'Semua Menu'}
                </h2>
                {filteredDrawerItems.length > 0 ? (
                  <div className="space-y-1.5">
                    {filteredDrawerItems.map((item) => {
                      const isLocked = !isMenuAllowed(item.key, accessCtx);
                      const badgeLabel = isLocked ? getLockedBadgeLabel(item.key, accessCtx) : '';
                      const lockTooltip = isLocked ? getLockedTooltip(item.key, accessCtx) : undefined;
                      const isActive = !isLocked && activeMenu === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          disabled={isLocked}
                          title={lockTooltip}
                          onClick={() => !isLocked && handleSelectMenu(item.key)}
                          className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl flex items-center gap-3.5 text-left transition-colors ${
                            isLocked
                              ? 'text-gray-400 bg-gray-50/80 opacity-75 cursor-not-allowed'
                              : isActive
                                ? 'bg-pink-600 text-white shadow-sm'
                                : 'text-gray-800 hover:bg-gray-100 active:bg-pink-50'
                          }`}
                        >
                          <span className={`h-6 w-6 flex-shrink-0 ${isLocked ? 'text-gray-400' : isActive ? 'text-white' : 'text-gray-500'}`}>
                            {item.icon}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold leading-snug truncate">
                              {item.label}
                            </p>
                            {isLocked ? (
                              <p className="text-[11px] text-gray-400 truncate mt-0.5">
                                {lockTooltip}
                              </p>
                            ) : (
                              normalizedQuery && item.tabs && item.tabs.length > 0 && (
                                <p className={`text-xs truncate mt-0.5 ${isActive ? 'text-pink-100' : 'text-gray-500'}`}>
                                  {item.tabs.map((t) => t.label).join(' · ')}
                                </p>
                              )
                            )}
                          </div>
                          {isLocked ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-gray-500 bg-gray-200 px-1.5 py-0.5 rounded flex-shrink-0 whitespace-nowrap">
                              <LockClosedIcon className="h-3 w-3" />
                              <span>{badgeLabel}</span>
                            </span>
                          ) : item.key === 'onlineStore' && onlineStoreAttentionCount > 0 ? (
                            <span
                              className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-extrabold leading-none inline-flex items-center justify-center flex-shrink-0 tabular-nums ${
                                isActive ? 'bg-white text-pink-700' : 'bg-rose-600 text-white'
                              }`}
                            >
                              {onlineStoreAttentionCount > 99 ? '99+' : onlineStoreAttentionCount}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="py-8 text-center text-sm text-gray-500 bg-gray-50 rounded-xl border border-gray-100">
                    Menu "{menuSearch}" tidak ditemukan.
                  </div>
                )}
              </section>
            </div>

            {/* Compact Account Info Footer (tanpa tombol Keluar duplikat; Keluar ada di ikon profil atas) */}
            <div className="flex items-center gap-2.5 px-4 py-2.5 border-t border-gray-200 bg-gray-50 flex-shrink-0">
              <div className="h-8 w-8 rounded-full bg-pink-100 text-pink-700 font-bold text-xs flex items-center justify-center flex-shrink-0">
                {userInitials}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-gray-800 leading-tight truncate">
                  {currentUser.name || 'Pengguna'}
                </p>
                <p className="text-[11px] text-gray-500 leading-tight truncate mt-0.5">
                  {currentUser.position ? `${currentUser.level} · ${currentUser.position}` : currentUser.level}
                  {!isDemoMode && activeBranch ? ` · ${activeBranch.name}` : ''}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fixed Bottom Navigation Bar (Mobile < 768px) */}
      <nav
        id="mobile-bottom-nav"
        aria-label="Navigasi Utama Mobile"
        className="md:hidden no-print fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-gray-200 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="flex items-stretch justify-around h-16 max-w-screen-md mx-auto px-1">
          {primaryBottomItems.map((item) => {
            const isActive = !isDrawerOpen && activeMenu === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectMenu(item.key)}
                className={`relative flex-1 min-w-0 min-h-[52px] flex flex-col items-center justify-center gap-1 px-1 py-1.5 rounded-lg transition-colors ${
                  isActive
                    ? 'text-pink-600 font-semibold'
                    : 'text-gray-600 hover:text-gray-900 active:bg-gray-100'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                {isActive && (
                  <span
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-pink-600"
                    aria-hidden="true"
                  />
                )}
                <span className="h-6 w-6 flex items-center justify-center flex-shrink-0">
                  {item.icon}
                </span>
                <span className="text-[11px] leading-tight truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setIsDrawerOpen((prev) => !prev)}
            className={`relative flex-1 min-w-0 min-h-[52px] flex flex-col items-center justify-center gap-1 px-1 py-1.5 rounded-lg transition-colors ${
              isMenuButtonActive
                ? 'text-pink-600 font-semibold'
                : 'text-gray-600 hover:text-gray-900 active:bg-gray-100'
            }`}
            aria-expanded={isDrawerOpen}
            aria-label="Menu Lainnya"
          >
            {isMenuButtonActive && (
              <span
                className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-pink-600"
                aria-hidden="true"
              />
            )}
            <span className="relative h-6 w-6 flex items-center justify-center flex-shrink-0">
              <Squares2X2Icon className="h-6 w-6" />
              {onlineStoreAttentionCount > 0 && (
                <span className="absolute -top-1 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold leading-none flex items-center justify-center tabular-nums">
                  {onlineStoreAttentionCount > 99 ? '99+' : onlineStoreAttentionCount}
                </span>
              )}
            </span>
            <span className="text-[11px] leading-tight truncate max-w-full">
              Menu
            </span>
          </button>
        </div>
      </nav>
    </>
  );
};

export default MobileNav;
