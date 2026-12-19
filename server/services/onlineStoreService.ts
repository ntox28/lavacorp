import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BUILTIN_ONLINE_STORE_TEMPLATES,
  DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG,
  ONLINE_STORE_BACKUP_FORMAT,
  ONLINE_STORE_BACKUP_MAX_PRODUCTS,
  ONLINE_STORE_BACKUP_SCHEMA_VERSION,
  ONLINE_STORE_MAX_BANNER_BYTES,
  ONLINE_STORE_MAX_LOGO_BYTES,
  ONLINE_STORE_MAX_MEMBER_CARD_BG_BYTES,
  ONLINE_STORE_MAX_PRODUCT_IMAGE_BYTES,
  ONLINE_STORE_RANDOM_ALPHABET,
  ONLINE_STORE_STORAGE_BUCKET,
  buildCleanOnlineStoreCustomerName,
  computeStorefrontItemEstimate,
  formatOnlineStoreOrderForWhatsapp,
  isCategoryAreaBased,
  isSafeOnlineStoreStoragePath,
  isValidOnlineStoreSlug,
  normalizeOnlineStoreCustomerPriceLevel,
  normalizeOnlineStoreMemberCardConfig,
  normalizeOnlineStorePrefix,
  normalizeOnlineStoreThemePreset,
  normalizeStorefrontCustomerPhone,
  sanitizeSafeHttpUrl,
  sanitizeSafeHttpsDesignUrl,
  type OnlineStoreAssetCategory,
  type OnlineStoreBackupConfigSnapshot,
  type OnlineStoreBackupPayload,
  type OnlineStoreBackupProductSnapshot,
  type OnlineStoreCustomerPriceLevel,
  type OnlineStoreMemberCardConfig,
  type OnlineStoreOrderFilterBucket,
  type OnlineStoreOrderItemSnapshot,
  type OnlineStoreOrderRecord,
  type OnlineStoreOrdersBucketCounts,
  type OnlineStoreOrderStatus,
  type OnlineStorePaymentMode,
  type OnlineStorePaymentStatus,
  type OnlineStoreRestoreAssetStatus,
  type OnlineStoreRestoreChunkResult,
  type OnlineStoreRestorePreviewResult,
  type OnlineStoreRestoreReadyItem,
  type OnlineStoreRestoreUnmatchedSample,
  type OnlineStoreStorageAssetItem,
  type OnlineStoreTemplateMeta,
  type OnlineStoreThemePresetId,
  type PublicOrderStatusCheckRequestItem,
  type PublicOrderStatusSnapshot,
  type PublicStorefrontCustomerSession,
  type PublicStorefrontFinishing,
  type PublicStorefrontPayload,
  type PublicStorefrontProduct,
  type TenantOnlineStoreConfig,
  type TenantOnlineStoreProductAdminRow,
} from '../../shared/onlineStoreTypes.js';
import {
  calculateCustomerMidtransSurcharge,
  type EffectiveAddonAccess,
  type TenantMidtransEnvironment,
  type TenantMidtransPaymentMethodCode,
  type TenantOrderPaymentStatus,
} from '../../shared/tenantAiTypes.js';
import {
  evaluateAddonAccess,
  loadTenantAddonsRows,
  type TenantSubscriptionSnapshot,
} from './addonEntitlementService.js';
import {
  getTenantOrderMidtransAvailability,
  resolveActiveTenantMidtransRuntime,
  sanitizePublicCustomerErrorMessage,
} from './tenantOrderPaymentService.js';
import {
  TenantMidtransApiError,
  checkTenantMidtransTransactionStatus,
  createTenantMidtransSnapTransaction,
  verifyTenantMidtransWebhookSignature,
} from '../payments/tenantMidtransClient.js';
import { isMissingCustomerAccountsSchemaError } from './onlineStoreCustomerAuthService.js';

const ONLINE_STORE_TABLE_NAMES = [
  'online_store_templates',
  'tenant_online_stores',
  'tenant_online_store_products',
  'online_store_orders',
];

export function isMissingOnlineStoreSchemaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string; details?: string };
  const code = String(errObj.code || '').toUpperCase();
  const text = `${errObj.message || ''} ${errObj.details || ''}`.toLowerCase();
  if (code === '42P01' || code === 'PGRST205') return true;
  return (
    ONLINE_STORE_TABLE_NAMES.some((tbl) => text.includes(tbl)) &&
    (text.includes('does not exist') ||
      text.includes('could not find') ||
      text.includes('schema cache') ||
      text.includes('relation'))
  );
}

function generateRandomSuffix(length = 4): string {
  const alphabet = ONLINE_STORE_RANDOM_ALPHABET;
  const bytes = crypto.randomBytes(length * 2);
  let out = '';
  for (let i = 0; i < bytes.length && out.length < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  while (out.length < length) {
    out += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return out;
}

function generateOrderCode(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const suffix = generateRandomSuffix(4).toUpperCase();
  return `ONL-${yy}${mm}${dd}-${suffix}`;
}

function sanitizePlainText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeMultilineText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

function normalizeWhatsappNumber(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0062')) return `62${digits.slice(4)}`;
  if (digits.startsWith('620')) return `62${digits.slice(3)}`;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits.slice(0, 16);
}

function extractEndCustomerPrice(rawPrice: unknown): number {
  if (typeof rawPrice === 'number' && Number.isFinite(rawPrice)) {
    return Math.max(0, rawPrice);
  }
  if (!rawPrice || typeof rawPrice !== 'object') return 0;
  const obj = rawPrice as Record<string, unknown>;
  const candidates = [
    obj['End Customer'],
    obj['endCustomer'],
    obj['end_customer'],
    obj['Retail'],
    obj['retail'],
    obj['Umum'],
    obj['default'],
  ];
  for (const val of candidates) {
    const num = Number(val);
    if (Number.isFinite(num) && num >= 0) return num;
  }
  for (const val of Object.values(obj)) {
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) return num;
  }
  return 0;
}

/**
 * Mengambil 1 harga efektif sesuai 5 level resmi POS (`End Customer`, `Retail`, `Grosir`, `Reseller`, `Corporate`).
 * Harga level lain TIDAK pernah dikirim ke browser pembeli.
 */
function extractProductPriceForLevel(
  rawPrice: unknown,
  level: OnlineStoreCustomerPriceLevel
): number {
  if (level === 'End Customer') {
    return extractEndCustomerPrice(rawPrice);
  }
  if (typeof rawPrice === 'number' && Number.isFinite(rawPrice)) {
    return Math.max(0, rawPrice);
  }
  if (!rawPrice || typeof rawPrice !== 'object') return 0;
  const obj = rawPrice as Record<string, unknown>;

  const keyMap: Record<OnlineStoreCustomerPriceLevel, string[]> = {
    'End Customer': ['endCustomer', 'End Customer', 'end_customer'],
    Retail: ['retail', 'Retail'],
    Grosir: ['grosir', 'Grosir'],
    Reseller: ['reseller', 'Reseller'],
    Corporate: ['corporate', 'Corporate'],
  };

  const levelKeys = keyMap[level] || [];
  for (const key of levelKeys) {
    const val = obj[key];
    if (val === undefined || val === null || val === '') continue;
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) {
      return num;
    }
  }
  // Fallback aman jika harga tier tertentu belum diisi (0) di Master Data POS
  return extractEndCustomerPrice(rawPrice);
}

function normalizeTemplateRow(
  raw: Record<string, unknown>,
  activeStoreCount?: number
): OnlineStoreTemplateMeta {
  const rawPresets = Array.isArray(raw.supported_presets)
    ? raw.supported_presets
    : ['slate', 'emerald', 'cobalt', 'crimson', 'amber', 'plum'];
  const supportedPresets = rawPresets
    .map((p) => normalizeOnlineStoreThemePreset(p))
    .filter((v, idx, arr) => arr.indexOf(v) === idx) as OnlineStoreThemePresetId[];

  return {
    code: String(raw.code || 'katalog-bersih').trim().toLowerCase(),
    name: String(raw.name || 'Katalog Bersih').trim(),
    description: String(raw.description || '').trim(),
    category: String(raw.category || 'general').trim(),
    version: String(raw.version || '1.0.0').trim(),
    isActive: raw.is_active !== false,
    isDefault: Boolean(raw.is_default),
    sortOrder: Number.isFinite(Number(raw.sort_order)) ? Number(raw.sort_order) : 100,
    supportedPresets: supportedPresets.length > 0 ? supportedPresets : ['slate'],
    previewConfig:
      raw.preview_config && typeof raw.preview_config === 'object' && !Array.isArray(raw.preview_config)
        ? (raw.preview_config as Record<string, unknown>)
        : {},
    ...(typeof activeStoreCount === 'number' ? { activeStoreCount } : {}),
  };
}

const SIGNED_URL_TTL_SECONDS = 60 * 60 * 24;

async function resolveStoreLogoBucketUrl(
  adminClient: SupabaseClient,
  storagePath: string | null | undefined,
  fallbackUrl?: string | null
): Promise<string> {
  const cleanPath = typeof storagePath === 'string' ? storagePath.trim() : '';
  if (cleanPath && !cleanPath.includes('..') && !cleanPath.startsWith('/')) {
    try {
      const { data: signedData } = await adminClient.storage
        .from(ONLINE_STORE_STORAGE_BUCKET)
        .createSignedUrl(cleanPath, SIGNED_URL_TTL_SECONDS);
      const signed = sanitizeSafeHttpUrl(signedData?.signedUrl);
      if (signed) return signed;
    } catch {
      // Fall through to public URL or fallback
    }
    try {
      const { data: pubData } = adminClient.storage
        .from(ONLINE_STORE_STORAGE_BUCKET)
        .getPublicUrl(cleanPath);
      const pub = sanitizeSafeHttpUrl(pubData?.publicUrl);
      if (pub) return pub;
    } catch {
      // Fall through to fallback
    }
  }
  return sanitizeSafeHttpUrl(fallbackUrl);
}

async function resolveStoreBucketUrlsBatch(
  adminClient: SupabaseClient,
  storagePaths: Array<string | null | undefined>
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const uniquePaths = Array.from(
    new Set(
      storagePaths
        .map((p) => (typeof p === 'string' ? p.trim() : ''))
        .filter((p) => p.length > 0 && !p.includes('..') && !p.startsWith('/'))
    )
  );
  if (uniquePaths.length === 0) return result;

  try {
    const { data, error } = await adminClient.storage
      .from(ONLINE_STORE_STORAGE_BUCKET)
      .createSignedUrls(uniquePaths, SIGNED_URL_TTL_SECONDS);

    if (!error && Array.isArray(data)) {
      for (let i = 0; i < data.length; i++) {
        const entry = data[i] as { path?: string | null; signedUrl?: string | null } | null;
        const pathKey = (typeof entry?.path === 'string' && entry.path.trim()) || uniquePaths[i];
        const signed = sanitizeSafeHttpUrl(entry?.signedUrl);
        if (pathKey && signed) {
          result.set(pathKey, signed);
        }
      }
      return result;
    }
  } catch {
    // Fall back to per-path public URL lookup below
  }

  for (const pathKey of uniquePaths) {
    try {
      const { data: pubData } = adminClient.storage
        .from(ONLINE_STORE_STORAGE_BUCKET)
        .getPublicUrl(pathKey);
      const pub = sanitizeSafeHttpUrl(pubData?.publicUrl);
      if (pub) result.set(pathKey, pub);
    } catch {
      // Ignore fallback error
    }
  }
  return result;
}

async function resolveStoreAssetsUrls(
  adminClient: SupabaseClient,
  store: TenantOnlineStoreConfig,
  options?: { skipBanner?: boolean }
): Promise<TenantOnlineStoreConfig> {
  const safeLogoPath =
    store.logoStoragePath && isSafeOnlineStoreStoragePath(store.logoStoragePath, store.tenantId, store.id)
      ? store.logoStoragePath
      : null;
  const safeBannerPath =
    !options?.skipBanner &&
    store.bannerStoragePath &&
    isSafeOnlineStoreStoragePath(store.bannerStoragePath, store.tenantId, store.id)
      ? store.bannerStoragePath
      : null;

  const batchMap = await resolveStoreBucketUrlsBatch(adminClient, [safeLogoPath, safeBannerPath]);
  const logoUrl =
    (safeLogoPath && batchMap.get(safeLogoPath)) || sanitizeSafeHttpUrl(store.logoUrl);
  const bannerUrl = options?.skipBanner
    ? sanitizeSafeHttpUrl(store.bannerUrl)
    : (safeBannerPath && batchMap.get(safeBannerPath)) || sanitizeSafeHttpUrl(store.bannerUrl);

  return {
    ...store,
    logoUrl,
    bannerUrl,
  };
}

async function resolveTenantFallbackMainLogoUrl(
  adminClient: SupabaseClient,
  tenantId: string,
  tenantRowLogoUrl?: unknown
): Promise<string> {
  let candidate = '';
  try {
    // App.tsx menyimpan profil toko di app_settings.key = 'storeInfo' (branch_id IS NULL);
    // tetap dukung 'store_info' sebagai fallback kompatibilitas lama.
    const { data: settingsRows } = await adminClient
      .from('app_settings')
      .select('key, value, branch_id')
      .eq('tenant_id', tenantId)
      .in('key', ['storeInfo', 'store_info'])
      .limit(5);

    const rows = Array.isArray(settingsRows)
      ? (settingsRows as Array<{ key?: string; value?: Record<string, unknown>; branch_id?: string | null }>)
      : [];
    const preferred =
      rows.find((r) => r.key === 'storeInfo' && !r.branch_id) ||
      rows.find((r) => r.key === 'storeInfo') ||
      rows.find((r) => r.key === 'store_info');
    const val = preferred?.value;
    if (typeof val?.logoUrl === 'string' && val.logoUrl.trim()) {
      candidate = val.logoUrl.trim();
    }
  } catch {
    // Non-blocking fallback
  }
  if (!candidate && typeof tenantRowLogoUrl === 'string' && tenantRowLogoUrl.trim()) {
    candidate = tenantRowLogoUrl.trim();
  }
  if (!candidate) return '';

  if (candidate.startsWith('storage:')) {
    const storagePath = candidate.slice('storage:'.length).trim();
    if (storagePath && storagePath.startsWith(`${tenantId}/`) && !storagePath.includes('..')) {
      return resolveStoreLogoBucketUrl(adminClient, storagePath, '');
    }
    return '';
  }

  return sanitizeSafeHttpUrl(candidate);
}

function normalizeStoreRow(raw: Record<string, unknown>): TenantOnlineStoreConfig {
  return {
    id: String(raw.id || ''),
    tenantId: String(raw.tenant_id || ''),
    targetBranchId: String(raw.target_branch_id || ''),
    slug: String(raw.slug || '').trim().toLowerCase(),
    slugLocked: raw.slug_locked !== false,
    templateCode: String(raw.template_code || 'katalog-bersih').trim().toLowerCase(),
    themePreset: normalizeOnlineStoreThemePreset(raw.theme_preset),
    storeDisplayName: String(raw.store_display_name || '').trim(),
    tagline: String(raw.tagline || '').trim(),
    logoUrl: String(raw.logo_url || '').trim(),
    logoStoragePath: typeof raw.logo_storage_path === 'string' && raw.logo_storage_path.trim()
      ? raw.logo_storage_path.trim()
      : null,
    bannerUrl: String(raw.banner_url || '').trim(),
    bannerStoragePath: typeof raw.banner_storage_path === 'string' && raw.banner_storage_path.trim()
      ? raw.banner_storage_path.trim()
      : null,
    whatsappNumber: String(raw.whatsapp_number || '').trim(),
    pickupAddress: String(raw.pickup_address || '').trim(),
    openHours: String(raw.open_hours || '').trim(),
    isPublished: Boolean(raw.is_published),
    isOpen: raw.is_open !== false,
    closedMessage:
      String(raw.closed_message || '').trim() ||
      'Toko sedang tutup sementara. Silakan hubungi kami melalui WhatsApp.',
    allowPickup: raw.allow_pickup !== false,
    allowDelivery: raw.allow_delivery !== false,
    customerAccountsEnabled: raw.customer_accounts_enabled === true,
    checkoutNote: String(raw.checkout_note || '').trim(),
    updatedByEmail:
      typeof raw.updated_by_email === 'string' && raw.updated_by_email.trim()
        ? raw.updated_by_email.trim()
        : null,
    createdAt: typeof raw.created_at === 'string' ? raw.created_at : null,
    updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : null,
  };
}

function normalizeOrderRow(raw: Record<string, unknown>): OnlineStoreOrderRecord {
  const rawItems = Array.isArray(raw.items_snapshot) ? raw.items_snapshot : [];
  const items: OnlineStoreOrderItemSnapshot[] = rawItems
    .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
    .map((it) => ({
      productId: Number(it.productId || 0),
      productName: String(it.productName || ''),
      publicTitle: String(it.publicTitle || it.productName || ''),
      category: String(it.category || ''),
      unitType: String(it.unitType || 'Per Buah'),
      isAreaBased: Boolean(it.isAreaBased),
      qty: Number(it.qty || 1),
      lengthCm: it.lengthCm !== null && it.lengthCm !== undefined ? Number(it.lengthCm) : null,
      widthCm: it.widthCm !== null && it.widthCm !== undefined ? Number(it.widthCm) : null,
      finishingId: it.finishingId !== null && it.finishingId !== undefined ? Number(it.finishingId) : null,
      finishingName: String(it.finishingName || 'Tanpa Finishing'),
      finishingPrice: Number(it.finishingPrice || 0),
      unitPrice: Number(it.unitPrice || 0),
      lineSubtotal: Number(it.lineSubtotal || 0),
      itemDescription: String(it.itemDescription || it.description || ''),
      itemNote: String(it.itemNote || ''),
    }));

  const rawStatus = String(raw.status || 'pending_review');
  const status: OnlineStoreOrderStatus =
    rawStatus === 'confirmed' || rawStatus === 'converted_to_pos' || rawStatus === 'cancelled'
      ? rawStatus
      : 'pending_review';

  const rawPayMode = String(raw.payment_mode || 'whatsapp').trim().toLowerCase();
  const paymentMode: OnlineStorePaymentMode = rawPayMode === 'midtrans' ? 'midtrans' : 'whatsapp';

  const rawPayStatus = String(raw.payment_status || 'unpaid').trim().toLowerCase();
  const paymentStatus: OnlineStorePaymentStatus =
    rawPayStatus === 'pending' ||
    rawPayStatus === 'paid' ||
    rawPayStatus === 'failed' ||
    rawPayStatus === 'expired' ||
    rawPayStatus === 'cancelled'
      ? rawPayStatus
      : 'unpaid';

  const rawEnv = String(raw.midtrans_environment || '').trim().toLowerCase();
  const midtransEnvironment: TenantMidtransEnvironment | null =
    rawEnv === 'production' || rawEnv === 'sandbox' ? rawEnv : null;

  const estimatedTotal = Number(raw.estimated_total || 0);
  const principalAmount = Number(raw.principal_amount || 0) || estimatedTotal;
  const customerFeeAmount = Number(raw.customer_fee_amount || 0);
  const totalChargedAmount = Number(raw.total_charged_amount || 0) || principalAmount + customerFeeAmount;

  return {
    id: String(raw.id || ''),
    orderCode: String(raw.order_code || ''),
    tenantId: String(raw.tenant_id || ''),
    branchId: String(raw.branch_id || ''),
    storeId: String(raw.store_id || ''),
    storeSlugSnapshot: String(raw.store_slug_snapshot || ''),
    customerName: String(raw.customer_name || ''),
    customerPhone: String(raw.customer_phone || ''),
    deliveryMethod: raw.delivery_method === 'delivery' ? 'delivery' : 'pickup',
    deliveryAddress: String(raw.delivery_address || ''),
    designLink: String(raw.design_link || ''),
    generalNote: String(raw.general_note || ''),
    items,
    estimatedTotal,
    status,
    linkedPosOrderId:
      typeof raw.linked_pos_order_id === 'string' && raw.linked_pos_order_id.trim()
        ? raw.linked_pos_order_id.trim()
        : null,
    handledByEmail:
      typeof raw.handled_by_email === 'string' && raw.handled_by_email.trim()
        ? raw.handled_by_email.trim()
        : null,
    handledAt: typeof raw.handled_at === 'string' ? raw.handled_at : null,
    paymentMode,
    paymentStatus,
    paymentChannel:
      typeof raw.payment_channel === 'string' && raw.payment_channel.trim()
        ? raw.payment_channel.trim()
        : null,
    midtransEnvironment,
    midtransExternalOrderId:
      typeof raw.midtrans_external_order_id === 'string' && raw.midtrans_external_order_id.trim()
        ? raw.midtrans_external_order_id.trim()
        : null,
    midtransTransactionId:
      typeof raw.midtrans_transaction_id === 'string' && raw.midtrans_transaction_id.trim()
        ? raw.midtrans_transaction_id.trim()
        : null,
    midtransSnapToken:
      typeof raw.midtrans_snap_token === 'string' && raw.midtrans_snap_token.trim()
        ? raw.midtrans_snap_token.trim()
        : null,
    midtransRedirectUrl:
      typeof raw.midtrans_redirect_url === 'string' && raw.midtrans_redirect_url.trim()
        ? raw.midtrans_redirect_url.trim()
        : null,
    midtransClientKey:
      typeof raw.midtrans_client_key === 'string' && raw.midtrans_client_key.trim()
        ? raw.midtrans_client_key.trim()
        : null,
    principalAmount,
    customerFeeAmount,
    totalChargedAmount,
    paidAmount: Number(raw.paid_amount || 0),
    paidAt: typeof raw.paid_at === 'string' ? raw.paid_at : null,
    paymentExpiresAt: typeof raw.payment_expires_at === 'string' ? raw.payment_expires_at : null,
    posAutoCreatedAt: typeof raw.pos_auto_created_at === 'string' ? raw.pos_auto_created_at : null,
    posCustomerName:
      typeof raw.pos_customer_name === 'string' && raw.pos_customer_name.trim()
        ? raw.pos_customer_name.trim()
        : null,
    customerAccountId:
      typeof raw.customer_account_id === 'string' && raw.customer_account_id.trim()
        ? raw.customer_account_id.trim()
        : null,
    appliedPriceLevel: normalizeOnlineStoreCustomerPriceLevel(raw.applied_price_level),
    createdAt: String(raw.created_at || ''),
    updatedAt: String(raw.updated_at || ''),
  };
}

interface CachedOnlineStoreEntitlement {
  key: string;
  checkedAt: number;
  addonsSchemaNotReady: boolean;
  access: EffectiveAddonAccess;
}

const ONLINE_STORE_ENTITLEMENT_CACHE_TTL_MS = 60_000;
const ONLINE_STORE_ENTITLEMENT_STALE_FALLBACK_MS = 5 * 60_000;
const onlineStoreEntitlementCache = new Map<string, CachedOnlineStoreEntitlement>();

function isCachedAccessPastExpiry(access: EffectiveAddonAccess, nowMs: number): boolean {
  if (!access.canAccess) return false;
  const rawExpiry = access.effectiveExpiry || access.expiresAt;
  if (!rawExpiry) return false;
  const expiryMs = Date.parse(rawExpiry);
  return Number.isFinite(expiryMs) && expiryMs <= nowMs;
}

function buildEntitlementCacheKey(tenant: TenantSubscriptionSnapshot): string {
  return [
    tenant.id,
    String(tenant.status || '').trim().toLowerCase(),
    String(tenant.trial_ends_at ?? tenant.trialEndsAt ?? ''),
    String(tenant.current_period_end ?? tenant.currentPeriodEnd ?? ''),
  ].join('|');
}

export function clearTenantOnlineStoreAccessCache(tenantId?: string): void {
  if (!tenantId) {
    onlineStoreEntitlementCache.clear();
    return;
  }
  onlineStoreEntitlementCache.delete(tenantId);
}

export function primeTenantOnlineStoreAccessCache(
  tenant: TenantSubscriptionSnapshot,
  access: EffectiveAddonAccess,
  addonsSchemaNotReady = false
): void {
  onlineStoreEntitlementCache.set(tenant.id, {
    key: buildEntitlementCacheKey(tenant),
    checkedAt: Date.now(),
    addonsSchemaNotReady,
    access,
  });
}

export async function evaluateTenantOnlineStoreAccess(
  adminClient: SupabaseClient,
  tenant: TenantSubscriptionSnapshot,
  options?: { bypassCache?: boolean; allowStaleFallbackOnError?: boolean }
): Promise<{
  addonsSchemaNotReady: boolean;
  access: EffectiveAddonAccess;
}> {
  const cacheKey = buildEntitlementCacheKey(tenant);
  const nowMs = Date.now();
  const cached = onlineStoreEntitlementCache.get(tenant.id);

  if (
    !options?.bypassCache &&
    cached &&
    cached.key === cacheKey &&
    nowMs - cached.checkedAt < ONLINE_STORE_ENTITLEMENT_CACHE_TTL_MS &&
    !isCachedAccessPastExpiry(cached.access, nowMs)
  ) {
    return {
      addonsSchemaNotReady: cached.addonsSchemaNotReady,
      access: cached.access,
    };
  }

  try {
    const addonsRes = await loadTenantAddonsRows(adminClient, tenant.id);
    const access = evaluateAddonAccess({
      addonCode: 'online_store',
      tenant,
      record: addonsRes.records.online_store,
    });
    onlineStoreEntitlementCache.set(tenant.id, {
      key: cacheKey,
      checkedAt: nowMs,
      addonsSchemaNotReady: addonsRes.schemaNotReady,
      access,
    });
    return {
      addonsSchemaNotReady: addonsRes.schemaNotReady,
      access,
    };
  } catch (err) {
    if (
      options?.allowStaleFallbackOnError &&
      cached &&
      cached.key === cacheKey &&
      cached.access.canAccess &&
      nowMs - cached.checkedAt < ONLINE_STORE_ENTITLEMENT_STALE_FALLBACK_MS
    ) {
      return {
        addonsSchemaNotReady: cached.addonsSchemaNotReady,
        access: cached.access,
      };
    }
    throw err;
  }
}

export async function listOnlineStoreTemplates(
  adminClient: SupabaseClient,
  options?: { includeInactive?: boolean; includeCounts?: boolean }
): Promise<{
  schemaNotReady: boolean;
  templates: OnlineStoreTemplateMeta[];
}> {
  let query = adminClient
    .from('online_store_templates')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('code', { ascending: true });

  if (!options?.includeInactive) {
    query = query.eq('is_active', true);
  }

  const { data, error } = await query;
  if (error) {
    if (isMissingOnlineStoreSchemaError(error)) {
      return {
        schemaNotReady: true,
        templates: BUILTIN_ONLINE_STORE_TEMPLATES.map((t) => ({ ...t })),
      };
    }
    throw error;
  }

  const countMap = new Map<string, number>();
  if (options?.includeCounts) {
    const { data: storesData, error: storesErr } = await adminClient
      .from('tenant_online_stores')
      .select('template_code');
    if (!storesErr && Array.isArray(storesData)) {
      for (const row of storesData) {
        const code = String((row as Record<string, unknown>).template_code || '').trim().toLowerCase();
        if (code) countMap.set(code, (countMap.get(code) || 0) + 1);
      }
    }
  }

  const rows = (data || []).map((r) =>
    normalizeTemplateRow(
      r as Record<string, unknown>,
      options?.includeCounts
        ? countMap.get(String((r as Record<string, unknown>).code || '').trim().toLowerCase()) || 0
        : undefined
    )
  );

  return {
    schemaNotReady: false,
    templates: rows.length > 0 ? rows : BUILTIN_ONLINE_STORE_TEMPLATES.map((t) => ({ ...t })),
  };
}

export async function upsertSuperAdminOnlineStoreTemplate(params: {
  adminClient: SupabaseClient;
  code: string;
  patch: Record<string, unknown>;
}): Promise<
  | { ok: true; template: OnlineStoreTemplateMeta }
  | { ok: false; status: number; error: string }
