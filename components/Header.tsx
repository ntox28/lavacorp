import React, { useState, useEffect, useRef } from 'react';
import { ArrowPathIcon, BellIcon, BuildingStorefrontIcon, ChartBarIcon, Cog6ToothIcon, LockClosedIcon, MagnifyingGlassIcon, QrCodeIcon, UserCircleIcon } from './Icons';
import { type BranchItem, type Profile, type MenuKey, type SavedOrder, type CustomerData, type ProductData, type ExpenseItem, type EmployeeData, type SupplierData, type InventoryItem, type NotificationItem, type StoreInfo, type TenantMenuOverrides } from '../types';
import CommandPalette from './CommandPalette';
import { resolveStoreBranding } from './storeBrandingUtils';
import { type HistorySearchSummary } from '../src/utils/supabaseRangeQuery';
import { getLockedTooltip, isMenuAllowed, isMenuHiddenByDeveloper } from '../src/utils/planAccess';
import BranchTeamChatDrawer from './BranchTeamChatDrawer';
import PWAInstallButton from './PWAInstallButton';
import DeviceNotificationPanel from './DeviceNotificationPanel';

// --- Notification Pop-up Component ---
// This component renders the notification list when the bell icon is clicked.
const NotificationsPopup: React.FC<{ 
    notifications: NotificationItem[];
    onDismiss: (id: string) => void;
    onClosePopup: () => void;
    currentUser: Profile;
    activeBranch: BranchItem | null;
    isTenantOwner: boolean;
    isDemoMode: boolean;
    menuPermissions: string[];
}> = ({ notifications, onDismiss, onClosePopup, currentUser, activeBranch, isTenantOwner, isDemoMode, menuPermissions }) => {
    const [showMobileDeviceSettings, setShowMobileDeviceSettings] = useState(false);
    
    // Calculates readable relative time (e.g., "5 menit lalu").
    const timeAgo = (isoDate: string) => {
        const seconds = Math.floor((new Date().getTime() - new Date(isoDate).getTime()) / 1000);
        let interval = seconds / 31536000;
        if (interval > 1) return Math.floor(interval) + " tahun lalu";
        interval = seconds / 2592000;
        if (interval > 1) return Math.floor(interval) + " bulan lalu";
        interval = seconds / 86400;
        if (interval > 1) return Math.floor(interval) + " hari lalu";
        interval = seconds / 3600;
        if (interval > 1) return Math.floor(interval) + " jam lalu";
        interval = seconds / 60;
        if (interval > 1) return Math.floor(interval) + " menit lalu";
        return "Baru saja";
    };
    
    return (
    <div 
        className="absolute top-full right-0 mt-2 w-[min(20rem,calc(100vw-1.5rem))] max-w-sm bg-white rounded-lg shadow-lg border z-50"
        aria-label="Notification Popup"
    >
        <div className="p-3 border-b flex items-center justify-between gap-2">
            <h3 className="font-semibold text-gray-800">Notifikasi</h3>
            <button
                type="button"
                onClick={() => setShowMobileDeviceSettings(prev => !prev)}
                className={`md:hidden text-[11px] font-semibold px-2 py-1 rounded-md border transition-colors ${
                    showMobileDeviceSettings
                        ? 'bg-pink-50 text-pink-700 border-pink-200'
                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                }`}
            >
                {showMobileDeviceSettings ? 'Daftar Notif' : 'Atur HP & Getar'}
            </button>
        </div>
        {showMobileDeviceSettings ? (
            <div className="md:hidden max-h-[70vh] overflow-y-auto">
                <DeviceNotificationPanel
                    variant="compact"
                    scope={{
                        tenantId: isDemoMode ? 'demo-tenant' : currentUser.tenantId || null,
                        branchId: isDemoMode ? 'demo-branch' : activeBranch?.id || null,
                        userId: currentUser.id,
                    }}
                    userLevel={currentUser.level}
                    isTenantOwner={!isDemoMode && isTenantOwner}
                    menuPermissions={menuPermissions}
                    isDemoMode={isDemoMode}
                />
            </div>
        ) : null}
        <div className={`${showMobileDeviceSettings ? 'hidden md:block' : 'block'} py-2 max-h-96 overflow-y-auto`}>
            {notifications.length > 0 ? (
                notifications.map(item => (
                    <div 
                        key={item.id} 
                        className="px-3 py-1"
                        onClick={() => {
                            if (item.onNavigate) {
                                item.onNavigate();
                                onClosePopup();
                            }
                        }}
                    >
                        <div className={`flex items-start p-2 rounded-md relative group ${item.onNavigate ? 'cursor-pointer hover:bg-gray-100' : ''}`}>
                            <div className="flex-shrink-0 mt-1">{item.icon}</div>
                            <div className="ml-3 flex-1 pr-5">
                                <p className="text-sm text-gray-700 leading-tight">{item.text}</p>
                                <p className="text-xs text-gray-500 mt-1">{timeAgo(item.time)}</p>
                            </div>
                            <button 
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onDismiss(item.id);
                                }} 
                                className="absolute top-1 right-1 text-gray-400 hover:text-gray-600 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity text-lg" 
                                aria-label="Tutup notifikasi"
                            >
                                &times;
                            </button>
                        </div>
                    </div>
                ))
            ) : (
                <div className="text-center py-10 text-gray-500">
                    <p>Tidak ada notifikasi baru.</p>
                </div>
            )}
        </div>
    </div>
)};


