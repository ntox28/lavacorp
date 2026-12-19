// ============================================================================
// SHARED CONTRACTS & UTILITIES: ADD-ON ONLINE STORE (order.nalamedia.com)
// ============================================================================

import type {
  TenantMidtransEnvironment,
  TenantMidtransFeeConfig,
  TenantMidtransPaymentMethodCode,
} from './tenantAiTypes';
import {
  getPlatformOrderDomain,
  getPlatformOrderOrigin,
  getPlatformTrackingBaseUrl,
} from './platformDomainConfig.js';

export const ONLINE_STORE_BASE_DOMAIN = getPlatformOrderDomain();
export const ONLINE_STORE_STORAGE_BUCKET = 'store-logos';
export const ONLINE_STORE_STORAGE_ROOT_PREFIX = 'online-stores';

export const ONLINE_STORE_MAX_BANNER_BYTES = 500 * 1024; // 500 KB
export const ONLINE_STORE_MAX_PRODUCT_IMAGE_BYTES = 250 * 1024; // 250 KB
export const ONLINE_STORE_MAX_LOGO_BYTES = 250 * 1024; // 250 KB
export const ONLINE_STORE_MAX_MEMBER_CARD_BG_BYTES = 350 * 1024; // 350 KB

export type OnlineStoreThemePresetId =
  | 'slate'
  | 'emerald'
  | 'cobalt'
  | 'crimson'
  | 'amber'
  | 'plum';

export interface OnlineStoreThemePreset {
  id: OnlineStoreThemePresetId;
  label: string;
  accentHex: string;
  accentHoverHex: string;
  accentSoftHex: string;
  accentTextHex: string;
  onAccentHex: string;
}

export const ONLINE_STORE_THEME_PRESETS: readonly OnlineStoreThemePreset[] = [
  {
    id: 'slate',
    label: 'Graphite Slate',
    accentHex: '#0f172a',
    accentHoverHex: '#1e293b',
    accentSoftHex: '#f1f5f9',
    accentTextHex: '#0f172a',
    onAccentHex: '#ffffff',
  },
  {
    id: 'emerald',
    label: 'Emerald Print',
    accentHex: '#047857',
    accentHoverHex: '#065f46',
    accentSoftHex: '#ecfdf5',
    accentTextHex: '#065f46',
    onAccentHex: '#ffffff',
  },
  {
    id: 'cobalt',
    label: 'Cobalt Studio',
    accentHex: '#1d4ed8',
    accentHoverHex: '#1e40af',
    accentSoftHex: '#eff6ff',
    accentTextHex: '#1e40af',
    onAccentHex: '#ffffff',
  },
  {
    id: 'crimson',
    label: 'Crimson Press',
    accentHex: '#be123c',
    accentHoverHex: '#9f1239',
    accentSoftHex: '#fff1f2',
    accentTextHex: '#9f1239',
    onAccentHex: '#ffffff',
  },
  {
    id: 'amber',
    label: 'Warm Amber',
    accentHex: '#b45309',
    accentHoverHex: '#92400e',
    accentSoftHex: '#fffbeb',
    accentTextHex: '#92400e',
    onAccentHex: '#ffffff',
  },
  {
    id: 'plum',
    label: 'Editorial Plum',
    accentHex: '#7e22ce',
    accentHoverHex: '#6b21a8',
    accentSoftHex: '#faf5ff',
    accentTextHex: '#6b21a8',
    onAccentHex: '#ffffff',
  },
] as const;

export const ONLINE_STORE_THEME_PRESET_MAP: Record<
  OnlineStoreThemePresetId,
  OnlineStoreThemePreset
> = ONLINE_STORE_THEME_PRESETS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<OnlineStoreThemePresetId, OnlineStoreThemePreset>
);

export function normalizeOnlineStoreThemePreset(raw: unknown): OnlineStoreThemePresetId {
  const cleaned = String(raw ?? '').trim().toLowerCase() as OnlineStoreThemePresetId;
  return cleaned in ONLINE_STORE_THEME_PRESET_MAP ? cleaned : 'slate';
}

export type OnlineStoreTemplateCode = 'katalog-bersih' | 'studio-cetak' | 'etalase-cepat' | string;

export interface OnlineStoreTemplateMeta {
  code: OnlineStoreTemplateCode;
  name: string;
  description: string;
  category: string;
  version: string;
  isActive: boolean;
  isDefault: boolean;
  sortOrder: number;
  supportedPresets: OnlineStoreThemePresetId[];
  previewConfig: Record<string, unknown>;
  activeStoreCount?: number;
}

export const BUILTIN_ONLINE_STORE_TEMPLATES: readonly OnlineStoreTemplateMeta[] = [
  {
    code: 'katalog-bersih',
    name: 'Katalog Bersih',
    description:
      'Grid etalase modern yang bersih dan cepat dimuat, ideal untuk percetakan digital umum dan katalog produk bergambar.',
    category: 'editorial',
    version: '1.0.0',
    isActive: true,
    isDefault: true,
    sortOrder: 10,
    supportedPresets: ['slate', 'emerald', 'cobalt', 'crimson', 'amber', 'plum'],
    previewConfig: {
      layout: 'grid',
      heroStyle: 'compact-banner',
      cardRatio: '4:3',
      density: 'balanced',
    },
  },
  {
    code: 'studio-cetak',
    name: 'Studio Cetak',
    description:
      'Tampilan teknis yang menonjolkan spesifikasi ukuran (cm/m2), bahan, dan finishing untuk layanan cetak komersial & B2B.',
    category: 'studio',
    version: '1.0.0',
    isActive: true,
    isDefault: false,
    sortOrder: 20,
    supportedPresets: ['slate', 'cobalt', 'emerald', 'amber', 'crimson', 'plum'],
    previewConfig: {
      layout: 'spec-grid',
      heroStyle: 'split-info',
      cardRatio: '4:3',
      density: 'structured',
    },
  },
  {
    code: 'etalase-cepat',
    name: 'Etalase Cepat',
    description:
      'Daftar produk ringkas mobile-first tanpa banner besar agar pembeli dari link bio WA/Instagram langsung pesan dalam hitungan detik.',
    category: 'express',
    version: '1.0.0',
    isActive: true,
    isDefault: false,
    sortOrder: 30,
    supportedPresets: ['emerald', 'slate', 'cobalt', 'crimson', 'amber', 'plum'],
    previewConfig: {
      layout: 'express-list',
      heroStyle: 'minimal-bar',
      cardRatio: '1:1',
      density: 'compact',
    },
  },
] as const;