> {
  const cleanCode = String(params.code || '').trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cleanCode) || cleanCode.length < 3 || cleanCode.length > 48) {
    return {
      ok: false,
      status: 400,
      error: 'Kode template harus huruf kecil/angka/tanda hubung (3–48 karakter).',
    };
  }

  const { data: existing, error: fetchErr } = await params.adminClient
    .from('online_store_templates')
    .select('*')
    .eq('code', cleanCode)
    .maybeSingle();

  if (fetchErr) {
    if (isMissingOnlineStoreSchemaError(fetchErr)) {
      return {
        ok: false,
        status: 503,
        error:
          'Tabel Online Store belum tersedia. Jalankan migrasi supabase_stage3_26_online_store_addon.sql terlebih dahulu.',
      };
    }
    return { ok: false, status: 500, error: fetchErr.message };
  }

  const base = existing ? (existing as Record<string, unknown>) : null;
  const nextName =
    typeof params.patch.name === 'string' && params.patch.name.trim()
      ? sanitizePlainText(params.patch.name, 80)
      : String(base?.name || cleanCode);
  const nextDescription =
    typeof params.patch.description === 'string'
      ? sanitizePlainText(params.patch.description, 260)
      : String(base?.description || '');
  const nextCategory =
    typeof params.patch.category === 'string' && params.patch.category.trim()
      ? sanitizePlainText(params.patch.category, 40).toLowerCase()
      : String(base?.category || 'general');
  const nextVersion =
    typeof params.patch.version === 'string' && params.patch.version.trim()
      ? sanitizePlainText(params.patch.version, 24)
      : String(base?.version || '1.0.0');
  const nextIsActive =
    typeof params.patch.isActive === 'boolean'
      ? params.patch.isActive
      : base
        ? base.is_active !== false
        : true;
  const nextSortOrder =
    params.patch.sortOrder !== undefined && Number.isFinite(Number(params.patch.sortOrder))
      ? Math.max(0, Math.min(9999, Math.trunc(Number(params.patch.sortOrder))))
      : Number(base?.sort_order ?? 100);

  const payload = {
    code: cleanCode,
    name: nextName,
    description: nextDescription,
    category: nextCategory,
    version: nextVersion,
    is_active: nextIsActive,
    sort_order: nextSortOrder,
    supported_presets: Array.isArray(params.patch.supportedPresets)
      ? params.patch.supportedPresets.map((p) => normalizeOnlineStoreThemePreset(p))
      : base?.supported_presets || ['slate', 'emerald', 'cobalt', 'crimson', 'amber', 'plum'],
    updated_at: new Date().toISOString(),
  };

  const { data: saved, error: upsertErr } = await params.adminClient
    .from('online_store_templates')
    .upsert(payload, { onConflict: 'code' })
    .select('*')
    .single();

  if (upsertErr || !saved) {
    return {
      ok: false,
      status: 500,
      error: upsertErr?.message || 'Gagal menyimpan katalog template resmi.',
    };
  }

  return {
    ok: true,
    template: normalizeTemplateRow(saved as Record<string, unknown>),
  };
}

export async function listSuperAdminOnlineStoresOverview(
  adminClient: SupabaseClient
): Promise<{
  schemaNotReady: boolean;
  stores: Array<{
    id: string;
    tenantId: string;
    tenantName: string;
    slug: string;
    templateCode: string;
    themePreset: OnlineStoreThemePresetId;
    isPublished: boolean;
    isOpen: boolean;
    updatedAt: string | null;
  }>;
}> {
  const { data, error } = await adminClient
    .from('tenant_online_stores')
    .select('id, tenant_id, slug, template_code, theme_preset, is_published, is_open, updated_at, tenants(name)')
    .order('updated_at', { ascending: false })
    .limit(250);

  if (error) {
    if (isMissingOnlineStoreSchemaError(error)) {
      return { schemaNotReady: true, stores: [] };
    }
    throw error;
  }

  const stores = (data || []).map((row) => {
    const r = row as Record<string, unknown>;
    const tenantJoin = r.tenants as { name?: string } | Array<{ name?: string }> | null | undefined;
    const tenantName = Array.isArray(tenantJoin)
      ? String(tenantJoin[0]?.name || '')
      : String(tenantJoin?.name || '');
    return {
      id: String(r.id || ''),
      tenantId: String(r.tenant_id || ''),
      tenantName,
      slug: String(r.slug || ''),
      templateCode: String(r.template_code || 'katalog-bersih'),
      themePreset: normalizeOnlineStoreThemePreset(r.theme_preset),
      isPublished: Boolean(r.is_published),
      isOpen: r.is_open !== false,
      updatedAt: typeof r.updated_at === 'string' ? r.updated_at : null,
    };
  });

  return { schemaNotReady: false, stores };
}

export async function generateUniqueOnlineStoreSlug(
  adminClient: SupabaseClient,
  rawName: string
): Promise<string> {
  const prefix = normalizeOnlineStorePrefix(rawName);
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const candidate = `${prefix}-${generateRandomSuffix(4)}`.toLowerCase();
    const { data, error } = await adminClient
      .from('tenant_online_stores')
      .select('id')
      .ilike('slug', candidate)
      .limit(1);
    if (error && !isMissingOnlineStoreSchemaError(error)) {
      throw error;
    }
    if (!data || data.length === 0) {
      return candidate;
    }
  }
  return `toko-${generateRandomSuffix(6)}-${generateRandomSuffix(4)}`.toLowerCase();
}

export async function getTenantOnlineStoreBundle(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot & { name?: string | null };
  branchId?: string | null;
  includeTemplatesAndBranches?: boolean;
  fresh?: boolean;
}): Promise<{
  schemaNotReady: boolean;
  addonAccess: EffectiveAddonAccess;
  store: TenantOnlineStoreConfig | null;
  templates: OnlineStoreTemplateMeta[];
  branches: Array<{
    id: string;
    name: string;
    code: string;
    isDefault: boolean;
    isActive: boolean;
    address: string;
    phone: string;
  }>;
  publishedProductCount: number;
  pendingOrdersCount: number;
  paidUnconfirmedCount: number;
  pendingCustomerAccountsCount: number;
}> {
  const includeExtras = params.includeTemplatesAndBranches !== false;
  const forceFresh = Boolean(params.fresh);

  const [entitlementRes, templatesRes, branchesRes, storeRes] = await Promise.all([
    evaluateTenantOnlineStoreAccess(params.adminClient, params.tenant, {
      bypassCache: forceFresh,
      allowStaleFallbackOnError: !forceFresh && !includeExtras,
    }),
    includeExtras
      ? listOnlineStoreTemplates(params.adminClient, { includeInactive: false })
      : Promise.resolve({ schemaNotReady: false, templates: [] as OnlineStoreTemplateMeta[] }),
    includeExtras
      ? params.adminClient
          .from('branches')
          .select('id, name, code, is_default, is_active, address, phone')
          .eq('tenant_id', params.tenant.id)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true })
      : Promise.resolve({ data: [] as unknown[], error: null }),
    params.adminClient
      .from('tenant_online_stores')
      .select('*')
      .eq('tenant_id', params.tenant.id)
      .maybeSingle(),
  ]);

  const branches = (branchesRes.data || []).map((b) => {
    const row = b as Record<string, unknown>;
    return {
      id: String(row.id || ''),
      name: String(row.name || 'Cabang'),
      code: String(row.code || ''),
      isDefault: Boolean(row.is_default),
      isActive: row.is_active !== false,
      address: String(row.address || ''),
      phone: String(row.phone || ''),
    };
  });

  if (storeRes.error) {
    if (isMissingOnlineStoreSchemaError(storeRes.error)) {
      return {
        schemaNotReady: true,
        addonAccess: entitlementRes.access,
        store: null,
        templates: templatesRes.templates,
        branches,
        publishedProductCount: 0,
        pendingOrdersCount: 0,
        paidUnconfirmedCount: 0,
        pendingCustomerAccountsCount: 0,
      };
    }
    throw storeRes.error;
  }

  const rawStore = storeRes.data
    ? normalizeStoreRow(storeRes.data as Record<string, unknown>)
    : null;

  let store: TenantOnlineStoreConfig | null = null;
  let publishedProductCount = 0;
  let pendingOrdersCount = 0;
  let paidUnconfirmedCount = 0;
  let pendingCustomerAccountsCount = 0;

  if (rawStore) {
    const buildOrderCountQuery = () => {
      let q = params.adminClient
        .from('online_store_orders')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', params.tenant.id);
      if (params.branchId) {
        q = q.eq('branch_id', params.branchId);
      }
      return q;
    };

    const [
      resolvedStore,
      prodCountRes,
      unconvertedActionRes,
      paidUnconfirmedRes,
      pendingCustAccRes,
    ] = await Promise.all([
      resolveStoreAssetsUrls(params.adminClient, rawStore, { skipBanner: !includeExtras }),
      params.adminClient
        .from('tenant_online_store_products')
        .select('id', { count: 'exact', head: true })
        .eq('store_id', rawStore.id)
        .eq('is_published', true),
      buildOrderCountQuery()
        .neq('status', 'cancelled')
        .neq('status', 'converted_to_pos')
        .neq('payment_status', 'paid')
        .is('linked_pos_order_id', null),
      buildOrderCountQuery()
        .eq('status', 'converted_to_pos')
        .eq('payment_status', 'paid')
        .not('linked_pos_order_id', 'is', null)
        .is('handled_at', null),
      params.adminClient
        .from('online_store_customer_accounts')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', params.tenant.id)
        .eq('branch_id', rawStore.targetBranchId)
        .eq('status', 'pending'),
    ]);

    store = resolvedStore;
    publishedProductCount = prodCountRes.count || 0;
    if (!pendingCustAccRes.error) {
      pendingCustomerAccountsCount = Number(pendingCustAccRes.count || 0);
    }
    if (
      unconvertedActionRes.error &&
      isMissingOnlineStorePaymentColumnsError(unconvertedActionRes.error)
    ) {
      const legacyPendingRes = await buildOrderCountQuery()
        .neq('status', 'cancelled')
        .neq('status', 'converted_to_pos')
        .is('linked_pos_order_id', null);
      pendingOrdersCount = legacyPendingRes.count || 0;
      paidUnconfirmedCount = 0;
    } else {
      const unconvertedCount = Number(unconvertedActionRes.count || 0);
      paidUnconfirmedCount = paidUnconfirmedRes.error ? 0 : Number(paidUnconfirmedRes.count || 0);
      pendingOrdersCount = unconvertedCount + paidUnconfirmedCount;
    }
  }

  return {
    schemaNotReady: templatesRes.schemaNotReady,
    addonAccess: entitlementRes.access,
    store,
    templates: templatesRes.templates,
    branches,
    publishedProductCount,
    pendingOrdersCount,
    paidUnconfirmedCount,
    pendingCustomerAccountsCount,
  };
}

export async function initializeTenantOnlineStore(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot & { name?: string | null };
  targetBranchId?: string | null;
  actorUserId: string;
  actorEmail: string;
}): Promise<
  | { ok: true; store: TenantOnlineStoreConfig; created: boolean }
  | { ok: false; status: number; error: string }
> {
  const entitlement = await evaluateTenantOnlineStoreAccess(params.adminClient, params.tenant);
  if (!entitlement.access.canAccess) {
    return {
      ok: false,
      status: 403,
      error:
        entitlement.access.lockMessage ||
        'Add-on Online Store belum aktif untuk workspace ini.',
    };
  }

  const { data: existing, error: existingErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('*')
    .eq('tenant_id', params.tenant.id)
    .maybeSingle();

  if (existingErr) {
    if (isMissingOnlineStoreSchemaError(existingErr)) {
      return {
        ok: false,
        status: 503,
        error:
          'Skema Online Store belum dijalankan. Jalankan migrasi supabase_stage3_26_online_store_addon.sql di Supabase SQL Editor.',
      };
    }
    return { ok: false, status: 500, error: existingErr.message };
  }

  if (existing) {
    return {
      ok: true,
      store: normalizeStoreRow(existing as Record<string, unknown>),
      created: false,
    };
  }

  const { data: branchesData } = await params.adminClient
    .from('branches')
    .select('id, name, is_default, address, phone')
    .eq('tenant_id', params.tenant.id)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: true });

  const branches = (branchesData || []) as Array<Record<string, unknown>>;
  if (branches.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'Cabang workspace belum ditemukan. Pastikan minimal 1 cabang tersedia.',
    };
  }

  const selectedBranch =
    (params.targetBranchId
      ? branches.find((b) => String(b.id) === String(params.targetBranchId))
      : null) || branches[0];

  const { data: storeInfoRow } = await params.adminClient
    .from('app_settings')
    .select('value')
    .eq('tenant_id', params.tenant.id)
    .is('branch_id', null)
    .eq('key', 'storeInfo')
    .maybeSingle();

  const storeInfo =
    storeInfoRow?.value && typeof storeInfoRow.value === 'object'
      ? (storeInfoRow.value as Record<string, unknown>)
      : {};

  const displayName = sanitizePlainText(
    storeInfo.name || params.tenant.name || 'Toko Percetakan',
    80
  );
  const slug = await generateUniqueOnlineStoreSlug(params.adminClient, displayName);
  const waRaw = String(selectedBranch.phone || storeInfo.phone || '');
  const addressRaw = String(selectedBranch.address || storeInfo.address || '');
  const logoRaw = sanitizeSafeHttpUrl(storeInfo.logoUrl || '');

  const insertPayload = {
    tenant_id: params.tenant.id,
    target_branch_id: String(selectedBranch.id),
    slug,
    slug_locked: true,
    template_code: 'katalog-bersih',
    theme_preset: 'slate',
    store_display_name: displayName,
    tagline: sanitizePlainText(storeInfo.slogan || 'Pesan cetak mudah, cepat, dan transparan.', 120),
    logo_url: logoRaw || null,
    whatsapp_number: normalizeWhatsappNumber(waRaw),
    pickup_address: sanitizePlainText(addressRaw, 220),
    open_hours: sanitizePlainText(storeInfo.openHours || 'Senin–Sabtu, 08.00–17.00', 80),
    is_published: false,
    is_open: true,
    closed_message: 'Toko sedang tutup sementara. Silakan hubungi kami melalui WhatsApp.',
    allow_pickup: true,
    allow_delivery: true,
    checkout_note: 'Estimasi harga dapat disesuaikan setelah tim kami memeriksa file desain Anda.',
    updated_by_user_id: params.actorUserId,
    updated_by_email: params.actorEmail,
  };

  const { data: created, error: insertErr } = await params.adminClient
    .from('tenant_online_stores')
    .insert(insertPayload)
    .select('*')
    .single();

  if (insertErr || !created) {
    return {
      ok: false,
      status: 500,
      error: insertErr?.message || 'Gagal menginisialisasi toko online.',
    };
  }

  return {
    ok: true,
    store: normalizeStoreRow(created as Record<string, unknown>),
    created: true,
  };
}

export async function saveTenantOnlineStoreConfig(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot & { name?: string | null };
  patch: Record<string, unknown>;
  actorUserId: string;
  actorEmail: string;
}): Promise<
  | { ok: true; store: TenantOnlineStoreConfig }
  | { ok: false; status: number; error: string }
> {
  const entitlement = await evaluateTenantOnlineStoreAccess(params.adminClient, params.tenant);
  if (!entitlement.access.canAccess) {
    return {
      ok: false,
      status: 403,
      error:
        entitlement.access.lockMessage ||
        'Add-on Online Store sedang tidak aktif untuk workspace ini.',
    };
  }

  const { data: existingRow, error: fetchErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('*')
    .eq('tenant_id', params.tenant.id)
    .maybeSingle();

  if (fetchErr) {
    if (isMissingOnlineStoreSchemaError(fetchErr)) {
      return {
        ok: false,
        status: 503,
        error: 'Skema Online Store belum dijalankan di Supabase.',
      };
    }
    return { ok: false, status: 500, error: fetchErr.message };
  }

  if (!existingRow) {
    return {
      ok: false,
      status: 404,
      error: 'Toko online belum diinisialisasi. Buat link toko terlebih dahulu.',
    };
  }

  const current = normalizeStoreRow(existingRow as Record<string, unknown>);
  const updatePayload: Record<string, unknown> = {
    updated_by_user_id: params.actorUserId,
    updated_by_email: params.actorEmail,
    updated_at: new Date().toISOString(),
  };

  if (typeof params.patch.targetBranchId === 'string' && params.patch.targetBranchId.trim()) {
    const branchId = params.patch.targetBranchId.trim();
    const { data: branchRow } = await params.adminClient
      .from('branches')
      .select('id')
      .eq('id', branchId)
      .eq('tenant_id', params.tenant.id)
      .maybeSingle();
    if (!branchRow) {
      return { ok: false, status: 400, error: 'Cabang sumber katalog tidak ditemukan.' };
    }
    updatePayload.target_branch_id = branchId;
  }

  if (typeof params.patch.templateCode === 'string' && params.patch.templateCode.trim()) {
    const code = params.patch.templateCode.trim().toLowerCase();
    const { data: tplRow } = await params.adminClient
      .from('online_store_templates')
      .select('code, is_active')
      .eq('code', code)
      .maybeSingle();
    if (!tplRow || (tplRow.is_active === false && code !== current.templateCode)) {
      return {
        ok: false,
        status: 400,
        error: 'Template resmi yang dipilih tidak tersedia atau sedang nonaktif.',
      };
    }
    updatePayload.template_code = code;
  }

  if (params.patch.themePreset !== undefined) {
    updatePayload.theme_preset = normalizeOnlineStoreThemePreset(params.patch.themePreset);
  }
  if (typeof params.patch.storeDisplayName === 'string') {
    const clean = sanitizePlainText(params.patch.storeDisplayName, 80);
    if (!clean) {
      return { ok: false, status: 400, error: 'Nama tampilan toko online tidak boleh kosong.' };
    }
    updatePayload.store_display_name = clean;
  }
  if (typeof params.patch.tagline === 'string') {
    updatePayload.tagline = sanitizePlainText(params.patch.tagline, 140);
  }
  if (typeof params.patch.whatsappNumber === 'string') {
    const normWa = normalizeWhatsappNumber(params.patch.whatsappNumber);
    if (normWa && (normWa.length < 10 || normWa.length > 16)) {
      return { ok: false, status: 400, error: 'Nomor WhatsApp toko harus 10–16 digit.' };
    }
    updatePayload.whatsapp_number = normWa;
  }
  if (typeof params.patch.pickupAddress === 'string') {
    updatePayload.pickup_address = sanitizePlainText(params.patch.pickupAddress, 240);
  }
  if (typeof params.patch.openHours === 'string') {
    updatePayload.open_hours = sanitizePlainText(params.patch.openHours, 100);
  }
  if (typeof params.patch.isPublished === 'boolean') {
    updatePayload.is_published = params.patch.isPublished;
  }
  if (typeof params.patch.isOpen === 'boolean') {
    updatePayload.is_open = params.patch.isOpen;
  }
  if (typeof params.patch.closedMessage === 'string') {
    updatePayload.closed_message = sanitizePlainText(params.patch.closedMessage, 220);
  }
  if (typeof params.patch.allowPickup === 'boolean') {
    updatePayload.allow_pickup = params.patch.allowPickup;
  }
  if (typeof params.patch.allowDelivery === 'boolean') {
    updatePayload.allow_delivery = params.patch.allowDelivery;
  }
  if (typeof params.patch.customerAccountsEnabled === 'boolean') {
    updatePayload.customer_accounts_enabled = params.patch.customerAccountsEnabled;
  }
  if (typeof params.patch.checkoutNote === 'string') {
    updatePayload.checkout_note = sanitizePlainText(params.patch.checkoutNote, 260);
  }

  const pathsToDeleteIfUnused: string[] = [];

  if (params.patch.logoUrl === '' || params.patch.logoUrl === null) {
    updatePayload.logo_url = null;
    updatePayload.logo_storage_path = null;
    if (params.patch.deletePreviousLogoFile === true && current.logoStoragePath) {
      pathsToDeleteIfUnused.push(current.logoStoragePath);
    }
  } else {
    const incomingLogoPath =
      typeof params.patch.logoStoragePath === 'string' &&
      isSafeOnlineStoreStoragePath(params.patch.logoStoragePath, params.tenant.id, current.id)
        ? params.patch.logoStoragePath.trim()
        : null;
    const safeLogo = typeof params.patch.logoUrl === 'string' ? sanitizeSafeHttpUrl(params.patch.logoUrl) : '';
    if (incomingLogoPath) {
      updatePayload.logo_storage_path = incomingLogoPath;
      updatePayload.logo_url =
        safeLogo || (await resolveStoreLogoBucketUrl(params.adminClient, incomingLogoPath, '')) || null;
      if (
        params.patch.deletePreviousLogoFile === true &&
        current.logoStoragePath &&
        current.logoStoragePath !== incomingLogoPath
      ) {
        pathsToDeleteIfUnused.push(current.logoStoragePath);
      }
    } else if (safeLogo) {
      updatePayload.logo_url = safeLogo;
    }
  }

  if (params.patch.bannerUrl === '' || params.patch.bannerUrl === null) {
    updatePayload.banner_url = null;
    updatePayload.banner_storage_path = null;
    if (params.patch.deletePreviousBannerFile === true && current.bannerStoragePath) {
      pathsToDeleteIfUnused.push(current.bannerStoragePath);
    }
  } else {
    const incomingBannerPath =
      typeof params.patch.bannerStoragePath === 'string' &&
      isSafeOnlineStoreStoragePath(params.patch.bannerStoragePath, params.tenant.id, current.id)
        ? params.patch.bannerStoragePath.trim()
        : null;
    const safeBanner =
      typeof params.patch.bannerUrl === 'string' ? sanitizeSafeHttpUrl(params.patch.bannerUrl) : '';
    if (incomingBannerPath) {
      updatePayload.banner_storage_path = incomingBannerPath;
      updatePayload.banner_url =
        safeBanner || (await resolveStoreLogoBucketUrl(params.adminClient, incomingBannerPath, '')) || null;
      if (
        params.patch.deletePreviousBannerFile === true &&
        current.bannerStoragePath &&
        current.bannerStoragePath !== incomingBannerPath
      ) {
        pathsToDeleteIfUnused.push(current.bannerStoragePath);
      }
    } else if (safeBanner) {
      updatePayload.banner_url = safeBanner;
    }
  }

  const nextAllowPickup =
    typeof updatePayload.allow_pickup === 'boolean'
      ? (updatePayload.allow_pickup as boolean)
      : current.allowPickup;
  const nextAllowDelivery =
    typeof updatePayload.allow_delivery === 'boolean'
      ? (updatePayload.allow_delivery as boolean)
      : current.allowDelivery;
  if (!nextAllowPickup && !nextAllowDelivery) {
    return {
      ok: false,
      status: 400,
      error: 'Minimal satu metode pengambilan (Ambil di Workshop atau Kirim Kurir) harus aktif.',
    };
  }

  let { data: saved, error: updateErr } = await params.adminClient
    .from('tenant_online_stores')
    .update(updatePayload)
    .eq('id', current.id)
    .eq('tenant_id', params.tenant.id)
    .select('*')
    .single();

  if (updateErr && isMissingCustomerAccountsSchemaError(updateErr)) {
    if (params.patch.customerAccountsEnabled === true) {
      return {
        ok: false,
        status: 503,
        error:
          'Skema Akun Pelanggan Online Store belum dijalankan di Supabase. Jalankan migrasi supabase_stage3_31_online_store_customer_accounts.sql terlebih dahulu.',
      };
    }
    const fallbackPayload = { ...updatePayload };
    delete fallbackPayload.customer_accounts_enabled;
    const retry = await params.adminClient
      .from('tenant_online_stores')
      .update(fallbackPayload)
      .eq('id', current.id)
      .eq('tenant_id', params.tenant.id)
      .select('*')
      .single();
    saved = retry.data;
    updateErr = retry.error;
  }

  if (updateErr || !saved) {
    return {
      ok: false,
      status: 500,
      error: updateErr?.message || 'Gagal menyimpan pengaturan toko online.',
    };
  }

  // Hapus file storage lama secara aman hanya jika diminta & tidak dipakai di tempat lain
  for (const oldPath of pathsToDeleteIfUnused) {
    try {
      await deleteTenantOnlineStoreAsset({
        adminClient: params.adminClient,
        tenant: params.tenant,
        storagePath: oldPath,
        skipEntitlementCheck: true,
      });
    } catch {
      // Non-blocking cleanup
    }
  }

  const normalizedSaved = normalizeStoreRow(saved as Record<string, unknown>);
  const resolvedSaved = await resolveStoreAssetsUrls(params.adminClient, normalizedSaved);

  return {
    ok: true,
    store: resolvedSaved,
  };
}

export async function uploadTenantOnlineStoreAsset(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  assetKind: 'logo' | 'banner' | 'product' | 'card_front' | 'card_back';
  dataUrl: string;
  productId?: number | null;
}): Promise<
  | { ok: true; publicUrl: string; storagePath: string }
  | { ok: false; status: number; error: string }
> {
  const entitlement = await evaluateTenantOnlineStoreAccess(params.adminClient, params.tenant);
  if (!entitlement.access.canAccess) {
    return {
      ok: false,
      status: 403,
      error: entitlement.access.lockMessage || 'Add-on Online Store tidak aktif.',
    };
  }

  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('id')
    .eq('tenant_id', params.tenant.id)
    .maybeSingle();

  if (storeErr || !storeRow) {
    return { ok: false, status: 404, error: 'Inisialisasi toko online terlebih dahulu.' };
  }

  const match = String(params.dataUrl || '').match(
    /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/
  );
  if (!match) {
    return {
      ok: false,
      status: 400,
      error: 'Format gambar harus WEBP, JPG, atau PNG yang valid (SVG tidak diperbolehkan).',
    };
  }

  const mime = match[1];
  const buffer = Buffer.from(match[2], 'base64');
  const maxBytes =
    params.assetKind === 'card_front' || params.assetKind === 'card_back'
      ? ONLINE_STORE_MAX_MEMBER_CARD_BG_BYTES
      : params.assetKind === 'banner'
        ? ONLINE_STORE_MAX_BANNER_BYTES
        : params.assetKind === 'logo'
          ? ONLINE_STORE_MAX_LOGO_BYTES
          : ONLINE_STORE_MAX_PRODUCT_IMAGE_BYTES;

  if (buffer.byteLength === 0 || buffer.byteLength > maxBytes) {
    return {
      ok: false,
      status: 400,
      error: `Ukuran gambar terlalu besar (maks. ${Math.round(maxBytes / 1024)} KB agar halaman toko tetap ringan).`,
    };
  }

  const ext = mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : 'jpg';
  const storeId = String((storeRow as Record<string, unknown>).id);
  const subFolder =
    params.assetKind === 'product' && params.productId && Number.isFinite(params.productId)
      ? `products/${Math.trunc(params.productId)}`
      : params.assetKind;
  const fileName = `${Date.now()}-${generateRandomSuffix(6)}.${ext}`;
  const storagePath = `${params.tenant.id}/online-store/${storeId}/${subFolder}/${fileName}`;

  if (!isSafeOnlineStoreStoragePath(storagePath, params.tenant.id, storeId)) {
    return { ok: false, status: 400, error: 'Path penyimpanan tidak valid.' };
  }

  const { error: uploadErr } = await params.adminClient.storage
    .from(ONLINE_STORE_STORAGE_BUCKET)
    .upload(storagePath, buffer, {
      contentType: mime,
      upsert: true,
      cacheControl: '31536000',
    });

  if (uploadErr) {
    return {
      ok: false,
      status: 500,
      error: `Gagal mengunggah gambar: ${uploadErr.message}`,
    };
  }

  const resolvedUrl = await resolveStoreLogoBucketUrl(params.adminClient, storagePath, '');
  if (!resolvedUrl) {
    return {
      ok: false,
      status: 500,
      error: 'Gambar berhasil diunggah tetapi tautan gambar tidak dapat dibuat.',
    };
  }

  return {
    ok: true,
    publicUrl: resolvedUrl,
    storagePath,
  };
}