interface HeaderProps {
  title: string;
  onToggleSidebar: () => void;
  currentUser: Profile | null;
  onLogout: () => void;
  onNavigateToSettings: (tab?: string) => void;
  onOpenMyAccount?: (tab: 'profile' | 'devices') => void;
  onNavigateToPage: (menu: MenuKey) => void;
  allOrders: SavedOrder[];
  customers: CustomerData[];
  products: ProductData[];
  expenses: ExpenseItem[];
  employees: EmployeeData[];
  suppliers?: SupplierData[];
  inventory?: InventoryItem[];
  onEnsureSearchDataLoaded?: () => Promise<void>;
  onSearchGlobalArchive?: (query: string) => Promise<HistorySearchSummary>;
  onSelectOrderFromSearch?: (orderId: string) => void;
  isSearchDataLoading?: boolean;
  menuPermissions: string[];
  notifications: NotificationItem[];
  onDismissNotification: (id: string) => void;
  storeInfo?: StoreInfo | null;
  resolvedLogoUrl?: string;
  branches?: BranchItem[];
  activeBranch?: BranchItem | null;
  isTenantOwner?: boolean;
  isSwitchingBranch?: boolean;
  isSyncingWorkspace?: boolean;
  onSwitchBranch?: (branchId: string) => void;
  onSyncWorkspace?: () => void;
  isDemoMode?: boolean;
  activeMenu?: MenuKey;
  plan?: string | null;
  menuOverrides?: TenantMenuOverrides;
  canSeeSettings?: boolean;
  isTenantSuspended?: boolean;
  onOpenQRScanner?: () => void;
}

