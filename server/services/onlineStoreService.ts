import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BUILTIN_ONLINE_STORE_TEMPLATES,
  ONLINE_STORE_MAX_BANNER_BYTES,
  ONLINE_STORE_MAX_LOGO_BYTES,
  ONLINE_STORE_MAX_PRODUCT_IMAGE_BYTES,
  ONLINE_STORE_RANDOM_ALPHABET,
  ONLINE_STORE_STORAGE_BUCKET,
  computeStorefrontItemEstimate,
  formatOnlineStoreOrderForWhatsapp,
  isCategoryAreaBased,
  isSafeOnlineStoreStoragePath,
  isValidOnlineStoreSlug,
  normalizeOnlineStorePrefix,
  normalizeOnlineStoreThemePreset,
  sanitizeSafeHttpUrl,
  sanitizeSafeHttpsDesignUrl,
  type OnlineStoreOrderItemSnapshot,
  type OnlineStoreOrderRecord,
  type OnlineStoreOrderStatus,
  type OnlineStoreTemplateMeta,
  type OnlineStoreThemePresetId,
  type PublicStorefrontFinishing,
  type PublicStorefrontPayload,
  type PublicStorefrontProduct,
  type TenantOnlineStoreConfig,
  type TenantOnlineStoreProductAdminRow,
} from '../../shared/onlineStoreTypes.js';
import type { EffectiveAddonAccess } from '../../shared/tenantAiTypes.js';
import {
  evaluateAddonAccess,
  loadTenantAddonsRows,
  type TenantSubscriptionSnapshot,
} from './addonEntitlementService.js';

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

async function resolveStoreAssetsUrls(
  adminClient: SupabaseClient,
  store: TenantOnlineStoreConfig
): Promise<TenantOnlineStoreConfig> {
  const [logoUrl, bannerUrl] = await Promise.all([
    store.logoStoragePath && isSafeOnlineStoreStoragePath(store.logoStoragePath, store.tenantId, store.id)
      ? resolveStoreLogoBucketUrl(adminClient, store.logoStoragePath, store.logoUrl)
      : Promise.resolve(sanitizeSafeHttpUrl(store.logoUrl)),
    store.bannerStoragePath && isSafeOnlineStoreStoragePath(store.bannerStoragePath, store.tenantId, store.id)
      ? resolveStoreLogoBucketUrl(adminClient, store.bannerStoragePath, store.bannerUrl)
      : Promise.resolve(sanitizeSafeHttpUrl(store.bannerUrl)),
  ]);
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
    const { data: settingsRow } = await adminClient
      .from('app_settings')
      .select('value')
      .eq('tenant_id', tenantId)
      .eq('key', 'store_info')
      .maybeSingle();
    const val = (settingsRow as { value?: Record<string, unknown> } | null)?.value;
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
      itemNote: String(it.itemNote || ''),
    }));

  const rawStatus = String(raw.status || 'pending_review');
  const status: OnlineStoreOrderStatus =
    rawStatus === 'confirmed' || rawStatus === 'converted_to_pos' || rawStatus === 'cancelled'
      ? rawStatus
      : 'pending_review';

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
    estimatedTotal: Number(raw.estimated_total || 0),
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
    createdAt: String(raw.created_at || ''),
    updatedAt: String(raw.updated_at || ''),
  };
}