async function collectOnlineStoreAssetReferences(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  storeId: string;
}): Promise<Map<string, string[]>> {
  const usageMap = new Map<string, string[]>();
  const addRef = (pathVal: unknown, label: string) => {
    const clean = typeof pathVal === 'string' ? pathVal.trim() : '';
    if (!clean) return;
    const list = usageMap.get(clean) || [];
    if (!list.includes(label)) list.push(label);
    usageMap.set(clean, list);
  };

  const [storeRes, prodRes, cardCfg] = await Promise.all([
    params.adminClient
      .from('tenant_online_stores')
      .select('logo_storage_path, banner_storage_path')
      .eq('id', params.storeId)
      .eq('tenant_id', params.tenantId)
      .maybeSingle(),
    params.adminClient
      .from('tenant_online_store_products')
      .select('product_id, public_title, image_storage_path')
      .eq('store_id', params.storeId)
      .eq('tenant_id', params.tenantId),
    loadRawMemberCardConfigFromStorage(params.adminClient, params.tenantId, params.storeId).catch(
      () => DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG
    ),
  ]);

  if (storeRes.data) {
    const s = storeRes.data as Record<string, unknown>;
    addRef(s.logo_storage_path, 'Logo Toko Online');
    addRef(s.banner_storage_path, 'Banner Toko Online');
  }
  if (cardCfg.frontBgStoragePath) {
    addRef(cardCfg.frontBgStoragePath, 'Background Depan Kartu Member');
  }
  if (cardCfg.backBgStoragePath) {
    addRef(cardCfg.backBgStoragePath, 'Background Belakang Kartu Member');
  }
  for (const row of (prodRes.data || []) as Array<Record<string, unknown>>) {
    const title = String(row.public_title || '').trim() || `Produk #${row.product_id}`;
    addRef(row.image_storage_path, `Produk: ${title}`);
  }
  return usageMap;
}

export async function listTenantOnlineStoreAssets(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
}): Promise<
  | { ok: true; storeId: string; assets: OnlineStoreStorageAssetItem[] }
  | { ok: false; status: number; error: string }
> {
  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('id')
    .eq('tenant_id', params.tenant.id)
    .maybeSingle();

  if (storeErr || !storeRow) {
    return { ok: false, status: 404, error: 'Toko online belum diinisialisasi.' };
  }

  const storeId = String((storeRow as Record<string, unknown>).id);
  const basePrefix = `${params.tenant.id}/online-store/${storeId}`;
  const usageMap = await collectOnlineStoreAssetReferences({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    storeId,
  });

  type RawListedEntry = {
    storagePath: string;
    fileName: string;
    assetCategory: OnlineStoreAssetCategory;
    sizeBytes: number;
    createdAt: string | null;
    updatedAt: string | null;
  };
  const collected: RawListedEntry[] = [];

  const listFolderFiles = async (folderPath: string, category: OnlineStoreAssetCategory) => {
    const { data, error } = await params.adminClient.storage
      .from(ONLINE_STORE_STORAGE_BUCKET)
      .list(folderPath, { limit: 100, sortBy: { column: 'created_at', order: 'desc' } });
    if (error || !Array.isArray(data)) return;
    for (const entry of data) {
      const name = String(entry.name || '').trim();
      if (!name || name === '.emptyFolderPlaceholder') continue;
      // File object in Supabase Storage has metadata or id
      const isFile = Boolean(entry.id || entry.metadata);
      if (!isFile) continue;
      const fullPath = `${folderPath}/${name}`;
      if (!isSafeOnlineStoreStoragePath(fullPath, params.tenant.id, storeId)) continue;
      const meta = (entry.metadata || {}) as Record<string, unknown>;
      collected.push({
        storagePath: fullPath,
        fileName: name,
        assetCategory: category,
        sizeBytes: Number(meta.size || 0),
        createdAt: typeof entry.created_at === 'string' ? entry.created_at : null,
        updatedAt: typeof entry.updated_at === 'string' ? entry.updated_at : null,
      });
    }
  };

  await Promise.all([
    listFolderFiles(`${basePrefix}/logo`, 'logo'),
    listFolderFiles(`${basePrefix}/banner`, 'banner'),
    listFolderFiles(`${basePrefix}/card_front`, 'card_front'),
    listFolderFiles(`${basePrefix}/card_back`, 'card_back'),
    (async () => {
      const { data: prodFolders } = await params.adminClient.storage
        .from(ONLINE_STORE_STORAGE_BUCKET)
        .list(`${basePrefix}/products`, { limit: 100 });
      if (!Array.isArray(prodFolders)) return;
      await Promise.all(
        prodFolders.map(async (entry) => {
          const name = String(entry.name || '').trim();
          if (!name || name === '.emptyFolderPlaceholder') return;
          const isFile = Boolean(entry.id || entry.metadata);
          if (isFile) {
            const fullPath = `${basePrefix}/products/${name}`;
            if (isSafeOnlineStoreStoragePath(fullPath, params.tenant.id, storeId)) {
              const meta = (entry.metadata || {}) as Record<string, unknown>;
              collected.push({
                storagePath: fullPath,
                fileName: name,
                assetCategory: 'product',
                sizeBytes: Number(meta.size || 0),
                createdAt: typeof entry.created_at === 'string' ? entry.created_at : null,
                updatedAt: typeof entry.updated_at === 'string' ? entry.updated_at : null,
              });
            }
          } else {
            await listFolderFiles(`${basePrefix}/products/${name}`, 'product');
          }
        })
      );
    })(),
  ]);

  const assets: OnlineStoreStorageAssetItem[] = await Promise.all(
    collected.slice(0, 120).map(async (item) => {
      const signedUrl = await resolveStoreLogoBucketUrl(params.adminClient, item.storagePath, '');
      const inUseBy = usageMap.get(item.storagePath) || [];
      return {
        ...item,
        signedUrl,
        inUseBy,
        isUsed: inUseBy.length > 0,
      };
    })
  );

  assets.sort((a, b) => {
    const tA = a.createdAt ? Date.parse(a.createdAt) : 0;
    const tB = b.createdAt ? Date.parse(b.createdAt) : 0;
    return tB - tA;
  });

  return { ok: true, storeId, assets };
}

export async function deleteTenantOnlineStoreAsset(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  storagePath: string;
  skipEntitlementCheck?: boolean;
}): Promise<
  | { ok: true; deleted: boolean; skippedInUse?: boolean; storagePath: string }
  | { ok: false; status: number; error: string }
> {
  if (!params.skipEntitlementCheck) {
    const entitlement = await evaluateTenantOnlineStoreAccess(params.adminClient, params.tenant);
    if (!entitlement.access.canAccess) {
      return {
        ok: false,
        status: 403,
        error: entitlement.access.lockMessage || 'Add-on Online Store tidak aktif.',
      };
    }
  }

  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('id')
    .eq('tenant_id', params.tenant.id)
    .maybeSingle();

  if (storeErr || !storeRow) {
    return { ok: false, status: 404, error: 'Toko online belum diinisialisasi.' };
  }

  const storeId = String((storeRow as Record<string, unknown>).id);
  const cleanPath = String(params.storagePath || '').trim();

  // Proteksi ketat: hanya boleh menghapus di folder `${tenantId}/online-store/${storeId}/`
  // Tidak pernah menyentuh logo utama POS (`${tenantId}/logo-...`) atau tenant lain!
  if (!isSafeOnlineStoreStoragePath(cleanPath, params.tenant.id, storeId)) {
    return {
      ok: false,
      status: 400,
      error: 'Path aset tidak berada di ruang penyimpanan Online Store tenant ini.',
    };
  }

  const usageMap = await collectOnlineStoreAssetReferences({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    storeId,
  });

  const usedBy = usageMap.get(cleanPath) || [];
  if (usedBy.length > 0) {
    if (params.skipEntitlementCheck) {
      return { ok: true, deleted: false, skippedInUse: true, storagePath: cleanPath };
    }
    return {
      ok: false,
      status: 409,
      error: `File masih dipakai oleh ${usedBy.join(', ')}. Lepaskan aset terlebih dahulu sebelum menghapus file dari storage.`,
    };
  }

  const { error: removeErr } = await params.adminClient.storage
    .from(ONLINE_STORE_STORAGE_BUCKET)
    .remove([cleanPath]);

  if (removeErr) {
    return {
      ok: false,
      status: 500,
      error: `Gagal menghapus file dari storage: ${removeErr.message}`,
    };
  }

  return { ok: true, deleted: true, storagePath: cleanPath };
}

export async function listTenantOnlineStoreProducts(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
}): Promise<
  | { ok: true; schemaNotReady?: boolean; storeId: string; targetBranchId: string; products: TenantOnlineStoreProductAdminRow[] }
  | { ok: false; status: number; error: string }
> {
  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('id, target_branch_id')
    .eq('tenant_id', params.tenant.id)
    .maybeSingle();

  if (storeErr) {
    if (isMissingOnlineStoreSchemaError(storeErr)) {
      return { ok: true, schemaNotReady: true, storeId: '', targetBranchId: '', products: [] };
    }
    return { ok: false, status: 500, error: storeErr.message };
  }
  if (!storeRow) {
    return { ok: false, status: 404, error: 'Toko online belum diinisialisasi.' };
  }

  const storeId = String((storeRow as Record<string, unknown>).id);
  const targetBranchId = String((storeRow as Record<string, unknown>).target_branch_id);

  const [productsRes, categoriesRes, curatedRes] = await Promise.all([
    params.adminClient
      .from('products')
      .select('id, name, category, price, branch_id')
      .eq('tenant_id', params.tenant.id)
      .eq('branch_id', targetBranchId)
      .order('category', { ascending: true })
      .order('name', { ascending: true }),
    params.adminClient
      .from('categories')
      .select('id, name, unitType')
      .eq('tenant_id', params.tenant.id)
      .eq('branch_id', targetBranchId),
    params.adminClient
      .from('tenant_online_store_products')
      .select('*')
      .eq('store_id', storeId)
      .eq('tenant_id', params.tenant.id),
  ]);

  if (productsRes.error) {
    return { ok: false, status: 500, error: productsRes.error.message };
  }

  const catUnitMap = new Map<string, string>();
  for (const c of categoriesRes.data || []) {
    const row = c as Record<string, unknown>;
    const key = String(row.name || '').trim().toLowerCase();
    if (key) catUnitMap.set(key, String(row.unitType || 'Per Buah'));
  }

  const curatedMap = new Map<number, Record<string, unknown>>();
  for (const item of curatedRes.data || []) {
    const row = item as Record<string, unknown>;
    curatedMap.set(Number(row.product_id), row);
  }

  const products: TenantOnlineStoreProductAdminRow[] = (productsRes.data || []).map((p, idx) => {
    const row = p as Record<string, unknown>;
    const productId = Number(row.id);
    const category = String(row.category || '').trim();
    const unitType = catUnitMap.get(category.toLowerCase()) || 'Per Buah';
    const cur = curatedMap.get(productId);
    return {
      productId,
      productName: String(row.name || '').trim(),
      category,
      unitType,
      endCustomerPrice: extractEndCustomerPrice(row.price),
      isPublished: cur ? Boolean(cur.is_published) : false,
      displayOrder: cur && Number.isFinite(Number(cur.display_order)) ? Number(cur.display_order) : (idx + 1) * 10,
      publicTitle: cur && typeof cur.public_title === 'string' ? cur.public_title : '',
      publicDescription: cur && typeof cur.public_description === 'string' ? cur.public_description : '',
      imageUrl: cur && typeof cur.image_url === 'string' ? cur.image_url : '',
      imageStoragePath:
        cur && typeof cur.image_storage_path === 'string' && cur.image_storage_path.trim()
          ? cur.image_storage_path.trim()
          : null,
      allowCustomSize: cur ? cur.allow_custom_size !== false : true,
      minQty: cur && Number.isFinite(Number(cur.min_qty)) && Number(cur.min_qty) > 0 ? Number(cur.min_qty) : 1,
    };
  });

  products.sort((a, b) => {
    if (a.isPublished !== b.isPublished) return a.isPublished ? -1 : 1;
    if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
    return a.productName.localeCompare(b.productName);
  });

  const safeStoragePaths = products
    .map((item) =>
      item.imageStoragePath &&
      isSafeOnlineStoreStoragePath(item.imageStoragePath, params.tenant.id, storeId)
        ? item.imageStoragePath
        : null
    )
    .filter((p): p is string => Boolean(p));

  const signedUrlsMap = await resolveStoreBucketUrlsBatch(params.adminClient, safeStoragePaths);
  const resolvedProducts = products.map((item) => {
    if (item.imageStoragePath && signedUrlsMap.has(item.imageStoragePath)) {
      return { ...item, imageUrl: signedUrlsMap.get(item.imageStoragePath) || item.imageUrl };
    }
    return item;
  });

  return { ok: true, storeId, targetBranchId, products: resolvedProducts };
}

export async function saveTenantOnlineStoreProductsBatch(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  items: Array<Record<string, unknown>>;
}): Promise<
  | { ok: true; savedCount: number; publishedCount: number }
  | { ok: false; status: number; error: string }
> {
  const entitlement = await evaluateTenantOnlineStoreAccess(params.adminClient, params.tenant);
  if (!entitlement.access.canAccess) {
    return {
      ok: false,
      status: 403,
      error: entitlement.access.lockMessage || 'Add-on Online Store tidak aktif.',
    };
  }

  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('id, target_branch_id')
    .eq('tenant_id', params.tenant.id)
    .maybeSingle();

  if (storeErr || !storeRow) {
    return { ok: false, status: 404, error: 'Toko online belum diinisialisasi.' };
  }

  const storeId = String((storeRow as Record<string, unknown>).id);
  const targetBranchId = String((storeRow as Record<string, unknown>).target_branch_id);

  if (!Array.isArray(params.items) || params.items.length === 0) {
    const { count } = await params.adminClient
      .from('tenant_online_store_products')
      .select('id', { count: 'exact', head: true })
      .eq('store_id', storeId)
      .eq('tenant_id', params.tenant.id)
      .eq('is_published', true);
    return { ok: true, savedCount: 0, publishedCount: Number(count || 0) };
  }
  if (params.items.length > 500) {
    return { ok: false, status: 400, error: 'Maksimal 500 produk per penyimpanan batch.' };
  }

  const requestedIds = Array.from(
    new Set(
      params.items
        .map((i) => Number(i.productId))
        .filter((id) => Number.isInteger(id) && id > 0)
    )
  );
  if (requestedIds.length === 0) {
    return { ok: false, status: 400, error: 'Daftar productId tidak valid.' };
  }

  // Verify every product belongs to this tenant & target branch
  const { data: validProducts, error: checkErr } = await params.adminClient
    .from('products')
    .select('id')
    .eq('tenant_id', params.tenant.id)
    .eq('branch_id', targetBranchId)
    .in('id', requestedIds);

  if (checkErr) {
    return { ok: false, status: 500, error: checkErr.message };
  }
  const validIdSet = new Set((validProducts || []).map((r) => Number((r as Record<string, unknown>).id)));

  const nowIso = new Date().toISOString();
  const validItems = params.items.filter((i) => validIdSet.has(Number(i.productId)));
  const rowsToUpsert = await Promise.all(
    validItems.map(async (item) => {
      const safeImg = sanitizeSafeHttpUrl(item.imageUrl);
      const rawPath =
        typeof item.imageStoragePath === 'string' &&
        isSafeOnlineStoreStoragePath(item.imageStoragePath, params.tenant.id, storeId)
          ? item.imageStoragePath.trim()
          : null;
      const resolvedImg = rawPath
        ? safeImg || (await resolveStoreLogoBucketUrl(params.adminClient, rawPath, ''))
        : safeImg;
      const minQtyNum = Number(item.minQty);
      return {
        tenant_id: params.tenant.id,
        store_id: storeId,
        product_id: Number(item.productId),
        is_published: Boolean(item.isPublished),
        display_order: Number.isFinite(Number(item.displayOrder))
          ? Math.max(0, Math.min(99999, Math.trunc(Number(item.displayOrder))))
          : 100,
        public_title: sanitizePlainText(item.publicTitle, 100) || null,
        public_description: sanitizePlainText(item.publicDescription, 300),
        image_url: resolvedImg || null,
        image_storage_path: rawPath,
        allow_custom_size: item.allowCustomSize !== false,
        min_qty: Number.isFinite(minQtyNum) && minQtyNum > 0 ? Math.min(100000, minQtyNum) : 1,
        updated_at: nowIso,
      };
    })
  );

  if (rowsToUpsert.length === 0) {
    return { ok: false, status: 400, error: 'Tidak ada produk valid pada cabang toko online ini.' };
  }

  const { error: upsertErr } = await params.adminClient
    .from('tenant_online_store_products')
    .upsert(rowsToUpsert, { onConflict: 'store_id,product_id' });

  if (upsertErr) {
    return { ok: false, status: 500, error: upsertErr.message };
  }

  const { count: publishedCount } = await params.adminClient
    .from('tenant_online_store_products')
    .select('id', { count: 'exact', head: true })
    .eq('store_id', storeId)
    .eq('tenant_id', params.tenant.id)
    .eq('is_published', true);

  return {
    ok: true,
    savedCount: rowsToUpsert.length,
    publishedCount: Number(publishedCount || 0),
  };
}

function sanitizePostgrestSearchToken(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[%_(),.*\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 80)
    .trim();
}

export async function listTenantOnlineStoreOrders(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  branchId?: string | null;
  isOwner: boolean;
  status?: string | null;
  bucket?: OnlineStoreOrderFilterBucket | null;
  limit?: number | null;
  offset?: number | null;
  search?: string | null;
}): Promise<{
  schemaNotReady: boolean;
  orders: OnlineStoreOrderRecord[];
  hasMore: boolean;
  limit: number;
  offset: number;
  pendingCount: number;
  counts: OnlineStoreOrdersBucketCounts;
}> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(Number(params.limit) || 40)));
  const safeOffset = Math.max(0, Math.floor(Number(params.offset) || 0));
  const cleanSearch = sanitizePostgrestSearchToken(params.search || '');
  const requestedBucket: OnlineStoreOrderFilterBucket | null =
    params.bucket === 'action_required' ||
    params.bucket === 'paid_unconfirmed' ||
    params.bucket === 'wa_action' ||
    params.bucket === 'midtrans_pending' ||
    params.bucket === 'converted' ||
    params.bucket === 'cancelled' ||
    params.bucket === 'all'
      ? params.bucket
      : null;

  const emptyCounts: OnlineStoreOrdersBucketCounts = {
    total: 0,
    actionRequired: 0,
    paidUnconfirmed: 0,
    waAction: 0,
    midtransPending: 0,
    converted: 0,
    cancelled: 0,
  };

  const buildListQuery = (withPaymentCols: boolean) => {
    let q = params.adminClient
      .from('online_store_orders')
      .select('*')
      .eq('tenant_id', params.tenantId);

    if (params.branchId) {
      q = q.eq('branch_id', params.branchId);
    }

    if (requestedBucket && requestedBucket !== 'all') {
      if (requestedBucket === 'cancelled') {
        q = q.eq('status', 'cancelled');
      } else if (requestedBucket === 'converted') {
        q = q.neq('status', 'cancelled');
        q = withPaymentCols
          ? q.or('status.eq.converted_to_pos,payment_status.eq.paid,linked_pos_order_id.not.is.null')
          : q.or('status.eq.converted_to_pos,linked_pos_order_id.not.is.null');
      } else if (requestedBucket === 'paid_unconfirmed') {
        if (withPaymentCols) {
          q = q
            .eq('status', 'converted_to_pos')
            .eq('payment_status', 'paid')
            .not('linked_pos_order_id', 'is', null)
            .is('handled_at', null);
        } else {
          q = q.eq('status', '__none__');
        }
      } else if (requestedBucket === 'midtrans_pending') {
        q = q
          .neq('status', 'cancelled')
          .neq('status', 'converted_to_pos')
          .is('linked_pos_order_id', null);
        if (withPaymentCols) {
          q = q.eq('payment_mode', 'midtrans').eq('payment_status', 'pending');
        } else {
          // Without Stage 3.27 payment columns, there are no Midtrans pending orders
          q = q.eq('status', '__none__');
        }
      } else if (requestedBucket === 'wa_action') {
        q = q
          .neq('status', 'cancelled')
          .neq('status', 'converted_to_pos')
          .is('linked_pos_order_id', null);
        if (withPaymentCols) {
          q = q
            .neq('payment_status', 'paid')
            .or('payment_mode.neq.midtrans,payment_status.neq.pending');
        }
      } else if (requestedBucket === 'action_required') {
        if (withPaymentCols) {
          q = q
            .neq('status', 'cancelled')
            .or(
              'and(status.neq.converted_to_pos,payment_status.neq.paid,linked_pos_order_id.is.null),and(status.eq.converted_to_pos,payment_status.eq.paid,linked_pos_order_id.not.is.null,handled_at.is.null)'
            );
        } else {
          q = q
            .neq('status', 'cancelled')
            .neq('status', 'converted_to_pos')
            .is('linked_pos_order_id', null);
        }
      }
    } else if (
      params.status === 'pending_review' ||
      params.status === 'confirmed' ||
      params.status === 'converted_to_pos' ||
      params.status === 'cancelled'
    ) {
      q = q.eq('status', params.status);
    }

    if (cleanSearch) {
      const pattern = `%${cleanSearch}%`;
      q = withPaymentCols
        ? q.or(
            `order_code.ilike.${pattern},customer_name.ilike.${pattern},customer_phone.ilike.${pattern},linked_pos_order_id.ilike.${pattern},pos_customer_name.ilike.${pattern}`
          )
        : q.or(
            `order_code.ilike.${pattern},customer_name.ilike.${pattern},customer_phone.ilike.${pattern},linked_pos_order_id.ilike.${pattern}`
          );
    }

    return q
      .order('created_at', { ascending: false })
      .range(safeOffset, safeOffset + safeLimit);
  };

  // Hitung ringkasan per tab secara paralel bersama query daftar utama agar latensi jauh lebih rendah
  const buildCountBase = () => {
    let q = params.adminClient
      .from('online_store_orders')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', params.tenantId);
    if (params.branchId) {
      q = q.eq('branch_id', params.branchId);
    }
    return q;
  };

  const fetchBucketCounts = (usePaymentCols: boolean) =>
    Promise.all([
      buildCountBase(),
      buildCountBase().eq('status', 'cancelled'),
      usePaymentCols
        ? buildCountBase()
            .neq('status', 'cancelled')
            .or('status.eq.converted_to_pos,payment_status.eq.paid,linked_pos_order_id.not.is.null')
        : buildCountBase()
            .neq('status', 'cancelled')
            .or('status.eq.converted_to_pos,linked_pos_order_id.not.is.null'),
      usePaymentCols
        ? buildCountBase()
            .neq('status', 'cancelled')
            .neq('status', 'converted_to_pos')
            .neq('payment_status', 'paid')
            .is('linked_pos_order_id', null)
        : buildCountBase()
            .neq('status', 'cancelled')
            .neq('status', 'converted_to_pos')
            .is('linked_pos_order_id', null),
      usePaymentCols
        ? buildCountBase()
            .neq('status', 'cancelled')
            .neq('status', 'converted_to_pos')
            .is('linked_pos_order_id', null)
            .eq('payment_mode', 'midtrans')
            .eq('payment_status', 'pending')
        : Promise.resolve({ count: 0, error: null }),
      usePaymentCols
        ? buildCountBase()
            .eq('status', 'converted_to_pos')
            .eq('payment_status', 'paid')
            .not('linked_pos_order_id', 'is', null)
            .is('handled_at', null)
        : Promise.resolve({ count: 0, error: null }),
    ]);

  let [listResult, countResults] = await Promise.all([buildListQuery(true), fetchBucketCounts(true)]);
  const missingPaymentColsInCounts = countResults.some(
    (r) => r.error && isMissingOnlineStorePaymentColumnsError(r.error)
  );
  if (
    (listResult.error && isMissingOnlineStorePaymentColumnsError(listResult.error)) ||
    missingPaymentColsInCounts
  ) {
    [listResult, countResults] = await Promise.all([buildListQuery(false), fetchBucketCounts(false)]);
  }

  if (listResult.error) {
    if (isMissingOnlineStoreSchemaError(listResult.error)) {
      return {
        schemaNotReady: true,
        orders: [],
        hasMore: false,
        limit: safeLimit,
        offset: safeOffset,
        pendingCount: 0,
        counts: emptyCounts,
      };
    }
    throw listResult.error;
  }

  const rawRows = (listResult.data || []) as Array<Record<string, unknown>>;
  const hasMore = rawRows.length > safeLimit;
  const pageOrders = rawRows.slice(0, safeLimit).map((r) => normalizeOrderRow(r));

  let counts: OnlineStoreOrdersBucketCounts = { ...emptyCounts };
  try {
    const [totalRes, cancelledRes, convertedRes, actionRes, midtransPendingRes, paidUnconfirmedRes] =
      countResults;

    const total = Number(totalRes.count || 0);
    const cancelled = Number(cancelledRes.count || 0);
    const converted = Number(convertedRes.count || 0);
    const unconvertedAction = Number(actionRes.count || 0);
    const paidUnconfirmed = Number(paidUnconfirmedRes.count || 0);
    const actionRequired = unconvertedAction + paidUnconfirmed;
    const midtransPending = Number(midtransPendingRes.count || 0);
    const waAction = Math.max(0, unconvertedAction - midtransPending);

    counts = {
      total,
      actionRequired,
      paidUnconfirmed,
      waAction,
      midtransPending,
      converted,
      cancelled,
    };
  } catch (countErr) {
    console.warn('[onlineStoreService] bucket count fallback:', countErr);
  }

  return {
    schemaNotReady: false,
    orders: pageOrders,
    hasMore,
    limit: safeLimit,
    offset: safeOffset,
    pendingCount: counts.actionRequired,
    counts,
  };
}

export async function updateTenantOnlineStoreOrderStatus(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  branchId?: string | null;
  isOwner: boolean;
  orderId: string;
  status?: OnlineStoreOrderStatus;
  acknowledgeOnly?: boolean;
  linkedPosOrderId?: string | null;
  posCustomerName?: string | null;
  actorEmail: string;
}): Promise<
  | { ok: true; order: OnlineStoreOrderRecord }
  | { ok: false; status: number; error: string }
