import React from 'react';
import { MENU_ITEMS, SETTINGS_MENU_ITEM } from '../constants';
import { type MenuKey, type Profile, type MenuPermissions, type StoreInfo } from '../types';
import { resolveStoreBranding } from './storeBrandingUtils';

interface SidebarProps {
  activeMenu: MenuKey;
  onMenuClick: (menu: MenuKey) => void;
  isOpen: boolean;
  currentUser: Profile | null;
  onLogout: () => void;
  menuPermissions: MenuPermissions;
  storeInfo?: StoreInfo | null;
  resolvedLogoUrl?: string;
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
  onLogout,
  menuPermissions,
  storeInfo,
  resolvedLogoUrl,
}) => {
  const baseTransition = 'transition-all duration-300 ease-in-out';

  if (!currentUser) {
    return null; // Don't render sidebar if no user
  }

  const currentUserLevel = currentUser.level;
  const accessibleMenuKeys = menuPermissions[currentUserLevel] || [];
  const accessibleMenuItems = MENU_ITEMS.filter(item => accessibleMenuKeys.includes(item.key));
  const canSeeSettings = accessibleMenuKeys.includes(SETTINGS_MENU_ITEM.key);

  const resolvedBranding = resolveStoreBranding(storeInfo);
  const brandTitle = resolvedBranding.displayShortTitle;
  const brandSlogan = (resolvedBranding.slogan || 'Slogan Percetakan Anda').slice(0, 30);
  const effectiveLogoUrl = resolvedLogoUrl || resolvedBranding.logoUrl;
  const storeInitials = getInitials(brandTitle, 'TC');
  const userInitials = getInitials(currentUser.name || 'User', 'US');

  // Reusable Link Component
  const SidebarLink: React.FC<{ item: typeof MENU_ITEMS[0] }> = ({ item }) => (
    <a
      href="#"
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
      <div className="w-6 h-6">{item.icon}</div>
      <span
        className={`ml-4 font-medium ${baseTransition} ${
          !isOpen && 'opacity-0 hidden'
        }`}
      >
        {item.label}
      </span>
    </a>
  );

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
            <p className="font-extrabold text-base text-gray-900 leading-tight truncate tracking-tight">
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

      {/* Main scrollable menu */}
      <nav className="flex-1 px-3 py-4 space-y-2 overflow-y-auto">
        {accessibleMenuItems.map((item) => (
          <SidebarLink key={item.key} item={item} />
        ))}
      </nav>

      {/* Bottom fixed items */}
      <div className="flex-shrink-0">

        {/* Settings Link */}
        {canSeeSettings && (
          <div className="px-3 py-3 space-y-2 border-t">
            <SidebarLink item={SETTINGS_MENU_ITEM} />
          </div>
        )}

        {/* User Profile */}
        <div className={`p-4 border-t ${!isOpen && 'hidden'}`}>
          <div className="flex items-center p-3 rounded-lg bg-gray-50">
            <div className="w-10 h-10 rounded-full bg-pink-100 text-pink-700 font-bold text-sm flex items-center justify-center flex-shrink-0">
              {userInitials}
            </div>
            <div className="ml-3 min-w-0 flex-1">
              <p className="font-semibold text-sm text-gray-800 truncate">{currentUser.name || 'Pengguna'}</p>
              <p className="text-[11px] text-gray-500 truncate">
                {currentUser.position ? `${currentUser.level} • ${currentUser.position}` : currentUser.level}
              </p>
              <button onClick={onLogout} className="text-xs text-red-600 hover:underline font-semibold mt-0.5">
                Keluar
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;

