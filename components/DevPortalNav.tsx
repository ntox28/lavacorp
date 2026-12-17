import React, { useEffect, useState } from 'react';
import { type DeveloperPermissions, type DeveloperRole, type PlatformBranding } from '../types';
import { resolvePlatformAssetUrl } from '../shared/platformBrandingConfig';
import {
  ArrowPathIcon,
  CircleStackIcon,
  ClipboardIcon,
  Cog6ToothIcon,
  CreditCardIcon,
  EyeIcon,
  KeyIcon,
  SparklesIcon,
  Squares2X2Icon,
  UsersIcon,
} from './Icons';

export type DeveloperPortalTab =
  | 'tenants'
  | 'billing'
  | 'password_requests'
  | 'member_audit'
  | 'team'
  | 'plans'
  | 'ai_controls'
  | 'shadow'
  | 'audit'
  | 'activity_retention'
  | 'branding';

interface DevPortalNavItem {
  key: DeveloperPortalTab;
  label: string;
  shortLabel: string;
  group: 'tenant' | 'settings';
  icon: React.ReactNode;
  badgeCount?: number;
  badgeHighlight?: boolean;
  visible: boolean;
}

interface DevPortalNavProps {
  activeTab: DeveloperPortalTab;
  onSelectTab: (tab: DeveloperPortalTab) => void;
  permissions: DeveloperPermissions;
  callerRole: DeveloperRole;
  callerFullName: string;
  callerEmail: string;
  platformBranding: PlatformBranding;
  tenantsCount: number;
  waitingVerificationCount: number;
  pendingPasswordRequestsCount?: number;
  shadowLogsCount: number;
  auditLogsCount: number;
  isRefreshing: boolean;
  isLoading: boolean;
  onRefresh: () => void;
  onLogout?: () => void;
  children: React.ReactNode;
}