> {
  const { data: existing, error: fetchErr } = await params.adminClient
    .from('online_store_orders')
    .select('*')
    .eq('id', params.orderId)
    .eq('tenant_id', params.tenantId)
    .maybeSingle();

  if (fetchErr || !existing) {
    return { ok: false, status: 404, error: 'Pesanan online tidak ditemukan.' };
  }

  const row = existing as Record<string, unknown>;
  if (!params.isOwner && params.branchId && String(row.branch_id) !== params.branchId) {
    return { ok: false, status: 403, error: 'Pesanan ini berada di cabang lain.' };
  }

  const nowIso = new Date().toISOString();

  if (params.acknowledgeOnly) {
    const { data: updatedAck, error: ackErr } = await params.adminClient
      .from('online_store_orders')
      .update({
        handled_by_email: params.actorEmail,
        handled_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', params.orderId)
      .eq('tenant_id', params.tenantId)
      .select('*')
      .single();

    if (ackErr || !updatedAck) {
      return {
        ok: false,
        status: 500,
        error: ackErr?.message || 'Gagal mencatat konfirmasi penerimaan pesanan.',
      };
    }

    return {
      ok: true,
      order: normalizeOrderRow(updatedAck as Record<string, unknown>),
    };
  }

  if (!params.status) {
    return { ok: false, status: 400, error: 'Status pesanan tidak valid.' };
  }

  const basePayload: Record<string, unknown> = {
    status: params.status,
    handled_by_email: params.actorEmail,
    handled_at: nowIso,
    updated_at: nowIso,
  };
  if (typeof params.linkedPosOrderId === 'string' && params.linkedPosOrderId.trim()) {
    basePayload.linked_pos_order_id = sanitizePlainText(params.linkedPosOrderId, 64);
  }

  const updatePayload: Record<string, unknown> = { ...basePayload };
  if (typeof params.posCustomerName === 'string' && params.posCustomerName.trim()) {
    updatePayload.pos_customer_name = sanitizePlainText(params.posCustomerName, 120);
  }

  let { data: updated, error: updateErr } = await params.adminClient
    .from('online_store_orders')
    .update(updatePayload)
    .eq('id', params.orderId)
    .eq('tenant_id', params.tenantId)
    .select('*')
    .single();

  if (updateErr && isMissingOnlineStorePaymentColumnsError(updateErr) && 'pos_customer_name' in updatePayload) {
    const fallbackRes = await params.adminClient
      .from('online_store_orders')
      .update(basePayload)
      .eq('id', params.orderId)
      .eq('tenant_id', params.tenantId)
      .select('*')
      .single();
    updated = fallbackRes.data;
    updateErr = fallbackRes.error;
  }

  if (updateErr || !updated) {
    return {
      ok: false,
      status: 500,
      error: updateErr?.message || 'Gagal memperbarui status pesanan online.',
    };
  }

  return {
    ok: true,
    order: normalizeOrderRow(updated as Record<string, unknown>),
  };
}

// ============================================================================
// PUBLIC STOREFRONT (order.nalamedia.com/<slug>) — ZERO DIRECT ANON DB ACCESS
// ============================================================================

export async function getPublicStorefrontBySlug(
  adminClient: SupabaseClient,
  rawSlug: string,
  options?: {
    allowUnpublishedPreviewForTenantId?: string | null;
    effectivePriceLevel?: OnlineStoreCustomerPriceLevel;
    customerSession?: PublicStorefrontCustomerSession | null;
  }
): Promise<
  | { ok: true; payload: PublicStorefrontPayload }
  | {
      ok: false;
      status: number;
      code: 'NOT_FOUND' | 'UNAVAILABLE' | 'SCHEMA_NOT_READY';
      message: string;
    }
> {
  const cleanSlug = String(rawSlug || '').trim().toLowerCase();
  if (!isValidOnlineStoreSlug(cleanSlug)) {
    return {
      ok: false,
      status: 404,
      code: 'NOT_FOUND',
      message: 'Toko online tidak ditemukan.',
    };
  }

  const { data: storeRow, error: storeErr } = await adminClient
    .from('tenant_online_stores')
    .select('*')
    .ilike('slug', cleanSlug)
    .maybeSingle();

  if (storeErr) {
    if (isMissingOnlineStoreSchemaError(storeErr)) {
      return {
        ok: false,
        status: 503,
        code: 'SCHEMA_NOT_READY',
        message: 'Layanan toko online sedang dalam pemeliharaan singkat.',
      };
    }
    throw storeErr;
  }

  if (!storeRow) {
    return {
      ok: false,
      status: 404,
      code: 'NOT_FOUND',
      message: 'Toko online tidak ditemukan.',
    };
  }

  const store = normalizeStoreRow(storeRow as Record<string, unknown>);
  const isOwnerPreview =
    Boolean(options?.allowUnpublishedPreviewForTenantId) &&
    options?.allowUnpublishedPreviewForTenantId === store.tenantId;

  const { data: tenantRow } = await adminClient
    .from('tenants')
    .select('id, name, plan, status, trial_ends_at, current_period_end')
    .eq('id', store.tenantId)
    .maybeSingle();

  if (!tenantRow) {
    return {
      ok: false,
      status: 404,
      code: 'NOT_FOUND',
      message: 'Toko online tidak ditemukan.',
    };
  }

  const tenantSnapshot: TenantSubscriptionSnapshot = {
    id: String(tenantRow.id),
    plan: tenantRow.plan,
    status: tenantRow.status,
    trial_ends_at: (tenantRow as Record<string, unknown>).trial_ends_at as string | null | undefined,
    current_period_end: (tenantRow as Record<string, unknown>).current_period_end as string | null | undefined,
  };

  const entitlement = await evaluateTenantOnlineStoreAccess(adminClient, tenantSnapshot);
  if (!entitlement.access.canAccess) {
    return {
      ok: false,
      status: 404,
      code: 'UNAVAILABLE',
      message: 'Toko online ini sedang tidak tersedia saat ini.',
    };
  }

  if (!store.isPublished && !isOwnerPreview) {
    return {
      ok: false,
      status: 404,
      code: 'UNAVAILABLE',
      message: 'Toko online ini sedang tidak tersedia saat ini.',
    };
  }

  const [branchRes, curatedRes, categoriesRes, finishingsRes] = await Promise.all([
    adminClient
      .from('branches')
      .select('id, name, address, phone')
      .eq('id', store.targetBranchId)
      .eq('tenant_id', store.tenantId)
      .maybeSingle(),
    adminClient
      .from('tenant_online_store_products')
      .select('*')
      .eq('store_id', store.id)
      .eq('tenant_id', store.tenantId)
      .eq('is_published', true)
      .order('display_order', { ascending: true })
      .order('id', { ascending: true }),
    adminClient
      .from('categories')
      .select('id, name, unitType')
      .eq('tenant_id', store.tenantId)
      .eq('branch_id', store.targetBranchId),
    adminClient
      .from('finishings')
      .select('id, name, price, categoryIds')
      .eq('tenant_id', store.tenantId)
      .eq('branch_id', store.targetBranchId)
      .order('name', { ascending: true }),
  ]);

  const curatedRows = (curatedRes.data || []) as Array<Record<string, unknown>>;
  const productIds = curatedRows
    .map((r) => Number(r.product_id))
    .filter((id) => Number.isInteger(id) && id > 0);

  const productMap = new Map<number, Record<string, unknown>>();
  if (productIds.length > 0) {
    const { data: prodRows } = await adminClient
      .from('products')
      .select('id, name, category, price')
      .eq('tenant_id', store.tenantId)
      .eq('branch_id', store.targetBranchId)
      .in('id', productIds);
    for (const p of prodRows || []) {
      const row = p as Record<string, unknown>;
      productMap.set(Number(row.id), row);
    }
  }

  const categoryMetaMap = new Map<string, { id: number; unitType: string }>();
  for (const c of categoriesRes.data || []) {
    const row = c as Record<string, unknown>;
    const key = String(row.name || '').trim().toLowerCase();
    if (key) {
      categoryMetaMap.set(key, {
        id: Number(row.id),
        unitType: String(row.unitType || 'Per Buah'),
      });
    }
  }

  const appliedPriceLevel: OnlineStoreCustomerPriceLevel =
    store.customerAccountsEnabled && options?.effectivePriceLevel
      ? normalizeOnlineStoreCustomerPriceLevel(options.effectivePriceLevel)
      : 'End Customer';

  const products: PublicStorefrontProduct[] = [];
  const categorySet = new Set<string>();

  for (const cur of curatedRows) {
    const pId = Number(cur.product_id);
    const prod = productMap.get(pId);
    if (!prod) continue;
    const categoryName = String(prod.category || 'Umum').trim() || 'Umum';
    const catMeta = categoryMetaMap.get(categoryName.toLowerCase());
    const unitType = catMeta?.unitType || 'Per Buah';
    categorySet.add(categoryName);
    const unitPrice = extractProductPriceForLevel(prod.price, appliedPriceLevel);
    const regularPrice = extractProductPriceForLevel(prod.price, 'End Customer');
    products.push({
      productId: pId,
      title: String(cur.public_title || '').trim() || String(prod.name || '').trim(),
      originalName: String(prod.name || '').trim(),
      category: categoryName,
      categoryId: catMeta?.id ?? null,
      unitType,
      isAreaBased: isCategoryAreaBased(unitType),
      unitPrice,
      regularPrice,
      description: String(cur.public_description || '').trim(),
      imageUrl: sanitizeSafeHttpUrl(cur.image_url),
      allowCustomSize: cur.allow_custom_size !== false,
      minQty: Number(cur.min_qty) > 0 ? Number(cur.min_qty) : 1,
      displayOrder: Number(cur.display_order || 100),
    });
  }

  const finishings: PublicStorefrontFinishing[] = (finishingsRes.data || []).map((f) => {
    const row = f as Record<string, unknown>;
    const rawCatIds = Array.isArray(row.categoryIds) ? row.categoryIds : [];
    return {
      id: Number(row.id),
      name: String(row.name || '').trim(),
      price: Number(row.price || 0),
      categoryIds: rawCatIds
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n > 0),
    };
  });

  const branchRow = (branchRes.data || {}) as Record<string, unknown>;

  const resolvedProducts = await Promise.all(
    products.map(async (prod) => {
      const cur = curatedRows.find((r) => Number(r.product_id) === prod.productId);
      const storagePath =
        cur && typeof cur.image_storage_path === 'string' && cur.image_storage_path.trim()
          ? cur.image_storage_path.trim()
          : null;
      if (storagePath && isSafeOnlineStoreStoragePath(storagePath, store.tenantId, store.id)) {
        const freshUrl = await resolveStoreLogoBucketUrl(adminClient, storagePath, prod.imageUrl);
        return { ...prod, imageUrl: freshUrl };
      }
      return prod;
    })
  );

  const [resolvedStoreAssets, midtransAvailability, fallbackMainLogoUrl] = await Promise.all([
    resolveStoreAssetsUrls(adminClient, store),
    getTenantOrderMidtransAvailability({
      adminClient,
      tenant: tenantSnapshot,
    }).catch(() => null),
    resolveTenantFallbackMainLogoUrl(
      adminClient,
      store.tenantId,
      (tenantRow as Record<string, unknown>).logo_url
    ).catch(() => ''),
  ]);

  const effectiveLogoUrl = resolvedStoreAssets.logoUrl || fallbackMainLogoUrl;
  const secondaryFallbackLogoUrl =
    fallbackMainLogoUrl && fallbackMainLogoUrl !== effectiveLogoUrl
      ? fallbackMainLogoUrl
      : '';

  const midtransAvailable = Boolean(midtransAvailability?.ok && midtransAvailability.available);

  return {
    ok: true,
    payload: {
      store: {
        slug: store.slug,
        displayName: store.storeDisplayName || String(tenantRow.name || '').trim(),
        tagline: store.tagline,
        templateCode: store.templateCode,
        themePreset: store.themePreset,
        logoUrl: effectiveLogoUrl,
        ...(secondaryFallbackLogoUrl ? { fallbackLogoUrl: secondaryFallbackLogoUrl } : {}),
        bannerUrl: resolvedStoreAssets.bannerUrl,
        whatsappNumber: store.whatsappNumber || normalizeWhatsappNumber(branchRow.phone || ''),
        pickupAddress: store.pickupAddress || String(branchRow.address || ''),
        openHours: store.openHours,
        isOpen: store.isOpen,
        closedMessage: store.closedMessage,
        allowPickup: store.allowPickup,
        allowDelivery: store.allowDelivery,
        customerAccountsEnabled: store.customerAccountsEnabled,
        appliedPriceLevel,
        checkoutNote: store.checkoutNote,
        branchName: String(branchRow.name || '').trim(),
        midtransAvailable,
        ...(midtransAvailable && midtransAvailability
          ? {
              midtransEnvironment: midtransAvailability.environment,
              midtransClientKey: midtransAvailability.clientKey,
              midtransAllowedChannels: midtransAvailability.allowedPaymentMethods,
              midtransFeeConfig: midtransAvailability.feeConfig,
            }
          : {}),
      },
      categories: Array.from(categorySet),
      products: resolvedProducts,
      finishings,
      customerSession: store.customerAccountsEnabled ? options?.customerSession ?? null : null,
    },
  };
}

function isMissingOnlineStorePaymentColumnsError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string; details?: string };
  const code = String(errObj.code || '').toUpperCase();
  const text = `${errObj.message || ''} ${errObj.details || ''}`.toLowerCase();

  // PGRST203 = overload ambiguity (bukan kolom/fungsi hilang) -> jangan salah deteksi sebagai schema missing
  if (code === 'PGRST203') return false;
  if (code === '42703' || code === 'PGRST204' || code === 'PGRST202' || code === '42883') {
    return true;
  }

  const looksMissing =
    text.includes('does not exist') ||
    text.includes('could not find the function') ||
    text.includes('could not find the') ||
    text.includes('schema cache');

  if (!looksMissing) return false;

  return (
    text.includes('payment_mode') ||
    text.includes('payment_status') ||
    text.includes('midtrans_external_order_id') ||
    text.includes('pos_customer_name') ||
    text.includes('finalize_paid_online_store_order')
  );
}

function generateOnlineStoreMidtransExternalOrderId(tenantId: string, orderCode: string): string {
  const tenantHash = crypto
    .createHash('sha256')
    .update(String(tenantId || '').trim().toLowerCase())
    .digest('hex')
    .slice(0, 8);
  const cleanCode = String(orderCode || 'ONL')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '')
    .slice(0, 16);
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  // Prefix ketat `OS-` (<= 46 karakter, batas Midtrans 50 karakter)
  return `OS-${tenantHash}-${cleanCode}-${rand}`.slice(0, 48);
}

function buildPosOrderItemsAndDetailsFromOnlineStoreOrder(order: OnlineStoreOrderRecord): {
  orderItems: Array<Record<string, unknown>>;
  details: string;
} {
  const orderItems = order.items.map((item, idx) => {
    const cleanDesc = String(item.itemDescription || '').trim();
    const descForPos = cleanDesc
      ? `${cleanDesc} (#${order.orderCode})`
      : `#${order.orderCode} - ${item.publicTitle || item.productName}`;
    const lengthM =
      item.isAreaBased && item.lengthCm && item.lengthCm > 0
        ? Math.round((item.lengthCm / 100) * 1000) / 1000
        : 1;
    const widthM =
      item.isAreaBased && item.widthCm && item.widthCm > 0
        ? Math.round((item.widthCm / 100) * 1000) / 1000
        : 1;
    return {
      id: idx + 1,
      productId: item.productId,
      finishing: item.finishingName || 'Tanpa Finishing',
      description: descForPos,
      length: lengthM,
      width: widthM,
      qty: item.qty,
      unitPriceSnapshot: item.unitPrice,
      finishingPriceSnapshot: item.finishingPrice,
    };
  });

  const detailSegments = order.items.map((item) => {
    const cleanDesc = String(item.itemDescription || '').trim();
    const descForPos = cleanDesc
      ? `${cleanDesc} (#${order.orderCode})`
      : `#${order.orderCode} - ${item.publicTitle || item.productName}`;
    const material = item.productName || item.publicTitle || 'Produk';
    const size =
      item.isAreaBased && item.lengthCm && item.widthCm
        ? `${Math.round((item.lengthCm / 100) * 100) / 100}X${Math.round((item.widthCm / 100) * 100) / 100}`
        : '-';
    return `${descForPos} - ${material} - ${size} - ${item.qty} Pcs`;
  });

  return {
    orderItems,
    details: detailSegments.join('; '),
  };
}

export interface PublicOnlineStoreOrderSubmitSuccess {
  ok: true;
  orderCode: string;
  estimatedTotal: number;
  whatsappNumber: string;
  whatsappText: string;
  items: OnlineStoreOrderItemSnapshot[];
  paymentMode: OnlineStorePaymentMode;
  paymentStatus: OnlineStorePaymentStatus;
  payment: {
    provider: 'midtrans';
    environment: TenantMidtransEnvironment;
    clientKey: string;
    snapToken: string;
    redirectUrl: string;
    externalOrderId: string;
    selectedChannel: TenantMidtransPaymentMethodCode;
    principalAmount: number;
    customerFeeAmount: number;
    totalChargedAmount: number;
    expiresAt: string;
  } | null;
  order: {
    orderCode: string;
    estimatedTotal: number;
    whatsappNumber: string;
    whatsappText: string;
    items: OnlineStoreOrderItemSnapshot[];
    paymentMode: OnlineStorePaymentMode;
    paymentStatus: OnlineStorePaymentStatus;
    payment: {
      provider: 'midtrans';
      environment: TenantMidtransEnvironment;
      clientKey: string;
      snapToken: string;
      redirectUrl: string;
      externalOrderId: string;
      selectedChannel: TenantMidtransPaymentMethodCode;
      principalAmount: number;
      customerFeeAmount: number;
      totalChargedAmount: number;
      expiresAt: string;
    } | null;
  };
}

export async function submitPublicStorefrontOrder(params: {
  adminClient: SupabaseClient;
  slug: string;
  body: Record<string, unknown>;
  clientIp: string;
  authenticatedCustomer?: {
    accountId: string;
    phoneNormalized: string;
    effectivePriceLevel: OnlineStoreCustomerPriceLevel;
    mustChangePassword: boolean;
  } | null;
}): Promise<
  | PublicOnlineStoreOrderSubmitSuccess
  | { ok: false; status: number; code: string; error: string }
> {
  // Honeypot anti-spam trap (hidden field must stay empty)
  if (typeof params.body.website === 'string' && params.body.website.trim() !== '') {
    return {
      ok: false,
      status: 400,
      code: 'SPAM_DETECTED',
      error: 'Permintaan tidak dapat diproses.',
    };
  }

  const appliedPriceLevel: OnlineStoreCustomerPriceLevel = params.authenticatedCustomer
    ? normalizeOnlineStoreCustomerPriceLevel(params.authenticatedCustomer.effectivePriceLevel)
    : 'End Customer';

  const storefrontRes = await getPublicStorefrontBySlug(params.adminClient, params.slug, {
    effectivePriceLevel: appliedPriceLevel,
  });
  if (storefrontRes.ok === false) {
    return {
      ok: false,
      status: storefrontRes.status,
      code: storefrontRes.code,
      error: storefrontRes.message,
    };
  }

  const { store, products, finishings } = storefrontRes.payload;
  if (!store.isOpen) {
    return {
      ok: false,
      status: 409,
      code: 'STORE_CLOSED',
      error: store.closedMessage || 'Toko sedang tutup sementara.',
    };
  }

  // Server-side guard: ketika mode khusus member aktif, pesanan guest wajib ditolak sebelum DB/Midtrans
  if (store.customerAccountsEnabled && !params.authenticatedCustomer) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      error:
        'Pemesanan online khusus member terdaftar. Silakan masuk dengan Nomor HP dan Nomor ID Anda di menu Akun.',
    };
  }

  const customerName = sanitizePlainText(params.body.customerName, 80);
  const effectiveRawPhone =
    store.customerAccountsEnabled && params.authenticatedCustomer?.phoneNormalized
      ? params.authenticatedCustomer.phoneNormalized
      : params.body.customerPhone;
  const phoneCheck = normalizeStorefrontCustomerPhone(effectiveRawPhone);
  const deliveryMethod = params.body.deliveryMethod === 'delivery' ? 'delivery' : 'pickup';
  const deliveryAddress = sanitizePlainText(params.body.deliveryAddress, 260);
  const rawDesignLink = typeof params.body.designLink === 'string' ? params.body.designLink.trim() : '';
  const designLink = rawDesignLink ? sanitizeSafeHttpsDesignUrl(rawDesignLink) : '';
  const generalNote = sanitizeMultilineText(params.body.generalNote, 400);
  const requestedPaymentMode: OnlineStorePaymentMode =
    String(params.body.paymentMode || '').trim().toLowerCase() === 'midtrans'
      ? 'midtrans'
      : 'whatsapp';

  if (customerName.length < 2) {
    return { ok: false, status: 400, code: 'INVALID_INPUT', error: 'Nama pemesan minimal 2 karakter.' };
  }
  if (!phoneCheck.valid) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      error: phoneCheck.error || 'Nomor WhatsApp harus valid (minimal 10 digit angka).',
    };
  }
  const customerPhone = phoneCheck.canonicalLocal;

  if (deliveryMethod === 'pickup' && !store.allowPickup) {
    return { ok: false, status: 400, code: 'INVALID_INPUT', error: 'Pengambilan di workshop tidak tersedia.' };
  }
  if (deliveryMethod === 'delivery' && !store.allowDelivery) {
    return { ok: false, status: 400, code: 'INVALID_INPUT', error: 'Pengiriman kurir tidak tersedia.' };
  }
  if (deliveryMethod === 'delivery' && deliveryAddress.length < 6) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      error: 'Mohon lengkapi alamat pengiriman.',
    };
  }
  if (rawDesignLink && !designLink) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      error: 'Link desain harus menggunakan protokol https:// yang valid (mis. Google Drive/Canva).',
    };
  }

  const rawItems = Array.isArray(params.body.items) ? params.body.items : [];
  if (rawItems.length === 0 || rawItems.length > 30) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      error: 'Keranjang harus berisi minimal 1 dan maksimal 30 item.',
    };
  }

  const productMap = new Map<number, PublicStorefrontProduct>();
  for (const p of products) productMap.set(p.productId, p);

  const finishingMap = new Map<number, PublicStorefrontFinishing>();
  for (const f of finishings) finishingMap.set(f.id, f);

  // Server-authoritative recalculation (never trust client-submitted prices)
  const itemsSnapshot: OnlineStoreOrderItemSnapshot[] = [];
  let estimatedTotal = 0;

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') {
      return { ok: false, status: 400, code: 'INVALID_ITEM', error: 'Format item keranjang tidak valid.' };
    }
    const obj = entry as Record<string, unknown>;
    const productId = Number(obj.productId);
    const prod = productMap.get(productId);
    if (!prod) {
      return {
        ok: false,
        status: 400,
        code: 'PRODUCT_UNAVAILABLE',
        error: 'Salah satu produk di keranjang sudah tidak tersedia di katalog toko.',
      };
    }

    const itemDescription = sanitizePlainText(obj.itemDescription ?? obj.description, 160);
    if (itemDescription.length < 2) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_DESCRIPTION',
        error: `Deskripsi cetak / judul orderan wajib diisi untuk produk "${prod.title}" (minimal 2 karakter).`,
      };
    }

    const qty = Number(obj.qty);
    if (!Number.isFinite(qty) || qty < prod.minQty || qty > 100000) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_QTY',
        error: `Jumlah pesanan untuk ${prod.title} minimal ${prod.minQty}.`,
      };
    }

    let lengthCm: number | null = null;
    let widthCm: number | null = null;
    if (prod.isAreaBased && prod.allowCustomSize) {
      const l = Number(obj.lengthCm);
      const w = Number(obj.widthCm);
      if (!Number.isFinite(l) || !Number.isFinite(w) || l <= 0 || w <= 0 || l > 50000 || w > 50000) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_DIMENSION',
          error: `Mohon isi ukuran panjang & lebar (cm) yang valid untuk ${prod.title}.`,
        };
      }
      lengthCm = Math.round(l * 100) / 100;
      widthCm = Math.round(w * 100) / 100;
    }

    let finishingId: number | null = null;
    let finishingName = 'Tanpa Finishing';
    let finishingPrice = 0;
    if (obj.finishingId !== null && obj.finishingId !== undefined && obj.finishingId !== '') {
      const fId = Number(obj.finishingId);
      const fin = finishingMap.get(fId);
      if (fin) {
        const categoryMatch =
          fin.categoryIds.length === 0 ||
          (prod.categoryId !== null && fin.categoryIds.includes(prod.categoryId));
        if (categoryMatch) {
          finishingId = fin.id;
          finishingName = fin.name;
          finishingPrice = Math.max(0, fin.price);
        }
      }
    }

    const lineSubtotal = computeStorefrontItemEstimate({
      unitPrice: prod.unitPrice,
      isAreaBased: prod.isAreaBased && prod.allowCustomSize,
      qty,
      lengthCm,
      widthCm,
      finishingPrice,
    });
    estimatedTotal += lineSubtotal;

    itemsSnapshot.push({
      productId: prod.productId,
      productName: prod.originalName,
      publicTitle: prod.title,
      category: prod.category,
      unitType: prod.unitType,
      isAreaBased: prod.isAreaBased && prod.allowCustomSize,
      qty,
      lengthCm,
      widthCm,
      finishingId,
      finishingName,
      finishingPrice,
      unitPrice: prod.unitPrice,
      lineSubtotal,
      itemDescription,
      itemNote: sanitizePlainText(obj.itemNote, 180),
    });
  }

  // Fetch store ids + tenant snapshot for foreign keys & optional Midtrans runtime
  const { data: storeKeyRow, error: keyErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('id, tenant_id, target_branch_id, slug')
    .ilike('slug', store.slug)
    .single();

  if (keyErr || !storeKeyRow) {
    return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Toko online tidak ditemukan.' };
  }

  const ipHash = crypto
    .createHash('sha256')
    .update(`${params.clientIp || 'unknown'}:${storeKeyRow.tenant_id}`)
    .digest('hex')
    .slice(0, 32);

  // ============================================================================
  // PROTEKSI ANTI-SPAM & ANTI-DUPLIKAT LINTAS-SERVER (BERBASIS DB)
  // - Tolak duplikat identik dalam 90 detik
  // - Maks. 3 pesanan / 10 menit per nomor WA atau per IP pada toko ini
  // - Maks. 10 pesanan belum dibayar / 24 jam per nomor WA atau per IP
  // ============================================================================
  const nowMs = Date.now();
  const since24hIso = new Date(nowMs - 24 * 60 * 60_000).toISOString();
  const duplicateWindowMs = 90_000;
  const burstWindowMs = 10 * 60_000;

  const buildOrderFingerprint = (
    method: string,
    total: number,
    itemsList: unknown
  ): string => {
    const arr = Array.isArray(itemsList) ? itemsList : [];
    const normalizedItems = arr
      .map((entry) => {
        const obj = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
        return [
          Number(obj.productId || 0),
          Number(obj.qty || 0),
          Number(obj.lengthCm || 0),
          Number(obj.widthCm || 0),
          Number(obj.finishingId || 0),
          String(obj.itemDescription || '').trim().toLowerCase(),
        ].join(':');
      })
      .sort()
      .join('|');
    return `${method}|${Math.round(Number(total || 0))}|${normalizedItems}`;
  };

  const incomingFingerprint = buildOrderFingerprint(
    deliveryMethod,
    estimatedTotal,
    itemsSnapshot
  );

  try {
    const [recentByPhoneRes, recentByIpRes] = await Promise.all([
      params.adminClient
        .from('online_store_orders')
        .select('id, created_at, status, payment_status, delivery_method, estimated_total, items_snapshot, customer_phone, client_ip_hash')
        .eq('store_id', storeKeyRow.id)
        .eq('customer_phone', customerPhone)
        .gte('created_at', since24hIso)
        .order('created_at', { ascending: false })
        .limit(25),
      params.adminClient
        .from('online_store_orders')
        .select('id, created_at, status, payment_status, delivery_method, estimated_total, items_snapshot, customer_phone, client_ip_hash')
        .eq('store_id', storeKeyRow.id)
        .eq('client_ip_hash', ipHash)
        .gte('created_at', since24hIso)
        .order('created_at', { ascending: false })
        .limit(25),
    ]);

    const recentPhoneRows = (recentByPhoneRes.data || []) as Array<Record<string, unknown>>;
    const recentIpRows = (recentByIpRes.data || []) as Array<Record<string, unknown>>;
    const combinedById = new Map<string, Record<string, unknown>>();
    for (const r of [...recentPhoneRows, ...recentIpRows]) {
      combinedById.set(String(r.id), r);
    }

    // 1) Tolak duplikat pesanan identik dalam 90 detik
    for (const row of combinedById.values()) {
      const createdMs = Date.parse(String(row.created_at || ''));
      if (!Number.isFinite(createdMs) || nowMs - createdMs > duplicateWindowMs) continue;
      if (String(row.status || '') === 'cancelled') continue;
      const existingFp = buildOrderFingerprint(
        String(row.delivery_method || 'pickup'),
        Number(row.estimated_total || 0),
        row.items_snapshot
      );
      if (existingFp === incomingFingerprint) {
        return {
          ok: false,
          status: 429,
          code: 'DUPLICATE_ORDER_COOLDOWN',
          error:
            'Pesanan yang sama baru saja tercatat. Mohon tunggu 90 detik sebelum mengirim ulang, atau buka tombol Riwayat untuk melihat pesanan Anda.',
        };
      }
    }

    // 2) Maks. 3 pesanan / 10 menit per nomor WA atau per IP
    const phoneBurstCount = recentPhoneRows.filter((row) => {
      const ms = Date.parse(String(row.created_at || ''));
      return Number.isFinite(ms) && nowMs - ms <= burstWindowMs;
    }).length;
    const ipBurstCount = recentIpRows.filter((row) => {
      const ms = Date.parse(String(row.created_at || ''));
      return Number.isFinite(ms) && nowMs - ms <= burstWindowMs;
    }).length;

    if (phoneBurstCount >= 3 || ipBurstCount >= 3) {
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMITED',
        error:
          'Batas maksimal 3 pesanan dalam 10 menit telah tercapai. Silakan tunggu beberapa menit atau hubungi WhatsApp toko.',
      };
    }

    // 3) Maks. 10 pesanan belum dibayar / 24 jam per nomor WA atau per IP
    const isUnpaidActive = (row: Record<string, unknown>): boolean => {
      const st = String(row.status || '').toLowerCase();
      const paySt = String(row.payment_status || 'unpaid').toLowerCase();
      if (st === 'cancelled' || st === 'converted_to_pos') return false;
      if (paySt === 'paid') return false;
      return true;
    };

    const unpaidPhone24h = recentPhoneRows.filter(isUnpaidActive).length;
    const unpaidIp24h = recentIpRows.filter(isUnpaidActive).length;
    if (unpaidPhone24h >= 10 || unpaidIp24h >= 10) {
      return {
        ok: false,
        status: 429,
        code: 'UNPAID_DAILY_LIMIT',
        error:
          'Batas 10 pesanan belum dibayar dalam 24 jam telah tercapai. Silakan konfirmasi pesanan sebelumnya di menu Riwayat atau hubungi WhatsApp toko.',
      };
    }
  } catch (antiSpamErr) {
    // Non-blocking bila kolom payment_status belum ada (Stage 3.26 lama); in-memory rate limiter tetap aktif
    console.warn('[onlineStoreService] anti-spam check fallback:', antiSpamErr);
  }

  const orderCode = generateOrderCode();

  let paymentInfo: PublicOnlineStoreOrderSubmitSuccess['payment'] = null;
  let paymentStatus: OnlineStorePaymentStatus = 'unpaid';
  let paymentExtraCols: Record<string, unknown> = {
    payment_mode: 'whatsapp',
    payment_status: 'unpaid',
    principal_amount: estimatedTotal,
    customer_fee_amount: 0,
    total_charged_amount: estimatedTotal,
  };

  if (requestedPaymentMode === 'midtrans') {
    if (estimatedTotal <= 0) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_AMOUNT',
        error: 'Total pesanan harus lebih dari Rp 0 untuk pembayaran online.',
      };
    }

    const { data: tenantRow } = await params.adminClient
      .from('tenants')
      .select('id, plan, status, trial_ends_at, current_period_end')
      .eq('id', storeKeyRow.tenant_id)
      .maybeSingle();

    if (!tenantRow) {
      return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Toko online tidak ditemukan.' };
    }

    const tenantSnapshot: TenantSubscriptionSnapshot = {
      id: String(tenantRow.id),
      plan: tenantRow.plan,
      status: tenantRow.status,
      trial_ends_at: (tenantRow as Record<string, unknown>).trial_ends_at as string | null | undefined,
      current_period_end: (tenantRow as Record<string, unknown>).current_period_end as string | null | undefined,
    };

    const runtime = await resolveActiveTenantMidtransRuntime({
      adminClient: params.adminClient,
      tenant: tenantSnapshot,
      requireAddonActive: true,
      requireOwnerEnabled: true,
    });

    if (runtime.ok === false) {
      return {
        ok: false,
        status: runtime.status,
        code: 'MIDTRANS_UNAVAILABLE',
        error: sanitizePublicCustomerErrorMessage(
          runtime.error,
          'Pembayaran online Midtrans sedang tidak tersedia. Silakan lanjutkan konfirmasi via WhatsApp.'
        ),
      };
    }

    const rawChannel = String(params.body.selectedChannel || '').trim().toLowerCase() as TenantMidtransPaymentMethodCode;
    const allowedChannels = runtime.allowedPaymentMethods;
    const selectedChannel: TenantMidtransPaymentMethodCode = allowedChannels.includes(rawChannel)
      ? rawChannel
      : allowedChannels[0] || 'qris';

    const surcharge = calculateCustomerMidtransSurcharge({
      principalAmount: estimatedTotal,
      selectedChannel,
      feeConfig: runtime.feeConfig,
    });

    const externalOrderId = generateOnlineStoreMidtransExternalOrderId(
      String(storeKeyRow.tenant_id),
      orderCode
    );
    const expiryMinutes = 60;
    const expiresAt = new Date(Date.now() + expiryMinutes * 60_000).toISOString();

    let snapRes;
    try {
      snapRes = await createTenantMidtransSnapTransaction({
        environment: runtime.environment,
        serverKey: runtime.serverKey,
        externalOrderId,
        idempotencyKey: externalOrderId,
        amount: surcharge.totalChargedAmount,
        principalAmount: surcharge.principalAmount,
        customerFeeAmount: surcharge.customerFeeAmount,
        orderId: orderCode,
        paymentStage: 'full',
        customerName,
        customerPhone,
        selectedChannel,
        allowedPaymentMethods: [selectedChannel],
        expiryMinutes,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      return {
        ok: false,
        status: 502,
        code: 'MIDTRANS_SNAP_ERROR',
        error: sanitizePublicCustomerErrorMessage(
          msg,
          'Halaman pembayaran online belum dapat dibuat saat ini. Anda tetap dapat memesan via WhatsApp.'
        ),
      };
    }

    paymentStatus = 'pending';
    paymentInfo = {
      provider: 'midtrans',
      environment: runtime.environment,
      clientKey: runtime.clientKey,
      snapToken: snapRes.snapToken,
      redirectUrl: snapRes.redirectUrl,
      externalOrderId,
      selectedChannel,
      principalAmount: surcharge.principalAmount,
      customerFeeAmount: surcharge.customerFeeAmount,
      totalChargedAmount: surcharge.totalChargedAmount,
      expiresAt,
    };

    paymentExtraCols = {
      payment_mode: 'midtrans',
      payment_status: 'pending',
      payment_channel: selectedChannel,
      midtrans_environment: runtime.environment,
      midtrans_external_order_id: externalOrderId,
      midtrans_snap_token: snapRes.snapToken,
      midtrans_redirect_url: snapRes.redirectUrl,
      midtrans_client_key: runtime.clientKey,
      principal_amount: surcharge.principalAmount,
      customer_fee_amount: surcharge.customerFeeAmount,
      total_charged_amount: surcharge.totalChargedAmount,
      payment_expires_at: expiresAt,
      payment_raw_response: snapRes.rawResponse || {},
    };
  }

  const baseInsertPayload = {
    order_code: orderCode,
    tenant_id: storeKeyRow.tenant_id,
    branch_id: storeKeyRow.target_branch_id,
    store_id: storeKeyRow.id,
    store_slug_snapshot: storeKeyRow.slug,
    customer_name: customerName,
    customer_phone: customerPhone,
    delivery_method: deliveryMethod,
    delivery_address: deliveryAddress,
    design_link: designLink || null,
    general_note: generalNote,
    items_snapshot: itemsSnapshot,
    estimated_total: estimatedTotal,
    status: 'pending_review',
    client_ip_hash: ipHash,
  };

  const customerAccountExtraCols: Record<string, unknown> =
    store.customerAccountsEnabled && params.authenticatedCustomer
      ? {
          customer_account_id: params.authenticatedCustomer.accountId,
          applied_price_level: store.appliedPriceLevel || appliedPriceLevel,
        }
      : {
          applied_price_level: 'End Customer',
        };

  let { error: insertErr } = await params.adminClient
    .from('online_store_orders')
    .insert({ ...baseInsertPayload, ...paymentExtraCols, ...customerAccountExtraCols });

  // Kompatibilitas bila kolom customer_account_id/applied_price_level (Stage 3.31) belum dijalankan
  if (insertErr && isMissingCustomerAccountsSchemaError(insertErr)) {
    const retryWithoutAccCols = await params.adminClient
      .from('online_store_orders')
      .insert({ ...baseInsertPayload, ...paymentExtraCols });
    insertErr = retryWithoutAccCols.error;
  }

  // Kompatibilitas bila migrasi Stage 3.27 belum dijalankan di Supabase untuk mode WhatsApp
  if (insertErr && isMissingOnlineStorePaymentColumnsError(insertErr)) {
    if (requestedPaymentMode === 'midtrans') {
      return {
        ok: false,
        status: 503,
        code: 'PAYMENT_SCHEMA_NOT_READY',
        error:
          'Pembayaran online di etalase sedang disiapkan oleh pengelola toko. Silakan gunakan opsi Pesan & Konfirmasi via WhatsApp.',
      };
    }
    const fallbackInsert = await params.adminClient
      .from('online_store_orders')
      .insert(baseInsertPayload);
    insertErr = fallbackInsert.error;
  }

  if (insertErr) {
    console.error('[onlineStoreService] submitPublicStorefrontOrder insertErr:', insertErr.message);
    return {
      ok: false,
      status: 500,
      code: 'ORDER_SAVE_FAILED',
      error: 'Gagal mencatat pesanan. Silakan coba beberapa saat lagi.',
    };
  }

  const whatsappText = formatOnlineStoreOrderForWhatsapp({
    storeName: store.displayName,
    orderCode,
    customerName,
    customerPhone,
    deliveryMethod,
    deliveryAddress,
    designLink,
    generalNote,
    items: itemsSnapshot,
    estimatedTotal,
  });

  const orderSummary = {
    orderCode,
    estimatedTotal,
    whatsappNumber: store.whatsappNumber,
    whatsappText,
    items: itemsSnapshot,
    paymentMode: requestedPaymentMode,
    paymentStatus,
    payment: paymentInfo,
  };

  return {
    ok: true,
    ...orderSummary,
    order: orderSummary,
  };
}