const getInitials = (text: string, fallback = 'TC'): string => {
  const cleaned = (text || '').trim();
  if (!cleaned) return fallback;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

const Header: React.FC<HeaderProps> = ({ 
    title, onToggleSidebar, currentUser, onLogout, onNavigateToSettings, onOpenMyAccount,
    onNavigateToPage, allOrders, customers, products, expenses, employees, suppliers = [], inventory = [],
    onEnsureSearchDataLoaded, onSearchGlobalArchive, onSelectOrderFromSearch, isSearchDataLoading = false, menuPermissions,
    notifications, onDismissNotification, storeInfo, resolvedLogoUrl,
    branches = [], activeBranch = null, isTenantOwner = false, isSwitchingBranch = false,
    isSyncingWorkspace = false, onSwitchBranch, onSyncWorkspace, isDemoMode = false,
    activeMenu, plan, menuOverrides, canSeeSettings, isTenantSuspended = false, onOpenQRScanner
}) => {
  const [isNotificationsOpen, setNotificationsOpen] = useState(false);
  const [isProfileOpen, setProfileOpen] = useState(false);
  const [isCommandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const notificationRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notificationRef.current && !notificationRef.current.contains(event.target as Node)) {
        setNotificationsOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

   // Keyboard shortcut for Command Palette
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  if (!currentUser) return null;

  const resolvedBranding = resolveStoreBranding(storeInfo);
  const brandTitle = resolvedBranding.displayShortTitle;
  const effectiveLogoUrl = resolvedLogoUrl || resolvedBranding.logoUrl;
  const storeInitials = getInitials(brandTitle, 'TC');
  const accessCtx = { isDemoMode, plan, menuOverrides };
  const showAllBranchesReport =
    isTenantOwner && !isDemoMode && !isMenuHiddenByDeveloper('allBranchesReport', accessCtx);
  const showSettingsShortcut = canSeeSettings ?? (isDemoMode || menuPermissions.includes('settings'));
  const isSettingsLocked = !isMenuAllowed('settings', accessCtx);
  const settingsLockTooltip = isSettingsLocked ? getLockedTooltip('settings', accessCtx) : 'Pengaturan';

  return (
    <>
    <header id="header" className="h-16 md:h-20 bg-white border-b flex items-center justify-between gap-2 px-3 sm:px-6 lg:px-8 flex-shrink-0 min-w-0">
      <div className="flex items-center min-w-0 flex-1 gap-2.5 md:gap-0">
         <button
           onClick={onToggleSidebar}
           className="hidden md:inline-flex items-center justify-center min-h-[40px] min-w-[40px] text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-lg focus:outline-none mr-3 flex-shrink-0"
           aria-label="Toggle sidebar"
         >
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        {/* Compact mobile store identity */}
        <div className="md:hidden flex-shrink-0">
          {effectiveLogoUrl ? (
            <img
              src={effectiveLogoUrl}
              alt={brandTitle}
              className="h-9 w-9 rounded-lg object-contain bg-gray-50 border border-gray-100"
            />
          ) : (
            <div className="h-9 w-9 rounded-lg bg-pink-600 text-white font-bold text-xs flex items-center justify-center shadow-sm">
              {storeInitials}
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="md:hidden text-[11px] font-semibold text-pink-600 leading-tight truncate">
            {brandTitle}{!isDemoMode && activeBranch ? ` · ${activeBranch.name}` : ''}
          </p>
          <h1 className="text-base sm:text-xl md:text-2xl font-bold text-gray-800 leading-tight truncate">
            {title}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0">
        {/* Branch Switcher (Owner only) / Static Branch Indicator (Admin Cabang & Staf) */}
        {!isDemoMode && isTenantOwner && branches.length > 0 && onSwitchBranch ? (
          <div className="hidden sm:flex items-center gap-1.5 bg-pink-50 border border-pink-200 rounded-lg px-2.5 py-1.5 max-w-[230px]">
            {isSwitchingBranch ? (
              <ArrowPathIcon className="h-4 w-4 text-pink-600 flex-shrink-0 animate-spin" />
            ) : (
              <BuildingStorefrontIcon className="h-4 w-4 text-pink-600 flex-shrink-0" />
            )}
            <select
              aria-label="Pilih Cabang Aktif"
              value={activeBranch?.id || branches[0]?.id || ''}
              disabled={isSwitchingBranch || isSyncingWorkspace}
              onChange={(e) => {
                const nextId = e.target.value;
                if (nextId && nextId !== activeBranch?.id) {
                  onSwitchBranch(nextId);
                }
              }}
              className="bg-transparent text-xs font-semibold text-pink-900 focus:outline-none cursor-pointer truncate max-w-[175px] disabled:opacity-60"
              title={isSwitchingBranch ? 'Sedang memuat data cabang...' : 'Pindah cabang aktif (Owner)'}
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
        ) : !isDemoMode && activeBranch ? (
          <div
            className="hidden sm:inline-flex items-center gap-1.5 bg-gray-100 border border-gray-200 rounded-lg px-3 py-1.5 max-w-[210px]"
            title={`Cabang Anda: ${activeBranch.name}`}
          >
            <BuildingStorefrontIcon className="h-4 w-4 text-pink-600 flex-shrink-0" />
            <span className="text-xs font-semibold text-gray-700 truncate">
              {activeBranch.name}
            </span>
          </div>
        ) : null}

        {onSyncWorkspace && (
          <button
            type="button"
            onClick={onSyncWorkspace}
            disabled={isSyncingWorkspace || isSwitchingBranch}
            className="min-h-[40px] min-w-[40px] sm:px-2.5 inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 hover:text-gray-900 text-xs font-semibold disabled:opacity-60 transition-colors"
            title={isSyncingWorkspace ? 'Sedang menyinkronkan data toko...' : 'Muat ulang & sinkronkan data toko'}
            aria-label="Muat ulang data toko"
          >
            <ArrowPathIcon className={`h-4 w-4 flex-shrink-0 ${isSyncingWorkspace || isSwitchingBranch ? 'animate-spin text-pink-600' : ''}`} />
            <span className="hidden xl:inline">
              {isSyncingWorkspace ? 'Menyinkronkan...' : 'Sinkronkan'}
            </span>
          </button>
        )}

        {/* Akses Pendukung Desktop: Laporan Semua Cabang & Pengaturan */}
        {showAllBranchesReport && (
          <button
            type="button"
            onClick={() => onNavigateToPage('allBranchesReport')}
            className={`hidden md:inline-flex min-h-[40px] min-w-[40px] xl:px-2.5 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors ${
              activeMenu === 'allBranchesReport'
                ? 'border-pink-600 bg-pink-600 text-white shadow-sm'
                : 'border-gray-200 bg-white hover:bg-pink-50 hover:border-pink-200 text-gray-600 hover:text-pink-700'
            }`}
            title="Laporan Semua Cabang"
            aria-label="Laporan Semua Cabang"
          >
            <ChartBarIcon className="h-4 w-4 flex-shrink-0" />
            <span className="hidden xl:inline whitespace-nowrap">Semua Cabang</span>
          </button>
        )}

        {showSettingsShortcut && (
          isSettingsLocked ? (
            <button
              type="button"
              disabled
              className="hidden md:inline-flex min-h-[40px] min-w-[40px] xl:px-2.5 items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 text-gray-400 text-xs font-semibold opacity-75 cursor-not-allowed"
              title={settingsLockTooltip}
              aria-label="Pengaturan (Terkunci)"
            >
              <LockClosedIcon className="h-4 w-4 flex-shrink-0" />
              <span className="hidden xl:inline whitespace-nowrap">Pengaturan</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigateToSettings()}
              className={`hidden md:inline-flex min-h-[40px] min-w-[40px] xl:px-2.5 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                activeMenu === 'settings'
                  ? 'border-pink-600 bg-pink-600 text-white shadow-sm'
                  : 'border-gray-200 bg-white hover:bg-pink-50 hover:border-pink-200 text-gray-600 hover:text-pink-700'
              }`}
              title="Pengaturan"
              aria-label="Pengaturan"
            >
              <Cog6ToothIcon className="h-4 w-4 flex-shrink-0" />
              <span className="hidden xl:inline whitespace-nowrap">Pengaturan</span>
            </button>
          )
        )}

        {/* Mobile-only official PWA install trigger (hidden on desktop & when standalone) */}
        <PWAInstallButton variant="header" />

        {/* Mobile-only QR / Barcode scanner trigger */}
        {onOpenQRScanner && (
          <button
            type="button"
            onClick={onOpenQRScanner}
            className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center text-gray-500 hover:text-pink-600 hover:bg-gray-100 rounded-full focus:outline-none"
            aria-label="Scan QR atau Barcode"
            title="Scan QR / Barcode"
          >
            <QrCodeIcon className="h-6 w-6" />
          </button>
        )}

        {/* Mobile search trigger for existing CommandPalette */}
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-full focus:outline-none"
          aria-label="Buka pencarian"
        >
          <MagnifyingGlassIcon className="h-6 w-6" />
        </button>

        <div className="relative hidden lg:block w-56 xl:w-64">
            <button
                onClick={() => setCommandPaletteOpen(true)}
                className="w-full pl-4 pr-2 py-2 border rounded-full text-sm text-left text-gray-500 bg-gray-100 hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent flex justify-between items-center"
                aria-label="Buka pencarian"
            >
                Cari nota, pelanggan...
                <kbd className="text-xs border rounded-md px-1.5 py-0.5 bg-white shadow-sm font-sans">Ctrl+K</kbd>
            </button>
        </div>

        <BranchTeamChatDrawer
          currentUser={currentUser}
          activeBranch={activeBranch}
          isTenantOwner={isTenantOwner}
          isDemoMode={isDemoMode}
          isTenantSuspended={isTenantSuspended}
          plan={plan}
        />

        <div className="relative" ref={notificationRef}>
          <button 
            onClick={() => setNotificationsOpen(prev => !prev)}
            className="relative min-h-[44px] min-w-[44px] flex items-center justify-center p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-full focus:outline-none"
            aria-label="Notifikasi"
            aria-haspopup="true"
            aria-expanded={isNotificationsOpen}
          >
            <BellIcon />
            {notifications.length > 0 && (
              <>
                {/* Desktop (md: ke atas — 100% utuh titik merah seperti semula) */}
                <span className="hidden md:block absolute top-1.5 right-1.5 h-2.5 w-2.5 bg-red-500 rounded-full border-2 border-white"></span>
                {/* Mobile (< md): counter angka notifikasi */}
                <span className="md:hidden absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold leading-none flex items-center justify-center border-2 border-white tabular-nums">
                  {notifications.length > 99 ? '99+' : notifications.length}
                </span>
              </>
            )}
          </button>
          {isNotificationsOpen && (
            <NotificationsPopup 
              notifications={notifications} 
              onDismiss={onDismissNotification} 
              onClosePopup={() => setNotificationsOpen(false)}
              currentUser={currentUser}
              activeBranch={activeBranch}
              isTenantOwner={isTenantOwner}
              isDemoMode={isDemoMode}
              menuPermissions={menuPermissions}
            />
          )}
        </div>

        <div className="relative" ref={profileRef}>
          <button 
            onClick={() => setProfileOpen(prev => !prev)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-full focus:outline-none"
            aria-label="Profil Pengguna"
            aria-haspopup="true"
            aria-expanded={isProfileOpen}
          >
            <UserCircleIcon />
          </button>
          {isProfileOpen && currentUser && (
            <div className="absolute top-full right-0 mt-2 w-56 max-w-[calc(100vw-1.5rem)] bg-white rounded-md shadow-lg border z-50">
              <div className="p-3 border-b">
                  <p className="font-semibold text-gray-800 truncate">{currentUser.name}</p>
                  <p className="text-xs text-gray-500">
                    {currentUser.level}{isTenantOwner && !isDemoMode ? ' · Owner' : ''}
                  </p>
                  {!isDemoMode && activeBranch && (
                    <p className="text-[11px] text-pink-700 font-medium mt-0.5 truncate">
                      {activeBranch.name}
                    </p>
                  )}
              </div>
              <div className="py-1">
                  <a
                      href="#"
                      onClick={(e) => {
                          e.preventDefault();
                          if (onOpenMyAccount) {
                              onOpenMyAccount('profile');
                          } else {
                              onNavigateToSettings();
                          }
                          setProfileOpen(false);
                      }}
                      className="flex items-center min-h-[44px] px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                  >
                      Profil Saya
                  </a>
                  {!isDemoMode && (
                    <a
                        href="#"
                        onClick={(e) => {
                            e.preventDefault();
                            if (onOpenMyAccount) {
                                onOpenMyAccount('devices');
                            } else {
                                onNavigateToSettings('linkedDevices');
                            }
                            setProfileOpen(false);
                        }}
                        className="flex items-center min-h-[44px] px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                    >
                        Perangkat Tertaut
                    </a>
                  )}
                  <a
                      href="#"
                      onClick={(e) => {
                          e.preventDefault();
                          onLogout();
                          setProfileOpen(false);
                      }}
                      className="flex items-center min-h-[44px] px-4 py-2 text-sm text-red-600 hover:bg-red-50"
                  >
                      Keluar
                  </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
    <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigate={onNavigateToPage}
        currentUser={currentUser}
        allOrders={allOrders}
        customers={customers}
        products={products}
        expenses={expenses}
        employees={employees}
        suppliers={suppliers}
        inventory={inventory}
        menuPermissions={menuPermissions}
        onEnsureSearchDataLoaded={onEnsureSearchDataLoaded}
        onSearchGlobalArchive={onSearchGlobalArchive}
        onSelectOrderFromSearch={onSelectOrderFromSearch}
        isSearchDataLoading={isSearchDataLoading}
        isDemoMode={isDemoMode}
        onOpenQRScanner={onOpenQRScanner}
      />
    </>
  );
};

export default Header;