export interface TenantOnlineStoreConfig {
  id: string;
  tenantId: string;
  targetBranchId: string;
  slug: string;
  slugLocked: boolean;
  templateCode: OnlineStoreTemplateCode;
  themePreset: OnlineStoreThemePresetId;
  storeDisplayName: string;
  tagline: string;
  logoUrl: string;
  logoStoragePath: string | null;
  bannerUrl: string;
  bannerStoragePath: string | null;
  whatsappNumber: string;
  pickupAddress: string;
  openHours: string;
  isPublished: boolean;
  isOpen: boolean;
  closedMessage: string;
  allowPickup: boolean;
  allowDelivery: boolean;
  checkoutNote: string;
  customerAccountsEnabled?: boolean;
  updatedByEmail: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface TenantOnlineStoreProductAdminRow {
  productId: number;
  productName: string;
  category: string;
  unitType: string;
  endCustomerPrice: number;
  isPublished: boolean;
  displayOrder: number;
  publicTitle: string;
  publicDescription: string;
  imageUrl: string;
  imageStoragePath: string | null;
  allowCustomSize: boolean;
  minQty: number;
}

export interface PublicStorefrontFinishing {
  id: number;
  name: string;
  price: number;
  categoryIds: number[];
}

export interface PublicStorefrontProduct {
  productId: number;
  title: string;
  originalName: string;
  category: string;
  categoryId: number | null;
  unitType: string;
  isAreaBased: boolean;
  unitPrice: number;
  regularPrice?: number;
  description: string;
  imageUrl: string;
  allowCustomSize: boolean;
  minQty: number;
  displayOrder: number;
}

export interface PublicStorefrontPayload {
  store: {
    slug: string;
    displayName: string;
    tagline: string;
    templateCode: OnlineStoreTemplateCode;
    themePreset: OnlineStoreThemePresetId;
    logoUrl: string;
    fallbackLogoUrl?: string;
    bannerUrl: string;
    whatsappNumber: string;
    pickupAddress: string;
    openHours: string;
    isOpen: boolean;
    closedMessage: string;
    allowPickup: boolean;
    allowDelivery: boolean;
    checkoutNote: string;
    branchName: string;
    customerAccountsEnabled?: boolean;
    appliedPriceLevel?: OnlineStoreCustomerPriceLevel;
    midtransAvailable?: boolean;
    midtransEnvironment?: TenantMidtransEnvironment;
    midtransClientKey?: string;
    midtransAllowedChannels?: TenantMidtransPaymentMethodCode[];
    midtransFeeConfig?: TenantMidtransFeeConfig;
  };
  categories: string[];
  products: PublicStorefrontProduct[];
  finishings: PublicStorefrontFinishing[];
  customerSession?: PublicStorefrontCustomerSession | null;
}

export type OnlineStoreOrderStatus =
  | 'pending_review'
  | 'confirmed'
  | 'converted_to_pos'
  | 'cancelled';

export type OnlineStorePaymentMode = 'whatsapp' | 'midtrans';

export type OnlineStorePaymentStatus =
  | 'unpaid'
  | 'pending'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'cancelled';

export interface OnlineStoreOrderItemSnapshot {
  productId: number;
  productName: string;
  publicTitle: string;
  category: string;
  unitType: string;
  isAreaBased: boolean;
  qty: number;
  lengthCm: number | null;
  widthCm: number | null;
  finishingId: number | null;
  finishingName: string;
  finishingPrice: number;
  unitPrice: number;
  lineSubtotal: number;
  itemDescription: string;
  itemNote: string;
}

export interface OnlineStoreOrderRecord {
  id: string;
  orderCode: string;
  tenantId: string;
  branchId: string;
  storeId: string;
  storeSlugSnapshot: string;
  customerName: string;
  customerPhone: string;
  deliveryMethod: 'pickup' | 'delivery';
  deliveryAddress: string;
  designLink: string;
  generalNote: string;
  items: OnlineStoreOrderItemSnapshot[];
  estimatedTotal: number;
  status: OnlineStoreOrderStatus;
  linkedPosOrderId: string | null;
  handledByEmail: string | null;
  handledAt: string | null;
  paymentMode: OnlineStorePaymentMode;
  paymentStatus: OnlineStorePaymentStatus;
  paymentChannel: string | null;
  midtransEnvironment: TenantMidtransEnvironment | null;
  midtransExternalOrderId: string | null;
  midtransTransactionId: string | null;
  midtransSnapToken: string | null;
  midtransRedirectUrl: string | null;
  midtransClientKey: string | null;
  principalAmount: number;
  customerFeeAmount: number;
  totalChargedAmount: number;
  paidAmount: number;
  paidAt: string | null;
  paymentExpiresAt: string | null;
  posAutoCreatedAt: string | null;
  posCustomerName: string | null;
  customerAccountId?: string | null;
  appliedPriceLevel?: OnlineStoreCustomerPriceLevel;
  createdAt: string;
  updatedAt: string;
}

export type OnlineStoreOrderFilterBucket =
  | 'action_required'
  | 'paid_unconfirmed'
  | 'wa_action'
  | 'midtrans_pending'
  | 'converted'
  | 'cancelled'
  | 'all';

export interface OnlineStoreOrdersBucketCounts {
  total: number;
  actionRequired: number;
  paidUnconfirmed: number;
  waAction: number;
  midtransPending: number;
  converted: number;
  cancelled: number;
}

export type OnlineStoreAssetCategory =
  | 'logo'
  | 'banner'
  | 'product'
  | 'card_front'
  | 'card_back';

export interface OnlineStoreStorageAssetItem {
  storagePath: string;
  fileName: string;
  assetCategory: OnlineStoreAssetCategory;
  signedUrl: string;
  sizeBytes: number;
  createdAt: string | null;
  updatedAt: string | null;
  inUseBy: string[];
  isUsed: boolean;
}

export interface PublicOrderStatusCheckRequestItem {
  orderCode: string;
  customerPhone: string;
  externalOrderId?: string;
}

export interface PublicOrderStatusSnapshot {
  orderCode: string;
  status: OnlineStoreOrderStatus;
  paymentMode: OnlineStorePaymentMode;
  paymentStatus: OnlineStorePaymentStatus;
  estimatedTotal: number;
  totalChargedAmount: number;
  linkedPosOrderId: string | null;
  posProductionStatus: string | null;
  posPaymentStatus: string | null;
  paidAt: string | null;
  paymentExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// AKUN PELANGGAN, AUDIT DUPLIKAT OFFLINE, & APPROVAL ONLINE STORE (Stage 3.31)
// ============================================================================

export const ONLINE_STORE_CUSTOMER_PRICE_LEVELS = [
  'End Customer',
  'Retail',
  'Grosir',
  'Reseller',
  'Corporate',
] as const;

export type OnlineStoreCustomerPriceLevel =
  (typeof ONLINE_STORE_CUSTOMER_PRICE_LEVELS)[number];

export function normalizeOnlineStoreCustomerPriceLevel(
  raw: unknown
): OnlineStoreCustomerPriceLevel {
  const cleaned = String(raw ?? '').trim().toLowerCase();
  if (cleaned === 'retail') return 'Retail';
  if (cleaned === 'grosir') return 'Grosir';
  if (cleaned === 'reseller') return 'Reseller';
  if (cleaned === 'corporate') return 'Corporate';
  return 'End Customer';
}

export type OnlineStoreCustomerAccountStatus =
  | 'pending'
  | 'active'
  | 'rejected'
  | 'suspended';

export type OnlineStoreOfflineMatchStatus =
  | 'none'
  | 'matched_existing'
  | 'multiple_candidates'
  | 'linked';

export interface OnlineStoreOfflineCustomerCandidate {
  id: number;
  name: string;
  contact: string;
  level: OnlineStoreCustomerPriceLevel;
  joinDate: string;
  existingAccountId?: string | null;
  existingAccountStatus?: OnlineStoreCustomerAccountStatus | null;
}

export interface OnlineStoreCustomerAccountAdminItem {
  id: string;
  tenantId: string;
  branchId: string;
  storeId: string;
  phoneNormalized: string;
  phoneDisplay: string;
  displayName: string;
  status: OnlineStoreCustomerAccountStatus;
  approvedLevel: OnlineStoreCustomerPriceLevel;
  effectivePosLevel: OnlineStoreCustomerPriceLevel;
  linkedCustomerId: number | null;
  linkedCustomer: OnlineStoreOfflineCustomerCandidate | null;
  matchedOfflineCustomerId: number | null;
  offlineMatchStatus: OnlineStoreOfflineMatchStatus;
  offlineCandidates: OnlineStoreOfflineCustomerCandidate[];
  mustChangePassword: boolean;
  tempPasswordExpiresAt: string | null;
  hasPassword: boolean;
  failedLoginCount?: number;
  lockedUntil?: string | null;
  lastLoginAt: string | null;
  rejectionReason: string;
  adminNote: string;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OnlineStoreCustomerAccountCounts {
  total: number;
  pending: number;
  active: number;
  rejected: number;
  suspended: number;
}

export interface OnlineStoreTempPasswordDelivery {
  accountId: string;
  displayName: string;
  phoneNormalized: string;
  approvedLevel: OnlineStoreCustomerPriceLevel;
  tempPassword: string;
  memberId?: string;
  expiresAt: string | null;
  storeUrl: string;
  whatsappMessageText: string;
  whatsappDirectUrl: string;
}

export interface PublicStorefrontMemberCheckResult {
  found: boolean;
  maskedName: string;
  maskedPhone: string;
  joinedDateLabel: string;
  hasOnlineAccess: boolean;
  notice: string;
}

export interface PublicStorefrontLoginLookupResult {
  found: boolean;
  maskedName: string;
  maskedPhone: string;
  phoneDisplay: string;
  confirmationMessage: string;
  isLocked?: boolean;
}

export interface PublicStorefrontCustomerSession {
  authenticated: boolean;
  accountId: string;
  displayName: string;
  phoneNormalized: string;
  phoneDisplay: string;
  status: OnlineStoreCustomerAccountStatus;
  effectivePriceLevel: OnlineStoreCustomerPriceLevel;
  mustChangePassword: boolean;
  tempPasswordExpiresAt: string | null;
  joinedDateLabel?: string | null;
  memberIdMasked?: string | null;
}

export interface PublicCustomerAccountOrderItem {
  orderCode: string;
  createdAt: string;
  updatedAt: string;
  status: OnlineStoreOrderStatus;
  appliedPriceLevel: OnlineStoreCustomerPriceLevel;
  deliveryMethod: 'pickup' | 'delivery';
  deliveryAddress: string;
  designLink: string;
  generalNote: string;
  items: OnlineStoreOrderItemSnapshot[];
  estimatedTotal: number;
  principalAmount: number;
  customerFeeAmount: number;
  totalChargedAmount: number;
  paidAmount: number;
  discountAmount: number;
  paymentMode: OnlineStorePaymentMode;
  paymentStatus: OnlineStorePaymentStatus;
  paymentChannel: string | null;
  paidAt: string | null;
  paymentExpiresAt: string | null;
  linkedPosOrderId: string | null;
  posProductionStatus: string | null;
  posPaymentStatus: string | null;
  deliveryDate: string | null;
}

// ============================================================================
// SLUG UTILITIES (<nama-tenant>-<4-karakter-acak> anti-ambigu)
// ============================================================================

export const ONLINE_STORE_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*-[a-z0-9]{4}$/;
export const ONLINE_STORE_RANDOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export const RESERVED_ONLINE_STORE_PREFIXES = new Set<string>([
  'admin',
  'api',
  'app',
  'assets',
  'auth',
  'cek-order',
  'demo',
  'dev',
  'help',
  'login',
  'logout',
  'nalamedia',
  'order',
  'public',
  'register',
  'settings',
  'static',
  'store',
  'support',
  'system',
  'www',
]);

export function normalizeOnlineStorePrefix(rawName: unknown): string {
  const cleaned = String(rawName ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 48)
    .replace(/-+$/g, '');

  if (!cleaned || cleaned.length < 2 || RESERVED_ONLINE_STORE_PREFIXES.has(cleaned)) {
    return 'toko-cetak';
  }
  return cleaned;
}

export function isValidOnlineStoreSlug(raw: unknown): boolean {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value || value.length < 6 || value.length > 64) return false;
  return ONLINE_STORE_SLUG_REGEX.test(value);
}

export function buildOnlineStorePublicUrl(slug: string): string {
  const clean = String(slug || '').trim().toLowerCase();
  return `${getPlatformOrderOrigin()}/${clean}`;
}

export function isSafeOnlineStoreStoragePath(
  storagePath: unknown,
  tenantId: string,
  storeId?: string
): boolean {
  if (typeof storagePath !== 'string') return false;
  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\\') || trimmed.startsWith('/')) {
    return false;
  }
  const expectedPrefix = storeId
    ? `${tenantId}/online-store/${storeId}/`
    : `${tenantId}/online-store/`;
  return trimmed.startsWith(expectedPrefix);
}

export function sanitizeSafeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  // Signed URL Supabase Storage dapat mencapai 600-900 karakter (JWT token panjang)
  if (!trimmed || trimmed.length > 2048) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function sanitizeSafeHttpsDesignUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export interface NormalizedStorefrontPhone {
  valid: boolean;
  digitsOnly: string;
  canonicalLocal: string;
  whatsapp62: string;
  error?: string;
}

/**
 * Validasi & normalisasi nomor WhatsApp pelanggan:
 * - Wajib minimal 10 digit angka (maksimal 15 digit standar E.164).
 * - Format lokal standar `08...` untuk pencatatan POS & `customers`.
 * - Format `628...` untuk tautan `wa.me`.
 */
export function normalizeStorefrontCustomerPhone(raw: unknown): NormalizedStorefrontPhone {
  const digitsOnly = String(raw ?? '').replace(/[^0-9]+/g, '');
  if (!digitsOnly) {
    return {
      valid: false,
      digitsOnly: '',
      canonicalLocal: '',
      whatsapp62: '',
      error: 'Nomor WhatsApp wajib diisi.',
    };
  }

  let canonicalLocal = digitsOnly;
  let whatsapp62 = digitsOnly;

  if (digitsOnly.startsWith('62')) {
    const tail = digitsOnly.slice(2).replace(/^0+/, '');
    canonicalLocal = tail ? `0${tail}` : digitsOnly;
    whatsapp62 = tail ? `62${tail}` : digitsOnly;
  } else if (digitsOnly.startsWith('0')) {
    canonicalLocal = digitsOnly;
    whatsapp62 = `62${digitsOnly.slice(1)}`;
  } else if (digitsOnly.startsWith('8')) {
    canonicalLocal = `0${digitsOnly}`;
    whatsapp62 = `62${digitsOnly}`;
  }

  const effectiveDigits = canonicalLocal.replace(/[^0-9]+/g, '');
  if (effectiveDigits.length < 10) {
    return {
      valid: false,
      digitsOnly,
      canonicalLocal,
      whatsapp62,
      error: 'Nomor WhatsApp tidak valid. Masukkan minimal 10 digit angka (contoh: 081234567890).',
    };
  }
  if (effectiveDigits.length > 15) {
    return {
      valid: false,
      digitsOnly,
      canonicalLocal,
      whatsapp62,
      error: 'Nomor WhatsApp terlalu panjang (maksimal 15 digit angka).',
    };
  }

  return {
    valid: true,
    digitsOnly,
    canonicalLocal,
    whatsapp62,
  };
}

export function extractOnlineStoreSlugSuffix4(slug: unknown): string {
  const clean = String(slug ?? '').trim().toLowerCase();
  const match = clean.match(/-([a-z0-9]{4})$/);
  if (match && match[1]) return match[1];
  const alnum = clean.replace(/[^a-z0-9]+/g, '');
  return (alnum.slice(-4) || 'stor').padEnd(4, 'x');
}

/**
 * Membangun nama pelanggan baru unik dari Online Store mengikuti pola resmi:
 * `<Nama>#OS:<4-huruf-store>#<4-alphanumeric>`
 * Contoh: `Antok Sugiyanto#OS:y8vk#k45h`
 */
export function buildOnlineStoreUniqueCustomerName(params: {
  customerName: string;
  storeSlug: string;
  randomSuffix4: string;
}): string {
  const baseName = String(params.customerName || 'Pelanggan Online')
    .replace(/#OS:[a-z0-9]{4}#[a-z0-9]{4}$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72) || 'Pelanggan Online';
  const storeCode4 = extractOnlineStoreSlugSuffix4(params.storeSlug);
  const rand4 = String(params.randomSuffix4 || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 4)
    .padEnd(4, 'a');
  return `${baseName}#OS:${storeCode4}#${rand4}`;
}

/**
 * Membersihkan nama pelanggan untuk pendaftaran otomatis POS (Opsi A):
 * - Menghapus penanda `#OS:...#....` lama jika terbawa.
 * - Jika `disambiguateWithPhone` true, menambahkan 4 digit terakhir WA: `<Nama> (7890)`.
 */
export function buildCleanOnlineStoreCustomerName(params: {
  customerName: string;
  customerPhone?: string;
  disambiguateWithPhone?: boolean;
}): string {
  const baseName =
    String(params.customerName || 'Pelanggan Online')
      .replace(/#OS:[a-z0-9]{4}#[a-z0-9]{4}$/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 72) || 'Pelanggan Online';

  if (!params.disambiguateWithPhone) return baseName;
  const digits = String(params.customerPhone || '').replace(/[^0-9]+/g, '');
  const last4 = digits.length >= 4 ? digits.slice(-4) : '';
  return last4 ? `${baseName.slice(0, 65)} (${last4})` : `${baseName.slice(0, 63)} (Online)`;
}

export function isCategoryAreaBased(unitType: unknown): boolean {
  const normalized = String(unitType ?? '').trim().toLowerCase();
  return (
    normalized.includes('luas') ||
    normalized.includes('meter') ||
    normalized.includes('m2') ||
    normalized.includes('m²') ||
    normalized.includes('cm')
  );
}

export function computeStorefrontItemEstimate(params: {
  unitPrice: number;
  isAreaBased: boolean;
  qty: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  finishingPrice?: number;
}): number {
  const safePrice = Number.isFinite(params.unitPrice) && params.unitPrice > 0 ? params.unitPrice : 0;
  const safeQty = Number.isFinite(params.qty) && params.qty > 0 ? params.qty : 1;
  const safeFinishing =
    Number.isFinite(params.finishingPrice) && (params.finishingPrice || 0) > 0
      ? Number(params.finishingPrice)
      : 0;

  let areaFactor = 1;
  if (params.isAreaBased) {
    const lenM =
      params.lengthCm && Number.isFinite(params.lengthCm) && params.lengthCm > 0
        ? params.lengthCm / 100
        : 1;
    const widM =
      params.widthCm && Number.isFinite(params.widthCm) && params.widthCm > 0
        ? params.widthCm / 100
        : 1;
    areaFactor = Math.max(0.01, lenM * widM);
  }

  return Math.round((safePrice * areaFactor + safeFinishing) * safeQty);
}

/**
 * Formats an Online Store order into the structured `[ONLINE ORDER - ...]` text
 * that is 100% compatible with the existing `SalesOnlineOrderPanel` parser.
 */
export function formatOnlineStoreOrderForWhatsapp(params: {
  storeName: string;
  orderCode: string;
  customerName: string;
  customerPhone: string;
  deliveryMethod: 'pickup' | 'delivery';
  deliveryAddress?: string;
  designLink?: string;
  generalNote?: string;
  items: OnlineStoreOrderItemSnapshot[];
  estimatedTotal: number;
}): string {
  const headerStore = (params.storeName || 'TOKO').trim().toUpperCase();
  const deliveryLabel =
    params.deliveryMethod === 'delivery'
      ? `Kirim Kurir${params.deliveryAddress ? ` (${params.deliveryAddress})` : ''}`
      : 'Ambil di Workshop';

  const lines: string[] = [
    `[ONLINE ORDER - ${headerStore}]`,
    `Ref: #${params.orderCode}`,
    `Nama: ${params.customerName}`,
    `WA: ${params.customerPhone}`,
    `Pengambilan: ${deliveryLabel}`,
  ];
  if (params.designLink) {
    lines.push(`Link Desain: ${params.designLink}`);
  }
  lines.push('');
  lines.push('[ITEM]');

  params.items.forEach((item, idx) => {
    const cleanDesc = String(item.itemDescription || '').trim();
    const displayDesc = cleanDesc
      ? `${cleanDesc} (#${params.orderCode})`
      : `#${params.orderCode} - ${item.publicTitle || item.productName}`;
    lines.push(`${idx + 1}. ${item.productName || item.publicTitle}`);
    lines.push(`Deskripsi: ${displayDesc}`);
    if (item.isAreaBased && item.lengthCm && item.widthCm) {
      lines.push(`Ukuran: ${item.lengthCm} x ${item.widthCm} cm`);
    }
    lines.push(`Jumlah: ${item.qty} pcs`);
    if (item.finishingName && item.finishingName !== 'Tanpa Finishing') {
      lines.push(`Bahan/Finishing: ${item.finishingName}`);
    }
    if (item.itemNote) {
      lines.push(`Catatan: ${item.itemNote}`);
    }
  });

  if (params.generalNote) {
    lines.push('');
    lines.push(`Catatan Umum: ${params.generalNote}`);
  }
  lines.push(`Estimasi Total: Rp ${Math.round(params.estimatedTotal).toLocaleString('id-ID')}`);

  return lines.join('\n');
}

// ============================================================================
// ONLINE STORE JSON BACKUP & RESTORE CONTRACTS (Terisolasi dari Restore POS)
// ============================================================================

export const ONLINE_STORE_BACKUP_FORMAT = 'nalamedia-online-store-backup' as const;
export const ONLINE_STORE_BACKUP_SCHEMA_VERSION = 1 as const;
export const ONLINE_STORE_BACKUP_MAX_PRODUCTS = 5000;
export const ONLINE_STORE_BACKUP_CHUNK_SIZE = 200;

export interface OnlineStoreBackupConfigSnapshot {
  templateCode: OnlineStoreTemplateCode;
  themePreset: OnlineStoreThemePresetId;
  storeDisplayName: string;
  tagline: string;
  logoStoragePath: string | null;
  logoExternalUrl: string;
  bannerStoragePath: string | null;
  bannerExternalUrl: string;
  whatsappNumber: string;
  pickupAddress: string;
  openHours: string;
  isPublished: boolean;
  isOpen: boolean;
  closedMessage: string;
  allowPickup: boolean;
  allowDelivery: boolean;
  checkoutNote: string;
}

export interface OnlineStoreBackupProductSnapshot {
  productId: number;
  productName: string;
  category: string;
  isPublished: boolean;
  displayOrder: number;
  publicTitle: string;
  publicDescription: string;
  imageStoragePath: string | null;
  imageExternalUrl: string;
  allowCustomSize: boolean;
  minQty: number;
}

export interface OnlineStoreBackupPayload {
  format: typeof ONLINE_STORE_BACKUP_FORMAT;
  schemaVersion: typeof ONLINE_STORE_BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  meta: {
    tenantName: string;
    storeSlugSnapshot: string;
    targetBranchNameSnapshot: string;
    curatedCount: number;
    publishedCount: number;
  };
  config: OnlineStoreBackupConfigSnapshot;
  products: OnlineStoreBackupProductSnapshot[];
}

export type OnlineStoreRestoreMatchStrategy =
  | 'id_and_name'
  | 'name_and_category'
  | 'name_only'
  | 'id_only'
  | 'unmatched';

export type OnlineStoreRestoreAssetStatus =
  | 'verified_storage'
  | 'missing_storage'
  | 'invalid_storage_path'
  | 'external_url'
  | 'none';

export interface OnlineStoreRestoreReadyItem {
  sourceIndex: number;
  backupProductId: number | null;
  backupProductName: string;
  backupCategory: string;
  matchedProductId: number;
  matchedProductName: string;
  matchedCategory: string;
  matchStrategy: Exclude<OnlineStoreRestoreMatchStrategy, 'unmatched'>;
  isPublished: boolean;
  displayOrder: number;
  publicTitle: string;
  publicDescription: string;
  allowCustomSize: boolean;
  minQty: number;
  imageStoragePath: string | null;
  imageExternalUrl: string;
  assetStatus: OnlineStoreRestoreAssetStatus;
  warning: string | null;
}

export interface OnlineStoreRestoreUnmatchedSample {
  sourceIndex: number;
  backupProductId: number | null;
  backupProductName: string;
  backupCategory: string;
  reason: string;
}

export interface OnlineStoreRestorePreviewResult {
  ok: true;
  storeId: string;
  storeSlug: string;
  targetBranchId: string;
  targetBranchName: string;
  backupMeta: {
    exportedAt: string | null;
    tenantName: string;
    storeSlugSnapshot: string;
    targetBranchNameSnapshot: string;
  };
  configPreview: {
    hasConfig: boolean;
    templateCodeResolved: string;
    templateFallbackFrom: string | null;
    themePresetResolved: OnlineStoreThemePresetId;
    storeDisplayName: string;
    logoAssetStatus: OnlineStoreRestoreAssetStatus;
    bannerAssetStatus: OnlineStoreRestoreAssetStatus;
    warnings: string[];
  };
  summary: {
    totalInBackup: number;
    matchedCount: number;
    matchedByIdAndName: number;
    matchedByNameAndCategory: number;
    matchedByNameOnly: number;
    matchedByIdOnly: number;
    unmatchedCount: number;
    verifiedStorageAssets: number;
    missingStorageAssets: number;
    invalidStorageAssets: number;
    externalUrlAssets: number;
    currentCuratedCount: number;
    currentPosProductCount: number;
  };
  readyItems: OnlineStoreRestoreReadyItem[];
  unmatchedSamples: OnlineStoreRestoreUnmatchedSample[];
  warnings: string[];
}

export interface OnlineStoreRestoreChunkResult {
  ok: true;
  configUpdated: boolean;
  clearedPreviousCuration: boolean;
  savedCount: number;
  skippedInvalidProducts: number;
  skippedInvalidAssets: number;
  publishedCount: number;
  warnings: string[];
}

/**
 * Format Nomor ID Member 12 digit menjadi blok 4-4-4 agar mudah dibaca
 * (mis. "123420250012" -> "1234 2025 0012" atau "1234 • 2025 • 0012").
 */
export function formatOnlineStoreMemberId(raw: unknown, separator: string = ' '): string {
  const digits = String(raw ?? '').replace(/[^0-9]+/g, '');
  if (!digits) return '';
  if (digits.length === 12) {
    return `${digits.slice(0, 4)}${separator}${digits.slice(4, 8)}${separator}${digits.slice(8, 12)}`;
  }
  const chunks: string[] = [];
  for (let i = 0; i < digits.length; i += 4) {
    chunks.push(digits.slice(i, i + 4));
  }
  return chunks.join(separator);
}

// ============================================================================
// KARTU MEMBER DIGITAL 2-SISI & MAPPING TIER EKSKLUSIF (PRESENTATION ONLY)
// ============================================================================

export type OnlineStoreExclusiveTierLabel =
  | 'Silver'
  | 'Gold'
  | 'Platinum'
  | 'Diamond'
  | 'Signature';

export interface OnlineStoreExclusiveTierMeta {
  posLevel: OnlineStoreCustomerPriceLevel;
  label: OnlineStoreExclusiveTierLabel;
  accentHex: string;
  accentSoftHex: string;
  accentTextHex: string;
  gradientFrom: string;
  gradientVia: string;
  gradientTo: string;
  backHeaderBg: string;
  backAccentHex: string;
}

/**
 * Mapping tampilan eksklusif kartu member (Presentation Layer Only).
 * Nilai level POS (`customers.level`) dan logika harga backend tetap tidak berubah.
 */
export const ONLINE_STORE_EXCLUSIVE_TIER_MAP: Record<
  OnlineStoreCustomerPriceLevel,
  OnlineStoreExclusiveTierMeta
> = {
  'End Customer': {
    posLevel: 'End Customer',
    label: 'Silver',
    accentHex: '#d6dde6',
    accentSoftHex: 'rgba(214, 221, 230, 0.16)',
    accentTextHex: '#e2e8f0',
    gradientFrom: '#1e293b',
    gradientVia: '#334155',
    gradientTo: '#0f172a',
    backHeaderBg: '#334155',
    backAccentHex: '#d6dde6',
  },
  Retail: {
    posLevel: 'Retail',
    label: 'Gold',
    accentHex: '#f5c451',
    accentSoftHex: 'rgba(245, 196, 81, 0.18)',
    accentTextHex: '#fde68a',
    gradientFrom: '#292014',
    gradientVia: '#453015',
    gradientTo: '#1c150c',
    backHeaderBg: '#78350f',
    backAccentHex: '#f5c451',
  },
  Grosir: {
    posLevel: 'Grosir',
    label: 'Platinum',
    accentHex: '#e2e8f0',
    accentSoftHex: 'rgba(226, 232, 240, 0.2)',
    accentTextHex: '#f8fafc',
    gradientFrom: '#18181b',
    gradientVia: '#27272a',
    gradientTo: '#09090b',
    backHeaderBg: '#27272a',
    backAccentHex: '#e2e8f0',
  },
  Reseller: {
    posLevel: 'Reseller',
    label: 'Diamond',
    accentHex: '#67e8f9',
    accentSoftHex: 'rgba(103, 232, 249, 0.18)',
    accentTextHex: '#a5f3fc',
    gradientFrom: '#0c2340',
    gradientVia: '#12355b',
    gradientTo: '#081629',
    backHeaderBg: '#0c4a6e',
    backAccentHex: '#67e8f9',
  },
  Corporate: {
    posLevel: 'Corporate',
    label: 'Signature',
    accentHex: '#5eead4',
    accentSoftHex: 'rgba(94, 234, 212, 0.18)',
    accentTextHex: '#99f6e4',
    gradientFrom: '#0a1f1c',
    gradientVia: '#11332c',
    gradientTo: '#071412',
    backHeaderBg: '#064e3b',
    backAccentHex: '#5eead4',
  },
};

export function getOnlineStoreExclusiveTier(
  posLevel: unknown
): OnlineStoreExclusiveTierMeta {
  const normalized = normalizeOnlineStoreCustomerPriceLevel(posLevel);
  return ONLINE_STORE_EXCLUSIVE_TIER_MAP[normalized];
}

export function formatOnlineStoreTierWithPosLevel(posLevel: unknown): string {
  const tier = getOnlineStoreExclusiveTier(posLevel);
  return `${tier.label} · POS: ${tier.posLevel}`;
}

export type OnlineStoreMemberCardPresetId =
  | 'tier-adaptive'
  | 'obsidian'
  | 'emerald-vault'
  | 'royal-cobalt'
  | 'warm-bronze'
  | 'ivory-slate';

export type OnlineStoreMemberCardQrTarget = 'store' | 'tracking' | 'wa' | 'off';

export interface OnlineStoreMemberCardPresetMeta {
  id: OnlineStoreMemberCardPresetId;
  label: string;
  description: string;
  gradientFrom: string;
  gradientVia: string;
  gradientTo: string;
}

export const ONLINE_STORE_MEMBER_CARD_PRESETS: readonly OnlineStoreMemberCardPresetMeta[] = [
  {
    id: 'tier-adaptive',
    label: 'Adaptif Tier',
    description: 'Warna kartu menyesuaikan tier Silver–Signature secara otomatis.',
    gradientFrom: '#0f172a',
    gradientVia: '#1e293b',
    gradientTo: '#020617',
  },
  {
    id: 'obsidian',
    label: 'Obsidian Matte',
    description: 'Hitam arang elegan dengan aksen tipografi kontras tinggi.',
    gradientFrom: '#111827',
    gradientVia: '#1f2937',
    gradientTo: '#030712',
  },
  {
    id: 'emerald-vault',
    label: 'Emerald Vault',
    description: 'Hijau zamrud gelap berkelas untuk identitas toko modern.',
    gradientFrom: '#064e3b',
    gradientVia: '#065f46',
    gradientTo: '#022c22',
  },
  {
    id: 'royal-cobalt',
    label: 'Royal Cobalt',
    description: 'Biru navy eksklusif untuk percetakan korporat & B2B.',
    gradientFrom: '#172554',
    gradientVia: '#1e3a8a',
    gradientTo: '#0f172a',
  },
  {
    id: 'warm-bronze',
    label: 'Warm Bronze',
    description: 'Nuansa perunggu gelap hangat yang premium.',
    gradientFrom: '#291d14',
    gradientVia: '#452c1a',
    gradientTo: '#1a120c',
  },
  {
    id: 'ivory-slate',
    label: 'Deep Graphite',
    description: 'Abu-abu grafit tenang yang netral untuk berbagai logo.',
    gradientFrom: '#1e293b',
    gradientVia: '#334155',
    gradientTo: '#0f172a',
  },
] as const;

export const ONLINE_STORE_MEMBER_CARD_PRESET_MAP: Record<
  OnlineStoreMemberCardPresetId,
  OnlineStoreMemberCardPresetMeta
> = ONLINE_STORE_MEMBER_CARD_PRESETS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<OnlineStoreMemberCardPresetId, OnlineStoreMemberCardPresetMeta>
);

export type OnlineStoreMemberCardTierColors = Partial<
  Record<OnlineStoreCustomerPriceLevel, string>
>;

export interface OnlineStoreMemberCardConfig {
  presetId: OnlineStoreMemberCardPresetId;
  frontBgUrl: string;
  frontBgStoragePath: string | null;
  backBgUrl: string;
  backBgStoragePath: string | null;
  overlayOpacity: number; // 35..85 (%)
  qrEnabled: boolean;
  qrTarget: OnlineStoreMemberCardQrTarget;
  securityNote: string;
  tierColors?: OnlineStoreMemberCardTierColors;
  updatedByEmail?: string | null;
  updatedAt?: string | null;
}

export const DEFAULT_ONLINE_STORE_MEMBER_CARD_SECURITY_NOTE =
  'Nomor ID Member bersifat pribadi. Jangan bagikan kepada pihak lain. Hubungi Admin toko jika butuh Reset ID.';

export const DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG: OnlineStoreMemberCardConfig = {
  presetId: 'tier-adaptive',
  frontBgUrl: '',
  frontBgStoragePath: null,
  backBgUrl: '',
  backBgStoragePath: null,
  overlayOpacity: 55,
  qrEnabled: true,
  qrTarget: 'store',
  securityNote: DEFAULT_ONLINE_STORE_MEMBER_CARD_SECURITY_NOTE,
  tierColors: {},
  updatedByEmail: null,
  updatedAt: null,
};

export function sanitizeSafeHexColor(raw: unknown): string | null {
  const cleaned = String(raw ?? '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(cleaned) ? cleaned.toLowerCase() : null;
}

export function normalizeMemberCardTierColors(raw: unknown): OnlineStoreMemberCardTierColors {
  const result: OnlineStoreMemberCardTierColors = {};
  if (!raw || typeof raw !== 'object') return result;
  const src = raw as Record<string, unknown>;
  for (const level of ONLINE_STORE_CUSTOMER_PRICE_LEVELS) {
    const safeHex = sanitizeSafeHexColor(src[level]);
    if (safeHex) {
      result[level] = safeHex;
    }
  }
  return result;
}

export function resolveMemberCardTierAccentHex(
  posLevel: unknown,
  config?: OnlineStoreMemberCardConfig | null
): string {
  const tier = getOnlineStoreExclusiveTier(posLevel);
  const custom = sanitizeSafeHexColor(config?.tierColors?.[tier.posLevel]);
  return custom || tier.accentHex;
}

export function normalizeOnlineStoreMemberCardPreset(
  raw: unknown
): OnlineStoreMemberCardPresetId {
  const cleaned = String(raw ?? '').trim().toLowerCase() as OnlineStoreMemberCardPresetId;
  return cleaned in ONLINE_STORE_MEMBER_CARD_PRESET_MAP ? cleaned : 'tier-adaptive';
}

export function normalizeOnlineStoreMemberCardQrTarget(
  raw: unknown
): OnlineStoreMemberCardQrTarget {
  const cleaned = String(raw ?? '').trim().toLowerCase();
  if (cleaned === 'store' || cleaned === 'tracking' || cleaned === 'wa' || cleaned === 'off') {
    return cleaned;
  }
  return 'store';
}

export function clampMemberCardOverlayOpacity(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 55;
  return Math.max(35, Math.min(85, Math.round(n)));
}

export function normalizeOnlineStoreMemberCardConfig(
  raw: unknown
): OnlineStoreMemberCardConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const qrTarget = normalizeOnlineStoreMemberCardQrTarget(src.qrTarget);
  const qrEnabled =
    typeof src.qrEnabled === 'boolean' ? src.qrEnabled && qrTarget !== 'off' : qrTarget !== 'off';
  const rawNote = typeof src.securityNote === 'string' ? src.securityNote.trim().slice(0, 160) : '';
  return {
    presetId: normalizeOnlineStoreMemberCardPreset(src.presetId),
    frontBgUrl: sanitizeSafeHttpUrl(src.frontBgUrl),
    frontBgStoragePath:
      typeof src.frontBgStoragePath === 'string' && src.frontBgStoragePath.trim()
        ? src.frontBgStoragePath.trim()
        : null,
    backBgUrl: sanitizeSafeHttpUrl(src.backBgUrl),
    backBgStoragePath:
      typeof src.backBgStoragePath === 'string' && src.backBgStoragePath.trim()
        ? src.backBgStoragePath.trim()
        : null,
    overlayOpacity: clampMemberCardOverlayOpacity(src.overlayOpacity),
    qrEnabled,
    qrTarget: qrEnabled ? qrTarget : 'off',
    securityNote: rawNote || DEFAULT_ONLINE_STORE_MEMBER_CARD_SECURITY_NOTE,
    tierColors: normalizeMemberCardTierColors(src.tierColors),
    updatedByEmail:
      typeof src.updatedByEmail === 'string' && src.updatedByEmail.trim()
        ? src.updatedByEmail.trim()
        : null,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : null,
  };
}

/**
 * Isolasi identitas nama toko & cabang pada kartu member:
 * - Tidak memakai hardcode "Cabang Pusat" / "Toko Percetakan" / slug mentah / branding SaaS.
 * - Jika nama cabang kosong atau identik dengan nama tenant (case-insensitive), tampilkan nama tenant saja.
 */
export function resolveMemberCardIdentityParts(params: {
  tenantOrStoreName?: string | null;
  branchName?: string | null;
}): { primaryName: string; branchLabel: string | null } {
  const primary = String(params.tenantOrStoreName || '').trim();
  const branch = String(params.branchName || '').trim();
  if (!branch) {
    return { primaryName: primary, branchLabel: null };
  }
  if (primary && branch.toLowerCase() === primary.toLowerCase()) {
    return { primaryName: primary, branchLabel: null };
  }
  return { primaryName: primary || branch, branchLabel: primary ? branch : null };
}

/**
 * Bangun URL non-sensitif untuk QR Code belakang kartu.
 * DILARANG menaruh Nomor ID 12 digit, nomor HP member, atau token apa pun di payload QR.
 */
export function resolveMemberCardQrPayload(params: {
  qrEnabled: boolean;
  qrTarget: OnlineStoreMemberCardQrTarget;
  storeSlug?: string | null;
  whatsappNumber?: string | null;
}): { url: string; caption: string } | null {
  if (!params.qrEnabled || params.qrTarget === 'off') return null;

  if (params.qrTarget === 'store') {
    const cleanSlug = String(params.storeSlug || '').trim().toLowerCase();
    if (!cleanSlug || !isValidOnlineStoreSlug(cleanSlug)) return null;
    return {
      url: buildOnlineStorePublicUrl(cleanSlug),
      caption: 'Scan untuk buka katalog toko',
    };
  }

  if (params.qrTarget === 'tracking') {
    const base = getPlatformTrackingBaseUrl().replace(/\/+$/, '');
    if (!base) return null;
    return {
      url: `${base}/cek-order`,
      caption: 'Scan untuk cek status pesanan',
    };
  }

  if (params.qrTarget === 'wa') {
    const digits = String(params.whatsappNumber || '').replace(/[^0-9]+/g, '');
    if (digits.length < 8) return null;
    const intl = digits.startsWith('0')
      ? `62${digits.slice(1)}`
      : digits.startsWith('62')
        ? digits
        : `62${digits}`;
    return {
      url: `https://wa.me/${intl}`,
      caption: 'Scan untuk hubungi Admin via WA',
    };
  }

  return null;
}