async function resolveCleanFallbackCustomerNameForPos(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  branchId: string;
  customerName: string;
  normalizedLocalPhone: string;
}): Promise<string> {
  const cleanBaseName = buildCleanOnlineStoreCustomerName({
    customerName: params.customerName,
    customerPhone: params.normalizedLocalPhone,
    disambiguateWithPhone: false,
  });

  try {
    const { data: existingRows } = await params.adminClient
      .from('customers')
      .select('id, name, contact')
      .eq('tenant_id', params.tenantId)
      .eq('branch_id', params.branchId)
      .limit(500);

    const rows = Array.isArray(existingRows)
      ? (existingRows as Array<{ id?: number; name?: string; contact?: string }>)
      : [];
    const targetDigits = String(params.normalizedLocalPhone || '').replace(/[^0-9]+/g, '');
    const targetTail10 = targetDigits.length >= 10 ? targetDigits.slice(-10) : '';

    // 1. Jika nomor HP sudah terdaftar pada cabang ini, kembalikan nama pelanggan yang ada
    if (targetDigits.length >= 8) {
      const phoneMatches = rows.filter((r) => {
        const d = String(r.contact || '').replace(/[^0-9]+/g, '');
        if (!d) return false;
        return d === targetDigits || (targetTail10 !== '' && d.length >= 10 && d.slice(-10) === targetTail10);
      });
      if (phoneMatches.length > 0) {
        phoneMatches.sort((a, b) => {
          const aExact = String(a.name || '').trim().toLowerCase() === cleanBaseName.toLowerCase() ? 0 : 1;
          const bExact = String(b.name || '').trim().toLowerCase() === cleanBaseName.toLowerCase() ? 0 : 1;
          if (aExact !== bExact) return aExact - bExact;
          const aLegacy = /#OS:[a-z0-9]{4}#[a-z0-9]{4}$/i.test(String(a.name || '')) ? 1 : 0;
          const bLegacy = /#OS:[a-z0-9]{4}#[a-z0-9]{4}$/i.test(String(b.name || '')) ? 1 : 0;
          if (aLegacy !== bLegacy) return aLegacy - bLegacy;
          return Number(a.id || 0) - Number(b.id || 0);
        });
        const matchedName = String(phoneMatches[0].name || '').trim();
        if (matchedName) return matchedName;
      }
    }

    // 2. Cek bentrok nama di cabang yang sama (nomor HP berbeda)
    const lowerSet = new Set(rows.map((r) => String(r.name || '').trim().toLowerCase()));
    if (!lowerSet.has(cleanBaseName.toLowerCase())) {
      return cleanBaseName;
    }

    // 3. Opsi A: tambah 4 digit terakhir WA hanya saat bentrok nama
    let candidate = buildCleanOnlineStoreCustomerName({
      customerName: cleanBaseName,
      customerPhone: params.normalizedLocalPhone,
      disambiguateWithPhone: true,
    });
    let counter = 2;
    while (lowerSet.has(candidate.toLowerCase()) && counter <= 20) {
      const last4 = targetDigits.length >= 4 ? targetDigits.slice(-4) : '';
      candidate = last4
        ? `${cleanBaseName.slice(0, 62)} (${last4}-${counter})`
        : `${cleanBaseName.slice(0, 62)} (${counter})`;
      counter += 1;
    }
    return candidate;
  } catch {
    return cleanBaseName;
  }
}

async function finalizePaidOnlineStoreOrderInDb(params: {
  adminClient: SupabaseClient;
  order: OnlineStoreOrderRecord;
  externalOrderId: string;
  externalTransactionId: string | null;
  paymentType: string | null;
  grossAmount: number;
  feeRuleSnapshot: Record<string, unknown>;
  rawPayload: Record<string, unknown>;
}): Promise<
  | {
      ok: true;
      idempotent: boolean;
      linkedPosOrderId: string;
      posCustomerName: string;
      methodName: string;
    }
  | { ok: false; status: number; error: string }
> {
  const phoneNorm = normalizeStorefrontCustomerPhone(params.order.customerPhone);
  const normalizedLocalPhone = phoneNorm.valid ? phoneNorm.canonicalLocal : params.order.customerPhone;
  const fallbackCustomerName = await resolveCleanFallbackCustomerNameForPos({
    adminClient: params.adminClient,
    tenantId: params.order.tenantId,
    branchId: params.order.branchId,
    customerName: params.order.customerName,
    normalizedLocalPhone,
  });

  const { orderItems, details } = buildPosOrderItemsAndDetailsFromOnlineStoreOrder(params.order);

  const { data, error } = await params.adminClient.rpc('finalize_paid_online_store_order', {
    p_online_order_id: params.order.id,
    p_external_order_id: params.externalOrderId,
    p_external_transaction_id: params.externalTransactionId,
    p_payment_type: params.paymentType || params.order.paymentChannel || 'online',
    p_gross_amount: params.grossAmount || params.order.totalChargedAmount || params.order.estimatedTotal,
    p_principal_amount: params.order.principalAmount || params.order.estimatedTotal,
    p_customer_fee_amount: params.order.customerFeeAmount || 0,
    p_fee_rule_snapshot: params.feeRuleSnapshot || {},
    p_raw_payload: params.rawPayload || {},
    p_normalized_phone: normalizedLocalPhone,
    p_fallback_customer_name: fallbackCustomerName,
    p_order_items: orderItems,
    p_order_details: details,
  });

  if (error) {
    const errCode = String((error as { code?: string }).code || '').toUpperCase();
    const errDetails = String((error as { details?: string }).details || '');
    console.error('[onlineStoreService] finalize_paid_online_store_order RPC error:', {
      code: errCode || 'UNKNOWN',
      message: error.message,
      details: errDetails || undefined,
      orderCode: params.order.orderCode,
    });
    if (errCode === 'PGRST203' || error.message.toLowerCase().includes('could not choose the best candidate function')) {
      return {
        ok: false,
        status: 503,
        error:
          'Konflik overload fungsi sinkronisasi pembayaran (PGRST203). Jalankan migrasi supabase_stage3_29_online_store_payment_sync_fix.sql di Supabase SQL Editor lalu coba lagi.',
      };
    }
    if (isMissingOnlineStorePaymentColumnsError(error)) {
      return {
        ok: false,
        status: 503,
        error:
          'Skema sinkronisasi pembayaran Online Store (Stage 3.27/3.29) belum dijalankan di Supabase.',
      };
    }
    return {
      ok: false,
      status: 500,
      error: 'Gagal membuat nota POS otomatis setelah pembayaran lunas. Silakan coba cek status kembali.',
    };
  }

  const resObj = (data || {}) as Record<string, unknown>;
  if (!resObj.ok) {
    return {
      ok: false,
      status: 400,
      error: String(resObj.error || 'Gagal menyelesaikan konversi nota POS otomatis.'),
    };
  }

  return {
    ok: true,
    idempotent: Boolean(resObj.idempotent),
    linkedPosOrderId: String(resObj.linked_pos_order_id || ''),
    posCustomerName: String(resObj.pos_customer_name || params.order.customerName),
    methodName: String(resObj.method_name || 'Midtrans (Online)'),
  };
}

async function syncOnlineStoreOrderWithMidtransCore(params: {
  adminClient: SupabaseClient;
  orderRow: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<
  | {
      ok: true;
      paymentStatus: OnlineStorePaymentStatus;
      orderStatus: OnlineStoreOrderStatus;
      linkedPosOrderId: string | null;
      posCustomerName: string | null;
      message: string;
    }
  | { ok: false; status: number; error: string }
> {
  const order = normalizeOrderRow(params.orderRow);
  if (order.paymentMode !== 'midtrans' || !order.midtransExternalOrderId) {
    return {
      ok: true,
      paymentStatus: order.paymentStatus,
      orderStatus: order.status,
      linkedPosOrderId: order.linkedPosOrderId,
      posCustomerName: order.posCustomerName,
      message: 'Pesanan ini menggunakan metode konfirmasi WhatsApp.',
    };
  }

  if (order.paymentStatus === 'paid' && order.linkedPosOrderId) {
    return {
      ok: true,
      paymentStatus: 'paid',
      orderStatus: order.status,
      linkedPosOrderId: order.linkedPosOrderId,
      posCustomerName: order.posCustomerName,
      message: `Pembayaran sudah lunas dan tercatat di nota POS ${order.linkedPosOrderId}.`,
    };
  }

  const { data: tenantRow } = await params.adminClient
    .from('tenants')
    .select('id, plan, status, trial_ends_at, current_period_end')
    .eq('id', order.tenantId)
    .maybeSingle();

  if (!tenantRow) {
    return { ok: false, status: 404, error: 'Workspace toko tidak ditemukan.' };
  }

  const runtime = await resolveActiveTenantMidtransRuntime({
    adminClient: params.adminClient,
    tenant: {
      id: String(tenantRow.id),
      plan: tenantRow.plan,
      status: tenantRow.status,
      trial_ends_at: (tenantRow as Record<string, unknown>).trial_ends_at as string | null | undefined,
      current_period_end: (tenantRow as Record<string, unknown>).current_period_end as string | null | undefined,
    },
    requireAddonActive: false,
    requireOwnerEnabled: false,
    expectedEnvironment: order.midtransEnvironment || undefined,
  });

  if (runtime.ok === false) {
    return { ok: false, status: runtime.status, error: runtime.error };
  }

  let statusRes;
  try {
    statusRes = await checkTenantMidtransTransactionStatus({
      environment: order.midtransEnvironment || runtime.environment,
      serverKey: runtime.serverKey,
      externalOrderId: order.midtransExternalOrderId,
      fetchImpl: params.fetchImpl,
    });
  } catch (err: unknown) {
    const credentialAccountChanged = Boolean(
      order.midtransClientKey &&
        runtime.clientKey &&
        order.midtransClientKey !== runtime.clientKey
    );
    if (err instanceof TenantMidtransApiError) {
      console.error('[onlineStoreService] Midtrans status sync error:', {
        orderCode: order.orderCode,
        httpStatus: err.httpStatus,
        midtransStatusCode: err.midtransStatusCode,
        environment: err.environment,
        message: err.message,
      });
      const rotatedHint =
        credentialAccountChanged && (err.httpStatus === 401 || err.httpStatus === 403)
          ? ' Pengaturan akun Midtrans toko telah berubah sejak transaksi ini dibuat.'
          : '';
      return {
        ok: false,
        status: err.suggestedStatus,
        error: `${err.userMessage}${rotatedHint}`,
      };
    }
    console.error('[onlineStoreService] Midtrans status sync unexpected error:', {
      orderCode: order.orderCode,
      error: err instanceof Error ? err.message : String(err),
    });
    return {
      ok: false,
      status: 502,
      error: 'Koneksi ke layanan pembayaran sedang bermasalah. Silakan coba beberapa saat lagi.',
    };
  }

  if (!statusRes.found) {
    return {
      ok: true,
      paymentStatus: order.paymentStatus,
      orderStatus: order.status,
      linkedPosOrderId: order.linkedPosOrderId,
      posCustomerName: order.posCustomerName,
      message: 'Menunggu pelanggan menyelesaikan pembayaran di halaman Midtrans.',
    };
  }

  if (statusRes.status === 'settled') {
    const expectedAmount = Math.round(order.totalChargedAmount || order.estimatedTotal);
    const reportedAmount = Math.round(Number(statusRes.grossAmount || 0));
    if (reportedAmount > 0 && Math.abs(reportedAmount - expectedAmount) > 10) {
      console.error(
        '[onlineStoreService] grossAmount mismatch during sync:',
        { orderCode: order.orderCode, expectedAmount, reportedAmount }
      );
      return {
        ok: false,
        status: 409,
        error: 'Nominal pembayaran tidak sesuai dengan total tagihan pesanan.',
      };
    }

    const surchargeSnap = calculateCustomerMidtransSurcharge({
      principalAmount: order.principalAmount || order.estimatedTotal,
      selectedChannel: (order.paymentChannel as TenantMidtransPaymentMethodCode) || 'qris',
      feeConfig: runtime.feeConfig,
    }).snapshot;

    const finalized = await finalizePaidOnlineStoreOrderInDb({
      adminClient: params.adminClient,
      order,
      externalOrderId: order.midtransExternalOrderId,
      externalTransactionId: statusRes.externalTransactionId,
      paymentType: statusRes.paymentType,
      grossAmount: reportedAmount || expectedAmount,
      feeRuleSnapshot: surchargeSnap as unknown as Record<string, unknown>,
      rawPayload: statusRes.rawResponse,
    });

    if (finalized.ok === false) {
      return finalized;
    }

    return {
      ok: true,
      paymentStatus: 'paid',
      orderStatus: 'converted_to_pos',
      linkedPosOrderId: finalized.linkedPosOrderId,
      posCustomerName: finalized.posCustomerName,
      message: `Pembayaran lunas terverifikasi! Pesanan otomatis masuk antrian POS dengan nota ${finalized.linkedPosOrderId}.`,
    };
  }

  const mappedPaymentStatus: OnlineStorePaymentStatus =
    statusRes.status === 'expired'
      ? 'expired'
      : statusRes.status === 'cancelled'
        ? 'cancelled'
        : statusRes.status === 'failed'
          ? 'failed'
          : 'pending';

  await params.adminClient
    .from('online_store_orders')
    .update({
      payment_status: mappedPaymentStatus,
      midtrans_transaction_id: statusRes.externalTransactionId || order.midtransTransactionId,
      payment_raw_response: statusRes.rawResponse,
      updated_at: new Date().toISOString(),
    })
    .eq('id', order.id)
    .eq('tenant_id', order.tenantId);

  const labelByStatus: Record<OnlineStorePaymentStatus, string> = {
    unpaid: 'Belum dibayar.',
    pending: 'Pembayaran masih menunggu penyelesaian dari pelanggan.',
    paid: 'Pembayaran sudah lunas.',
    expired: 'Batas waktu pembayaran Midtrans telah berakhir.',
    cancelled: 'Pembayaran Midtrans dibatalkan.',
    failed: 'Pembayaran Midtrans ditolak atau gagal.',
  };

  return {
    ok: true,
    paymentStatus: mappedPaymentStatus,
    orderStatus: order.status,
    linkedPosOrderId: order.linkedPosOrderId,
    posCustomerName: order.posCustomerName,
    message: labelByStatus[mappedPaymentStatus],
  };
}

export async function syncPublicOnlineStoreOrderPayment(params: {
  adminClient: SupabaseClient;
  slug: string;
  orderCode: string;
  externalOrderId: string;
}): Promise<
  | {
      ok: true;
      orderCode: string;
      paymentStatus: OnlineStorePaymentStatus;
      orderStatus: OnlineStoreOrderStatus;
      linkedPosOrderId: string | null;
      message: string;
    }
  | { ok: false; status: number; error: string }
> {
  const cleanSlug = String(params.slug || '').trim().toLowerCase();
  const cleanCode = String(params.orderCode || '').trim().toUpperCase();
  const cleanExtId = String(params.externalOrderId || '').trim();

  if (!isValidOnlineStoreSlug(cleanSlug) || !cleanCode || !cleanExtId) {
    return { ok: false, status: 400, error: 'Parameter pemeriksaan status pembayaran tidak valid.' };
  }

  const { data: orderRow, error } = await params.adminClient
    .from('online_store_orders')
    .select('*')
    .ilike('store_slug_snapshot', cleanSlug)
    .eq('order_code', cleanCode)
    .eq('midtrans_external_order_id', cleanExtId)
    .maybeSingle();

  if (error || !orderRow) {
    return { ok: false, status: 404, error: 'Transaksi pesanan tidak ditemukan.' };
  }

  const syncRes = await syncOnlineStoreOrderWithMidtransCore({
    adminClient: params.adminClient,
    orderRow: orderRow as Record<string, unknown>,
  });

  if (syncRes.ok === false) {
    return {
      ok: false,
      status: syncRes.status,
      error: sanitizePublicCustomerErrorMessage(
        syncRes.error,
        'Status pembayaran belum dapat diperiksa saat ini. Silakan coba lagi sebentar lagi.'
      ),
    };
  }

  return {
    ok: true,
    orderCode: cleanCode,
    paymentStatus: syncRes.paymentStatus,
    orderStatus: syncRes.orderStatus,
    linkedPosOrderId: syncRes.linkedPosOrderId,
    message: syncRes.message,
  };
}

/**
 * Cek status aman untuk Riwayat Pesanan lokal pembeli di etalase publik.
 * Wajib menyertakan pasangan `orderCode` + nomor HP yang cocok (anti-enumerasi).
 */
export async function checkPublicStorefrontOrderStatuses(params: {
  adminClient: SupabaseClient;
  slug: string;
  orders: unknown[];
}): Promise<
  | { ok: true; statuses: PublicOrderStatusSnapshot[] }
  | { ok: false; status: number; error: string }
> {
  const cleanSlug = String(params.slug || '').trim().toLowerCase();
  if (!isValidOnlineStoreSlug(cleanSlug)) {
    return { ok: false, status: 404, error: 'Toko online tidak ditemukan.' };
  }

  const rawList = Array.isArray(params.orders) ? params.orders.slice(0, 15) : [];
  if (rawList.length === 0) {
    return { ok: true, statuses: [] };
  }

  const validReqs: Array<{ orderCode: string; phoneCanonical: string; externalOrderId: string }> = [];
  const seenCodes = new Set<string>();
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Partial<PublicOrderStatusCheckRequestItem>;
    const code = String(obj.orderCode || '').trim().toUpperCase();
    if (!/^ONL-[A-Z0-9-]{4,32}$/.test(code) || seenCodes.has(code)) continue;
    const phoneCheck = normalizeStorefrontCustomerPhone(obj.customerPhone);
    if (!phoneCheck.valid) continue;
    seenCodes.add(code);
    validReqs.push({
      orderCode: code,
      phoneCanonical: phoneCheck.canonicalLocal,
      externalOrderId: typeof obj.externalOrderId === 'string' ? obj.externalOrderId.trim() : '',
    });
  }

  if (validReqs.length === 0) {
    return { ok: true, statuses: [] };
  }

  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('id, tenant_id')
    .ilike('slug', cleanSlug)
    .maybeSingle();

  if (storeErr || !storeRow) {
    return { ok: false, status: 404, error: 'Toko online tidak ditemukan.' };
  }

  const storeId = String((storeRow as Record<string, unknown>).id);
  const tenantId = String((storeRow as Record<string, unknown>).tenant_id);
  const reqMap = new Map(validReqs.map((r) => [r.orderCode, r]));

  const { data: rows, error: rowsErr } = await params.adminClient
    .from('online_store_orders')
    .select('*')
    .eq('store_id', storeId)
    .in('order_code', Array.from(reqMap.keys()));

  if (rowsErr) {
    return { ok: false, status: 500, error: 'Gagal memuat status riwayat pesanan.' };
  }

  const matchedOrders: OnlineStoreOrderRecord[] = [];
  for (const rawRow of (rows || []) as Array<Record<string, unknown>>) {
    const rec = normalizeOrderRow(rawRow);
    const reqItem = reqMap.get(rec.orderCode);
    if (!reqItem) continue;
    const storedPhone = normalizeStorefrontCustomerPhone(rec.customerPhone);
    const phoneMatched =
      storedPhone.valid && storedPhone.canonicalLocal === reqItem.phoneCanonical;
    const extMatched =
      !reqItem.externalOrderId ||
      !rec.midtransExternalOrderId ||
      rec.midtransExternalOrderId === reqItem.externalOrderId;
    if (phoneMatched && extMatched) {
      matchedOrders.push(rec);
    }
  }

  const linkedNotaIds = Array.from(
    new Set(
      matchedOrders
        .map((o) => o.linkedPosOrderId)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    )
  );

  const receivableMap = new Map<string, { productionStatus: string | null; paymentStatus: string | null }>();
  if (linkedNotaIds.length > 0) {
    const { data: recRows } = await params.adminClient
      .from('receivables')
      .select('id, productionStatus, paymentStatus')
      .eq('tenant_id', tenantId)
      .in('id', linkedNotaIds);
    for (const r of (recRows || []) as Array<Record<string, unknown>>) {
      const id = String(r.id || '').trim();
      if (!id) continue;
      receivableMap.set(id, {
        productionStatus:
          typeof r.productionStatus === 'string' && r.productionStatus.trim()
            ? r.productionStatus.trim()
            : null,
        paymentStatus:
          typeof r.paymentStatus === 'string' && r.paymentStatus.trim()
            ? r.paymentStatus.trim()
            : null,
      });
    }
  }

  const statuses: PublicOrderStatusSnapshot[] = matchedOrders.map((rec) => {
    const posMeta = rec.linkedPosOrderId ? receivableMap.get(rec.linkedPosOrderId) : undefined;
    return {
      orderCode: rec.orderCode,
      status: rec.status,
      paymentMode: rec.paymentMode,
      paymentStatus: rec.paymentStatus,
      estimatedTotal: rec.estimatedTotal,
      totalChargedAmount: rec.totalChargedAmount || rec.estimatedTotal,
      linkedPosOrderId: rec.linkedPosOrderId,
      posProductionStatus: posMeta?.productionStatus ?? null,
      posPaymentStatus: posMeta?.paymentStatus ?? null,
      paidAt: rec.paidAt,
      paymentExpiresAt: rec.paymentExpiresAt,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
    };
  });

  return { ok: true, statuses };
}

export async function syncTenantOnlineStoreOrderPayment(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  branchId?: string | null;
  isOwner: boolean;
  orderId: string;
}): Promise<
  | {
      ok: true;
      order: OnlineStoreOrderRecord;
      paymentStatus: OnlineStorePaymentStatus;
      orderStatus: OnlineStoreOrderStatus;
      linkedPosOrderId: string | null;
      posCustomerName: string | null;
      message: string;
    }
  | { ok: false; status: number; error: string }