export async function evaluateTenantOnlineStoreAccess(
  adminClient: SupabaseClient,
  tenant: TenantSubscriptionSnapshot
): Promise<{
  addonsSchemaNotReady: boolean;
  access: EffectiveAddonAccess;
}> {
  const addonsRes = await loadTenantAddonsRows(adminClient, tenant.id);
  const access = evaluateAddonAccess({
    addonCode: 'online_store',
    tenant,
    record: addonsRes.records.online_store,
  });
  return {
    addonsSchemaNotReady: addonsRes.schemaNotReady,
    access,
  };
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
}> {
  const [entitlementRes, templatesRes, branchesRes, storeRes] = await Promise.all([
    evaluateTenantOnlineStoreAccess(params.adminClient, params.tenant),
    listOnlineStoreTemplates(params.adminClient, { includeInactive: false }),
    params.adminClient
      .from('branches')
      .select('id, name, code, is_default, is_active, address, phone')
      .eq('tenant_id', params.tenant.id)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: true }),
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
      };
    }
    throw storeRes.error;
  }

  const rawStore = storeRes.data
    ? normalizeStoreRow(storeRes.data as Record<string, unknown>)
    : null;
  const store = rawStore ? await resolveStoreAssetsUrls(params.adminClient, rawStore) : null;

  let publishedProductCount = 0;
  let pendingOrdersCount = 0;

  if (store) {
    const [prodCountRes, pendingCountRes] = await Promise.all([
      params.adminClient
        .from('tenant_online_store_products')
        .select('id', { count: 'exact', head: true })
        .eq('store_id', store.id)
        .eq('is_published', true),
      params.adminClient
        .from('online_store_orders')
        .select('id', { count: 'exact', head: true })
        .eq('store_id', store.id)
        .eq('status', 'pending_review'),
    ]);
    publishedProductCount = prodCountRes.count || 0;
    pendingOrdersCount = pendingCountRes.count || 0;
  }

  return {
    schemaNotReady: templatesRes.schemaNotReady,
    addonAccess: entitlementRes.access,
    store,
    templates: templatesRes.templates,
    branches,
    publishedProductCount,
    pendingOrdersCount,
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
  if (typeof params.patch.checkoutNote === 'string') {
    updatePayload.checkout_note = sanitizePlainText(params.patch.checkoutNote, 260);
  }

  if (params.patch.logoUrl === '' || params.patch.logoUrl === null) {
    updatePayload.logo_url = null;
    updatePayload.logo_storage_path = null;
  } else if (typeof params.patch.logoUrl === 'string') {
    const safeLogo = sanitizeSafeHttpUrl(params.patch.logoUrl);
    if (safeLogo) {
      updatePayload.logo_url = safeLogo;
      if (
        typeof params.patch.logoStoragePath === 'string' &&
        isSafeOnlineStoreStoragePath(params.patch.logoStoragePath, params.tenant.id, current.id)
      ) {
        updatePayload.logo_storage_path = params.patch.logoStoragePath.trim();
      }
    }
  }

  if (params.patch.bannerUrl === '' || params.patch.bannerUrl === null) {
    updatePayload.banner_url = null;
    updatePayload.banner_storage_path = null;
  } else if (typeof params.patch.bannerUrl === 'string') {
    const safeBanner = sanitizeSafeHttpUrl(params.patch.bannerUrl);
    if (safeBanner) {
      updatePayload.banner_url = safeBanner;
      if (
        typeof params.patch.bannerStoragePath === 'string' &&
        isSafeOnlineStoreStoragePath(params.patch.bannerStoragePath, params.tenant.id, current.id)
      ) {
        updatePayload.banner_storage_path = params.patch.bannerStoragePath.trim();
      }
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

  const { data: saved, error: updateErr } = await params.adminClient
    .from('tenant_online_stores')
    .update(updatePayload)
    .eq('id', current.id)
    .eq('tenant_id', params.tenant.id)
    .select('*')
    .single();

  if (updateErr || !saved) {
    return {
      ok: false,
      status: 500,
      error: updateErr?.message || 'Gagal menyimpan pengaturan toko online.',
    };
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
  assetKind: 'logo' | 'banner' | 'product';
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
    params.assetKind === 'banner'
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

  const resolvedProducts = await Promise.all(
    products.map(async (item) => {
      if (
        item.imageStoragePath &&
        isSafeOnlineStoreStoragePath(item.imageStoragePath, params.tenant.id, storeId)
      ) {
        const freshUrl = await resolveStoreLogoBucketUrl(
          params.adminClient,
          item.imageStoragePath,
          item.imageUrl
        );
        return { ...item, imageUrl: freshUrl };
      }
      return item;
    })
  );

  return { ok: true, storeId, targetBranchId, products: resolvedProducts };
}

export async function saveTenantOnlineStoreProductsBatch(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  items: Array<Record<string, unknown>>;
}): Promise<
  | { ok: true; savedCount: number }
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
    return { ok: true, savedCount: 0 };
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
  const rowsToUpsert = params.items
    .filter((i) => validIdSet.has(Number(i.productId)))
    .map((item) => {
      const safeImg = sanitizeSafeHttpUrl(item.imageUrl);
      const rawPath =
        typeof item.imageStoragePath === 'string' &&
        isSafeOnlineStoreStoragePath(item.imageStoragePath, params.tenant.id, storeId)
          ? item.imageStoragePath.trim()
          : null;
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
        image_url: safeImg || null,
        image_storage_path: safeImg ? rawPath : null,
        allow_custom_size: item.allowCustomSize !== false,
        min_qty: Number.isFinite(minQtyNum) && minQtyNum > 0 ? Math.min(100000, minQtyNum) : 1,
        updated_at: nowIso,
      };
    });

  if (rowsToUpsert.length === 0) {
    return { ok: false, status: 400, error: 'Tidak ada produk valid pada cabang toko online ini.' };
  }

  const { error: upsertErr } = await params.adminClient
    .from('tenant_online_store_products')
    .upsert(rowsToUpsert, { onConflict: 'store_id,product_id' });

  if (upsertErr) {
    return { ok: false, status: 500, error: upsertErr.message };
  }

  return { ok: true, savedCount: rowsToUpsert.length };
}

