import type { MenuKey, TenantMenuOverrides } from '../../types';
import { PROTECTED_TENANT_MENU_KEY_SET } from '../../shared/menuPermissionKeys';
import {
  isMenuAllowedInDemo,
  isTabAllowedInDemo,
} from '../demo/demoSessionManager';

export type SubscriptionPlanCode = 'trial' | 'basic' | 'pro' | 'enterprise';

export interface PlanAccessContext {
  isDemoMode?: boolean;
  plan?: string | null;
  isSuspended?: boolean;
  menuOverrides?: TenantMenuOverrides | null;
}

const TRIAL_ALLOWED_MENUS = new Set<string>([
  'dashboard',
  'sales',
  'production',
  'receivables',
  'expenses',
  'masterData',
  'settings',
]);

const BASIC_ALLOWED_MENUS = new Set<string>([
  'dashboard',
  'sales',
  'production',
  'receivables',
  'expenses',
  'inventory',
  'masterData',
  'settings',
]);

const PRO_LOCKED_MENUS = new Set<string>([
  'ownerFinance',
  'managementData',
]);

const TRIAL_EXPENSES_ALLOWED_SUBTABS = new Set<string>(['operational']);
const BASIC_EXPENSES_ALLOWED_SUBTABS = new Set<string>(['operational', 'installments']);
const TRIAL_SETTINGS_ALLOWED_SUBTABS = new Set<string>(['storeInfo', 'paymentMethods']);

/**
 * Normalisasi kode paket langganan dari tenantInfo.plan.
 * Jika kosong atau tidak dikenali, fallback aman ke 'trial'.
 */
export const normalizePlanCode = (plan?: string | null): SubscriptionPlanCode => {
  const normalized = (plan || '').trim().toLowerCase();
  if (
    normalized === 'trial' ||
    normalized === 'basic' ||
    normalized === 'pro' ||
    normalized === 'enterprise'
  ) {
    return normalized;
  }
  return 'trial';
};

/**
 * Mengecek apakah konteks paket saat ini adalah Enterprise (atau Mode Demo untuk simulasi).
 */
export const isEnterprisePlan = (ctx: PlanAccessContext): boolean => {
  if (ctx.isDemoMode) return true;
  return normalizePlanCode(ctx.plan) === 'enterprise';
};

/**
 * Mengecek aturan bawaan paket saja (tanpa override developer & tanpa mode demo).
 * Berguna untuk menampilkan status default paket di Panel Developer maupun fallback evaluator.
 */
export const isMenuAllowedByPlanDefault = (
  menuKey: MenuKey | string,
  plan?: string | null
): boolean => {
  const key = String(menuKey);
  if (key === 'allBranchesReport' || key === 'onlineStore') {
    return true;
  }
  const normalizedPlan = normalizePlanCode(plan);

  switch (normalizedPlan) {
    case 'enterprise':
      return true;
    case 'pro':
      return !PRO_LOCKED_MENUS.has(key);
    case 'basic':
      return BASIC_ALLOWED_MENUS.has(key);
    case 'trial':
    default:
      return TRIAL_ALLOWED_MENUS.has(key);
  }
};

/**
 * Mengecek apakah menu dinonaktifkan secara eksplisit oleh Developer untuk tenant ini.
 * Menu yang dinonaktifkan developer disembunyikan total (berbeda dari kunci upsell paket).
 * Mode Demo selalu terisolasi (selalu false) dan menu terproteksi (settings) tidak bisa dimatikan.
 */
export const isMenuHiddenByDeveloper = (
  menuKey: MenuKey | string,
  ctx: PlanAccessContext
): boolean => {
  if (ctx.isDemoMode) return false;
  const key = String(menuKey) as MenuKey;
  if (PROTECTED_TENANT_MENU_KEY_SET.has(key)) return false;
  if (!ctx.menuOverrides || typeof ctx.menuOverrides !== 'object') return false;
  return ctx.menuOverrides[key] === false;
};

/**
 * Mengecek apakah menu dibuka secara eksplisit (force-enable) oleh Developer untuk tenant ini.
 */
export const isMenuForceEnabledByDeveloper = (
  menuKey: MenuKey | string,
  ctx: PlanAccessContext
): boolean => {
  if (ctx.isDemoMode) return false;
  const key = String(menuKey) as MenuKey;
  if (!ctx.menuOverrides || typeof ctx.menuOverrides !== 'object') return false;
  return ctx.menuOverrides[key] === true;
};