> {
  const { data: orderRow, error } = await params.adminClient
    .from('online_store_orders')
    .select('*')
    .eq('id', params.orderId)
    .eq('tenant_id', params.tenantId)
    .maybeSingle();

  if (error || !orderRow) {
    return { ok: false, status: 404, error: 'Pesanan Online Store tidak ditemukan.' };
  }

  if (!params.isOwner && params.branchId && String((orderRow as Record<string, unknown>).branch_id) !== params.branchId) {
    return { ok: false, status: 403, error: 'Pesanan ini berada di cabang lain.' };
  }

  const syncRes = await syncOnlineStoreOrderWithMidtransCore({
    adminClient: params.adminClient,
    orderRow: orderRow as Record<string, unknown>,
  });

  if (syncRes.ok === false) {
    return syncRes;
  }

  const { data: refreshed } = await params.adminClient
    .from('online_store_orders')
    .select('*')
    .eq('id', params.orderId)
    .eq('tenant_id', params.tenantId)
    .single();

  const normalizedOrder = normalizeOrderRow((refreshed || orderRow) as Record<string, unknown>);
  return {
    ok: true,
    order: normalizedOrder,
    paymentStatus: syncRes.paymentStatus,
    orderStatus: syncRes.orderStatus,
    linkedPosOrderId: syncRes.linkedPosOrderId || normalizedOrder.linkedPosOrderId,
    posCustomerName: syncRes.posCustomerName || normalizedOrder.posCustomerName,
    message: syncRes.message,
  };
}

async function recordOnlineStoreWebhookEventLog(params: {
  adminClient: SupabaseClient;
  tenantId: string | null;
  environment: string | null;
  eventType: string;
  externalOrderId: string | null;
  externalTransactionId: string | null;
  signatureValid: boolean;
  processingStatus: string;
  errorMessage?: string | null;
  payload: Record<string, unknown>;
}): Promise<void> {
  try {
    await params.adminClient.from('tenant_order_payment_event_logs').insert({
      tenant_id: params.tenantId,
      transaction_id: null,
      provider: 'midtrans',
      environment: params.environment,
      event_type: params.eventType,
      external_order_id: params.externalOrderId,
      external_transaction_id: params.externalTransactionId,
      signature_valid: params.signatureValid,
      processing_status: params.processingStatus,
      error_message: params.errorMessage || null,
      payload: params.payload,
    });
  } catch (err) {
    console.warn('[onlineStoreService] Gagal mencatat log event webhook:', err);
  }
}

export async function processOnlineStoreMidtransWebhook(params: {
  adminClient: SupabaseClient;
  body: unknown;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; result: Record<string, unknown> }
  | { ok: false; statusCode: number; error: string }
> {
  const payload =
    params.body && typeof params.body === 'object' && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : {};
  const externalOrderId = typeof payload.order_id === 'string' ? payload.order_id.trim() : '';
  const rawExternalTransactionId =
    typeof payload.transaction_id === 'string' && payload.transaction_id.trim()
      ? payload.transaction_id.trim()
      : null;

  if (!externalOrderId || !externalOrderId.startsWith('OS-')) {
    await recordOnlineStoreWebhookEventLog({
      adminClient: params.adminClient,
      tenantId: null,
      environment: null,
      eventType: 'midtrans_invalid_order_id',
      externalOrderId: externalOrderId || null,
      externalTransactionId: rawExternalTransactionId,
      signatureValid: false,
      processingStatus: 'online_store_rejected_invalid_payload',
      errorMessage: 'Kode order Online Store Midtrans tidak valid.',
      payload,
    });
    return { ok: false, statusCode: 400, error: 'Kode order Online Store Midtrans tidak valid.' };
  }

  const { data: orderRow, error } = await params.adminClient
    .from('online_store_orders')
    .select('*')
    .eq('midtrans_external_order_id', externalOrderId)
    .maybeSingle();

  if (error) {
    if (isMissingOnlineStorePaymentColumnsError(error) || isMissingOnlineStoreSchemaError(error)) {
      return { ok: false, statusCode: 503, error: 'Skema pembayaran Online Store belum siap.' };
    }
    return { ok: false, statusCode: 500, error: 'Gagal mencari transaksi Online Store.' };
  }

  if (!orderRow) {
    await recordOnlineStoreWebhookEventLog({
      adminClient: params.adminClient,
      tenantId: null,
      environment: null,
      eventType: 'midtrans_unknown_order_id',
      externalOrderId,
      externalTransactionId: rawExternalTransactionId,
      signatureValid: false,
      processingStatus: 'online_store_ignored_not_found',
      errorMessage: 'midtrans_external_order_id tidak ditemukan di online_store_orders.',
      payload,
    });
    return { ok: false, statusCode: 404, error: 'Transaksi Online Store tidak ditemukan.' };
  }

  const order = normalizeOrderRow(orderRow as Record<string, unknown>);
  const { data: tenantRow } = await params.adminClient
    .from('tenants')
    .select('id, plan, status, trial_ends_at, current_period_end')
    .eq('id', order.tenantId)
    .maybeSingle();

  if (!tenantRow) {
    return { ok: false, statusCode: 404, error: 'Workspace toko tidak ditemukan.' };
  }

  const runtime = await resolveActiveTenantMidtransRuntime({
    adminClient: params.adminClient,
    tenant: {
      id: String(tenantRow.id),
      plan: tenantRow.plan,
      status: tenantRow.status,
      trial_ends_at: (tenantRow as Record<string, unknown>).trial_ends_at as string | null | undefined,
      current_period_end: (tenantRow as Record<string, unknown>).current_period_end as string | null | undefined,
    },
    requireAddonActive: false,
    requireOwnerEnabled: false,
    expectedEnvironment: order.midtransEnvironment || undefined,
  });

  if (runtime.ok === false) {
    await recordOnlineStoreWebhookEventLog({
      adminClient: params.adminClient,
      tenantId: order.tenantId,
      environment: order.midtransEnvironment,
      eventType: 'midtrans_gateway_runtime_error',
      externalOrderId,
      externalTransactionId: rawExternalTransactionId,
      signatureValid: false,
      processingStatus: 'online_store_rejected_gateway',
      errorMessage: runtime.error,
      payload,
    });
    return { ok: false, statusCode: runtime.status, error: runtime.error };
  }

  const effectiveEnvironment = order.midtransEnvironment || runtime.environment;
  const expectedAmount = Math.round(order.totalChargedAmount || order.estimatedTotal);
  const gatewayMerchantId = runtime.merchantId.trim();
  const gatewayClientKey = runtime.clientKey.trim();

  // 1. Verify SHA-512 signature strictly with this tenant's own decrypted Server Key
  const verified = verifyTenantMidtransWebhookSignature({
    payload,
    serverKey: runtime.serverKey,
  });

  let verificationMethod: 'signature' | 'api_status_fallback' = 'signature';
  let effectiveStatus: TenantOrderPaymentStatus = verified.status;
  let effectiveEventType: string = verified.eventType;
  let effectiveExternalTransactionId: string | null = verified.externalTransactionId;
  let effectivePaymentType: string = verified.paymentType;
  let effectiveGrossAmount: number | null = verified.grossAmount;
  let effectiveGrossAmountRaw: string = verified.grossAmountRaw;
  let effectiveRawPayload: Record<string, unknown> = payload;

  if (!verified.valid) {
    // 1a. Incomplete payload -> HTTP 400 (never 401 and never bypassed)
    if (
      verified.failureCode === 'invalid_payload' ||
      verified.eventType === 'midtrans_invalid_payload'
    ) {
      await recordOnlineStoreWebhookEventLog({
        adminClient: params.adminClient,
        tenantId: order.tenantId,
        environment: effectiveEnvironment,
        eventType: verified.eventType,
        externalOrderId,
        externalTransactionId: verified.externalTransactionId,
        signatureValid: false,
        processingStatus: 'online_store_rejected_invalid_payload',
        errorMessage: verified.reason || 'Payload webhook Midtrans tidak lengkap.',
        payload,
      });
      return {
        ok: false,
        statusCode: 400,
        error: verified.reason || 'Payload webhook Midtrans tidak lengkap.',
      };
    }

    // 1b. Missing decrypted server key -> HTTP 503
    if (
      verified.failureCode === 'missing_server_key' ||
      verified.eventType === 'midtrans_missing_server_key'
    ) {
      await recordOnlineStoreWebhookEventLog({
        adminClient: params.adminClient,
        tenantId: order.tenantId,
        environment: effectiveEnvironment,
        eventType: verified.eventType,
        externalOrderId,
        externalTransactionId: verified.externalTransactionId,
        signatureValid: false,
        processingStatus: 'online_store_error_crypto_unavailable',
        errorMessage: 'Server Key Midtrans tenant belum tersedia.',
        payload,
      });
      return {
        ok: false,
        statusCode: 503,
        error: 'Kredensial Midtrans tenant belum siap di server.',
      };
    }

    // 1c. Signature mismatch -> check rotation signals & run authoritative server-to-server fallback
    const payloadMerchantId = verified.merchantId || '';
    const merchantIdMismatch = Boolean(
      gatewayMerchantId &&
        payloadMerchantId &&
        gatewayMerchantId.toLowerCase() !== payloadMerchantId.toLowerCase()
    );
    const clientKeyRotated = Boolean(
      order.midtransClientKey && gatewayClientKey && order.midtransClientKey !== gatewayClientKey
    );
    const isAlreadyPaid =
      order.paymentStatus === 'paid' && Boolean(order.linkedPosOrderId);

    let fallbackVerified = false;
    let apiIndicatesRotatedKey = false;
    let fallbackDiagnostic = '';

    // Skip outbound status probe only when merchant_id already conflicts or an already-paid order clearly belongs to rotated clientKey
    if (!merchantIdMismatch && !(isAlreadyPaid && clientKeyRotated)) {
      try {
        const apiStatus = await checkTenantMidtransTransactionStatus({
          environment: effectiveEnvironment,
          serverKey: runtime.serverKey,
          externalOrderId,
          fetchImpl: params.fetchImpl,
        });

        if (!apiStatus.found) {
          apiIndicatesRotatedKey = true;
          fallbackDiagnostic = 'status_api_not_found';
        } else {
          const apiOrderMatches =
            !apiStatus.externalOrderId || apiStatus.externalOrderId === externalOrderId;
          const apiAmountMatchesOrder =
            apiStatus.grossAmount !== null &&
            Math.abs(Math.round(apiStatus.grossAmount) - expectedAmount) <= 10;
          const apiAmountMatchesPayload =
            verified.grossAmount === null ||
            (apiStatus.grossAmount !== null &&
              Math.abs(Math.round(apiStatus.grossAmount) - Math.round(verified.grossAmount)) <= 10);
          const apiMerchantMatchesGateway =
            !gatewayMerchantId ||
            !apiStatus.merchantId ||
            gatewayMerchantId.toLowerCase() === apiStatus.merchantId.toLowerCase();
          const apiMerchantMatchesPayload =
            !payloadMerchantId ||
            !apiStatus.merchantId ||
            payloadMerchantId.toLowerCase() === apiStatus.merchantId.toLowerCase();
          const apiTxIdMatchesPayload =
            !verified.externalTransactionId ||
            !apiStatus.externalTransactionId ||
            verified.externalTransactionId === apiStatus.externalTransactionId;

          if (
            apiOrderMatches &&
            apiAmountMatchesOrder &&
            apiAmountMatchesPayload &&
            apiMerchantMatchesGateway &&
            apiMerchantMatchesPayload &&
            apiTxIdMatchesPayload
          ) {
            // Strictly adopt authoritative values returned directly by Midtrans Get Status API
            fallbackVerified = true;
            verificationMethod = 'api_status_fallback';
            effectiveStatus = apiStatus.status;
            effectiveEventType = apiStatus.transactionStatus
              ? `midtrans.${apiStatus.transactionStatus}`
              : `midtrans.${apiStatus.status}`;
            effectiveExternalTransactionId = apiStatus.externalTransactionId;
            effectivePaymentType = apiStatus.paymentType || 'midtrans';
            effectiveGrossAmount = apiStatus.grossAmount;
            effectiveGrossAmountRaw = String(apiStatus.grossAmount);
            effectiveRawPayload = apiStatus.rawResponse;
          } else {
            if (!apiMerchantMatchesGateway || !apiMerchantMatchesPayload) {
              apiIndicatesRotatedKey = true;
              fallbackDiagnostic = 'status_api_merchant_mismatch';
            } else {
              fallbackDiagnostic = 'status_api_field_mismatch';
            }
          }
        }
      } catch (fallbackErr: unknown) {
        if (
          fallbackErr instanceof TenantMidtransApiError &&
          (fallbackErr.httpStatus === 401 ||
            fallbackErr.httpStatus === 403 ||
            fallbackErr.httpStatus === 404)
        ) {
          apiIndicatesRotatedKey = true;
          fallbackDiagnostic = `status_api_http_${fallbackErr.httpStatus}`;
        } else {
          console.warn(
            '[onlineStoreService] Midtrans webhook status-API fallback error:',
            fallbackErr instanceof Error ? fallbackErr.message : 'unexpected_error'
          );
          fallbackDiagnostic = 'status_api_unavailable';
        }
      }
    } else {
      fallbackDiagnostic = merchantIdMismatch
        ? 'merchant_id_mismatch'
        : 'client_key_rotated_already_paid';
    }

    if (!fallbackVerified) {
      const isRotatedKeyEvidence =
        clientKeyRotated || merchantIdMismatch || apiIndicatesRotatedKey;

      // Safe idempotent stop for already-paid orders whose credentials were rotated:
      // Zero DB mutations on online_store_orders/orders/receivables; returns HTTP 200 to stop Midtrans retry emails.
      if (isAlreadyPaid && isRotatedKeyEvidence) {
        await recordOnlineStoreWebhookEventLog({
          adminClient: params.adminClient,
          tenantId: order.tenantId,
          environment: effectiveEnvironment,
          eventType: verified.eventType,
          externalOrderId,
          externalTransactionId: verified.externalTransactionId,
          signatureValid: false,
          processingStatus: 'online_store_ignored_already_settled_rotated_key',
          errorMessage: `Notifikasi ulang untuk pesanan Online Store yang sudah lunas pada kredensial terotasi diabaikan secara idempoten (${fallbackDiagnostic || 'key_rotated'}).`,
          payload,
        });
        return {
          ok: true,
          result: {
            source: 'online_store',
            orderCode: order.orderCode,
            linkedPosOrderId: order.linkedPosOrderId,
            paymentStatus: 'paid',
            idempotent: true,
            ignored: true,
            externalOrderId,
          },
        };
      }

      const diagnosticNote = fallbackDiagnostic
        ? ` (verifikasi silang: ${fallbackDiagnostic})`
        : '';
      await recordOnlineStoreWebhookEventLog({
        adminClient: params.adminClient,
        tenantId: order.tenantId,
        environment: effectiveEnvironment,
        eventType: verified.eventType,
        externalOrderId,
        externalTransactionId: verified.externalTransactionId,
        signatureValid: false,
        processingStatus: 'online_store_rejected_signature',
        errorMessage: `${verified.reason || 'Tanda tangan webhook Midtrans tidak valid.'}${diagnosticNote}`,
        payload,
      });
      return {
        ok: false,
        statusCode: 401,
        error: verified.reason || 'Tanda tangan webhook Midtrans tidak valid.',
      };
    }
  }

  const isFallbackVerified = verificationMethod === 'api_status_fallback';
  const fallbackAuditNote = isFallbackVerified
    ? 'Signature awal mismatch; terverifikasi otoritatif melalui Midtrans Status API.'
    : null;

  // 2. Verify gross_amount matches order total
  const reportedAmount =
    effectiveGrossAmount !== null && Number.isFinite(Number(effectiveGrossAmount))
      ? Math.round(Number(effectiveGrossAmount))
      : null;
  if (
    reportedAmount === null ||
    reportedAmount <= 0 ||
    Math.abs(reportedAmount - expectedAmount) > 10
  ) {
    const msg = `Nominal webhook (${effectiveGrossAmountRaw || 'kosong'}) tidak sesuai dengan nilai tagihan pesanan (${expectedAmount}).`;
    await recordOnlineStoreWebhookEventLog({
      adminClient: params.adminClient,
      tenantId: order.tenantId,
      environment: effectiveEnvironment,
      eventType: effectiveEventType,
      externalOrderId,
      externalTransactionId: effectiveExternalTransactionId,
      signatureValid: !isFallbackVerified,
      processingStatus: 'online_store_rejected_amount_mismatch',
      errorMessage: msg,
      payload,
    });
    return {
      ok: false,
      statusCode: 400,
      error: 'Nominal webhook tidak sesuai dengan nilai tagihan pesanan.',
    };
  }

  // 3. Settlement path -> atomic & idempotent DB RPC
  if (effectiveStatus === 'settled') {
    const surchargeSnap = calculateCustomerMidtransSurcharge({
      principalAmount: order.principalAmount || order.estimatedTotal,
      selectedChannel: (order.paymentChannel as TenantMidtransPaymentMethodCode) || 'qris',
      feeConfig: runtime.feeConfig,
    }).snapshot;

    const finalized = await finalizePaidOnlineStoreOrderInDb({
      adminClient: params.adminClient,
      order,
      externalOrderId,
      externalTransactionId: effectiveExternalTransactionId,
      paymentType: effectivePaymentType,
      grossAmount: reportedAmount || expectedAmount,
      feeRuleSnapshot: surchargeSnap as unknown as Record<string, unknown>,
      rawPayload: effectiveRawPayload,
    });

    if (finalized.ok === false) {
      await recordOnlineStoreWebhookEventLog({
        adminClient: params.adminClient,
        tenantId: order.tenantId,
        environment: effectiveEnvironment,
        eventType: effectiveEventType,
        externalOrderId,
        externalTransactionId: effectiveExternalTransactionId,
        signatureValid: !isFallbackVerified,
        processingStatus: 'online_store_error_apply_rpc',
        errorMessage: finalized.error,
        payload,
      });
      return { ok: false, statusCode: finalized.status, error: finalized.error };
    }

    const settledProcessingStatus = isFallbackVerified
      ? finalized.idempotent
        ? 'online_store_idempotent_duplicate_api_fallback'
        : 'online_store_settled_via_api_fallback'
      : finalized.idempotent
        ? 'online_store_idempotent_duplicate'
        : 'online_store_settled';

    await recordOnlineStoreWebhookEventLog({
      adminClient: params.adminClient,
      tenantId: order.tenantId,
      environment: effectiveEnvironment,
      eventType: effectiveEventType,
      externalOrderId,
      externalTransactionId: effectiveExternalTransactionId,
      signatureValid: !isFallbackVerified,
      processingStatus: settledProcessingStatus,
      errorMessage: fallbackAuditNote,
      payload,
    });

    return {
      ok: true,
      result: {
        source: 'online_store',
        orderCode: order.orderCode,
        linkedPosOrderId: finalized.linkedPosOrderId,
        posCustomerName: finalized.posCustomerName,
        idempotent: finalized.idempotent,
        verificationMethod,
        paymentStatus: 'paid',
      },
    };
  }

  // 4. Non-settled status transition (never downgrade an already paid / converted order)
  const mappedPaymentStatus: OnlineStorePaymentStatus =
    effectiveStatus === 'expired'
      ? 'expired'
      : effectiveStatus === 'cancelled'
        ? 'cancelled'
        : effectiveStatus === 'failed'
          ? 'failed'
          : 'pending';

  const canUpdateStatus = order.paymentStatus !== 'paid' && !order.linkedPosOrderId;

  if (canUpdateStatus) {
    await params.adminClient
      .from('online_store_orders')
      .update({
        payment_status: mappedPaymentStatus,
        midtrans_transaction_id: effectiveExternalTransactionId || order.midtransTransactionId,
        payment_raw_response: effectiveRawPayload,
        updated_at: new Date().toISOString(),
      })
      .eq('id', order.id)
      .eq('tenant_id', order.tenantId);
  }

  const nonSettledProcessingStatus = isFallbackVerified
    ? canUpdateStatus
      ? 'online_store_status_updated_via_api_fallback'
      : 'online_store_ignored_already_settled_api_fallback'
    : canUpdateStatus
      ? 'online_store_status_updated'
      : 'online_store_ignored_already_settled';

  await recordOnlineStoreWebhookEventLog({
    adminClient: params.adminClient,
    tenantId: order.tenantId,
    environment: effectiveEnvironment,
    eventType: effectiveEventType,
    externalOrderId,
    externalTransactionId: effectiveExternalTransactionId,
    signatureValid: !isFallbackVerified,
    processingStatus: nonSettledProcessingStatus,
    errorMessage: fallbackAuditNote,
    payload,
  });

  return {
    ok: true,
    result: {
      source: 'online_store',
      orderCode: order.orderCode,
      verificationMethod,
      paymentStatus: canUpdateStatus ? mappedPaymentStatus : order.paymentStatus,
    },
  };
}

// ============================================================================
// ONLINE STORE JSON BACKUP, DRY-RUN PREVIEW & CHUNKED RESTORE
// Terisolasi penuh dari alur Backup/Restore POS & Restore Aplikasi Lama.
// Tidak pernah mengubah id, tenant_id, target_branch_id, slug, slug_locked,
// data POS, /cek-order, maupun menghapus file di Supabase Storage.
// ============================================================================

function isSupabaseStorageObjectUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.pathname.includes('/storage/v1/object/');
  } catch {
    return false;
  }
}

function extractSafeExternalAssetUrl(rawUrl: unknown, storagePath: string | null): string {
  if (storagePath) return '';
  const safe = sanitizeSafeHttpUrl(rawUrl);
  if (!safe || isSupabaseStorageObjectUrl(safe)) return '';
  return safe;
}

