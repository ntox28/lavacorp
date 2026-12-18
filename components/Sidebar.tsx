import React from 'react';
import { MENU_ITEMS } from '../constants';
import { type BranchItem, type MenuKey, type Profile, type MenuPermissions, type StoreInfo, type TenantMenuOverrides } from '../types';
import { resolveStoreBranding } from './storeBrandingUtils';
import { BuildingStorefrontIcon, LockClosedIcon } from './Icons';
import {
  getLockedBadgeLabel,
  getLockedTooltip,
  isMenuAllowed,
  isMenuHiddenByDeveloper,
} from '../src/utils/planAccess';

interface SidebarProps {
  activeMenu: MenuKey;
  onMenuClick: (menu: MenuKey) => void;
  isOpen: boolean;
  currentUser: Profile | null;
  onLogout?: () => void;
  menuPermissions: MenuPermissions;
  storeInfo?: StoreInfo | null;
  resolvedLogoUrl?: string;
  isDemoMode?: boolean;
  plan?: string | null;
  menuOverrides?: TenantMenuOverrides;
  isTenantOwner?: boolean;
  activeBranch?: BranchItem | null;
  branchesCount?: number;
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

const Sidebar: React.FC<SidebarProps> = ({
  activeMenu,
  onMenuClick,
  isOpen,
  currentUser,
  menuPermissions,
  storeInfo,
  resolvedLogoUrl,
  isDemoMode = false,
  plan,
  menuOverrides,
  isTenantOwner = false,
  activeBranch = null,
  branchesCount = 0,
  isOnlineStoreAddonActive = false,
  onlineStoreAttentionCount = 0,
}) => {
  const baseTransition = 'transition-all duration-300 ease-in-out';

  if (!currentUser) {
    return null; // Don't render sidebar if no user
  }

  const accessCtx = { isDemoMode, plan, menuOverrides };
  const currentUserLevel = currentUser.level;
  const accessibleMenuKeys = menuPermissions[currentUserLevel] || [];
  // Pada mode demo, tampilkan seluruh menu (kecuali menu add-on Online Store); pada akun reguler sembunyikan menu yang dinonaktifkan developer,
  // filter sesuai role tenant, kunci Owner Dashboard khusus Admin Owner, dan tampilkan Online Store hanya jika Add-on aktif
  const accessibleMenuItems = isDemoMode
    ? MENU_ITEMS.filter(item => item.key !== 'onlineStore')
    : MENU_ITEMS.filter(item => {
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
      });

  const resolvedBranding = resolveStoreBranding(storeInfo);
  const brandTitle = resolvedBranding.displayShortTitle;
  const brandSlogan = (resolvedBranding.slogan || 'Slogan Percetakan Anda').slice(0, 30);
  const effectiveLogoUrl = resolvedLogoUrl || resolvedBranding.logoUrl;
  const storeInitials = getInitials(brandTitle, 'TC');
  const userInitials = getInitials(currentUser.name || 'User', 'US');

  // Reusable Link Component
  const SidebarLink: React.FC<{ item: typeof MENU_ITEMS[0] }> = ({ item }) => {
    const isLocked = !isMenuAllowed(item.key, accessCtx);
    const badgeLabel = isLocked ? getLockedBadgeLabel(item.key, accessCtx) : '';
    const lockTooltip = isLocked ? getLockedTooltip(item.key, accessCtx) : undefined;

    if (isLocked) {
      return (
        <div
          aria-disabled="true"
          title={lockTooltip}
          className={`flex items-center py-2.5 px-4 rounded-lg text-gray-400 bg-gray-50/70 opacity-75 cursor-not-allowed select-none ${baseTransition} ${
            !isOpen && 'justify-center'
          }`}
        >
          <div className="w-6 h-6 flex-shrink-0 opacity-70">{item.icon}</div>
          {isOpen && (
            <div className="ml-4 flex-1 min-w-0 flex items-center justify-between gap-2">
              <span className="font-medium truncate text-sm">{item.label}</span>
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-gray-500 bg-gray-200/80 px-1.5 py-0.5 rounded flex-shrink-0 whitespace-nowrap">
                <LockClosedIcon className="h-3 w-3" />
                <span>{badgeLabel}</span>
              </span>
            </div>
          )}
        </div>
      );
    }

    const attentionCount = item.key === 'onlineStore' ? Math.max(0, onlineStoreAttentionCount) : 0;
    const attentionBadgeText = attentionCount > 99 ? '99+' : String(attentionCount);

    return (
      <a
        href="#"
        title={
          attentionCount > 0
            ? `${item.label} (${attentionCount} pesanan & verifikasi pelanggan menunggu tindakan)`
            : item.label
        }
        onClick={(e) => {
          e.preventDefault();
          onMenuClick(item.key);
        }}
        className={`flex items-center py-2.5 px-4 rounded-lg group ${baseTransition} ${
          activeMenu === item.key
            ? 'bg-pink-600 text-white shadow-md'
            : 'hover:bg-pink-50 hover:text-pink-600'
        } ${!isOpen && 'justify-center'}`}
      >
        <div className="relative w-6 h-6 flex-shrink-0">
          {item.icon}
          {!isOpen && attentionCount > 0 && (
            <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold leading-none flex items-center justify-center shadow-sm tabular-nums">
              {attentionBadgeText}
            </span>
          )}
        </div>
        {isOpen && (
          <div className="ml-4 flex-1 min-w-0 flex items-center justify-between gap-2">
            <span className="font-medium truncate">{item.label}</span>
            {attentionCount > 0 && (
              <span
                className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-extrabold leading-none inline-flex items-center justify-center flex-shrink-0 tabular-nums ${
                  activeMenu === item.key
                    ? 'bg-white text-pink-700'
                    : 'bg-rose-600 text-white shadow-xs'
                }`}
              >
                {attentionBadgeText}
              </span>
            )}
          </div>
        )}
      </a>
    );
  };

  return (
    <aside
      id="sidebar"
      className={`hidden md:flex bg-white text-gray-700 flex-col flex-shrink-0 shadow-lg ${baseTransition} ${
        isOpen ? 'w-64' : 'w-20'
      }`}
    >
      {/* Store Branding Header */}
      <div className={`flex items-center flex-shrink-0 ${isOpen ? 'justify-start px-4 gap-3' : 'justify-center px-2'} h-20 border-b`}>
        {effectiveLogoUrl ? (
          <img
            src={effectiveLogoUrl}
            alt={brandTitle}
            className="h-10 w-10 rounded-lg object-contain bg-gray-50 border border-gray-100 flex-shrink-0"
          />
        ) : (
          <div className="h-10 w-10 rounded-lg bg-pink-600 text-white font-bold text-sm flex items-center justify-center flex-shrink-0 shadow-sm">
            {storeInitials}
          </div>
        )}
        {isOpen && (
          <div className="min-w-0 flex-1">
            <p
              title={brandTitle}
              className={`font-extrabold ${brandTitle.length > 11 ? 'text-sm' : 'text-base'} text-gray-900 leading-tight truncate tracking-tight`}
            >
              {brandTitle}
            </p>
            {brandSlogan && (
              <p className="text-[11px] text-gray-500 leading-tight truncate mt-0.5">
                {brandSlogan}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Active Branch Indicator Strip */}
      {isOpen && !isDemoMode && activeBranch && (
        <div
          className="px-4 py-2 bg-pink-50/70 border-b border-pink-100 flex items-center gap-2 text-xs text-pink-900 flex-shrink-0"
          title={`Cabang aktif: ${activeBranch.name}${branchesCount > 1 ? ` (${branchesCount} cabang)` : ''}`}
        >
          <BuildingStorefrontIcon className="h-4 w-4 text-pink-600 flex-shrink-0" />
          <span className="font-semibold truncate flex-1">{activeBranch.name}</span>
          {activeBranch.code && (
            <span className="text-[10px] font-mono bg-white border border-pink-200 text-pink-700 px-1.5 py-0.5 rounded flex-shrink-0">
              {activeBranch.code}
            </span>
          )}
        </div>
      )}

      {/* Main scrollable menu */}
      <nav className="flex-1 px-3 py-4 space-y-2 overflow-y-auto">
        {accessibleMenuItems.map((item) => (
          <SidebarLink key={item.key} item={item} />
        ))}
      </nav>

      {/* Compact User Info Footer (tanpa tombol Keluar ganda) */}
      <div className={`flex-shrink-0 px-3 py-2.5 border-t border-gray-100 ${!isOpen && 'hidden'}`}>
        <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg bg-gray-50">
          <div className="w-8 h-8 rounded-full bg-pink-100 text-pink-700 font-bold text-xs flex items-center justify-center flex-shrink-0">
            {userInitials}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-xs text-gray-800 leading-tight truncate">
              {currentUser.name || 'Pengguna'}
            </p>
            <p className="text-[11px] text-gray-500 leading-tight truncate mt-0.5">
              {currentUser.position ? `${currentUser.level} • ${currentUser.position}` : currentUser.level}
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;