/**
 * Evaluasi izin akses menu utama berdasarkan prioritas:
 * 1. Jika isDemoMode === true -> gunakan aturan khusus Demo 1 Jam (terisolasi penuh).
 * 2. Jika dinonaktifkan developer (override === false, selain menu terproteksi) -> false.
 * 3. Jika diaktifkan developer (override === true) -> true.
 * 4. Jika tidak ada override -> evaluasi berdasarkan tenantInfo.plan (fallback 'trial').
 */
export const isMenuAllowed = (
  menuKey: MenuKey | string,
  ctx: PlanAccessContext
): boolean => {
  if (ctx.isDemoMode) {
    return isMenuAllowedInDemo(menuKey);
  }

  const key = String(menuKey);
  if (isMenuHiddenByDeveloper(key, ctx)) {
    return false;
  }
  if (isMenuForceEnabledByDeveloper(key, ctx)) {
    return true;
  }

  return isMenuAllowedByPlanDefault(key, ctx.plan);
};

/**
 * Evaluasi izin akses sub-tab (format 'menu/subTab', mis. 'expenses/operational' atau 'settings/storeInfo').
 * Juga mendukung passing hanya menuKey tanpa '/'.
 */
export const isTabAllowed = (
  tabKey: string,
  ctx: PlanAccessContext
): boolean => {
  if (ctx.isDemoMode) {
    return isTabAllowedInDemo(tabKey);
  }

  const normalizedKey = String(tabKey || '').trim();
  if (!normalizedKey) return false;

  const [menuPart, subPart] = normalizedKey.split('/');

  // Fitur keamanan akun "Perangkat Tertaut" dan Hub "Add-on" (AI, Online Order, Midtrans, Online Store) tersedia lintas paket (akses dikontrol Add-on Management)
  if (
    menuPart === 'settings' &&
    (subPart === 'linkedDevices' || subPart === 'midtransGateway' || subPart === 'addons')
  ) {
    return true;
  }

  // Izinkan tab langganan khusus saat workspace suspended agar admin tetap bisa aktivasi/pembayaran
  if (ctx.isSuspended && menuPart === 'settings' && subPart === 'subscription') {
    return true;
  }

  if (!isMenuAllowed(menuPart, ctx)) {
    return false;
  }

  if (!subPart) {
    return true;
  }

  // Jika developer secara eksplisit mengaktifkan (force-enable) menu induk ini,
  // seluruh sub-tab di bawahnya dibuka dari batas paket (tetap menghormati izin role tenant).
  if (isMenuForceEnabledByDeveloper(menuPart, ctx)) {
    return true;
  }

  const plan = normalizePlanCode(ctx.plan);

  if (plan === 'enterprise' || plan === 'pro') {
    return true;
  }

  if (plan === 'basic') {
    if (menuPart === 'expenses') {
      return BASIC_EXPENSES_ALLOWED_SUBTABS.has(subPart);
    }
    return true;
  }

  // plan === 'trial'
  if (menuPart === 'expenses') {
    return TRIAL_EXPENSES_ALLOWED_SUBTABS.has(subPart);
  }
  if (menuPart === 'settings') {
    return TRIAL_SETTINGS_ALLOWED_SUBTABS.has(subPart);
  }
  return true;
};

/**
 * Label badge singkat untuk menu/tab yang terkunci sesuai aturan paket saat ini.
 */
export const getLockedBadgeLabel = (
  _targetKey: string,
  ctx: PlanAccessContext
): string => {
  if (ctx.isDemoMode) {
    return 'Pro';
  }

  const plan = normalizePlanCode(ctx.plan);
  switch (plan) {
    case 'trial':
      return 'Basic / Pro';
    case 'basic':
      return 'Pro';
    case 'pro':
      return 'Enterprise';
    case 'enterprise':
    default:
      return '';
  }
};

/**
 * Tooltip / keterangan hover untuk menu atau tab yang terkunci.
 */
export const getLockedTooltip = (
  targetKey: string,
  ctx: PlanAccessContext
): string => {
  if (ctx.isDemoMode) {
    return 'Tersedia di Trial Resmi / Pro';
  }
  const badge = getLockedBadgeLabel(targetKey, ctx);
  return badge ? `Tersedia di Paket ${badge}` : 'Tersedia di paket lebih tinggi';
};