function normalizeProductMatchKey(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function formatWibBackupStamp(date: Date): string {
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const yyyy = wib.getUTCFullYear();
  const mm = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(wib.getUTCDate()).padStart(2, '0');
  const hh = String(wib.getUTCHours()).padStart(2, '0');
  const mi = String(wib.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}_${hh}-${mi}`;
}

async function fetchAllBranchProductsForOnlineStoreBackup(
  adminClient: SupabaseClient,
  tenantId: string,
  targetBranchId: string
): Promise<Array<{ id: number; name: string; category: string }>> {
  const results: Array<{ id: number; name: string; category: string }> = [];
  const pageSize = 1000;
  for (let offset = 0; offset < 10000; offset += pageSize) {
    const { data, error } = await adminClient
      .from('products')
      .select('id, name, category')
      .eq('tenant_id', tenantId)
      .eq('branch_id', targetBranchId)
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) {
      throw new Error(error.message);
    }
    const rows = Array.isArray(data) ? data : [];
    for (const r of rows) {
      const row = r as Record<string, unknown>;
      const id = Number(row.id);
      if (!Number.isInteger(id) || id <= 0) continue;
      results.push({
        id,
        name: String(row.name || '').trim(),
        category: String(row.category || '').trim(),
      });
    }
    if (rows.length < pageSize) break;
  }
  return results;
}

async function fetchAllCuratedProductsForOnlineStoreBackup(
  adminClient: SupabaseClient,
  tenantId: string,
  storeId: string
): Promise<Array<Record<string, unknown>>> {
  const results: Array<Record<string, unknown>> = [];
  const pageSize = 1000;
  for (let offset = 0; offset < 10000; offset += pageSize) {
    const { data, error } = await adminClient
      .from('tenant_online_store_products')
      .select(
        'product_id, is_published, display_order, public_title, public_description, image_url, image_storage_path, allow_custom_size, min_qty'
      )
      .eq('tenant_id', tenantId)
      .eq('store_id', storeId)
      .order('display_order', { ascending: true })
      .order('product_id', { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) {
      throw new Error(error.message);
    }
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    results.push(...rows);
    if (rows.length < pageSize) break;
  }
  return results;
}

/**
 * Verifikasi keberadaan file fisik pada bucket `store-logos` HANYA di dalam
 * folder milik tenant + store aktif (`${tenantId}/online-store/${storeId}/`).
 * Memakai `createSignedUrls` per-100 path agar cepat untuk ratusan produk.
 */
async function verifyOnlineStoreStoragePathsExist(
  adminClient: SupabaseClient,
  tenantId: string,
  storeId: string,
  rawPaths: Array<string | null | undefined>
): Promise<Set<string>> {
  const existing = new Set<string>();
  const uniqueSafePaths = Array.from(
    new Set(
      rawPaths
        .map((p) => (typeof p === 'string' ? p.trim() : ''))
        .filter((p) => p.length > 0 && isSafeOnlineStoreStoragePath(p, tenantId, storeId))
    )
  );
  if (uniqueSafePaths.length === 0) return existing;

  const chunkSize = 100;
  const fallbackCheckPaths: string[] = [];

  for (let i = 0; i < uniqueSafePaths.length; i += chunkSize) {
    const chunk = uniqueSafePaths.slice(i, i + chunkSize);
    try {
      const { data, error } = await adminClient.storage
        .from(ONLINE_STORE_STORAGE_BUCKET)
        .createSignedUrls(chunk, 60);

      if (error || !Array.isArray(data)) {
        fallbackCheckPaths.push(...chunk);
        continue;
      }

      for (let idx = 0; idx < data.length; idx += 1) {
        const entry = data[idx] as {
          path?: string | null;
          signedUrl?: string | null;
          error?: string | null;
        } | null;
        const pathKey = (typeof entry?.path === 'string' && entry.path.trim()) || chunk[idx];
        const hasValidSigned =
          !entry?.error && Boolean(sanitizeSafeHttpUrl(entry?.signedUrl));
        if (pathKey && hasValidSigned) {
          existing.add(pathKey);
        }
      }
    } catch {
      fallbackCheckPaths.push(...chunk);
    }
  }

  // Fallback list per folder jika createSignedUrls gagal di level HTTP
  if (fallbackCheckPaths.length > 0) {
    const folderToFiles = new Map<string, string[]>();
    for (const fullPath of fallbackCheckPaths) {
      const lastSlash = fullPath.lastIndexOf('/');
      if (lastSlash <= 0) continue;
      const folder = fullPath.slice(0, lastSlash);
      const fileName = fullPath.slice(lastSlash + 1);
      if (!fileName) continue;
      const list = folderToFiles.get(folder) || [];
      list.push(fileName);
      folderToFiles.set(folder, list);
    }

    const entries = Array.from(folderToFiles.entries());
    const concurrency = 10;
    for (let i = 0; i < entries.length; i += concurrency) {
      await Promise.all(
        entries.slice(i, i + concurrency).map(async ([folder, expectedNames]) => {
          try {
            const { data } = await adminClient.storage
              .from(ONLINE_STORE_STORAGE_BUCKET)
              .list(folder, { limit: 1000 });
            if (!Array.isArray(data)) return;
            const presentNames = new Set(
              data.map((item) => String(item.name || '').trim()).filter(Boolean)
            );
            for (const fileName of expectedNames) {
              if (presentNames.has(fileName)) {
                existing.add(`${folder}/${fileName}`);
              }
            }
          } catch {
            // Non-fatal fallback
          }
        })
      );
    }
  }

  return existing;
}

function evaluateBackupAssetReference(params: {
  rawStoragePath: unknown;
  rawExternalUrl: unknown;
  tenantId: string;
  storeId: string;
  existingStorageSet: Set<string>;
}): {
  status: OnlineStoreRestoreAssetStatus;
  storagePath: string | null;
  externalUrl: string;
} {
  const cleanPath = typeof params.rawStoragePath === 'string' ? params.rawStoragePath.trim() : '';
  if (cleanPath) {
    if (!isSafeOnlineStoreStoragePath(cleanPath, params.tenantId, params.storeId)) {
      return { status: 'invalid_storage_path', storagePath: null, externalUrl: '' };
    }
    if (params.existingStorageSet.has(cleanPath)) {
      return { status: 'verified_storage', storagePath: cleanPath, externalUrl: '' };
    }
    return { status: 'missing_storage', storagePath: null, externalUrl: '' };
  }

  const safeExternal = extractSafeExternalAssetUrl(params.rawExternalUrl, null);
  if (safeExternal) {
    return { status: 'external_url', storagePath: null, externalUrl: safeExternal };
  }

  return { status: 'none', storagePath: null, externalUrl: '' };
}

export async function exportTenantOnlineStoreBackup(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot & { name?: string | null };
}): Promise<
  | { ok: true; fileName: string; backup: OnlineStoreBackupPayload }
  | { ok: false; status: number; error: string }
> {
  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('*')
    .eq('tenant_id', params.tenant.id)
    .maybeSingle();

  if (storeErr) {
    if (isMissingOnlineStoreSchemaError(storeErr)) {
      return {
        ok: false,
        status: 503,
        error: 'Skema Online Store belum tersedia di database.',
      };
    }
    return { ok: false, status: 500, error: storeErr.message };
  }

  if (!storeRow) {
    return {
      ok: false,
      status: 404,
      error: 'Toko online belum diinisialisasi sehingga belum ada konfigurasi yang dapat dibackup.',
    };
  }

  const store = normalizeStoreRow(storeRow as Record<string, unknown>);
  const [branchRes, branchProducts, curatedRows] = await Promise.all([
    params.adminClient
      .from('branches')
      .select('name')
      .eq('id', store.targetBranchId)
      .eq('tenant_id', params.tenant.id)
      .maybeSingle(),
    fetchAllBranchProductsForOnlineStoreBackup(
      params.adminClient,
      params.tenant.id,
      store.targetBranchId
    ),
    fetchAllCuratedProductsForOnlineStoreBackup(
      params.adminClient,
      params.tenant.id,
      store.id
    ),
  ]);

  const productMetaMap = new Map<number, { name: string; category: string }>();
  for (const p of branchProducts) {
    productMetaMap.set(p.id, { name: p.name, category: p.category });
  }

  const safeLogoPath =
    store.logoStoragePath && isSafeOnlineStoreStoragePath(store.logoStoragePath, params.tenant.id, store.id)
      ? store.logoStoragePath
      : null;
  const safeBannerPath =
    store.bannerStoragePath &&
    isSafeOnlineStoreStoragePath(store.bannerStoragePath, params.tenant.id, store.id)
      ? store.bannerStoragePath
      : null;

  const configSnapshot: OnlineStoreBackupConfigSnapshot = {
    templateCode: store.templateCode || 'katalog-bersih',
    themePreset: normalizeOnlineStoreThemePreset(store.themePreset),
    storeDisplayName: store.storeDisplayName || '',
    tagline: store.tagline || '',
    logoStoragePath: safeLogoPath,
    logoExternalUrl: extractSafeExternalAssetUrl(store.logoUrl, safeLogoPath),
    bannerStoragePath: safeBannerPath,
    bannerExternalUrl: extractSafeExternalAssetUrl(store.bannerUrl, safeBannerPath),
    whatsappNumber: store.whatsappNumber || '',
    pickupAddress: store.pickupAddress || '',
    openHours: store.openHours || '',
    isPublished: Boolean(store.isPublished),
    isOpen: store.isOpen !== false,
    closedMessage: store.closedMessage || '',
    allowPickup: store.allowPickup !== false,
    allowDelivery: store.allowDelivery !== false,
    checkoutNote: store.checkoutNote || '',
  };

  let publishedCount = 0;
  const productSnapshots: OnlineStoreBackupProductSnapshot[] = [];

  for (const row of curatedRows) {
    const productId = Number(row.product_id);
    if (!Number.isInteger(productId) || productId <= 0) continue;
    const posMeta = productMetaMap.get(productId);
    const isPublished = Boolean(row.is_published);
    if (isPublished) publishedCount += 1;

    const rawImgPath =
      typeof row.image_storage_path === 'string' &&
      isSafeOnlineStoreStoragePath(row.image_storage_path, params.tenant.id, store.id)
        ? row.image_storage_path.trim()
        : null;
    const minQtyNum = Number(row.min_qty);

    productSnapshots.push({
      productId,
      productName: posMeta?.name || '',
      category: posMeta?.category || '',
      isPublished,
      displayOrder: Number.isFinite(Number(row.display_order))
        ? Math.max(0, Math.min(99999, Math.trunc(Number(row.display_order))))
        : 100,
      publicTitle: typeof row.public_title === 'string' ? row.public_title : '',
      publicDescription: typeof row.public_description === 'string' ? row.public_description : '',
      imageStoragePath: rawImgPath,
      imageExternalUrl: extractSafeExternalAssetUrl(row.image_url, rawImgPath),
      allowCustomSize: row.allow_custom_size !== false,
      minQty: Number.isFinite(minQtyNum) && minQtyNum > 0 ? Math.min(100000, minQtyNum) : 1,
    });
  }

  const now = new Date();
  const branchName = String((branchRes.data as { name?: unknown } | null)?.name || '').trim();
  const backup: OnlineStoreBackupPayload = {
    format: ONLINE_STORE_BACKUP_FORMAT,
    schemaVersion: ONLINE_STORE_BACKUP_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    meta: {
      tenantName: String(params.tenant.name || store.storeDisplayName || 'Toko Anda').trim(),
      storeSlugSnapshot: store.slug,
      targetBranchNameSnapshot: branchName,
      curatedCount: productSnapshots.length,
      publishedCount,
    },
    config: configSnapshot,
    products: productSnapshots,
  };

  const safeSlugPart = store.slug.replace(/[^a-z0-9-]+/gi, '-').slice(0, 48) || 'online-store';
  const fileName = `Backup_OnlineStore_${safeSlugPart}_${formatWibBackupStamp(now)}_WIB.json`;

  return {
    ok: true,
    fileName,
    backup,
  };
}

function parseRawOnlineStoreBackup(
  raw: unknown
):
  | {
      ok: true;
      exportedAt: string | null;
      meta: { tenantName: string; storeSlugSnapshot: string; targetBranchNameSnapshot: string };
      config: Record<string, unknown> | null;
      products: Array<Record<string, unknown>>;
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Format file backup JSON tidak valid.' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.format !== ONLINE_STORE_BACKUP_FORMAT) {
    return {
      ok: false,
      error:
        'File ini bukan file backup khusus Online Store NalaMedia. Gunakan file .json hasil ekspor dari tab Backup Online Store.',
    };
  }
  const version = Number(obj.schemaVersion);
  if (version !== ONLINE_STORE_BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Versi skema backup (${String(obj.schemaVersion ?? '-')}) tidak didukung.`,
    };
  }

  const rawProducts = Array.isArray(obj.products) ? obj.products : [];
  if (rawProducts.length > ONLINE_STORE_BACKUP_MAX_PRODUCTS) {
    return {
      ok: false,
      error: `Jumlah produk di file backup (${rawProducts.length}) melebihi batas maksimal ${ONLINE_STORE_BACKUP_MAX_PRODUCTS} item.`,
    };
  }

  const validProducts = rawProducts.filter(
    (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item)
  );
  const rawConfig =
    obj.config && typeof obj.config === 'object' && !Array.isArray(obj.config)
      ? (obj.config as Record<string, unknown>)
      : null;
  const rawMeta =
    obj.meta && typeof obj.meta === 'object' && !Array.isArray(obj.meta)
      ? (obj.meta as Record<string, unknown>)
      : {};

  return {
    ok: true,
    exportedAt: typeof obj.exportedAt === 'string' && obj.exportedAt.trim() ? obj.exportedAt.trim() : null,
    meta: {
      tenantName: sanitizePlainText(rawMeta.tenantName, 100),
      storeSlugSnapshot: sanitizePlainText(rawMeta.storeSlugSnapshot, 80),
      targetBranchNameSnapshot: sanitizePlainText(rawMeta.targetBranchNameSnapshot, 80),
    },
    config: rawConfig,
    products: validProducts,
  };
}

export async function previewTenantOnlineStoreRestore(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  rawBackup: unknown;
}): Promise<OnlineStoreRestorePreviewResult | { ok: false; status: number; error: string }> {
  const entitlement = await evaluateTenantOnlineStoreAccess(params.adminClient, params.tenant);
  if (!entitlement.access.canAccess) {
    return {
      ok: false,
      status: 403,
      error: entitlement.access.lockMessage || 'Add-on Online Store tidak aktif.',
    };
  }

  const parsed = parseRawOnlineStoreBackup(params.rawBackup);
  if (parsed.ok === false) {
    return { ok: false, status: 400, error: parsed.error };
  }

  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('*')
    .eq('tenant_id', params.tenant.id)
    .maybeSingle();

  if (storeErr) {
    if (isMissingOnlineStoreSchemaError(storeErr)) {
      return { ok: false, status: 503, error: 'Skema Online Store belum tersedia di database.' };
    }
    return { ok: false, status: 500, error: storeErr.message };
  }
  if (!storeRow) {
    return {
      ok: false,
      status: 404,
      error: 'Inisialisasi toko online terlebih dahulu sebelum memulihkan backup.',
    };
  }

  const store = normalizeStoreRow(storeRow as Record<string, unknown>);
  const [branchRes, templatesRes, posProducts, curatedCountRes] = await Promise.all([
    params.adminClient
      .from('branches')
      .select('name')
      .eq('id', store.targetBranchId)
      .eq('tenant_id', params.tenant.id)
      .maybeSingle(),
    params.adminClient
      .from('online_store_templates')
      .select('code, is_active'),
    fetchAllBranchProductsForOnlineStoreBackup(
      params.adminClient,
      params.tenant.id,
      store.targetBranchId
    ),
    params.adminClient
      .from('tenant_online_store_products')
      .select('id', { count: 'exact', head: true })
      .eq('store_id', store.id)
      .eq('tenant_id', params.tenant.id),
  ]);

  const targetBranchName = String(
    (branchRes.data as { name?: unknown } | null)?.name || 'Cabang Target'
  ).trim();
  const activeTemplateCodes = new Set<string>(
    ((templatesRes.data || []) as Array<{ code?: unknown; is_active?: unknown }>)
      .filter((t) => t.is_active !== false && typeof t.code === 'string')
      .map((t) => String(t.code).trim().toLowerCase())
  );

  // Build deterministic POS product lookup indices for targetBranchId
  const posById = new Map<number, { id: number; name: string; category: string }>();
  const posByNameCat = new Map<string, Array<{ id: number; name: string; category: string }>>();
  const posByName = new Map<string, Array<{ id: number; name: string; category: string }>>();

  for (const p of posProducts) {
    posById.set(p.id, p);
    const nameKey = normalizeProductMatchKey(p.name);
    const catKey = normalizeProductMatchKey(p.category);
    if (nameKey) {
      const ncKey = `${nameKey}||${catKey}`;
      const listNc = posByNameCat.get(ncKey) || [];
      listNc.push(p);
      posByNameCat.set(ncKey, listNc);

      const listN = posByName.get(nameKey) || [];
      listN.push(p);
      posByName.set(nameKey, listN);
    }
  }

  interface NormalizedBackupRow {
    sourceIndex: number;
    backupProductId: number | null;
    backupProductName: string;
    backupCategory: string;
    nameKey: string;
    catKey: string;
    isPublished: boolean;
    displayOrder: number;
    publicTitle: string;
    publicDescription: string;
    allowCustomSize: boolean;
    minQty: number;
    rawImageStoragePath: string | null;
    rawImageExternalUrl: string;
  }

  const normalizedRows: NormalizedBackupRow[] = parsed.products.map((item, idx) => {
    const rawId = Number(item.productId);
    const backupProductId = Number.isInteger(rawId) && rawId > 0 ? rawId : null;
    const backupProductName = sanitizePlainText(item.productName, 160);
    const backupCategory = sanitizePlainText(item.category, 100);
    const minQtyNum = Number(item.minQty);
    return {
      sourceIndex: idx,
      backupProductId,
      backupProductName,
      backupCategory,
      nameKey: normalizeProductMatchKey(backupProductName),
      catKey: normalizeProductMatchKey(backupCategory),
      isPublished: Boolean(item.isPublished),
      displayOrder: Number.isFinite(Number(item.displayOrder))
        ? Math.max(0, Math.min(99999, Math.trunc(Number(item.displayOrder))))
        : (idx + 1) * 10,
      publicTitle: sanitizePlainText(item.publicTitle, 100),
      publicDescription: sanitizePlainText(item.publicDescription, 300),
      allowCustomSize: item.allowCustomSize !== false,
      minQty: Number.isFinite(minQtyNum) && minQtyNum > 0 ? Math.min(100000, minQtyNum) : 1,
      rawImageStoragePath:
        typeof item.imageStoragePath === 'string' && item.imageStoragePath.trim()
          ? item.imageStoragePath.trim()
          : null,
      rawImageExternalUrl:
        typeof item.imageExternalUrl === 'string'
          ? item.imageExternalUrl.trim()
          : typeof item.imageUrl === 'string'
            ? item.imageUrl.trim()
            : '',
    };
  });

  // 4-tier deterministic matching (resistant to product_id changes after POS restore)
  const claimedPosIds = new Set<number>();
  const matchedBySourceIndex = new Map<
    number,
    {
      posProduct: { id: number; name: string; category: string };
      strategy: Exclude<OnlineStoreRestoreReadyItem['matchStrategy'], 'unmatched'>;
      warning: string | null;
    }
  >();

  // Pass 1: exact productId + exact normalized productName
  for (const row of normalizedRows) {
    if (!row.backupProductId || !row.nameKey) continue;
    const pos = posById.get(row.backupProductId);
    if (pos && !claimedPosIds.has(pos.id) && normalizeProductMatchKey(pos.name) === row.nameKey) {
      claimedPosIds.add(pos.id);
      matchedBySourceIndex.set(row.sourceIndex, {
        posProduct: pos,
        strategy: 'id_and_name',
        warning: null,
      });
    }
  }

  // Pass 2: exact normalized productName + category (handles changed IDs post-POS restore)
  for (const row of normalizedRows) {
    if (matchedBySourceIndex.has(row.sourceIndex) || !row.nameKey) continue;
    const candidates = (posByNameCat.get(`${row.nameKey}||${row.catKey}`) || []).filter(
      (p) => !claimedPosIds.has(p.id)
    );
    if (candidates.length === 1) {
      const pos = candidates[0];
      claimedPosIds.add(pos.id);
      matchedBySourceIndex.set(row.sourceIndex, {
        posProduct: pos,
        strategy: 'name_and_category',
        warning:
          row.backupProductId && row.backupProductId !== pos.id
            ? `ID produk dipetakan ulang otomatis (#${row.backupProductId} → #${pos.id}) berdasarkan Nama + Kategori.`
            : null,
      });
    }
  }

  // Pass 3: exact normalized productName (unique unclaimed match, handles renamed category)
  for (const row of normalizedRows) {
    if (matchedBySourceIndex.has(row.sourceIndex) || !row.nameKey) continue;
    const candidates = (posByName.get(row.nameKey) || []).filter((p) => !claimedPosIds.has(p.id));
    if (candidates.length === 1) {
      const pos = candidates[0];
      claimedPosIds.add(pos.id);
      matchedBySourceIndex.set(row.sourceIndex, {
        posProduct: pos,
        strategy: 'name_only',
        warning: `Cocok berdasarkan Nama produk (kategori POS sekarang: "${pos.category || '-'}").`,
      });
    }
  }

  // Pass 4: productId fallback (handles in-place product rename when ID still belongs to target branch)
  for (const row of normalizedRows) {
    if (matchedBySourceIndex.has(row.sourceIndex) || !row.backupProductId) continue;
    const pos = posById.get(row.backupProductId);
    if (pos && !claimedPosIds.has(pos.id)) {
      claimedPosIds.add(pos.id);
      matchedBySourceIndex.set(row.sourceIndex, {
        posProduct: pos,
        strategy: 'id_only',
        warning: `Cocok berdasarkan ID #${pos.id} (nama di POS sekarang: "${pos.name}").`,
      });
    }
  }

  // Collect all candidate storage paths to verify existence in a single batched check
  const pathsToVerify: Array<string | null> = [];
  if (parsed.config) {
    if (typeof parsed.config.logoStoragePath === 'string') {
      pathsToVerify.push(parsed.config.logoStoragePath);
    }
    if (typeof parsed.config.bannerStoragePath === 'string') {
      pathsToVerify.push(parsed.config.bannerStoragePath);
    }
  }
  for (const row of normalizedRows) {
    if (matchedBySourceIndex.has(row.sourceIndex) && row.rawImageStoragePath) {
      pathsToVerify.push(row.rawImageStoragePath);
    }
  }

  const existingStorageSet = await verifyOnlineStoreStoragePathsExist(
    params.adminClient,
    params.tenant.id,
    store.id,
    pathsToVerify
  );

  // Evaluate config preview
  const configWarnings: string[] = [];
  let templateCodeResolved = store.templateCode || 'katalog-bersih';
  let templateFallbackFrom: string | null = null;
  let themePresetResolved = store.themePreset;
  let storeDisplayName = store.storeDisplayName;
  let logoAssetStatus: OnlineStoreRestoreAssetStatus = 'none';
  let bannerAssetStatus: OnlineStoreRestoreAssetStatus = 'none';

  if (parsed.config) {
    const incomingTpl = String(parsed.config.templateCode || '').trim().toLowerCase();
    if (incomingTpl) {
      if (activeTemplateCodes.has(incomingTpl) || incomingTpl === store.templateCode) {
        templateCodeResolved = incomingTpl;
      } else {
        templateFallbackFrom = incomingTpl;
        templateCodeResolved = store.templateCode || 'katalog-bersih';
        configWarnings.push(
          `Template "${incomingTpl}" sedang nonaktif/tidak tersedia; akan tetap menggunakan template aktif "${templateCodeResolved}".`
        );
      }
    }
    themePresetResolved = normalizeOnlineStoreThemePreset(
      parsed.config.themePreset ?? store.themePreset
    );
    storeDisplayName =
      sanitizePlainText(parsed.config.storeDisplayName, 80) || store.storeDisplayName;

    const logoEval = evaluateBackupAssetReference({
      rawStoragePath: parsed.config.logoStoragePath,
      rawExternalUrl: parsed.config.logoExternalUrl ?? parsed.config.logoUrl,
      tenantId: params.tenant.id,
      storeId: store.id,
      existingStorageSet,
    });
    logoAssetStatus = logoEval.status;
    if (logoEval.status === 'invalid_storage_path') {
      configWarnings.push(
        'Path storage logo dari file backup bukan milik toko ini sehingga diabaikan demi keamanan.'
      );
    } else if (logoEval.status === 'missing_storage') {
      configWarnings.push(
        'File logo khusus Online Store di backup tidak ditemukan lagi di Storage (akan dikosongkan / memakai fallback logo POS).'
      );
    }

    const bannerEval = evaluateBackupAssetReference({
      rawStoragePath: parsed.config.bannerStoragePath,
      rawExternalUrl: parsed.config.bannerExternalUrl ?? parsed.config.bannerUrl,
      tenantId: params.tenant.id,
      storeId: store.id,
      existingStorageSet,
    });
    bannerAssetStatus = bannerEval.status;
    if (bannerEval.status === 'invalid_storage_path') {
      configWarnings.push(
        'Path storage banner dari file backup bukan milik toko ini sehingga diabaikan demi keamanan.'
      );
    } else if (bannerEval.status === 'missing_storage') {
      configWarnings.push(
        'File banner di backup tidak ditemukan lagi di Storage (akan dikosongkan secara aman).'
      );
    }
  }

  // Assemble readyItems + unmatchedSamples + counters
  const readyItems: OnlineStoreRestoreReadyItem[] = [];
  const unmatchedSamples: OnlineStoreRestoreUnmatchedSample[] = [];
  let matchedByIdAndName = 0;
  let matchedByNameAndCategory = 0;
  let matchedByNameOnly = 0;
  let matchedByIdOnly = 0;
  let verifiedStorageAssets = 0;
  let missingStorageAssets = 0;
  let invalidStorageAssets = 0;
  let externalUrlAssets = 0;

  for (const row of normalizedRows) {
    const match = matchedBySourceIndex.get(row.sourceIndex);
    if (!match) {
      if (unmatchedSamples.length < 100) {
        const sameNameCandidates = row.nameKey ? posByName.get(row.nameKey) || [] : [];
        const reason =
          sameNameCandidates.length > 1
            ? 'Nama produk duplikat/ambigu di katalog POS cabang target.'
            : 'Produk tidak ditemukan di katalog POS cabang target (pastikan data POS sudah dipulihkan terlebih dahulu).';
        unmatchedSamples.push({
          sourceIndex: row.sourceIndex,
          backupProductId: row.backupProductId,
          backupProductName: row.backupProductName || `(ID #${row.backupProductId ?? '-'})`,
          backupCategory: row.backupCategory,
          reason,
        });
      }
      continue;
    }

    if (match.strategy === 'id_and_name') matchedByIdAndName += 1;
    else if (match.strategy === 'name_and_category') matchedByNameAndCategory += 1;
    else if (match.strategy === 'name_only') matchedByNameOnly += 1;
    else if (match.strategy === 'id_only') matchedByIdOnly += 1;

    const imgEval = evaluateBackupAssetReference({
      rawStoragePath: row.rawImageStoragePath,
      rawExternalUrl: row.rawImageExternalUrl,
      tenantId: params.tenant.id,
      storeId: store.id,
      existingStorageSet,
    });

    let warning = match.warning;
    if (imgEval.status === 'verified_storage') {
      verifiedStorageAssets += 1;
    } else if (imgEval.status === 'missing_storage') {
      missingStorageAssets += 1;
      warning = warning
        ? `${warning} File foto di Storage sudah tidak tersedia.`
        : 'File foto produk tidak ditemukan lagi di Storage (tautan foto akan dikosongkan).';
    } else if (imgEval.status === 'invalid_storage_path') {
      invalidStorageAssets += 1;
      warning = warning
        ? `${warning} Path foto lintas toko diabaikan.`
        : 'Path foto tidak cocok dengan ruang storage toko ini sehingga diabaikan.';
    } else if (imgEval.status === 'external_url') {
      externalUrlAssets += 1;
    }

    readyItems.push({
      sourceIndex: row.sourceIndex,
      backupProductId: row.backupProductId,
      backupProductName: row.backupProductName,
      backupCategory: row.backupCategory,
      matchedProductId: match.posProduct.id,
      matchedProductName: match.posProduct.name,
      matchedCategory: match.posProduct.category,
      matchStrategy: match.strategy,
      isPublished: row.isPublished,
      displayOrder: row.displayOrder,
      publicTitle: row.publicTitle,
      publicDescription: row.publicDescription,
      allowCustomSize: row.allowCustomSize,
      minQty: row.minQty,
      imageStoragePath: imgEval.storagePath,
      imageExternalUrl: imgEval.externalUrl,
      assetStatus: imgEval.status,
      warning,
    });
  }

  const globalWarnings: string[] = [];
  if (
    parsed.meta.storeSlugSnapshot &&
    parsed.meta.storeSlugSnapshot.toLowerCase() !== store.slug.toLowerCase()
  ) {
    globalWarnings.push(
      `File backup berasal dari slug "${parsed.meta.storeSlugSnapshot}". Slug toko aktif ("${store.slug}") tetap dikunci dan tidak akan berubah.`
    );
  }
  if (posProducts.length === 0 && normalizedRows.length > 0) {
    globalWarnings.push(
      `Cabang target "${targetBranchName}" belum memiliki produk POS. Pulihkan data master produk POS terlebih dahulu agar kurasi produk Online Store dapat dipetakan.`
    );
  }
  if (missingStorageAssets > 0) {
    globalWarnings.push(
      `${missingStorageAssets} foto produk tidak ditemukan lagi di Storage (kemungkinan sudah dihapus permanen dari Galeri Aset) dan akan dilewati secara aman.`
    );
  }
  if (invalidStorageAssets > 0) {
    globalWarnings.push(
      `${invalidStorageAssets} path foto tidak cocok dengan folder storage toko aktif dan ditolak otomatis demi keamanan.`
    );
  }

  return {
    ok: true,
    storeId: store.id,
    storeSlug: store.slug,
    targetBranchId: store.targetBranchId,
    targetBranchName,
    backupMeta: {
      exportedAt: parsed.exportedAt,
      tenantName: parsed.meta.tenantName,
      storeSlugSnapshot: parsed.meta.storeSlugSnapshot,
      targetBranchNameSnapshot: parsed.meta.targetBranchNameSnapshot,
    },
    configPreview: {
      hasConfig: Boolean(parsed.config),
      templateCodeResolved,
      templateFallbackFrom,
      themePresetResolved,
      storeDisplayName,
      logoAssetStatus,
      bannerAssetStatus,
      warnings: configWarnings,
    },
    summary: {
      totalInBackup: normalizedRows.length,
      matchedCount: readyItems.length,
      matchedByIdAndName,
      matchedByNameAndCategory,
      matchedByNameOnly,
      matchedByIdOnly,
      unmatchedCount: normalizedRows.length - readyItems.length,
      verifiedStorageAssets,
      missingStorageAssets,
      invalidStorageAssets,
      externalUrlAssets,
      currentCuratedCount: Number(curatedCountRes.count || 0),
      currentPosProductCount: posProducts.length,
    },
    readyItems,
    unmatchedSamples,
    warnings: globalWarnings,
  };
}