const getInitials = (text: string, fallback = 'DV'): string => {
  const cleaned = (text || '').trim();
  if (!cleaned) return fallback;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

export const DEV_TAB_TITLES: Record<DeveloperPortalTab, string> = {
  tenants: 'Daftar Toko',
  billing: 'Verifikasi Bayar',
  password_requests: 'Permintaan Password',
  member_audit: 'Audit Data Member',
  team: 'Tim Developer',
  plans: 'Paket & Rekening SaaS',
  ai_controls: 'Add-on Management',
  shadow: 'Shadow Mode',
  audit: 'Audit Log',
  activity_retention: 'Retensi Log Aktivitas',
  branding: 'Brand Platform',
};

const DevPortalNav: React.FC<DevPortalNavProps> = ({
  activeTab,
  onSelectTab,
  permissions,
  callerRole,
  callerFullName,
  callerEmail,
  platformBranding,
  tenantsCount,
  waitingVerificationCount,
  pendingPasswordRequestsCount = 0,
  shadowLogsCount,
  auditLogsCount,
  isRefreshing,
  isLoading,
  onRefresh,
  onLogout,
  children,
}) => {
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);

  useEffect(() => {
    if (!isMobileDrawerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileDrawerOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileDrawerOpen]);

  const allNavItems: DevPortalNavItem[] = [
    {
      key: 'tenants',
      label: 'Daftar Toko',
      shortLabel: 'Toko',
      group: 'tenant',
      icon: <UsersIcon className="h-5 w-5" />,
      badgeCount: tenantsCount,
      visible: true,
    },
    {
      key: 'billing',
      label: 'Verifikasi Bayar',
      shortLabel: 'Bayar',
      group: 'tenant',
      icon: <CreditCardIcon className="h-5 w-5" />,
      badgeCount: waitingVerificationCount,
      badgeHighlight: waitingVerificationCount > 0,
      visible: true,
    },
    {
      key: 'password_requests',
      label: 'Permintaan Password',
      shortLabel: 'Password',
      group: 'tenant',
      icon: <KeyIcon className="h-5 w-5" />,
      badgeCount: pendingPasswordRequestsCount,
      badgeHighlight: pendingPasswordRequestsCount > 0,
      visible: permissions.isOwnerSuperAdmin,
    },
    {
      key: 'member_audit',
      label: 'Audit Data Member',
      shortLabel: 'Audit',
      group: 'tenant',
      icon: <CircleStackIcon className="h-5 w-5" />,
      visible: permissions.canAuditMemberData,
    },
    {
      key: 'team',
      label: 'Tim Developer',
      shortLabel: 'Tim',
      group: 'settings',
      icon: <KeyIcon className="h-5 w-5" />,
      visible: permissions.canManageTeam,
    },
    {
      key: 'plans',
      label: 'Paket & Rekening SaaS',
      shortLabel: 'Paket',
      group: 'settings',
      icon: <Cog6ToothIcon className="h-5 w-5" />,
      visible: permissions.canManagePlansAndAccounts,
    },
    {
      key: 'ai_controls',
      label: 'Add-on Management',
      shortLabel: 'Add-on',
      group: 'settings',
      icon: <SparklesIcon className="h-5 w-5" />,
      visible: permissions.isOwnerSuperAdmin && callerRole === 'super_admin',
    },
    {
      key: 'shadow',
      label: 'Shadow Mode',
      shortLabel: 'Shadow',
      group: 'settings',
      icon: <EyeIcon className="h-5 w-5" />,
      badgeCount: shadowLogsCount > 0 ? shadowLogsCount : undefined,
      visible: permissions.canRunShadowMode,
    },
    {
      key: 'audit',
      label: 'Audit Log',
      shortLabel: 'Log',
      group: 'settings',
      icon: <ClipboardIcon className="h-5 w-5" />,
      badgeCount: auditLogsCount > 0 ? auditLogsCount : undefined,
      visible: true,
    },
    {
      key: 'activity_retention',
      label: 'Retensi Log Aktivitas',
      shortLabel: 'Retensi Log',
      group: 'settings',
      icon: <CircleStackIcon className="h-5 w-5" />,
      visible: permissions.isOwnerSuperAdmin && callerRole === 'super_admin',
    },
    {
      key: 'branding',
      label: 'Brand Platform',
      shortLabel: 'Brand',
      group: 'settings',
      icon: <SparklesIcon className="h-5 w-5" />,
      visible: permissions.canManageBranding,
    },
  ];

  const tenantGroupItems = allNavItems.filter((item) => item.group === 'tenant' && item.visible);
  const settingsGroupItems = allNavItems.filter((item) => item.group === 'settings' && item.visible);

  // Mobile Bottom Nav: up to 4 primary items (Toko, Bayar, Audit, Tim) + 5th "Menu" drawer button
  const mobilePrimaryKeys: DeveloperPortalTab[] = ['tenants', 'billing', 'member_audit', 'team'];
  const mobilePrimaryItems = mobilePrimaryKeys
    .map((key) => allNavItems.find((item) => item.key === key && item.visible))
    .filter((item): item is DevPortalNavItem => Boolean(item));

  const mobilePrimaryKeySet = new Set<DeveloperPortalTab>(mobilePrimaryItems.map((i) => i.key));
  const mobileDrawerItems = allNavItems.filter(
    (item) => item.visible && !mobilePrimaryKeySet.has(item.key)
  );

  const isDrawerMenuActive = isMobileDrawerOpen || !mobilePrimaryKeySet.has(activeTab);

  const platformName = platformBranding.platformName || 'NALAMEDIA';
  const squareLogoUrl = resolvePlatformAssetUrl(platformBranding, 'logoSquare');
  const displayName = callerFullName || (callerRole === 'super_admin' ? 'Super Admin' : 'Admin Support');
  const userInitials = getInitials(displayName || callerEmail, 'DV');
  const isOwnerRole = callerRole === 'super_admin';
  const roleShortLabel = isOwnerRole ? 'Super Admin' : 'Support';
  const roleBadgeClass = isOwnerRole
    ? 'bg-pink-50 text-pink-700 border border-pink-200'
    : 'bg-sky-50 text-sky-700 border border-sky-200';
  const activeTitle = DEV_TAB_TITLES[activeTab] || 'Portal Developer';

  const handleNavClick = (tab: DeveloperPortalTab) => {
    onSelectTab(tab);
    setIsMobileDrawerOpen(false);
  };

  const renderDesktopLink = (item: DevPortalNavItem) => {
    const isActive = activeTab === item.key;
    return (
      <button
        key={item.key}
        type="button"
        onClick={() => handleNavClick(item.key)}
        aria-current={isActive ? 'page' : undefined}
        className={`w-full min-h-[42px] flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors text-left ${
          isActive
            ? 'bg-pink-600 text-white shadow-sm'
            : 'text-gray-700 hover:bg-pink-50 hover:text-pink-600'
        }`}
      >
        <span className="flex items-center gap-3 min-w-0">
          <span className={`shrink-0 ${isActive ? 'text-white' : 'text-gray-400'}`}>{item.icon}</span>
          <span className="truncate">{item.label}</span>
        </span>
        {typeof item.badgeCount === 'number' && (
          <span
            className={`text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-md shrink-0 ${
              isActive
                ? 'bg-white/20 text-white'
                : item.badgeHighlight
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-gray-100 text-gray-600'
            }`}
          >
            {item.badgeCount}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row overflow-x-hidden">
      {/* Desktop Left Sidebar (>= 768px) */}
      <aside
        aria-label="Navigasi Portal Developer"
        className="hidden md:flex md:flex-col md:w-64 lg:w-[272px] bg-white border-r border-gray-200 shrink-0 sticky top-0 h-screen"
      >
        {/* Brand Header */}
        <div className="h-16 px-4 flex items-center gap-3 border-b border-gray-100 shrink-0">
          <div className="h-10 w-10 p-1.5 rounded-xl bg-slate-50 border border-gray-200 flex items-center justify-center shrink-0">
            <img
              src={squareLogoUrl}
              alt={platformName}
              referrerPolicy="no-referrer"
              onError={(e) => {
                if (!e.currentTarget.src.endsWith('/logo-square.svg')) {
                  e.currentTarget.src = '/logo-square.svg';
                }
              }}
              className="h-full w-full object-contain"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-gray-900 truncate tracking-tight leading-tight">
              {platformName}
            </p>
            <p className="text-[11px] font-medium text-gray-500 truncate mt-0.5">Portal Developer</p>
          </div>
        </div>

        {/* Categorized Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {tenantGroupItems.length > 0 && (
            <div className="space-y-1">
              <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider uppercase text-gray-400">
                Manajemen Tenant
              </p>
              {tenantGroupItems.map(renderDesktopLink)}
            </div>
          )}

          {settingsGroupItems.length > 0 && (
            <div className="space-y-1">
              <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider uppercase text-gray-400">
                Pengaturan &amp; Keamanan
              </p>
              {settingsGroupItems.map(renderDesktopLink)}
            </div>
          )}
        </nav>

        {/* Sidebar Account Footer */}
        <div className="p-3.5 border-t border-gray-100 shrink-0">
          <div className="rounded-xl bg-gray-50 border border-gray-100 p-3 space-y-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-pink-100 text-pink-700 font-bold text-xs flex items-center justify-center shrink-0">
                {userInitials}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <p className="text-xs font-bold text-gray-900 truncate">{displayName}</p>
                </div>
                <p className="text-[11px] text-gray-500 truncate">{callerEmail || '-'}</p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-gray-200/70">
              <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${roleBadgeClass}`}>
                {roleShortLabel}
              </span>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="text-xs font-semibold text-red-600 hover:text-red-700 hover:underline px-1.5 py-1 rounded transition-colors"
                >
                  Keluar
                </button>
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Compact Top Header (< 768px) */}
        <header className="md:hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-gray-200">
          <div className="h-14 px-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 p-1 rounded-lg bg-slate-50 border border-gray-200 flex items-center justify-center shrink-0">
                <img
                  src={squareLogoUrl}
                  alt={platformName}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    if (!e.currentTarget.src.endsWith('/logo-square.svg')) {
                      e.currentTarget.src = '/logo-square.svg';
                    }
                  }}
                  className="h-full w-full object-contain"
                />
              </div>
              <h1 className="text-base font-bold text-gray-900 truncate leading-tight">
                {activeTitle}
              </h1>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap ${roleBadgeClass}`}>
                {roleShortLabel}
              </span>
              <button
                type="button"
                onClick={onRefresh}
                disabled={isLoading || isRefreshing}
                aria-label="Muat ulang data"
                title="Muat ulang data"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 active:bg-gray-100 disabled:opacity-50 transition-colors"
              >
                <ArrowPathIcon className={`h-4 w-4 ${isRefreshing ? 'animate-spin text-pink-600' : ''}`} />
              </button>
            </div>
          </div>
        </header>

        {/* Desktop Compact Top Header Bar (>= 768px) */}
        <header className="hidden md:flex sticky top-0 z-20 h-16 px-6 lg:px-8 bg-white/95 backdrop-blur-md border-b border-gray-200 items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-lg font-bold text-gray-900 truncate">{activeTitle}</h1>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading || isRefreshing}
              title="Muat ulang data"
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <ArrowPathIcon className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-pink-600' : ''}`} />
              <span>Segarkan</span>
            </button>
          </div>
        </header>

        {/* Main Viewport Content */}
        <main className="flex-1 min-w-0 px-3.5 py-4 pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-6 lg:px-8 md:py-6 md:pb-8">
          <div className="max-w-7xl mx-auto min-w-0">{children}</div>
        </main>
      </div>

      {/* Mobile "Menu" Bottom Sheet Drawer (< 768px) */}
      {isMobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex flex-col justify-end bg-black/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Portal Developer"
          onClick={() => setIsMobileDrawerOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-2xl shadow-2xl max-h-[82dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
              <span className="w-10 h-1.5 rounded-full bg-gray-300" aria-hidden="true" />
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-gray-100 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-10 w-10 p-1.5 rounded-xl bg-slate-50 border border-gray-200 flex items-center justify-center shrink-0">
                  <img
                    src={squareLogoUrl}
                    alt={platformName}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      if (!e.currentTarget.src.endsWith('/logo-square.svg')) {
                        e.currentTarget.src = '/logo-square.svg';
                      }
                    }}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-gray-900 truncate">{platformName}</p>
                  <p className="text-xs text-gray-500 truncate">Pengaturan &amp; Keamanan</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-gray-500 hover:text-gray-800 hover:bg-gray-100"
                aria-label="Tutup menu"
              >
                <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-1.5">
              {mobileDrawerItems.map((item) => {
                const isActive = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleNavClick(item.key)}
                    className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors ${
                      isActive
                        ? 'bg-pink-600 text-white shadow-sm'
                        : 'text-gray-800 hover:bg-gray-100 active:bg-pink-50'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span className={`shrink-0 ${isActive ? 'text-white' : 'text-gray-500'}`}>{item.icon}</span>
                      <span className="text-sm font-semibold truncate">{item.label}</span>
                    </span>
                    {typeof item.badgeCount === 'number' && (
                      <span
                        className={`text-xs font-semibold tabular-nums px-2 py-0.5 rounded-md shrink-0 ${
                          isActive ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {item.badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Account & Logout Footer */}
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-gray-200 bg-gray-50 shrink-0">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="h-10 w-10 rounded-full bg-pink-100 text-pink-700 font-bold text-xs flex items-center justify-center shrink-0">
                  {userInitials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-semibold text-gray-900 truncate">{displayName}</p>
                    <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${roleBadgeClass}`}>
                      {roleShortLabel}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 truncate">{callerEmail || '-'}</p>
                </div>
              </div>
              {onLogout && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileDrawerOpen(false);
                    onLogout();
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-red-50 hover:bg-red-100 active:bg-red-200 border border-red-200 text-red-700 text-sm font-semibold transition-colors shrink-0"
                >
                  Keluar
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Navigation Bar (< 768px) */}
      <nav
        aria-label="Navigasi Bawah Portal Developer"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-gray-200 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="flex items-stretch justify-around h-16 max-w-screen-md mx-auto px-1">
          {mobilePrimaryItems.map((item) => {
            const isActive = !isMobileDrawerOpen && activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleNavClick(item.key)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex-1 min-w-0 min-h-[52px] flex flex-col items-center justify-center gap-1 px-1 py-1.5 rounded-lg transition-colors ${
                  isActive
                    ? 'text-pink-600 font-semibold'
                    : 'text-gray-600 hover:text-gray-900 active:bg-gray-100'
                }`}
              >
                {isActive && (
                  <span
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-pink-600"
                    aria-hidden="true"
                  />
                )}
                <span className="relative h-5 w-5 flex items-center justify-center shrink-0">
                  {item.icon}
                  {item.badgeHighlight && typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {item.badgeCount > 99 ? '99+' : item.badgeCount}
                    </span>
                  )}
                </span>
                <span className="text-[11px] leading-tight truncate max-w-full">{item.shortLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setIsMobileDrawerOpen((prev) => !prev)}
            aria-expanded={isMobileDrawerOpen}
            aria-label="Menu Lainnya"
            className={`relative flex-1 min-w-0 min-h-[52px] flex flex-col items-center justify-center gap-1 px-1 py-1.5 rounded-lg transition-colors ${
              isDrawerMenuActive
                ? 'text-pink-600 font-semibold'
                : 'text-gray-600 hover:text-gray-900 active:bg-gray-100'
            }`}
          >
            {isDrawerMenuActive && (
              <span
                className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-pink-600"
                aria-hidden="true"
              />
            )}
            <span className="h-5 w-5 flex items-center justify-center shrink-0">
              <Squares2X2Icon className="h-5 w-5" />
            </span>
            <span className="text-[11px] leading-tight truncate max-w-full">Menu</span>
          </button>
        </div>
      </nav>
    </div>
  );
};

export default DevPortalNav;