export async function listTenantOnlineStoreOrders(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  branchId?: string | null;
  isOwner: boolean;
  status?: string | null;
}): Promise<{
  schemaNotReady: boolean;
  orders: OnlineStoreOrderRecord[];
}> {
  let query = params.adminClient
    .from('online_store_orders')
    .select('*')
    .eq('tenant_id', params.tenantId)
    .order('created_at', { ascending: false })
    .limit(120);

  if (!params.isOwner && params.branchId) {
    query = query.eq('branch_id', params.branchId);
  } else if (params.branchId) {
    query = query.eq('branch_id', params.branchId);
  }

  if (
    params.status === 'pending_review' ||
    params.status === 'confirmed' ||
    params.status === 'converted_to_pos' ||
    params.status === 'cancelled'
  ) {
    query = query.eq('status', params.status);
  }

  const { data, error } = await query;
  if (error) {
    if (isMissingOnlineStoreSchemaError(error)) {
      return { schemaNotReady: true, orders: [] };
    }
    throw error;
  }

  return {
    schemaNotReady: false,
    orders: (data || []).map((r) => normalizeOrderRow(r as Record<string, unknown>)),
  };
}

export async function updateTenantOnlineStoreOrderStatus(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  branchId?: string | null;
  isOwner: boolean;
  orderId: string;
  status: OnlineStoreOrderStatus;
  linkedPosOrderId?: string | null;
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

  const updatePayload: Record<string, unknown> = {
    status: params.status,
    handled_by_email: params.actorEmail,
    handled_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (typeof params.linkedPosOrderId === 'string' && params.linkedPosOrderId.trim()) {
    updatePayload.linked_pos_order_id = sanitizePlainText(params.linkedPosOrderId, 64);
  }

  const { data: updated, error: updateErr } = await params.adminClient
    .from('online_store_orders')
    .update(updatePayload)
    .eq('id', params.orderId)
    .eq('tenant_id', params.tenantId)
    .select('*')
    .single();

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
  options?: { allowUnpublishedPreviewForTenantId?: string | null }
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
    products.push({
      productId: pId,
      title: String(cur.public_title || '').trim() || String(prod.name || '').trim(),
      originalName: String(prod.name || '').trim(),
      category: categoryName,
      categoryId: catMeta?.id ?? null,
      unitType,
      isAreaBased: isCategoryAreaBased(unitType),
      unitPrice: extractEndCustomerPrice(prod.price),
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

  const resolvedStoreAssets = await resolveStoreAssetsUrls(adminClient, store);
  const effectiveLogoUrl =
    resolvedStoreAssets.logoUrl ||
    (await resolveTenantFallbackMainLogoUrl(
      adminClient,
      store.tenantId,
      (tenantRow as Record<string, unknown>).logo_url
    ));

  return {
    ok: true,
    payload: {
      store: {
        slug: store.slug,
        displayName: store.storeDisplayName || String(tenantRow.name || 'Toko Percetakan'),
        tagline: store.tagline,
        templateCode: store.templateCode,
        themePreset: store.themePreset,
        logoUrl: effectiveLogoUrl,
        bannerUrl: resolvedStoreAssets.bannerUrl,
        whatsappNumber: store.whatsappNumber || normalizeWhatsappNumber(branchRow.phone || ''),
        pickupAddress: store.pickupAddress || String(branchRow.address || ''),
        openHours: store.openHours,
        isOpen: store.isOpen,
        closedMessage: store.closedMessage,
        allowPickup: store.allowPickup,
        allowDelivery: store.allowDelivery,
        checkoutNote: store.checkoutNote,
        branchName: String(branchRow.name || 'Cabang Pusat'),
      },
      categories: Array.from(categorySet),
      products: resolvedProducts,
      finishings,
    },
  };
}

export async function submitPublicStorefrontOrder(params: {
  adminClient: SupabaseClient;
  slug: string;
  body: Record<string, unknown>;
  clientIp: string;
}): Promise<
  | {
      ok: true;
      orderCode: string;
      estimatedTotal: number;
      whatsappNumber: string;
      whatsappText: string;
      items: OnlineStoreOrderItemSnapshot[];
    }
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

  const storefrontRes = await getPublicStorefrontBySlug(params.adminClient, params.slug);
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

  const customerName = sanitizePlainText(params.body.customerName, 80);
  const customerPhone = normalizeWhatsappNumber(params.body.customerPhone);
  const deliveryMethod = params.body.deliveryMethod === 'delivery' ? 'delivery' : 'pickup';
  const deliveryAddress = sanitizePlainText(params.body.deliveryAddress, 260);
  const rawDesignLink = typeof params.body.designLink === 'string' ? params.body.designLink.trim() : '';
  const designLink = rawDesignLink ? sanitizeSafeHttpsDesignUrl(rawDesignLink) : '';
  const generalNote = sanitizeMultilineText(params.body.generalNote, 400);

  if (customerName.length < 2) {
    return { ok: false, status: 400, code: 'INVALID_INPUT', error: 'Nama pemesan minimal 2 karakter.' };
  }
  if (customerPhone.length < 10 || customerPhone.length > 16) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      error: 'Nomor WhatsApp harus valid (10–16 digit angka).',
    };
  }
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
      itemNote: sanitizePlainText(obj.itemNote, 180),
    });
  }

  // Fetch store ids for foreign keys
  const { data: storeKeyRow, error: keyErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('id, tenant_id, target_branch_id, slug')
    .ilike('slug', store.slug)
    .single();

  if (keyErr || !storeKeyRow) {
    return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Toko online tidak ditemukan.' };
  }

  const orderCode = generateOrderCode();
  const ipHash = crypto
    .createHash('sha256')
    .update(`${params.clientIp || 'unknown'}:${storeKeyRow.tenant_id}`)
    .digest('hex')
    .slice(0, 32);

  const { error: insertErr } = await params.adminClient
    .from('online_store_orders')
    .insert({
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
    });

  if (insertErr) {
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

  return {
    ok: true,
    orderCode,
    estimatedTotal,
    whatsappNumber: store.whatsappNumber,
    whatsappText,
    items: itemsSnapshot,
  };
}