export async function executeTenantOnlineStoreRestoreChunk(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  actorUserId: string;
  actorEmail: string;
  applyConfig?: boolean;
  config?: Record<string, unknown> | null;
  replaceExistingCuration?: boolean;
  chunkIndex?: number;
  items?: Array<Record<string, unknown>>;
}): Promise<OnlineStoreRestoreChunkResult | { ok: false; status: number; error: string }> {
  const entitlement = await evaluateTenantOnlineStoreAccess(params.adminClient, params.tenant);
  if (!entitlement.access.canAccess) {
    return {
      ok: false,
      status: 403,
      error: entitlement.access.lockMessage || 'Add-on Online Store tidak aktif.',
    };
  }

  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('*')
    .eq('tenant_id', params.tenant.id)
    .maybeSingle();

  if (storeErr) {
    if (isMissingOnlineStoreSchemaError(storeErr)) {
      return { ok: false, status: 503, error: 'Skema Online Store belum tersedia di database.' };
    }
    return { ok: false, status: 500, error: storeErr.message };
  }
  if (!storeRow) {
    return {
      ok: false,
      status: 404,
      error: 'Inisialisasi toko online terlebih dahulu sebelum memulihkan backup.',
    };
  }

  const store = normalizeStoreRow(storeRow as Record<string, unknown>);
  const chunkIndex = Number.isFinite(Number(params.chunkIndex))
    ? Math.max(0, Math.trunc(Number(params.chunkIndex)))
    : 0;
  const rawItems = Array.isArray(params.items) ? params.items : [];
  if (rawItems.length > 300) {
    return {
      ok: false,
      status: 400,
      error: 'Maksimal 300 item produk per batch restore agar stabil dan bebas timeout.',
    };
  }

  const warnings: string[] = [];
  let configUpdated = false;
  let clearedPreviousCuration = false;
  let savedCount = 0;
  let skippedInvalidProducts = 0;
  let skippedInvalidAssets = 0;

  // Collect all candidate storage paths in this request to verify existence server-side
  const candidatePaths: Array<string | null> = [];
  if (params.applyConfig && params.config && typeof params.config === 'object') {
    if (typeof params.config.logoStoragePath === 'string') {
      candidatePaths.push(params.config.logoStoragePath);
    }
    if (typeof params.config.bannerStoragePath === 'string') {
      candidatePaths.push(params.config.bannerStoragePath);
    }
  }
  for (const item of rawItems) {
    if (typeof item?.imageStoragePath === 'string') {
      candidatePaths.push(item.imageStoragePath);
    }
  }

  const existingStorageSet = await verifyOnlineStoreStoragePathsExist(
    params.adminClient,
    params.tenant.id,
    store.id,
    candidatePaths
  );

  // 1. Optional Config Restore (hanya field tampilan/operasional; KUNCI id, tenant_id, target_branch_id, slug, slug_locked)
  if (params.applyConfig && params.config && typeof params.config === 'object' && chunkIndex === 0) {
    const cfg = params.config;
    const updatePayload: Record<string, unknown> = {
      updated_by_user_id: params.actorUserId,
      updated_by_email: params.actorEmail,
    };

    const incomingTpl = String(cfg.templateCode || '').trim().toLowerCase();
    if (incomingTpl) {
      const { data: tplRow } = await params.adminClient
        .from('online_store_templates')
        .select('code, is_active')
        .eq('code', incomingTpl)
        .maybeSingle();
      if (tplRow && (tplRow.is_active !== false || incomingTpl === store.templateCode)) {
        updatePayload.template_code = incomingTpl;
      } else {
        warnings.push(
          `Template "${incomingTpl}" tidak aktif/tidak tersedia; mempertahankan template "${store.templateCode}".`
        );
      }
    }

    if (cfg.themePreset !== undefined) {
      updatePayload.theme_preset = normalizeOnlineStoreThemePreset(cfg.themePreset);
    }
    if (typeof cfg.storeDisplayName === 'string') {
      const cleanName = sanitizePlainText(cfg.storeDisplayName, 80);
      if (cleanName) updatePayload.store_display_name = cleanName;
    }
    if (typeof cfg.tagline === 'string') {
      updatePayload.tagline = sanitizePlainText(cfg.tagline, 140);
    }
    if (typeof cfg.whatsappNumber === 'string') {
      const normWa = normalizeWhatsappNumber(cfg.whatsappNumber);
      if (!normWa || (normWa.length >= 10 && normWa.length <= 16)) {
        updatePayload.whatsapp_number = normWa;
      }
    }
    if (typeof cfg.pickupAddress === 'string') {
      updatePayload.pickup_address = sanitizePlainText(cfg.pickupAddress, 240);
    }
    if (typeof cfg.openHours === 'string') {
      updatePayload.open_hours = sanitizePlainText(cfg.openHours, 100);
    }
    if (typeof cfg.isPublished === 'boolean') {
      updatePayload.is_published = cfg.isPublished;
    }
    if (typeof cfg.isOpen === 'boolean') {
      updatePayload.is_open = cfg.isOpen;
    }
    if (typeof cfg.closedMessage === 'string') {
      updatePayload.closed_message = sanitizePlainText(cfg.closedMessage, 220);
    }
    if (typeof cfg.checkoutNote === 'string') {
      updatePayload.checkout_note = sanitizePlainText(cfg.checkoutNote, 260);
    }

    const nextAllowPickup =
      typeof cfg.allowPickup === 'boolean' ? cfg.allowPickup : store.allowPickup;
    const nextAllowDelivery =
      typeof cfg.allowDelivery === 'boolean' ? cfg.allowDelivery : store.allowDelivery;
    updatePayload.allow_pickup = !nextAllowPickup && !nextAllowDelivery ? true : nextAllowPickup;
    updatePayload.allow_delivery = nextAllowDelivery;

    const logoEval = evaluateBackupAssetReference({
      rawStoragePath: cfg.logoStoragePath,
      rawExternalUrl: cfg.logoExternalUrl ?? cfg.logoUrl,
      tenantId: params.tenant.id,
      storeId: store.id,
      existingStorageSet,
    });
    if (logoEval.status === 'verified_storage' && logoEval.storagePath) {
      updatePayload.logo_storage_path = logoEval.storagePath;
      updatePayload.logo_url =
        (await resolveStoreLogoBucketUrl(params.adminClient, logoEval.storagePath, '')) || null;
    } else if (logoEval.status === 'external_url' && logoEval.externalUrl) {
      updatePayload.logo_storage_path = null;
      updatePayload.logo_url = logoEval.externalUrl;
    } else {
      updatePayload.logo_storage_path = null;
      updatePayload.logo_url = null;
      if (logoEval.status === 'invalid_storage_path' || logoEval.status === 'missing_storage') {
        skippedInvalidAssets += 1;
      }
    }

    const bannerEval = evaluateBackupAssetReference({
      rawStoragePath: cfg.bannerStoragePath,
      rawExternalUrl: cfg.bannerExternalUrl ?? cfg.bannerUrl,
      tenantId: params.tenant.id,
      storeId: store.id,
      existingStorageSet,
    });
    if (bannerEval.status === 'verified_storage' && bannerEval.storagePath) {
      updatePayload.banner_storage_path = bannerEval.storagePath;
      updatePayload.banner_url =
        (await resolveStoreLogoBucketUrl(params.adminClient, bannerEval.storagePath, '')) || null;
    } else if (bannerEval.status === 'external_url' && bannerEval.externalUrl) {
      updatePayload.banner_storage_path = null;
      updatePayload.banner_url = bannerEval.externalUrl;
    } else {
      updatePayload.banner_storage_path = null;
      updatePayload.banner_url = null;
      if (bannerEval.status === 'invalid_storage_path' || bannerEval.status === 'missing_storage') {
        skippedInvalidAssets += 1;
      }
    }

    const { error: updErr } = await params.adminClient
      .from('tenant_online_stores')
      .update(updatePayload)
      .eq('id', store.id)
      .eq('tenant_id', params.tenant.id);

    if (updErr) {
      return { ok: false, status: 500, error: `Gagal memulihkan pengaturan etalase: ${updErr.message}` };
    }
    configUpdated = true;
  }

  // 2. Optional Replace Existing Curation (HANYA menghapus baris kurasi tenant_online_store_products toko ini)
  if (params.replaceExistingCuration === true && chunkIndex === 0) {
    const { error: clearErr } = await params.adminClient
      .from('tenant_online_store_products')
      .delete()
      .eq('store_id', store.id)
      .eq('tenant_id', params.tenant.id);

    if (clearErr) {
      return {
        ok: false,
        status: 500,
        error: `Gagal membersihkan kurasi produk lama: ${clearErr.message}`,
      };
    }
    clearedPreviousCuration = true;
  }

  // 3. Chunked Upsert Curated Products (Re-validasi product_id cabang target & prefix storagePath di server)
  if (rawItems.length > 0) {
    const dedupByProductId = new Map<number, Record<string, unknown>>();
    for (const item of rawItems) {
      const pid = Number(item?.matchedProductId ?? item?.productId);
      if (!Number.isInteger(pid) || pid <= 0) {
        skippedInvalidProducts += 1;
        continue;
      }
      dedupByProductId.set(pid, item);
    }

    const candidateProductIds = Array.from(dedupByProductId.keys());
    if (candidateProductIds.length > 0) {
      const { data: validProducts, error: checkErr } = await params.adminClient
        .from('products')
        .select('id')
        .eq('tenant_id', params.tenant.id)
        .eq('branch_id', store.targetBranchId)
        .in('id', candidateProductIds);

      if (checkErr) {
        return { ok: false, status: 500, error: checkErr.message };
      }

      const validIdSet = new Set(
        (validProducts || []).map((r) => Number((r as Record<string, unknown>).id))
      );

      const verifiedPathsForSigning: string[] = [];
      const preparedEntries: Array<{
        productId: number;
        item: Record<string, unknown>;
        storagePath: string | null;
        externalUrl: string;
      }> = [];

      for (const [productId, item] of dedupByProductId.entries()) {
        if (!validIdSet.has(productId)) {
          skippedInvalidProducts += 1;
          continue;
        }
        const imgEval = evaluateBackupAssetReference({
          rawStoragePath: item.imageStoragePath,
          rawExternalUrl: item.imageExternalUrl ?? item.imageUrl,
          tenantId: params.tenant.id,
          storeId: store.id,
          existingStorageSet,
        });
        if (imgEval.status === 'invalid_storage_path' || imgEval.status === 'missing_storage') {
          skippedInvalidAssets += 1;
        }
        if (imgEval.storagePath) {
          verifiedPathsForSigning.push(imgEval.storagePath);
        }
        preparedEntries.push({
          productId,
          item,
          storagePath: imgEval.storagePath,
          externalUrl: imgEval.externalUrl,
        });
      }

      const signedUrlsMap = await resolveStoreBucketUrlsBatch(
        params.adminClient,
        verifiedPathsForSigning
      );

      const nowIso = new Date().toISOString();
      const rowsToUpsert = preparedEntries.map(({ productId, item, storagePath, externalUrl }) => {
        const minQtyNum = Number(item.minQty);
        const resolvedUrl = storagePath
          ? signedUrlsMap.get(storagePath) || null
          : externalUrl || null;
        return {
          tenant_id: params.tenant.id,
          store_id: store.id,
          product_id: productId,
          is_published: Boolean(item.isPublished),
          display_order: Number.isFinite(Number(item.displayOrder))
            ? Math.max(0, Math.min(99999, Math.trunc(Number(item.displayOrder))))
            : 100,
          public_title: sanitizePlainText(item.publicTitle, 100) || null,
          public_description: sanitizePlainText(item.publicDescription, 300),
          image_url: resolvedUrl,
          image_storage_path: storagePath,
          allow_custom_size: item.allowCustomSize !== false,
          min_qty: Number.isFinite(minQtyNum) && minQtyNum > 0 ? Math.min(100000, minQtyNum) : 1,
          updated_at: nowIso,
        };
      });

      const dbBatchSize = 200;
      for (let i = 0; i < rowsToUpsert.length; i += dbBatchSize) {
        const sub = rowsToUpsert.slice(i, i + dbBatchSize);
        const { error: upsertErr } = await params.adminClient
          .from('tenant_online_store_products')
          .upsert(sub, { onConflict: 'store_id,product_id' });
        if (upsertErr) {
          return {
            ok: false,
            status: 500,
            error: `Gagal menyimpan batch kurasi produk: ${upsertErr.message}`,
          };
        }
        savedCount += sub.length;
      }
    }
  }

  const { count: publishedCount } = await params.adminClient
    .from('tenant_online_store_products')
    .select('id', { count: 'exact', head: true })
    .eq('store_id', store.id)
    .eq('tenant_id', params.tenant.id)
    .eq('is_published', true);

  return {
    ok: true,
    configUpdated,
    clearedPreviousCuration,
    savedCount,
    skippedInvalidProducts,
    skippedInvalidAssets,
    publishedCount: Number(publishedCount || 0),
    warnings,
  };
}

// ============================================================================
// DIGITAL MEMBER CARD CONFIG (Storage Option A — Zero SQL Migration)
// Stored at: {tenantId}/online-store/{storeId}/member-card/config.json
// ============================================================================

function getMemberCardConfigStoragePath(tenantId: string, storeId: string): string {
  return `${tenantId}/online-store/${storeId}/member-card/config.json`;
}

function containsTwelveDigitSequence(value: string): boolean {
  const digitsOnly = String(value || '').replace(/\D+/g, '');
  return digitsOnly.length >= 12;
}

async function loadRawMemberCardConfigFromStorage(
  adminClient: SupabaseClient,
  tenantId: string,
  storeId: string
): Promise<OnlineStoreMemberCardConfig> {
  const configPath = getMemberCardConfigStoragePath(tenantId, storeId);
  if (!isSafeOnlineStoreStoragePath(configPath, tenantId, storeId)) {
    return { ...DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG };
  }

  try {
    const { data, error } = await adminClient.storage
      .from(ONLINE_STORE_STORAGE_BUCKET)
      .download(configPath);
    if (error || !data) {
      return { ...DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG };
    }
    const text = await data.text();
    if (!text.trim()) {
      return { ...DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG };
    }
    const parsed = JSON.parse(text) as Partial<OnlineStoreMemberCardConfig>;
    const normalized = normalizeOnlineStoreMemberCardConfig(parsed);
    const safeFrontPath =
      normalized.frontBgStoragePath &&
      isSafeOnlineStoreStoragePath(normalized.frontBgStoragePath, tenantId, storeId)
        ? normalized.frontBgStoragePath
        : null;
    const safeBackPath =
      normalized.backBgStoragePath &&
      isSafeOnlineStoreStoragePath(normalized.backBgStoragePath, tenantId, storeId)
        ? normalized.backBgStoragePath
        : null;
    return {
      ...normalized,
      frontBgStoragePath: safeFrontPath,
      backBgStoragePath: safeBackPath,
      frontBgUrl: '',
      backBgUrl: '',
    };
  } catch {
    return { ...DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG };
  }
}

async function resolveMemberCardConfigUrls(
  adminClient: SupabaseClient,
  tenantId: string,
  storeId: string,
  rawConfig: OnlineStoreMemberCardConfig
): Promise<OnlineStoreMemberCardConfig> {
  const safeFrontPath =
    rawConfig.frontBgStoragePath &&
    isSafeOnlineStoreStoragePath(rawConfig.frontBgStoragePath, tenantId, storeId)
      ? rawConfig.frontBgStoragePath
      : null;
  const safeBackPath =
    rawConfig.backBgStoragePath &&
    isSafeOnlineStoreStoragePath(rawConfig.backBgStoragePath, tenantId, storeId)
      ? rawConfig.backBgStoragePath
      : null;

  const [frontBgUrl, backBgUrl] = await Promise.all([
    safeFrontPath ? resolveStoreLogoBucketUrl(adminClient, safeFrontPath, '') : Promise.resolve(''),
    safeBackPath ? resolveStoreLogoBucketUrl(adminClient, safeBackPath, '') : Promise.resolve(''),
  ]);

  return {
    ...rawConfig,
    frontBgStoragePath: safeFrontPath,
    backBgStoragePath: safeBackPath,
    frontBgUrl,
    backBgUrl,
  };
}

export async function getTenantOnlineStoreMemberCardConfig(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
}): Promise<
  | {
      ok: true;
      storeId: string;
      slug: string;
      storeDisplayName: string;
      branchName: string;
      logoUrl: string;
      whatsappNumber: string;
      pickupAddress: string;
      openHours: string;
      config: OnlineStoreMemberCardConfig;
    }
  | { ok: false; status: number; error: string }
> {
  const entitlement = await evaluateTenantOnlineStoreAccess(params.adminClient, params.tenant);
  if (!entitlement.access.canAccess) {
    return {
      ok: false,
      status: 403,
      error: entitlement.access.lockMessage || 'Add-on Online Store tidak aktif.',
    };
  }

  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select(
      'id, slug, store_display_name, target_branch_id, logo_url, logo_storage_path, whatsapp_number, pickup_address, open_hours'
    )
    .eq('tenant_id', params.tenant.id)
    .maybeSingle();

  if (storeErr || !storeRow) {
    return { ok: false, status: 404, error: 'Inisialisasi toko online terlebih dahulu.' };
  }

  const r = storeRow as Record<string, unknown>;
  const storeId = String(r.id);
  const targetBranchId = String(r.target_branch_id || '');

  const [tenantRes, branchRes, rawCfg] = await Promise.all([
    params.adminClient
      .from('tenants')
      .select('name, logo_url')
      .eq('id', params.tenant.id)
      .maybeSingle(),
    targetBranchId
      ? params.adminClient
          .from('branches')
          .select('name, phone, address')
          .eq('id', targetBranchId)
          .eq('tenant_id', params.tenant.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    loadRawMemberCardConfigFromStorage(params.adminClient, params.tenant.id, storeId),
  ]);

  const tenantRow = (tenantRes.data || {}) as Record<string, unknown>;
  const branchRow = (branchRes.data || {}) as Record<string, unknown>;

  const [resolvedConfig, resolvedLogoUrl, fallbackMainLogoUrl] = await Promise.all([
    resolveMemberCardConfigUrls(params.adminClient, params.tenant.id, storeId, rawCfg),
    resolveStoreLogoBucketUrl(
      params.adminClient,
      String(r.logo_storage_path || ''),
      String(r.logo_url || '')
    ),
    resolveTenantFallbackMainLogoUrl(params.adminClient, params.tenant.id, tenantRow.logo_url).catch(
      () => ''
    ),
  ]);

  return {
    ok: true,
    storeId,
    slug: String(r.slug || '').toLowerCase(),
    storeDisplayName: String(r.store_display_name || tenantRow.name || '').trim(),
    branchName: String(branchRow.name || '').trim(),
    logoUrl: resolvedLogoUrl || fallbackMainLogoUrl,
    whatsappNumber:
      String(r.whatsapp_number || '').trim() || normalizeWhatsappNumber(String(branchRow.phone || '')),
    pickupAddress: String(r.pickup_address || '').trim() || String(branchRow.address || '').trim(),
    openHours: String(r.open_hours || '').trim(),
    config: resolvedConfig,
  };
}

export async function saveTenantOnlineStoreMemberCardConfig(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  patch: Partial<OnlineStoreMemberCardConfig>;
  actorEmail?: string;
}): Promise<
  | { ok: true; storeId: string; config: OnlineStoreMemberCardConfig }
  | { ok: false; status: number; error: string }
> {
  const entitlement = await evaluateTenantOnlineStoreAccess(params.adminClient, params.tenant);
  if (!entitlement.access.canAccess) {
    return {
      ok: false,
      status: 403,
      error: entitlement.access.lockMessage || 'Add-on Online Store tidak aktif.',
    };
  }

  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('id')
    .eq('tenant_id', params.tenant.id)
    .maybeSingle();

  if (storeErr || !storeRow) {
    return { ok: false, status: 404, error: 'Inisialisasi toko online terlebih dahulu.' };
  }

  const storeId = String((storeRow as Record<string, unknown>).id);
  const existing = await loadRawMemberCardConfigFromStorage(
    params.adminClient,
    params.tenant.id,
    storeId
  );

  const nextFrontPath =
    params.patch.frontBgStoragePath !== undefined
      ? String(params.patch.frontBgStoragePath || '').trim() || null
      : existing.frontBgStoragePath;
  const nextBackPath =
    params.patch.backBgStoragePath !== undefined
      ? String(params.patch.backBgStoragePath || '').trim() || null
      : existing.backBgStoragePath;

  if (nextFrontPath && !isSafeOnlineStoreStoragePath(nextFrontPath, params.tenant.id, storeId)) {
    return { ok: false, status: 400, error: 'Path background depan kartu member tidak valid.' };
  }
  if (nextBackPath && !isSafeOnlineStoreStoragePath(nextBackPath, params.tenant.id, storeId)) {
    return { ok: false, status: 400, error: 'Path background belakang kartu member tidak valid.' };
  }

  const rawSecurityNote =
    params.patch.securityNote !== undefined
      ? sanitizePlainText(params.patch.securityNote, 160)
      : existing.securityNote;

  if (containsTwelveDigitSequence(rawSecurityNote)) {
    return {
      ok: false,
      status: 400,
      error: 'Catatan keamanan kartu tidak boleh memuat nomor ID atau rangkaian 12 digit angka.',
    };
  }

  const nowIso = new Date().toISOString();
  const merged = normalizeOnlineStoreMemberCardConfig({
    ...existing,
    ...params.patch,
    frontBgStoragePath: nextFrontPath,
    backBgStoragePath: nextBackPath,
    frontBgUrl: '',
    backBgUrl: '',
    securityNote: rawSecurityNote || existing.securityNote,
    updatedAt: nowIso,
    updatedByEmail: sanitizePlainText(params.actorEmail || '', 120) || null,
  });

  const configPath = getMemberCardConfigStoragePath(params.tenant.id, storeId);
  if (!isSafeOnlineStoreStoragePath(configPath, params.tenant.id, storeId)) {
    return { ok: false, status: 400, error: 'Path konfigurasi kartu member tidak valid.' };
  }

  const payloadBytes = Buffer.from(
    JSON.stringify(
      {
        version: 1,
        presetId: merged.presetId,
        frontBgStoragePath: merged.frontBgStoragePath,
        backBgStoragePath: merged.backBgStoragePath,
        overlayOpacity: merged.overlayOpacity,
        qrEnabled: merged.qrEnabled,
        qrTarget: merged.qrTarget,
        securityNote: merged.securityNote,
        tierColors: merged.tierColors || {},
        updatedAt: merged.updatedAt,
        updatedByEmail: merged.updatedByEmail,
      },
      null,
      2
    ),
    'utf8'
  );

  const { error: uploadErr } = await params.adminClient.storage
    .from(ONLINE_STORE_STORAGE_BUCKET)
    .upload(configPath, payloadBytes, {
      contentType: 'application/json',
      upsert: true,
      cacheControl: '60',
    });

  if (uploadErr) {
    return {
      ok: false,
      status: 500,
      error: `Gagal menyimpan konfigurasi kartu member: ${uploadErr.message}`,
    };
  }

  const resolvedConfig = await resolveMemberCardConfigUrls(
    params.adminClient,
    params.tenant.id,
    storeId,
    merged
  );

  return {
    ok: true,
    storeId,
    config: resolvedConfig,
  };
}

export async function getPublicStorefrontMemberCardConfig(params: {
  adminClient: SupabaseClient;
  slug: string;
  allowUnpublishedPreviewForTenantId?: string | null;
}): Promise<
  | { ok: true; config: OnlineStoreMemberCardConfig }
  | { ok: false; status: number; error: string }
> {
  const cleanSlug = String(params.slug || '').trim().toLowerCase();
  if (!isValidOnlineStoreSlug(cleanSlug)) {
    return { ok: false, status: 404, error: 'Toko online tidak ditemukan.' };
  }

  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('id, tenant_id, is_published, customer_accounts_enabled')
    .ilike('slug', cleanSlug)
    .maybeSingle();

  if (storeErr || !storeRow) {
    return { ok: false, status: 404, error: 'Toko online tidak ditemukan.' };
  }

  const r = storeRow as Record<string, unknown>;
  const storeId = String(r.id);
  const tenantId = String(r.tenant_id);
  const isOwnerPreview =
    Boolean(params.allowUnpublishedPreviewForTenantId) &&
    params.allowUnpublishedPreviewForTenantId === tenantId;

  if (!Boolean(r.is_published) && !isOwnerPreview) {
    return { ok: false, status: 404, error: 'Toko online tidak tersedia.' };
  }

  const { data: tenantRow } = await params.adminClient
    .from('tenants')
    .select('id, plan, status, trial_ends_at, current_period_end')
    .eq('id', tenantId)
    .maybeSingle();

  if (!tenantRow) {
    return { ok: false, status: 404, error: 'Toko online tidak ditemukan.' };
  }

  const entitlement = await evaluateTenantOnlineStoreAccess(params.adminClient, {
    id: String(tenantRow.id),
    plan: tenantRow.plan,
    status: tenantRow.status,
    trial_ends_at: (tenantRow as Record<string, unknown>).trial_ends_at as string | null | undefined,
    current_period_end: (tenantRow as Record<string, unknown>).current_period_end as
      | string
      | null
      | undefined,
  });

  if (!entitlement.access.canAccess) {
    return { ok: false, status: 404, error: 'Toko online tidak tersedia saat ini.' };
  }

  if (r.customer_accounts_enabled !== true && !isOwnerPreview) {
    return { ok: false, status: 403, error: 'Mode member belum diaktifkan pada toko ini.' };
  }

  const rawCfg = await loadRawMemberCardConfigFromStorage(params.adminClient, tenantId, storeId);
  const resolved = await resolveMemberCardConfigUrls(params.adminClient, tenantId, storeId, rawCfg);

  return {
    ok: true,
    config: resolved,
  };
}


