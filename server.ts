import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import type { Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BillingCycle, BillingProviderType } from './types.js';
import { getPaymentProvider } from './server/payments/providerFactory.js';
import {
  approveInvoicePayment,
  confirmManualWhatsappProof,
  createInvoiceAndCharge,
  getActivePlans,
  getBillingPlatformConfigs,
  mapPlanRow,
  processVerifiedWebhook,
  rejectManualInvoice,
  submitManualTransferProof,
  writeAdminAuditLog,
} from './server/services/subscriptionService.js';
import {
  checkPushSchemaStatus,
  dispatchOperationalWebPush,
  getWebPushPublicConfig,
  removePushSubscription,
  sendTestPushForUser,
  upsertPushSubscription,
  validatePushSubscriptionPayload,
  type OperationalPushEventType,
} from './server/services/webPushService.js';
import {
  ACTIVE_APP_SETTINGS_KEYS,
  BACKUP_TABLE_SPEC_MAP,
  IMPORTABLE_TABLES_ALLOWLIST,
  RESET_ORDER_TABLES,
  coerceColumnValue,
} from './shared/backupImportSchema.js';
import {
  createNewTenantMenuPermissions,
  sanitizeTenantMenuOverrides,
  validateTenantMenuOverridesPayload,
} from './shared/menuPermissionKeys.js';
import {
  DEFAULT_LOGIN_BACKGROUND_CONFIG,
  LOGIN_BACKGROUND_MAX_GIF_FINAL_BYTES,
  LOGIN_BACKGROUND_MAX_STATIC_FINAL_BYTES,
  LOGIN_BACKGROUND_STORAGE_BUCKET,
  LOGIN_BACKGROUND_STORAGE_PREFIX,
  isSafeLoginBackgroundStoragePath,
  sanitizeLoginBackgroundConfig,
  validateLoginBackgroundConfigPayload,
} from './shared/loginBackgroundConfig.js';
import {
  DEFAULT_LOGIN_TOPBAR_CONFIG,
  DEFAULT_PLATFORM_APP_NAME,
  DEFAULT_PLATFORM_SHORT_NAME,
  PLATFORM_BRANDING_ASSET_MAX_BINARY_BYTES,
  PLATFORM_BRANDING_ASSET_MAX_SVG_BYTES,
  PLATFORM_BRANDING_ASSET_STORAGE_BUCKET,
  PLATFORM_BRANDING_ASSET_STORAGE_PREFIX,
  buildDynamicWebManifest,
  isPlatformBrandingAssetKey,
  isSafePlatformBrandingAssetUrl,
  isSafePlatformBrandingStoragePath,
  isSafeSvgMarkup,
  sanitizeLoginTopbarConfig,
  sanitizePlatformBrandingAssets,
  validateLoginTopbarConfigPayload,
  validatePlatformBrandingAssetsPayload,
} from './shared/platformBrandingConfig.js';
import {
  sanitizePlatformDomainConfig,
  validatePlatformDomainConfigPayload,
} from './shared/platformDomainConfig.js';
import {
  canRoleAccessChatRoom,
  clearPlatformAiConfigCache,
  evaluateEffectiveAiAccess,
  evaluateEffectiveOnlineOrderAccess,
  getSuperAdminAiControlsOverview,
  handleBranchChatAiReply,
  loadBranchChatAiSettings,
  loadPlatformAiConfig,
  loadTenantAiAddonRecord,
  loadTenantAiEntitlement,
  loadTenantAiSettings,
  loadTenantEffectiveAddonsBundle,
  loadTenantOnlineOrderControl,
  matchValidChatRoomTag,
  previewBranchScheduleSlot,
  processBranchScheduledDispatches,
  saveBranchChatAiSettings,
  saveTenantAiSettings,
  sendTestBranchScheduleSlot,
  updateSuperAdminPlatformAiConfig,
  upsertSuperAdminTenantAddon,
  upsertSuperAdminTenantAiEntitlement,
  upsertSuperAdminTenantOnlineOrderControl,
} from './server/services/branchChatAiService.js';
import {
  isValidAddonCode,
  resolveTenantSubscriptionWindow,
} from './server/services/addonEntitlementService.js';
import {
  getOwnerMidtransGatewayConfig,
  runOwnerMidtransConnectionTest,
  saveOwnerMidtransGatewayConfig,
  toggleOwnerMidtransGateway,
} from './server/services/tenantMidtransService.js';
import {
  createPublicCekOrderMidtransCheckout,
  createTenantOrderMidtransCheckout,
  getPublicCekOrderOnlinePaymentInfo,
  getTenantOrderMidtransAvailability,
  listTenantOrderPaymentTransactions,
  processTenantMidtransOrderWebhook,
  sanitizePublicCustomerErrorMessage,
  syncPublicCekOrderPaymentStatus,
  syncTenantOrderPaymentStatus,
} from './server/services/tenantOrderPaymentService.js';
import { deriveTenantAiLabels } from './shared/tenantAiTypes.js';
import {
  getOwnerNalaAnalystStatus,
  runOwnerNalaAnalyst,
} from './server/services/ownerAnalystAiService.js';
import type { OwnerNalaAnalyzeRequest } from './shared/ownerNalaAnalystTypes.js';
import {
  getPriceAssistantCustomerIntel,
  getPriceAssistantStatus,
  runPriceAssistantAnalysis,
} from './server/services/priceAssistantAiService.js';
import type {
  PriceAssistantAnalyzeRequest,
  PriceAssistantCustomerIntelRequest,
} from './shared/priceAssistantTypes.js';
import {
  ACTIVITY_LOG_RETENTION_SETTINGS_KEY,
  getActivityLogRetentionOverview,
  pruneExpiredActivityLogsInBatches,
  runAutoRetentionSweepAllBranches,
  runAutoRetentionSweepForBranch,
  updateActivityLogRetentionPolicy,
} from './server/services/activityLogRetentionService.js';
import {
  heartbeatDeviceSession,
  listUserDeviceSessions,
  registerDeviceSession,
  renameUserDeviceSession,
  revokeAllDeviceSessionsForUser,
  revokeCurrentUserDeviceSession,
  revokeOtherUserDeviceSessions,
  revokeSingleUserDeviceSession,
  validateRegisterDevicePayload,
} from './server/services/linkedDevicesService.js';
import {
  checkPublicStorefrontOrderStatuses,
  clearTenantOnlineStoreAccessCache,
  deleteTenantOnlineStoreAsset,
  executeTenantOnlineStoreRestoreChunk,
  exportTenantOnlineStoreBackup,
  getPublicStorefrontBySlug,
  getPublicStorefrontMemberCardConfig,
  getTenantOnlineStoreBundle,
  getTenantOnlineStoreMemberCardConfig,
  initializeTenantOnlineStore,
  listOnlineStoreTemplates,
  listSuperAdminOnlineStoresOverview,
  listTenantOnlineStoreAssets,
  listTenantOnlineStoreOrders,
  listTenantOnlineStoreProducts,
  previewTenantOnlineStoreRestore,
  primeTenantOnlineStoreAccessCache,
  processOnlineStoreMidtransWebhook,
  saveTenantOnlineStoreConfig,
  saveTenantOnlineStoreMemberCardConfig,
  saveTenantOnlineStoreProductsBatch,
  submitPublicStorefrontOrder,
  syncPublicOnlineStoreOrderPayment,
  syncTenantOnlineStoreOrderPayment,
  updateTenantOnlineStoreOrderStatus,
  uploadTenantOnlineStoreAsset,
  upsertSuperAdminOnlineStoreTemplate,
} from './server/services/onlineStoreService.js';
import {
  approveTenantOnlineStoreCustomerAccount,
  changePublicStorefrontCustomerPassword,
  checkPublicStorefrontMember,
  extractStorefrontCustomerCookie,
  getPublicStorefrontCustomerMe,
  issueMemberIdFromPosCustomer,
  listPublicStorefrontCustomerOrders,
  listTenantOnlineStoreCustomerAccounts,
  loginPublicStorefrontCustomer,
  logoutPublicStorefrontCustomer,
  lookupPublicStorefrontLoginPhone,
  resetTenantOnlineStoreCustomerPassword,
  resolveAuthenticatedStorefrontCustomerBySlug,
  searchTenantBranchCustomersForLinking,
  toPublicCustomerSessionDto,
  updateTenantOnlineStoreCustomerAccount,
  verifySameOriginForStorefrontMutation,
} from './server/services/onlineStoreCustomerAuthService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load local .env files reliably across Node 18/20/22+ & Windows/Linux (matches Vite .env.local > .env precedence)
function loadLocalEnvFile(filePath: string): boolean {
  if (!fs.existsSync(filePath)) return false;
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    for (const rawLine of raw.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const cleanLine = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
      const eqIdx = cleanLine.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = cleanLine.slice(0, eqIdx).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

      let value = cleanLine.slice(eqIdx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
        (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
      ) {
        value = value.slice(1, -1);
      } else {
        const commentIdx = value.indexOf(' #');
        if (commentIdx !== -1) {
          value = value.slice(0, commentIdx).trim();
        }
      }

      if (process.env[key] === undefined || process.env[key] === '') {
        process.env[key] = value;
      }
    }
    return true;
  } catch (err) {
    console.warn(`[Env] Gagal membaca ${path.basename(filePath)}:`, err instanceof Error ? err.message : err);
    return false;
  }
}

const loadedEnvLocal = loadLocalEnvFile(path.resolve(__dirname, '.env.local'));
const loadedEnvDefault = loadLocalEnvFile(path.resolve(__dirname, '.env'));

const ALLOWED_ROLES = new Set(['Kasir', 'Office', 'Produksi', 'Admin']);
const ALLOWED_TENANT_PLANS = new Set(['trial', 'basic', 'pro', 'enterprise']);
const ALLOWED_TENANT_STATUSES = new Set(['trial', 'active', 'past_due', 'suspended']);
const DEFAULT_SUPER_ADMIN_EMAILS = ['antokbosok@gmail.com'];
const DEFAULT_PLATFORM_BRANDING_VISIBILITY = {
  showPlatformName: true,
  showSupportContact: true,
  showPlatformSlogan: true,
  showPlatformLogo: true,
};
const DEFAULT_PLATFORM_BRANDING = {
  platformName: DEFAULT_PLATFORM_APP_NAME,
  platformSlogan: 'Digital Printing Management',
  platformLogoUrl: '',
  loginLogoUrl: '',
  loginTopbar: { ...DEFAULT_LOGIN_TOPBAR_CONFIG },
  pageTitle: '',
  appName: DEFAULT_PLATFORM_APP_NAME,
  shortName: DEFAULT_PLATFORM_SHORT_NAME,
  assets: {},
  domains: {},
  supportContact: '',
  visibility: { ...DEFAULT_PLATFORM_BRANDING_VISIBILITY },
};

function sanitizePlatformBrandingVisibility(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_PLATFORM_BRANDING_VISIBILITY };
  }
  const src = raw as Record<string, unknown>;
  return {
    showPlatformName: src.showPlatformName !== false,
    showSupportContact: src.showSupportContact !== false,
    showPlatformSlogan: src.showPlatformSlogan !== false,
    showPlatformLogo: src.showPlatformLogo !== false,
  };
}

function validatePlatformBrandingVisibilityPayload(
  raw: unknown
):
  | { ok: true; value: typeof DEFAULT_PLATFORM_BRANDING_VISIBILITY }
  | { ok: false; error: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: { ...DEFAULT_PLATFORM_BRANDING_VISIBILITY } };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Format pengaturan tampilan identitas platform tidak valid.' };
  }
  const src = raw as Record<string, unknown>;
  const keys = [
    'showPlatformName',
    'showSupportContact',
    'showPlatformSlogan',
    'showPlatformLogo',
  ] as const;
  for (const key of keys) {
    if (src[key] !== undefined && typeof src[key] !== 'boolean') {
      return { ok: false, error: 'Status aktif/nonaktif elemen identitas harus berupa ya/tidak.' };
    }
  }
  return {
    ok: true,
    value: {
      showPlatformName: src.showPlatformName !== false,
      showSupportContact: src.showSupportContact !== false,
      showPlatformSlogan: src.showPlatformSlogan !== false,
      showPlatformLogo: src.showPlatformLogo !== false,
    },
  };
}
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cleanEnvValue(value: string | undefined): string {
  const trimmed = (value || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getSuperAdminEmails(): Set<string> {
  const raw = cleanEnvValue(process.env.SUPER_ADMIN_EMAILS);
  const parsed = raw
    ? raw
        .split(',')
        .map((email) => cleanEnvValue(email).toLowerCase())
        .filter((email) => EMAIL_REGEX.test(email))
    : DEFAULT_SUPER_ADMIN_EMAILS;
  return new Set(parsed.length > 0 ? parsed : DEFAULT_SUPER_ADMIN_EMAILS);
}

function isSafePlatformLogoUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 400_000) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return true;
  if (/^data:image\/svg\+xml(;charset=utf-8)?[,;]/i.test(trimmed)) {
    const decoded = (() => {
      try {
        return decodeURIComponent(trimmed);
      } catch {
        return trimmed;
      }
    })();
    if (/<script\b|\son[a-z]+\s*=|javascript:/i.test(decoded)) {
      return false;
    }
    return true;
  }
  return false;
}

function detectSafeLoginBackgroundImageType(
  buf: Buffer
): { mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; ext: 'jpg' | 'png' | 'webp' | 'gif' } | null {
  if (!buf || buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: 'png' };
  }

  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { mimeType: 'image/webp', ext: 'webp' };
  }

  // GIF: GIF87a atau GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return { mimeType: 'image/gif', ext: 'gif' };
  }

  return null;
}

function detectSafeBrandingAssetType(
  buf: Buffer
): {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/x-icon' | 'image/svg+xml';
  ext: 'jpg' | 'png' | 'webp' | 'ico' | 'svg';
} | null {
  if (!buf || buf.length < 4) return null;

  // Raster magic bytes (JPEG/PNG/WEBP)
  const raster = detectSafeLoginBackgroundImageType(buf);
  if (raster && raster.mimeType !== 'image/gif' && raster.ext !== 'gif') {
    return { mimeType: raster.mimeType, ext: raster.ext };
  }

  // ICO: 00 00 01 00
  if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
    return { mimeType: 'image/x-icon', ext: 'ico' };
  }

  // SVG (UTF-8 XML text, strictly sanitized)
  if (buf.length <= PLATFORM_BRANDING_ASSET_MAX_SVG_BYTES) {
    const text = buf.toString('utf8').replace(/^\uFEFF/, '').trim();
    if (text.startsWith('<') && isSafeSvgMarkup(text)) {
      return { mimeType: 'image/svg+xml', ext: 'svg' };
    }
  }

  return null;
}

function parseOptionalIsoTimestamp(value: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: 'Format tanggal tidak valid.' };
  }
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  // Jika format YYYY-MM-DD, jadikan akhir hari UTC agar inklusif
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T23:59:59.000Z` : trimmed;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: 'Format tanggal masa aktif tidak valid.' };
  }
  return { ok: true, value: parsed.toISOString() };
}

function inspectServiceRoleKey(key: string): { configured: boolean; isWrongAnonKey: boolean } {
  const trimmed = key.trim();
  if (!trimmed) return { configured: false, isWrongAnonKey: false };
  const parts = trimmed.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { role?: string };
      if (payload?.role === 'anon') {
        return { configured: true, isWrongAnonKey: true };
      }
    } catch {
      // Non-JWT or custom key format; allow client to validate
    }
  }
  return { configured: true, isWrongAnonKey: false };
}

function getSupabaseAdmin(): { client: SupabaseClient | null; reason?: string } {
  const supabaseUrl = cleanEnvValue(process.env.SUPABASE_URL) || cleanEnvValue(process.env.VITE_SUPABASE_URL);
  const serviceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!supabaseUrl || !serviceRoleKey) {
    return {
      client: null,
      reason: 'Layanan server belum dikonfigurasi lengkap. Silakan hubungi tim developer.',
    };
  }
  const keyCheck = inspectServiceRoleKey(serviceRoleKey);
  if (keyCheck.isWrongAnonKey) {
    return {
      client: null,
      reason: 'Kunci akses server belum sesuai. Silakan hubungi tim developer.',
    };
  }
  return {
    client: createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }),
  };
}

const GLOBAL_APP_SETTINGS_KEYS = new Set([
  'storeInfo',
  'themeSettings',
  'menuPermissions',
  'notificationSettings',
]);

function computeBranchNotaPrefix(branch: { is_default?: boolean | null; code?: string | null }): string {
  if (branch?.is_default) return 'INV-';
  const cleanCode = String(branch?.code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 12);
  return `INV-${cleanCode || 'CBG'}-`;
}

async function resolveBranchForRequest(
  adminClient: SupabaseClient,
  tenantId: string,
  callerBranchId: string | null | undefined,
  isOwner: boolean,
  requestedBranchId?: string | null
): Promise<
  | {
      ok: true;
      branch: { id: string; name: string; code: string; is_default: boolean; is_active: boolean };
      status?: number;
      error?: string;
    }
  | {
      ok: false;
      branch?: { id: string; name: string; code: string; is_default: boolean; is_active: boolean };
      status: number;
      error: string;
    }
> {
  const cleanRequested = typeof requestedBranchId === 'string' ? requestedBranchId.trim() : '';

  if (!isOwner && cleanRequested && callerBranchId && cleanRequested !== callerBranchId) {
    return {
      ok: false,
      status: 403,
      error: 'Admin cabang hanya dapat mengakses data cabang tempat akunnya ditugaskan.',
    };
  }

  const candidateId = isOwner && cleanRequested ? cleanRequested : (callerBranchId || '');

  if (candidateId) {
    if (!UUID_REGEX.test(candidateId)) {
      return { ok: false, status: 400, error: 'ID cabang tidak valid.' };
    }
    const { data: branchRow } = await adminClient
      .from('branches')
      .select('id, name, code, is_default, is_active')
      .eq('id', candidateId)
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (branchRow) {
      return {
        ok: true,
        branch: {
          id: branchRow.id,
          name: branchRow.name || 'Cabang',
          code: branchRow.code || 'PUSAT',
          is_default: Boolean(branchRow.is_default),
          is_active: Boolean(branchRow.is_active),
        },
      };
    }

    if (isOwner && cleanRequested) {
      return { ok: false, status: 404, error: 'Cabang yang dipilih tidak ditemukan di workspace Anda.' };
    }
  }

  const { data: defaultBranch } = await adminClient
    .from('branches')
    .select('id, name, code, is_default, is_active')
    .eq('tenant_id', tenantId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!defaultBranch?.id) {
    return { ok: false, status: 404, error: 'Cabang default workspace tidak ditemukan.' };
  }

  return {
    ok: true,
    branch: {
      id: defaultBranch.id,
      name: defaultBranch.name || 'Cabang Pusat',
      code: defaultBranch.code || 'PUSAT',
      is_default: Boolean(defaultBranch.is_default),
      is_active: Boolean(defaultBranch.is_active),
    },
  };
}

async function authenticateTenantAdmin(
  req: Request,
  res: Response,
  options?: { allowSuspended?: boolean; requireOwner?: boolean; strictOwnerOnly?: boolean }
) {
  const { client: adminClient, reason } = getSupabaseAdmin();
  if (!adminClient) {
    res.status(503).json({
      error: reason || 'Server belum terkonfigurasi untuk manajemen akun tim.',
    });
    return null;
  }

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Token otentikasi tidak ditemukan. Silakan masuk ulang.' });
    return null;
  }

  const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    res.status(401).json({ error: `Sesi login tidak valid atau telah berakhir (${userErr?.message || 'unauthorized'}).` });
    return null;
  }

  const { data: callerProfile, error: profErr } = await adminClient
    .from('profiles')
    .select('id, uuid, tenant_id, branch_id, name, level')
    .eq('uuid', userData.user.id)
    .maybeSingle();

  if (profErr) {
    res.status(500).json({ error: `Gagal membaca profil admin: ${profErr.message}` });
    return null;
  }

  if (!callerProfile) {
    res.status(403).json({ error: 'Profil pengguna tidak ditemukan.' });
    return null;
  }

  if (callerProfile.level !== 'Admin') {
    res.status(403).json({ error: 'Hanya Admin/Owner yang dapat mengelola operasi ini.' });
    return null;
  }

  let effectiveTenantId = callerProfile.tenant_id as string | null;
  let tenant: {
    id: string;
    name: string;
    owner_user_id?: string | null;
    plan: string;
    status: string;
    max_users: number | null;
    max_branches?: number | null;
    trial_ends_at?: string | null;
    current_period_end?: string | null;
    past_due_since?: string | null;
    grace_period_ends_at?: string | null;
    auto_renew?: boolean;
    cancelled_at?: string | null;
    cancel_at_period_end?: boolean;
    menu_permissions_override?: unknown;
  } | null = null;

  if (effectiveTenantId) {
    const tenantWithOverridesRes = await adminClient
      .from('tenants')
      .select(
        'id, name, owner_user_id, plan, status, max_users, max_branches, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, auto_renew, cancelled_at, cancel_at_period_end, menu_permissions_override'
      )
      .eq('id', effectiveTenantId)
      .maybeSingle();
    if (
      tenantWithOverridesRes.error &&
      String(tenantWithOverridesRes.error.message || '')
        .toLowerCase()
        .includes('menu_permissions_override')
    ) {
      const { data: fallbackTenantRow } = await adminClient
        .from('tenants')
        .select(
          'id, name, owner_user_id, plan, status, max_users, max_branches, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, auto_renew, cancelled_at, cancel_at_period_end'
        )
        .eq('id', effectiveTenantId)
        .maybeSingle();
      tenant = fallbackTenantRow;
    } else {
      tenant = tenantWithOverridesRes.data;
    }
  }

  // Self-heal jika admin lama belum memiliki baris tenant (dilarang pada mode strictOwnerOnly)
  if (!tenant) {
    if (options?.strictOwnerOnly) {
      res.status(403).json({
        error: 'Workspace toko tidak ditemukan atau kepemilikan Owner belum terverifikasi.',
      });
      return null;
    }
    const fallbackStoreName = String(
      userData.user.user_metadata?.store_name || callerProfile.name || 'Percetakan Anda'
    ).trim() || 'Percetakan Anda';
    const trialEndsAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const { data: createdTenant, error: createTenantErr } = await adminClient
      .from('tenants')
      .insert({
        name: fallbackStoreName,
        owner_user_id: userData.user.id,
        plan: 'trial',
        status: 'trial',
        trial_ends_at: trialEndsAt,
        max_users: 4,
        max_branches: 1,
      })
      .select(
        'id, name, owner_user_id, plan, status, max_users, max_branches, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, auto_renew, cancelled_at, cancel_at_period_end'
      )
      .single();

    if (createTenantErr || !createdTenant) {
      res.status(403).json({
        error: `Workspace toko tidak ditemukan dan gagal dibuat otomatis: ${createTenantErr?.message || 'periksa skema tabel tenants'}.`,
      });
      return null;
    }

    effectiveTenantId = createdTenant.id;
    tenant = createdTenant;

    const { data: defaultBranch } = await adminClient
      .from('branches')
      .upsert(
        {
          tenant_id: effectiveTenantId,
          name: 'Cabang Pusat',
          code: 'PUSAT',
          is_default: true,
          is_active: true,
        },
        { onConflict: 'tenant_id,code' }
      )
      .select('id')
      .maybeSingle();

    await adminClient
      .from('profiles')
      .update({
        tenant_id: effectiveTenantId,
        ...(defaultBranch?.id ? { branch_id: defaultBranch.id } : {}),
      })
      .eq('uuid', userData.user.id);
  }

  if (tenant.status === 'suspended' && !options?.allowSuspended) {
    res.status(403).json({ error: 'Workspace sedang dinonaktifkan. Buka menu Paket & Langganan untuk mengaktifkan kembali.' });
    return null;
  }

  const isStrictOwner = Boolean(
    tenant.owner_user_id && tenant.owner_user_id === userData.user.id
  );

  if (options?.strictOwnerOnly && !isStrictOwner) {
    res.status(403).json({
      error:
        'Akses ditolak. Pengaturan integrasi Midtrans hanya dapat diakses oleh Owner utama toko yang terdaftar.',
    });
    return null;
  }

  const isOwner = options?.strictOwnerOnly
    ? isStrictOwner
    : Boolean(
        tenant.owner_user_id
          ? tenant.owner_user_id === userData.user.id
          : callerProfile.level === 'Admin'
      );

  if (options?.requireOwner && !isOwner) {
    res.status(403).json({ error: 'Fitur ini hanya dapat diakses oleh akun Owner utama toko.' });
    return null;
  }

  return {
    adminClient,
    callerUser: userData.user,
    callerProfile: { ...callerProfile, tenant_id: effectiveTenantId! },
    tenant: {
      ...tenant,
      menuOverrides: sanitizeTenantMenuOverrides(tenant.menu_permissions_override),
    },
    isOwner,
  };
}

async function authenticateTenantMember(
  req: Request,
  res: Response,
  options?: { allowSuspended?: boolean; requireAdminOrOwner?: boolean }
) {
  const { client: adminClient, reason } = getSupabaseAdmin();
  if (!adminClient) {
    res.status(503).json({
      error: reason || 'Server belum terkonfigurasi untuk layanan AI & Pengingat cabang.',
    });
    return null;
  }

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Token otentikasi tidak ditemukan. Silakan masuk ulang.' });
    return null;
  }

  const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    res.status(401).json({ error: `Sesi login tidak valid atau telah berakhir (${userErr?.message || 'unauthorized'}).` });
    return null;
  }

  const { data: callerProfile, error: profErr } = await adminClient
    .from('profiles')
    .select('id, uuid, tenant_id, branch_id, name, level')
    .eq('uuid', userData.user.id)
    .maybeSingle();

  if (profErr || !callerProfile || !callerProfile.tenant_id) {
    res.status(403).json({ error: 'Profil atau workspace pengguna tidak ditemukan.' });
    return null;
  }

  let tenantRow: {
    id: string;
    name: string;
    owner_user_id: string | null;
    plan: string | null;
    status: string | null;
    trial_ends_at?: string | null;
    current_period_end?: string | null;
    menu_permissions_override?: unknown;
  } | null = null;
  let tenantErr: { message?: string } | null = null;

  const tenantWithOverridesRes = await adminClient
    .from('tenants')
    .select('id, name, owner_user_id, plan, status, trial_ends_at, current_period_end, menu_permissions_override')
    .eq('id', callerProfile.tenant_id)
    .maybeSingle();

  if (
    tenantWithOverridesRes.error &&
    String(tenantWithOverridesRes.error.message || '')
      .toLowerCase()
      .includes('menu_permissions_override')
  ) {
    const fallbackTenantRes = await adminClient
      .from('tenants')
      .select('id, name, owner_user_id, plan, status, trial_ends_at, current_period_end')
      .eq('id', callerProfile.tenant_id)
      .maybeSingle();
    tenantRow = fallbackTenantRes.data as typeof tenantRow;
    tenantErr = fallbackTenantRes.error;
  } else {
    tenantRow = tenantWithOverridesRes.data as typeof tenantRow;
    tenantErr = tenantWithOverridesRes.error;
  }

  if (tenantErr || !tenantRow) {
    res.status(403).json({ error: 'Workspace toko tidak ditemukan.' });
    return null;
  }

  const tenant = {
    ...tenantRow,
    menuOverrides: sanitizeTenantMenuOverrides(tenantRow.menu_permissions_override),
  };

  if (tenant.status === 'suspended' && !options?.allowSuspended) {
    res.status(403).json({
      error: 'Workspace sedang dinonaktifkan. Buka menu Paket & Langganan untuk mengaktifkan kembali.',
    });
    return null;
  }

  const isOwner = Boolean(
    tenant.owner_user_id
      ? tenant.owner_user_id === userData.user.id
      : callerProfile.level === 'Admin'
  );

  if (options?.requireAdminOrOwner && !isOwner && callerProfile.level !== 'Admin') {
    res.status(403).json({
      error: 'Hanya Owner atau Admin Cabang yang dapat mengubah pengaturan ini.',
    });
    return null;
  }

  return {
    adminClient,
    callerUser: userData.user,
    callerProfile: { ...callerProfile, tenant_id: String(callerProfile.tenant_id) },
    tenant,
    isOwner,
  };
}

type DeveloperRoleType = 'super_admin' | 'support_admin';

interface DeveloperPermissionsResult {
  isOwnerSuperAdmin: boolean;
  canManageTeam: boolean;
  canManagePlansAndAccounts: boolean;
  canManageBranding: boolean;
  canRunShadowMode: boolean;
  canManageTenants: boolean;
  canAuditMemberData: boolean;
  canVerifyPayments: boolean;
  canCreateTrial: boolean;
  canExtendTrial: boolean;
  canReadAuditLogs: boolean;
}

function buildDeveloperPermissions(
  role: DeveloperRoleType,
  canCreateTrial: boolean,
  canExtendTrial: boolean
): DeveloperPermissionsResult {
  const isOwner = role === 'super_admin';
  return {
    isOwnerSuperAdmin: isOwner,
    canManageTeam: isOwner,
    canManagePlansAndAccounts: isOwner,
    canManageBranding: isOwner,
    canRunShadowMode: isOwner,
    canManageTenants: isOwner,
    canAuditMemberData: isOwner,
    canVerifyPayments: true,
    canCreateTrial: isOwner || Boolean(canCreateTrial),
    canExtendTrial: isOwner || Boolean(canExtendTrial),
    canReadAuditLogs: true,
  };
}

async function resolveDeveloperAccess(
  adminClient: SupabaseClient | null,
  authUser: { id: string; email?: string | null; user_metadata?: Record<string, unknown> },
  options?: { touchLastLogin?: boolean }
): Promise<
  | {
      allowed: true;
      role: DeveloperRoleType;
      fullName: string;
      memberId: string | null;
      permissions: DeveloperPermissionsResult;
    }
  | {
      allowed: false;
      reason: string;
    }
> {
  const callerEmail = (authUser.email || '').trim().toLowerCase();
  if (!callerEmail) {
    return { allowed: false, reason: 'Email akun tidak ditemukan.' };
  }

  if (adminClient) {
    const safeEmail = callerEmail.replace(/[,()%*'\\"]/g, '');
    const validUid =
      authUser.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(authUser.id)
        ? authUser.id
        : '';

    const teamSelect = 'id, user_id, email, full_name, role, can_create_trial, can_extend_trial, is_active';
    const query = validUid
      ? adminClient
          .from('developer_team_members')
          .select(teamSelect)
          .or(`email.eq.${safeEmail},user_id.eq.${validUid}`)
          .limit(2)
      : adminClient
          .from('developer_team_members')
          .select(teamSelect)
          .eq('email', callerEmail)
          .limit(1);

    const { data: teamRows, error: teamErr } = await query;
    const rows = !teamErr && Array.isArray(teamRows) ? teamRows : [];
    const teamRow =
      rows.find((r) => String(r.email || '').trim().toLowerCase() === callerEmail) ||
      rows.find((r) => validUid && r.user_id === validUid) ||
      null;

    if (teamRow) {
      if (teamRow.is_active === false) {
        return {
          allowed: false,
          reason: 'Akun Tim Developer Anda sedang dinonaktifkan oleh Super Admin.',
        };
      }
      const role: DeveloperRoleType = teamRow.role === 'super_admin' ? 'super_admin' : 'support_admin';
      const permissions = buildDeveloperPermissions(
        role,
        Boolean(teamRow.can_create_trial),
        Boolean(teamRow.can_extend_trial)
      );

      if (options?.touchLastLogin || (!teamRow.user_id && authUser.id)) {
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (!teamRow.user_id && authUser.id) patch.user_id = authUser.id;
        if (options?.touchLastLogin) patch.last_login_at = new Date().toISOString();
        void adminClient.from('developer_team_members').update(patch).eq('id', teamRow.id);
      }

      return {
        allowed: true,
        role,
        fullName: teamRow.full_name || callerEmail,
        memberId: teamRow.id,
        permissions,
      };
    }
  }

  // Fallback ke allowlist env SUPER_ADMIN_EMAILS agar Owner tidak pernah terkunci
  if (getSuperAdminEmails().has(callerEmail)) {
    const metaName =
      typeof authUser.user_metadata?.full_name === 'string' && authUser.user_metadata.full_name.trim()
        ? authUser.user_metadata.full_name.trim()
        : 'Super Admin';
    return {
      allowed: true,
      role: 'super_admin',
      fullName: metaName,
      memberId: null,
      permissions: buildDeveloperPermissions('super_admin', true, true),
    };
  }

  return {
    allowed: false,
    reason: 'Akses ditolak. Akun Anda tidak terdaftar sebagai anggota Tim Developer.',
  };
}

async function authenticateSuperAdmin(
  req: Request,
  res: Response,
  options?: {
    requiredRole?: 'super_admin' | 'any';
    permission?: 'create_trial' | 'extend_trial';
  }
) {
  const { client: adminClient, reason } = getSupabaseAdmin();
  if (!adminClient) {
    res.status(503).json({
      error: reason || 'Server belum memiliki SUPABASE_SERVICE_ROLE_KEY untuk kontrol SaaS.',
    });
    return null;
  }

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Token otentikasi tidak ditemukan. Silakan masuk ulang.' });
    return null;
  }

  const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    res.status(401).json({ error: `Sesi login tidak valid atau telah berakhir (${userErr?.message || 'unauthorized'}).` });
    return null;
  }

  const callerEmail = (userData.user.email || '').trim().toLowerCase();
  const access = await resolveDeveloperAccess(adminClient, userData.user);
  if (access.allowed === false) {
    res.status(403).json({ error: 'reason' in access ? access.reason : 'Akses ditolak.' });
    return null;
  }

  if (options?.requiredRole === 'super_admin' && access.role !== 'super_admin') {
    res.status(403).json({
      error: 'Akses ditolak. Fitur ini khusus untuk Super Admin (Owner).',
    });
    return null;
  }

  if (options?.permission === 'create_trial' && !access.permissions.canCreateTrial) {
    res.status(403).json({
      error: 'Akses ditolak. Akun Support Anda tidak memiliki izin membuat akun trial.',
    });
    return null;
  }

  if (options?.permission === 'extend_trial' && !access.permissions.canExtendTrial) {
    res.status(403).json({
      error: 'Akses ditolak. Akun Support Anda tidak memiliki izin memperpanjang masa trial.',
    });
    return null;
  }

  return {
    adminClient,
    callerUser: userData.user,
    callerEmail,
    callerRole: access.role,
    callerFullName: access.fullName,
    memberId: access.memberId,
    permissions: access.permissions,
  };
}

function evaluateTenantCleanupEligibilityLocal(
  tenant: {
    status?: string | null;
    trial_ends_at?: string | null;
    current_period_end?: string | null;
    past_due_since?: string | null;
    grace_period_ends_at?: string | null;
    cancelled_at?: string | null;
  },
  graceDaysRaw: number
): {
  eligible: boolean;
  code: string;
  reason: string;
  expiredAt: string | null;
  graceEndsAt: string | null;
  daysPastGrace: number;
} {
  const graceDays = Math.max(1, Number.isFinite(graceDaysRaw) ? Math.floor(graceDaysRaw) : 1);
  const graceMs = graceDays * 24 * 60 * 60 * 1000;
  const nowMs = Date.now();
  const status = String(tenant.status || 'trial').trim().toLowerCase();

  const toMs = (iso?: string | null): number | null => {
    if (!iso) return null;
    const ms = new Date(iso).getTime();
    return Number.isFinite(ms) ? ms : null;
  };

  let expiredAt: string | null = null;
  let graceEndsAt: string | null = null;

  if (status === 'active') {
    const periodMs = toMs(tenant.current_period_end);
    if (periodMs === null || periodMs >= nowMs) {
      return {
        eligible: false,
        code: 'active',
        reason: 'Tenant masih berstatus aktif dalam masa langganan.',
        expiredAt: tenant.current_period_end || null,
        graceEndsAt: tenant.grace_period_ends_at || null,
        daysPastGrace: 0,
      };
    }
    expiredAt = tenant.current_period_end || null;
    graceEndsAt = tenant.grace_period_ends_at || new Date(periodMs + graceMs).toISOString();
  } else if (status === 'trial') {
    const trialMs = toMs(tenant.trial_ends_at);
    if (trialMs === null || trialMs >= nowMs) {
      return {
        eligible: false,
        code: 'trial_active',
        reason: 'Tenant masih dalam masa uji coba (trial) aktif.',
        expiredAt: tenant.trial_ends_at || null,
        graceEndsAt: tenant.grace_period_ends_at || null,
        daysPastGrace: 0,
      };
    }
    expiredAt = tenant.trial_ends_at || null;
    graceEndsAt = tenant.grace_period_ends_at || new Date(trialMs + graceMs).toISOString();
  } else if (status === 'past_due') {
    expiredAt = tenant.current_period_end || tenant.trial_ends_at || tenant.past_due_since || null;
    const expMs = toMs(expiredAt);
    graceEndsAt = tenant.grace_period_ends_at || (expMs !== null ? new Date(expMs + graceMs).toISOString() : null);
  } else if (status === 'suspended') {
    const periodMs = toMs(tenant.current_period_end);
    const trialMs = toMs(tenant.trial_ends_at);
    const hasRemainingTime =
      (periodMs !== null && periodMs > nowMs) || (trialMs !== null && trialMs > nowMs);
    const suspendedExpiredAt =
      tenant.current_period_end || tenant.trial_ends_at || tenant.past_due_since || tenant.cancelled_at || null;
    const expMs = toMs(suspendedExpiredAt);
    const suspendedGraceEndsAt =
      tenant.grace_period_ends_at || (expMs !== null ? new Date(expMs + graceMs).toISOString() : null);
    const suspendedGraceEndMs = toMs(suspendedGraceEndsAt);
    const suspendedDaysPastGrace =
      suspendedGraceEndMs !== null && suspendedGraceEndMs < nowMs
        ? Math.max(0, Math.floor((nowMs - suspendedGraceEndMs) / (24 * 60 * 60 * 1000)))
        : 0;

    return {
      eligible: true,
      code: 'suspended',
      reason: hasRemainingTime
        ? 'Member berstatus Suspend (masih memiliki sisa masa berlaku) — dapat diaudit atau dibersihkan secara manual oleh Developer.'
        : 'Member berstatus Suspend — memenuhi syarat audit dan pembersihan manual oleh Developer.',
      expiredAt: suspendedExpiredAt,
      graceEndsAt: suspendedGraceEndsAt,
      daysPastGrace: suspendedDaysPastGrace,
    };
  } else {
    return {
      eligible: false,
      code: 'unsupported_status',
      reason: `Status tenant (${status}) tidak memenuhi syarat pembersihan.`,
      expiredAt: null,
      graceEndsAt: null,
      daysPastGrace: 0,
    };
  }

  const graceEndMs = toMs(graceEndsAt);
  if (graceEndMs === null) {
    return {
      eligible: false,
      code: 'missing_expiry',
      reason: 'Tanggal berakhir langganan/masa tenggang belum tercatat sehingga tidak dapat dihapus otomatis.',
      expiredAt,
      graceEndsAt: null,
      daysPastGrace: 0,
    };
  }

  if (graceEndMs >= nowMs) {
    return {
      eligible: false,
      code: 'in_grace_period',
      reason: 'Tenant masih berada dalam masa tenggang (grace period).',
      expiredAt,
      graceEndsAt,
      daysPastGrace: 0,
    };
  }

  const daysPastGrace = Math.max(1, Math.floor((nowMs - graceEndMs) / (24 * 60 * 60 * 1000)));
  return {
    eligible: true,
    code: 'eligible',
    reason: 'Memenuhi syarat: masa aktif telah berakhir dan melewati masa tenggang.',
    expiredAt,
    graceEndsAt,
    daysPastGrace,
  };
}

async function listStorageObjectsRecursive(
  adminClient: SupabaseClient,
  bucket: string,
  folderPath: string,
  depth = 0
): Promise<Array<{ path: string; size: number }>> {
  if (depth > 5) return [];
  const results: Array<{ path: string; size: number }> = [];
  const { data, error } = await adminClient.storage.from(bucket).list(folderPath, { limit: 1000 });
  if (error || !Array.isArray(data)) return results;

  for (const entry of data) {
    if (!entry?.name) continue;
    const fullPath = folderPath ? `${folderPath}/${entry.name}` : entry.name;
    if (entry.id === null) {
      const nested = await listStorageObjectsRecursive(adminClient, bucket, fullPath, depth + 1);
      results.push(...nested);
    } else {
      const sizeRaw = Number((entry.metadata as Record<string, unknown> | null)?.size || 0);
      results.push({ path: fullPath, size: Number.isFinite(sizeRaw) ? sizeRaw : 0 });
    }
  }
  return results;
}

async function removeTenantStorageAssets(
  adminClient: SupabaseClient,
  tenantId: string,
  extraPaths?: { logoUrl?: string | null; proofPaths?: string[] }
): Promise<{ removedLogos: number; removedProofs: number; removedBytes: number; errors: string[] }> {
  const errors: string[] = [];
  const [logoObjects, proofObjects] = await Promise.all([
    listStorageObjectsRecursive(adminClient, 'store-logos', tenantId),
    listStorageObjectsRecursive(adminClient, 'billing-proofs', tenantId),
  ]);

  const logoPathSet = new Set(logoObjects.map((o) => o.path));
  const proofPathSet = new Set(proofObjects.map((o) => o.path));

  if (extraPaths?.logoUrl && typeof extraPaths.logoUrl === 'string') {
    const match = extraPaths.logoUrl.match(/\/storage\/v1\/object\/(?:public|sign)\/store-logos\/([^?]+)/);
    if (match && match[1]) {
      try {
        const decoded = decodeURIComponent(match[1]);
        if (decoded.startsWith(`${tenantId}/`)) {
          logoPathSet.add(decoded);
        }
      } catch {
        // abaikan URL tidak valid
      }
    }
  }

  for (const p of extraPaths?.proofPaths || []) {
    if (typeof p === 'string' && p.trim() && p.trim().startsWith(`${tenantId}/`)) {
      proofPathSet.add(p.trim());
    }
  }

  let removedLogos = 0;
  let removedProofs = 0;
  const removedBytes =
    logoObjects.reduce((s, o) => s + o.size, 0) +
    proofObjects.reduce((s, o) => s + o.size, 0);

  const logoPaths = Array.from(logoPathSet);
  for (let i = 0; i < logoPaths.length; i += 100) {
    const batch = logoPaths.slice(i, i + 100);
    const { error } = await adminClient.storage.from('store-logos').remove(batch);
    if (error) {
      errors.push(`store-logos: ${error.message}`);
    } else {
      removedLogos += batch.length;
    }
  }

  const proofPaths = Array.from(proofPathSet);
  for (let i = 0; i < proofPaths.length; i += 100) {
    const batch = proofPaths.slice(i, i + 100);
    const { error } = await adminClient.storage.from('billing-proofs').remove(batch);
    if (error) {
      errors.push(`billing-proofs: ${error.message}`);
    } else {
      removedProofs += batch.length;
    }
  }

  return { removedLogos, removedProofs, removedBytes, errors };
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '4mb' }));

  app.use((_req: Request, res: Response, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
    next();
  });

  app.get('/robots.txt', (_req: Request, res: Response) => {
    res.type('text/plain').send('User-agent: *\nDisallow: /\n');
  });

  const serveDynamicManifest = async (_req: Request, res: Response) => {
    try {
      let rawBranding: Record<string, unknown> | null = null;
      const { client: adminClient } = getSupabaseAdmin();
      if (adminClient) {
        const { data } = await adminClient
          .from('platform_settings')
          .select('value')
          .eq('key', 'branding')
          .maybeSingle();
        if (data?.value && typeof data.value === 'object' && !Array.isArray(data.value)) {
          rawBranding = data.value as Record<string, unknown>;
        }
      }
      const manifestPayload = buildDynamicWebManifest({
        platformName: typeof rawBranding?.platformName === 'string' ? rawBranding.platformName : undefined,
        platformSlogan: typeof rawBranding?.platformSlogan === 'string' ? rawBranding.platformSlogan : undefined,
        platformLogoUrl: typeof rawBranding?.platformLogoUrl === 'string' ? rawBranding.platformLogoUrl : undefined,
        pageTitle: typeof rawBranding?.pageTitle === 'string' ? rawBranding.pageTitle : undefined,
        appName: typeof rawBranding?.appName === 'string' ? rawBranding.appName : undefined,
        shortName: typeof rawBranding?.shortName === 'string' ? rawBranding.shortName : undefined,
        assets: sanitizePlatformBrandingAssets(rawBranding?.assets),
        loginBackground: sanitizeLoginBackgroundConfig(rawBranding?.loginBackground),
      });
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      return res.status(200).send(JSON.stringify(manifestPayload, null, 2));
    } catch {
      const fallbackManifest = buildDynamicWebManifest(null);
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=60');
      return res.status(200).send(JSON.stringify(fallbackManifest, null, 2));
    }
  };

  app.get('/manifest.json', serveDynamicManifest);
  app.get('/api/manifest.json', serveDynamicManifest);

  app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
    const candidates =
      process.env.NODE_ENV === 'production'
        ? [
            path.resolve(__dirname, 'dist', '.well-known', 'assetlinks.json'),
            path.resolve(__dirname, 'public', '.well-known', 'assetlinks.json'),
          ]
        : [
            path.resolve(__dirname, 'public', '.well-known', 'assetlinks.json'),
            path.resolve(__dirname, 'dist', '.well-known', 'assetlinks.json'),
          ];
    for (const filePath of candidates) {
      if (fs.existsSync(filePath)) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.sendFile(filePath, { dotfiles: 'allow' });
      }
    }
    return res.status(404).json({ error: 'assetlinks.json tidak ditemukan.' });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const supabaseUrl = cleanEnvValue(process.env.SUPABASE_URL) || cleanEnvValue(process.env.VITE_SUPABASE_URL);
    const serviceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
    const keyCheck = inspectServiceRoleKey(serviceRoleKey);
    res.json({
      ok: true,
      teamAdminReady: Boolean(supabaseUrl && keyCheck.configured && !keyCheck.isWrongAnonKey),
      keyRoleValid: !keyCheck.isWrongAnonKey,
    });
  });

  // Katalog paket publik (read-only) untuk halaman pengenalan & permintaan demo (/register)
  app.get('/api/public/plans', async (_req: Request, res: Response) => {
    const fallbackPlans = [
      {
        code: 'trial',
        name: 'Trial',
        description: 'Uji coba gratis untuk operasional inti: Dashboard, Order, Produksi, Pembayaran, Operasional, Master Data, dan Pengaturan Dasar.',
        priceMonthly: 0,
        maxBranches: 1,
        maxUsersPerBranch: 4,
        enforceOnePerRole: true,
        isPurchasable: false,
      },
      {
        code: 'basic',
        name: 'Basic',
        description: 'Cocok untuk 1 cabang percetakan dengan fitur operasional inti, cicilan, stok & inventori, serta pengaturan tim lengkap.',
        priceMonthly: 299000,
        maxBranches: 1,
        maxUsersPerBranch: 4,
        enforceOnePerRole: true,
        isPurchasable: true,
      },
      {
        code: 'pro',
        name: 'Pro',
        description: 'Untuk percetakan berkembang hingga 3 cabang: Arus Kas, Pembelian, Payroll, Laporan Bisnis, Desain Cetak, dan Manajemen Data.',
        priceMonthly: 499000,
        maxBranches: 3,
        maxUsersPerBranch: 15,
        enforceOnePerRole: false,
        isPurchasable: true,
      },
      {
        code: 'enterprise',
        name: 'Enterprise',
        description: 'Skala penuh hingga 5 cabang dengan seluruh fitur Pro plus kontrol penuh Keuangan Owner.',
        priceMonthly: 999000,
        maxBranches: 5,
        maxUsersPerBranch: 30,
        enforceOnePerRole: false,
        isPurchasable: true,
      },
    ];

    try {
      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.json({ plans: fallbackPlans });
      }
      const plans = await getActivePlans(adminClient);
      const activePlans = plans
        .filter((p) => p.isActive)
        .map((p) => ({
          code: p.code,
          name: p.name,
          description: p.description,
          priceMonthly: p.priceMonthly,
          maxBranches: p.maxBranches,
          maxUsersPerBranch: p.maxUsersPerBranch,
          enforceOnePerRole: p.enforceOnePerRole,
          isPurchasable: p.isPurchasable,
        }));
      return res.json({ plans: activePlans.length > 0 ? activePlans : fallbackPlans });
    } catch {
      return res.json({ plans: fallbackPlans });
    }
  });

  // Verifikasi & pencarian tenant (Toko Percetakan) untuk tahap 1 login multi-tenant
  app.post('/api/public/resolve-tenant', async (req: Request, res: Response) => {
    try {
      const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (!rawQuery || rawQuery.length > 120) {
        return res.status(400).json({
          error: 'Masukkan kode atau nama toko percetakan yang valid.',
        });
      }

      const normalizeKey = (val: unknown): string =>
        typeof val === 'string'
          ? val
              .trim()
              .toLowerCase()
              .replace(/[\s_-]+/g, '')
          : '';

      const normalizedInput = normalizeKey(rawQuery);
      if (!normalizedInput) {
        return res.status(400).json({
          error: 'Masukkan kode atau nama toko percetakan yang valid.',
        });
      }

      const { client: adminClient, reason } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({
          error: reason || 'Layanan verifikasi toko belum terkonfigurasi di server.',
        });
      }

      const { data: tenantRows, error: tenantErr } = await adminClient
        .from('tenants')
        .select('*')
        .order('created_at', { ascending: true });

      if (tenantErr || !Array.isArray(tenantRows)) {
        return res.status(500).json({
          error: 'Gagal memuat data toko percetakan. Silakan coba lagi.',
        });
      }

      // Ambil metadata storeInfo (nama/shortTitle/logoUrl) agar pencarian & logo toko sinkron dengan pengaturan
      const { data: storeSettingRows } = await adminClient
        .from('app_settings')
        .select('tenant_id, value')
        .eq('key', 'storeInfo');

      const storeInfoByTenant = new Map<string, Record<string, unknown>>();
      if (Array.isArray(storeSettingRows)) {
        for (const row of storeSettingRows) {
          if (row && typeof row.tenant_id === 'string' && row.value && typeof row.value === 'object') {
            storeInfoByTenant.set(row.tenant_id, row.value as Record<string, unknown>);
          }
        }
      }

      let matchedTenant: Record<string, unknown> | null = null;

      // Prioritas 1: cocokkan kolom public_slug / slug / code / name pada tabel tenants
      for (const row of tenantRows as Array<Record<string, unknown>>) {
        const candidates = [row.public_slug, row.slug, row.code, row.name];
        if (candidates.some((c) => {
          const norm = normalizeKey(c);
          return norm !== '' && norm === normalizedInput;
        })) {
          matchedTenant = row;
          break;
        }
      }

      // Prioritas 2: cocokkan storeInfo.name / storeInfo.shortTitle bila tenant mengubah nama tampilan di pengaturan
      if (!matchedTenant) {
        for (const row of tenantRows as Array<Record<string, unknown>>) {
          const tenantId = typeof row.id === 'string' ? row.id : '';
          if (!tenantId) continue;
          const info = storeInfoByTenant.get(tenantId);
          if (!info) continue;
          const candidates = [info.name, info.shortTitle];
          if (candidates.some((c) => {
            const norm = normalizeKey(c);
            return norm !== '' && norm === normalizedInput;
          })) {
            matchedTenant = row;
            break;
          }
        }
      }

      if (!matchedTenant || typeof matchedTenant.id !== 'string') {
        return res.status(404).json({
          error: 'Toko percetakan tidak ditemukan. Periksa kembali kode atau nama toko Anda.',
        });
      }

      const tenantId = matchedTenant.id;
      const tenantStatus = String(matchedTenant.status || 'trial').trim().toLowerCase();
      const allowedActiveStatuses = new Set(['active', 'trial', 'past_due']);
      if (!allowedActiveStatuses.has(tenantStatus)) {
        return res.status(403).json({
          error: 'Status toko percetakan sedang tidak aktif. Silakan hubungi pengelola toko atau CS.',
        });
      }

      const storeInfo = storeInfoByTenant.get(tenantId) || null;
      const rawStoreName = typeof storeInfo?.name === 'string' ? storeInfo.name.trim() : '';
      const hasCustomStoreName =
        Boolean(rawStoreName) && rawStoreName.toLowerCase() !== 'percetakan anda';
      const displayName = hasCustomStoreName
        ? rawStoreName
        : String(matchedTenant.name || rawQuery).trim();

      const slug = String(
        matchedTenant.public_slug || matchedTenant.slug || matchedTenant.code || ''
      ).trim();

      // Resolusi logo_url (prioritas storeInfo.logoUrl lalu kolom tenants.logo_url bila ada)
      const rawLogoCandidate =
        (typeof storeInfo?.logoUrl === 'string' && storeInfo.logoUrl.trim()) ||
        (typeof matchedTenant.logo_url === 'string' && matchedTenant.logo_url.trim()) ||
        '';

      let resolvedLogoUrl: string | null = null;
      if (rawLogoCandidate.startsWith('storage:')) {
        const storagePath = rawLogoCandidate.slice('storage:'.length).trim();
        if (
          storagePath &&
          storagePath.startsWith(`${tenantId}/`) &&
          !storagePath.includes('..')
        ) {
          const { data: signedData } = await adminClient.storage
            .from('store-logos')
            .createSignedUrl(storagePath, 60 * 60 * 24);
          if (signedData?.signedUrl && isSafePlatformLogoUrl(signedData.signedUrl)) {
            resolvedLogoUrl = signedData.signedUrl;
          }
        }
      } else if (rawLogoCandidate && isSafePlatformLogoUrl(rawLogoCandidate)) {
        resolvedLogoUrl = rawLogoCandidate;
      }

      return res.json({
        tenant: {
          id: tenantId,
          name: displayName,
          slug,
          logo_url: resolvedLogoUrl,
        },
      });
    } catch {
      return res.status(500).json({
        error: 'Terjadi gangguan pada server saat memverifikasi toko percetakan.',
      });
    }
  });

  // Rate limiter in-memory berbatas (per IP & per target nota) khusus endpoint publik /cek-order
  const publicCekOrderRateBuckets = new Map<string, number[]>();
  const PUBLIC_RATE_BUCKET_MAX_KEYS = 5000;

  const extractClientIp = (req: Request): string => {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      const firstIp = forwarded.split(',')[0]?.trim();
      if (firstIp) return firstIp.slice(0, 64);
    }
    return String(req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
  };

  const pruneRateBucketsIfNeeded = (nowMs: number, maxWindowMs: number) => {
    if (publicCekOrderRateBuckets.size < PUBLIC_RATE_BUCKET_MAX_KEYS) return;
    for (const [key, timestamps] of publicCekOrderRateBuckets.entries()) {
      const active = timestamps.filter((ts) => nowMs - ts < maxWindowMs);
      if (active.length === 0) {
        publicCekOrderRateBuckets.delete(key);
      } else {
        publicCekOrderRateBuckets.set(key, active);
      }
    }
  };

  const consumePublicRateSlot = (key: string, maxRequests: number, windowMs: number): boolean => {
    const nowMs = Date.now();
    pruneRateBucketsIfNeeded(nowMs, 15 * 60_000);
    const prev = publicCekOrderRateBuckets.get(key) || [];
    const active = prev.filter((ts) => nowMs - ts < windowMs);
    if (active.length >= maxRequests) {
      publicCekOrderRateBuckets.set(key, active);
      return false;
    }
    active.push(nowMs);
    publicCekOrderRateBuckets.set(key, active);
    return true;
  };

  const isPublicFailureLocked = (key: string, maxFailures: number, windowMs: number): boolean => {
    const nowMs = Date.now();
    const prev = publicCekOrderRateBuckets.get(key) || [];
    const active = prev.filter((ts) => nowMs - ts < windowMs);
    if (active.length === 0) {
      publicCekOrderRateBuckets.delete(key);
      return false;
    }
    publicCekOrderRateBuckets.set(key, active);
    return active.length >= maxFailures;
  };

  const recordPublicVerificationFailure = (key: string, windowMs: number) => {
    const nowMs = Date.now();
    pruneRateBucketsIfNeeded(nowMs, 15 * 60_000);
    const prev = publicCekOrderRateBuckets.get(key) || [];
    const active = prev.filter((ts) => nowMs - ts < windowMs);
    active.push(nowMs);
    publicCekOrderRateBuckets.set(key, active);
  };

  const buildPublicTargetKey = (storeIdentifier: string, invoiceNumber: string): string =>
    `${storeIdentifier.trim().toLowerCase().slice(0, 80)}::${invoiceNumber.trim().toUpperCase().slice(0, 64)}`;

  const loadPublicTenantSnapshot = async (
    adminClient: SupabaseClient,
    tenantId: string
  ): Promise<{
    id: string;
    plan: string;
    status: string;
    trial_ends_at: string | null;
    current_period_end: string | null;
  } | null> => {
    const { data: tenantRow, error } = await adminClient
      .from('tenants')
      .select('id, plan, status, trial_ends_at, current_period_end')
      .eq('id', tenantId)
      .maybeSingle();
    if (error || !tenantRow || typeof tenantRow.id !== 'string') return null;
    return {
      id: tenantRow.id,
      plan: String(tenantRow.plan || 'trial'),
      status: String(tenantRow.status || 'active'),
      trial_ends_at: typeof tenantRow.trial_ends_at === 'string' ? tenantRow.trial_ends_at : null,
      current_period_end:
        typeof tenantRow.current_period_end === 'string' ? tenantRow.current_period_end : null,
    };
  };

  const verifyPublicCekOrderAccess = async (params: {
    adminClient: SupabaseClient;
    storeIdentifier: string;
    invoiceNumber: string;
    phoneLast4: string;
  }): Promise<
    | {
        ok: true;
        tenant: {
          id: string;
          plan: string;
          status: string;
          trial_ends_at: string | null;
          current_period_end: string | null;
        };
        orderId: string;
        remainingAmount: number;
        isLegacyOrder: boolean;
      }
    | { ok: false; status: number; code: string; error: string }
  > => {
    const { adminClient, storeIdentifier, invoiceNumber, phoneLast4 } = params;

    if (
      storeIdentifier.length < 2 ||
      storeIdentifier.length > 120 ||
      invoiceNumber.length < 2 ||
      invoiceNumber.length > 64 ||
      !/^\d{4}$/.test(phoneLast4)
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_INPUT',
        error: 'Mohon pastikan tautan pesanan valid dan masukkan tepat 4 digit terakhir nomor HP pelanggan.',
      };
    }

    const { data: rpcResult, error: rpcErr } = await adminClient.rpc('public_track_order', {
      p_store_identifier: storeIdentifier,
      p_invoice_number: invoiceNumber,
      p_phone_last4: phoneLast4,
    });

    const resultObj =
      rpcResult && typeof rpcResult === 'object' ? (rpcResult as Record<string, any>) : null;

    if (rpcErr || !resultObj || resultObj.found !== true || !resultObj.order) {
      return {
        ok: false,
        status: 404,
        code: 'ORDER_NOT_FOUND',
        error: 'Verifikasi pesanan tidak cocok. Pastikan 4 digit terakhir nomor HP sesuai dengan nota pesanan Anda.',
      };
    }

    const { data: tenantIdFromRpc } = await adminClient.rpc('resolve_public_active_tenant_id', {
      p_store_identifier: storeIdentifier,
    });
    const resolvedTenantId =
      typeof tenantIdFromRpc === 'string' && tenantIdFromRpc.trim() ? tenantIdFromRpc.trim() : null;

    if (!resolvedTenantId) {
      return {
        ok: false,
        status: 404,
        code: 'ORDER_NOT_FOUND',
        error: 'Data toko untuk pesanan ini tidak tersedia saat ini.',
      };
    }

    const tenantSnapshot = await loadPublicTenantSnapshot(adminClient, resolvedTenantId);
    if (!tenantSnapshot) {
      return {
        ok: false,
        status: 404,
        code: 'ORDER_NOT_FOUND',
        error: 'Data toko untuk pesanan ini tidak tersedia saat ini.',
      };
    }

    const verifiedOrderId = String(resultObj.order.invoice_number || invoiceNumber).trim();
    const remainingAmount = Math.max(0, Math.round(Number(resultObj.order.remaining_amount || 0)));
    const isLegacyOrder = String(resultObj.order.status || '').toLowerCase() === 'legacy';

    return {
      ok: true,
      tenant: tenantSnapshot,
      orderId: verifiedOrderId,
      remainingAmount,
      isLegacyOrder,
    };
  };

  // Endpoint publik untuk melacak status pesanan via RPC `public.public_track_order`
  app.post('/api/public/track-order', async (req: Request, res: Response) => {
    try {
      const storeIdentifier = typeof req.body?.storeIdentifier === 'string' ? req.body.storeIdentifier.trim() : '';
      const invoiceNumber = typeof req.body?.invoiceNumber === 'string' ? req.body.invoiceNumber.trim() : '';
      const phoneLast4 = typeof req.body?.phoneLast4 === 'string' ? req.body.phoneLast4.trim() : '';

      if (!storeIdentifier || !invoiceNumber || !/^\d{4}$/.test(phoneLast4)) {
        return res.status(400).json({
          found: false,
          code: 'INVALID_INPUT',
          message: 'Mohon lengkapi tautan pesanan dan masukkan tepat 4 digit terakhir nomor HP pelanggan.',
          order: null,
          store: null,
        });
      }

      const clientIp = extractClientIp(req);
      const targetKey = buildPublicTargetKey(storeIdentifier, invoiceNumber);
      const failBucketKey = `track-fail:${clientIp}:${targetKey}`;

      if (
        isPublicFailureLocked(failBucketKey, 6, 10 * 60_000) ||
        !consumePublicRateSlot(`track-ip:${clientIp}`, 20, 5 * 60_000) ||
        !consumePublicRateSlot(`track-target:${targetKey}`, 12, 5 * 60_000)
      ) {
        return res.status(429).json({
          found: false,
          code: 'RATE_LIMITED',
          message: 'Terlalu banyak percobaan dalam waktu singkat. Silakan tunggu beberapa menit lalu coba lagi.',
          order: null,
          store: null,
        });
      }

      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({
          found: false,
          code: 'SERVICE_UNAVAILABLE',
          message: 'Layanan pelacakan pesanan sedang tidak tersedia sementara. Silakan coba beberapa saat lagi.',
          order: null,
          store: null,
        });
      }

      const { data: rpcResult, error: rpcErr } = await adminClient.rpc('public_track_order', {
        p_store_identifier: storeIdentifier,
        p_invoice_number: invoiceNumber,
        p_phone_last4: phoneLast4,
      });

      if (rpcErr || !rpcResult) {
        recordPublicVerificationFailure(failBucketKey, 10 * 60_000);
        return res.json({
          found: false,
          code: 'ORDER_NOT_FOUND',
          message: 'Data pesanan tidak ditemukan. Periksa kembali 4 digit terakhir nomor HP pelanggan.',
          order: null,
          store: null,
        });
      }

      const resultObj = typeof rpcResult === 'object' ? (rpcResult as Record<string, any>) : {};
      const storeData = resultObj.store && typeof resultObj.store === 'object' ? (resultObj.store as Record<string, any>) : null;

      if (resultObj.found !== true) {
        recordPublicVerificationFailure(failBucketKey, 10 * 60_000);
        return res.json({
          found: false,
          code: String(resultObj.code || 'ORDER_NOT_FOUND'),
          message: sanitizePublicCustomerErrorMessage(
            resultObj.message,
            'Data pesanan tidak ditemukan. Periksa kembali 4 digit terakhir nomor HP pelanggan.'
          ),
          order: null,
          store: null,
        });
      }

      if (resultObj.found === true && storeData) {
        let rawLogo = typeof storeData.logo_url === 'string' ? storeData.logo_url.trim() : '';
        let resolvedTenantId: string | null = null;

        try {
          const { data: tenantIdFromRpc } = await adminClient.rpc('resolve_public_active_tenant_id', {
            p_store_identifier: storeIdentifier,
          });
          if (typeof tenantIdFromRpc === 'string' && tenantIdFromRpc.trim()) {
            resolvedTenantId = tenantIdFromRpc.trim();
          }
        } catch {
          resolvedTenantId = null;
        }

        if (!rawLogo && resolvedTenantId) {
          try {
            const { data: storeSettingRow } = await adminClient
              .from('app_settings')
              .select('value')
              .eq('tenant_id', resolvedTenantId)
              .is('branch_id', null)
              .eq('key', 'storeInfo')
              .maybeSingle();

            const settingVal =
              storeSettingRow?.value && typeof storeSettingRow.value === 'object'
                ? (storeSettingRow.value as Record<string, unknown>)
                : null;
            if (settingVal && typeof settingVal.logoUrl === 'string' && settingVal.logoUrl.trim()) {
              rawLogo = settingVal.logoUrl.trim();
            }
          } catch {
            // Abaikan error fallback logo dari app_settings
          }
        }

        if (rawLogo.startsWith('storage:')) {
          const storagePath = rawLogo.slice('storage:'.length).trim();
          try {
            if (resolvedTenantId && storagePath.startsWith(`${resolvedTenantId}/`) && !storagePath.includes('..')) {
              const { data: signedData } = await adminClient.storage
                .from('store-logos')
                .createSignedUrl(storagePath, 60 * 60 * 24);
              if (signedData?.signedUrl && isSafePlatformLogoUrl(signedData.signedUrl)) {
                storeData.logo_url = signedData.signedUrl;
              } else {
                storeData.logo_url = null;
              }
            } else {
              storeData.logo_url = null;
            }
          } catch {
            storeData.logo_url = null;
          }
        } else if (rawLogo && isSafePlatformLogoUrl(rawLogo)) {
          storeData.logo_url = rawLogo;
        }

        // Sertakan informasi kesiapan pembayaran otomatis Midtrans (read-only, tanpa Server Key)
        if (resolvedTenantId && resultObj.order && typeof resultObj.order === 'object') {
          try {
            const tenantSnapshot = await loadPublicTenantSnapshot(adminClient, resolvedTenantId);
            if (tenantSnapshot) {
              const verifiedOrderId = String(resultObj.order.invoice_number || invoiceNumber).trim();
              const remainingAmount = Math.max(0, Math.round(Number(resultObj.order.remaining_amount || 0)));
              const isLegacyOrder = String(resultObj.order.status || '').toLowerCase() === 'legacy';
              resultObj.online_payment = await getPublicCekOrderOnlinePaymentInfo({
                adminClient,
                tenant: tenantSnapshot,
                orderId: verifiedOrderId,
                remainingAmount,
                isLegacyOrder,
              });
            }
          } catch {
            // Non-fatal: pelacakan pesanan tetap tampil normal meski info bayar online gagal dimuat
          }
        }
      }

      return res.json(resultObj);
    } catch {
      return res.status(500).json({
        found: false,
        code: 'SERVER_ERROR',
        message: 'Layanan pelacakan pesanan sedang mengalami gangguan sementara. Silakan coba beberapa saat lagi.',
        order: null,
        store: null,
      });
    }
  });

  // Endpoint publik Jalur 1 (/cek-order): membuat / melanjutkan transaksi Midtrans bayar penuh sesuai sisa tagihan
  app.post('/api/public/cek-order/payment-checkout', async (req: Request, res: Response) => {
    try {
      const storeIdentifier = typeof req.body?.storeIdentifier === 'string' ? req.body.storeIdentifier.trim() : '';
      const invoiceNumber = typeof req.body?.invoiceNumber === 'string' ? req.body.invoiceNumber.trim() : '';
      const phoneLast4 = typeof req.body?.phoneLast4 === 'string' ? req.body.phoneLast4.trim() : '';
      const selectedChannel = req.body?.selectedChannel;
      const headerIdempotency =
        typeof req.headers['x-idempotency-key'] === 'string'
          ? req.headers['x-idempotency-key'].trim()
          : '';
      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
          ? req.body.idempotencyKey.trim()
          : headerIdempotency;

      const clientIp = extractClientIp(req);
      const targetKey = buildPublicTargetKey(storeIdentifier, invoiceNumber);
      const failBucketKey = `track-fail:${clientIp}:${targetKey}`;

      if (
        isPublicFailureLocked(failBucketKey, 6, 10 * 60_000) ||
        !consumePublicRateSlot(`pub-pay-ip:${clientIp}`, 12, 5 * 60_000) ||
        !consumePublicRateSlot(`pub-pay-target:${targetKey}`, 8, 5 * 60_000)
      ) {
        return res.status(429).json({
          ok: false,
          error: 'Terlalu banyak permintaan pembayaran dalam waktu singkat. Silakan tunggu beberapa menit lalu coba lagi.',
        });
      }

      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({
          ok: false,
          error: 'Layanan pembayaran online sedang tidak tersedia sementara. Silakan coba beberapa saat lagi.',
        });
      }

      // Wajib validasi ulang keaslian pesanan & 4 digit HP pelanggan di server
      const verified = await verifyPublicCekOrderAccess({
        adminClient,
        storeIdentifier,
        invoiceNumber,
        phoneLast4,
      });

      if (verified.ok === false) {
        if (verified.code === 'ORDER_NOT_FOUND') {
          recordPublicVerificationFailure(failBucketKey, 10 * 60_000);
        }
        return res.status(verified.status).json({
          ok: false,
          error: verified.error,
        });
      }

      const checkoutRes = await createPublicCekOrderMidtransCheckout({
        adminClient,
        tenant: verified.tenant,
        orderId: verified.orderId,
        selectedChannel,
        idempotencyKey,
        isLegacyOrder: verified.isLegacyOrder,
      });

      if (checkoutRes.ok === false) {
        return res.status(checkoutRes.status).json({
          ok: false,
          error: sanitizePublicCustomerErrorMessage(
            checkoutRes.error,
            'Pembayaran online belum dapat diproses saat ini. Silakan coba beberapa saat lagi atau hubungi toko.'
          ),
        });
      }

      return res.json(checkoutRes);
    } catch (err: unknown) {
      console.error('[POST /api/public/cek-order/payment-checkout] error:', err);
      return res.status(503).json({
        ok: false,
        error: 'Layanan pembayaran sedang mengalami gangguan sementara. Silakan coba beberapa saat lagi.',
      });
    }
  });

  // Endpoint publik Jalur 1 (/cek-order): menyinkronkan status transaksi Midtrans milik pesanan terverifikasi
  app.post('/api/public/cek-order/payment-sync', async (req: Request, res: Response) => {
    try {
      const storeIdentifier = typeof req.body?.storeIdentifier === 'string' ? req.body.storeIdentifier.trim() : '';
      const invoiceNumber = typeof req.body?.invoiceNumber === 'string' ? req.body.invoiceNumber.trim() : '';
      const phoneLast4 = typeof req.body?.phoneLast4 === 'string' ? req.body.phoneLast4.trim() : '';
      const externalOrderId = typeof req.body?.externalOrderId === 'string' ? req.body.externalOrderId.trim() : '';

      if (!externalOrderId || externalOrderId.length > 80) {
        return res.status(400).json({
          ok: false,
          error: 'Data transaksi pembayaran tidak valid. Silakan muat ulang halaman.',
        });
      }

      const clientIp = extractClientIp(req);
      const targetKey = buildPublicTargetKey(storeIdentifier, invoiceNumber);
      const failBucketKey = `track-fail:${clientIp}:${targetKey}`;

      if (
        isPublicFailureLocked(failBucketKey, 6, 10 * 60_000) ||
        !consumePublicRateSlot(`pub-sync-ip:${clientIp}`, 24, 5 * 60_000) ||
        !consumePublicRateSlot(`pub-sync-target:${targetKey}`, 15, 5 * 60_000)
      ) {
        return res.status(429).json({
          ok: false,
          error: 'Terlalu banyak permintaan pengecekan status. Silakan tunggu sebentar lalu coba lagi.',
        });
      }

      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({
          ok: false,
          error: 'Status pembayaran belum dapat diperiksa saat ini. Silakan coba beberapa saat lagi.',
        });
      }

      // Wajib validasi ulang keaslian pesanan & 4 digit HP pelanggan di server
      const verified = await verifyPublicCekOrderAccess({
        adminClient,
        storeIdentifier,
        invoiceNumber,
        phoneLast4,
      });

      if (verified.ok === false) {
        if (verified.code === 'ORDER_NOT_FOUND') {
          recordPublicVerificationFailure(failBucketKey, 10 * 60_000);
        }
        return res.status(verified.status).json({
          ok: false,
          error: verified.error,
        });
      }

      const syncRes = await syncPublicCekOrderPaymentStatus({
        adminClient,
        tenant: verified.tenant,
        orderId: verified.orderId,
        externalOrderId,
      });

      if (syncRes.ok === false) {
        return res.status(syncRes.status).json({
          ok: false,
          error: sanitizePublicCustomerErrorMessage(
            syncRes.error,
            'Status pembayaran belum dapat diperiksa saat ini. Silakan coba beberapa saat lagi.'
          ),
        });
      }

      return res.json(syncRes);
    } catch (err: unknown) {
      console.error('[POST /api/public/cek-order/payment-sync] error:', err);
      return res.status(503).json({
        ok: false,
        error: 'Status pembayaran belum dapat diperiksa saat ini. Silakan coba beberapa saat lagi.',
      });
    }
  });

  // ============================================================================
  // PUBLIC ONLINE STOREFRONT (order.nalamedia.com/<slug>)
  // Zero direct anon DB access; strict rate limiting & server-authoritative pricing
  // ============================================================================
  app.get('/api/public/store/:slug', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params?.slug || '').trim().toLowerCase();
      const clientIp = extractClientIp(req);
      if (!consumePublicRateSlot(`pub-store-get:${clientIp}`, 60, 60_000)) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Terlalu banyak permintaan. Silakan tunggu sebentar lalu muat ulang.',
        });
      }

      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({
          ok: false,
          code: 'SERVICE_UNAVAILABLE',
          error: 'Layanan toko online sedang tidak tersedia sementara.',
        });
      }

      // Optional authenticated owner preview for unpublished store
      let previewTenantId: string | null = null;
      if (String(req.query?.preview || '') === '1') {
        const authHeader = req.headers.authorization || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        if (token) {
          const { data: uData } = await adminClient.auth.getUser(token);
          if (uData?.user?.id) {
            const { data: prof } = await adminClient
              .from('profiles')
              .select('tenant_id')
              .eq('uuid', uData.user.id)
              .maybeSingle();
            if (prof?.tenant_id) {
              previewTenantId = String(prof.tenant_id);
            }
          }
        }
      }

      // Resolusi sesi pelanggan terautentikasi (HttpOnly cookie khusus slug) untuk harga tier server-side
      const authenticatedCustomer = await resolveAuthenticatedStorefrontCustomerBySlug({
        adminClient,
        req,
        slug,
      });

      const result = await getPublicStorefrontBySlug(adminClient, slug, {
        allowUnpublishedPreviewForTenantId: previewTenantId,
        effectivePriceLevel: authenticatedCustomer?.effectivePriceLevel,
        customerSession: toPublicCustomerSessionDto(authenticatedCustomer),
      });

      if (result.ok === false) {
        return res.status(result.status).json({
          ok: false,
          code: result.code,
          error: result.message,
        });
      }

      // Selalu no-store agar foto produk, signed URL, & harga level akun tidak tertahan cache
      res.setHeader('Cache-Control', 'no-store');

      return res.json({
        ok: true,
        ...result.payload,
      });
    } catch (err: unknown) {
      console.error('[GET /api/public/store/:slug] error:', err);
      return res.status(503).json({
        ok: false,
        code: 'SERVICE_UNAVAILABLE',
        error: 'Halaman toko online sedang mengalami gangguan sementara.',
      });
    }
  });

  app.post('/api/public/store/:slug/orders', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params?.slug || '').trim().toLowerCase();
      const clientIp = extractClientIp(req);

      if (
        !consumePublicRateSlot(`pub-store-order-ip:${clientIp}`, 10, 15 * 60_000) ||
        !consumePublicRateSlot(`pub-store-order-slug:${clientIp}:${slug}`, 3, 10 * 60_000)
      ) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Terlalu banyak pengiriman pesanan dalam waktu singkat (maks. 3 pesanan / 10 menit). Silakan tunggu sebentar.',
        });
      }

      // Validasi same-origin jika request membawa cookie sesi pelanggan
      if (extractStorefrontCustomerCookie(req) && !verifySameOriginForStorefrontMutation(req)) {
        return res.status(403).json({
          ok: false,
          code: 'CSRF_FORBIDDEN',
          error: 'Permintaan tidak valid. Muat ulang halaman etalase lalu coba lagi.',
        });
      }

      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({
          ok: false,
          code: 'SERVICE_UNAVAILABLE',
          error: 'Layanan pemesanan sedang tidak tersedia sementara.',
        });
      }

      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

      const authenticatedCustomer = await resolveAuthenticatedStorefrontCustomerBySlug({
        adminClient,
        req,
        slug,
      });

      const orderRes = await submitPublicStorefrontOrder({
        adminClient,
        slug,
        body,
        clientIp,
        authenticatedCustomer: authenticatedCustomer
          ? {
              accountId: authenticatedCustomer.accountId,
              phoneNormalized: authenticatedCustomer.phoneNormalized,
              effectivePriceLevel: authenticatedCustomer.effectivePriceLevel,
              mustChangePassword: authenticatedCustomer.mustChangePassword,
            }
          : null,
      });

      if (orderRes.ok === false) {
        return res.status(orderRes.status).json({
          ok: false,
          code: orderRes.code,
          error: orderRes.error,
        });
      }

      return res.status(201).json(orderRes);
    } catch (err: unknown) {
      console.error('[POST /api/public/store/:slug/orders] error:', err);
      return res.status(503).json({
        ok: false,
        code: 'SERVICE_UNAVAILABLE',
        error: 'Gagal mengirim pesanan saat ini. Silakan coba lagi atau hubungi toko via WhatsApp.',
      });
    }
  });

  app.post('/api/public/store/:slug/orders/status-check', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params?.slug || '').trim().toLowerCase();
      const clientIp = extractClientIp(req);

      if (!consumePublicRateSlot(`pub-store-status:${clientIp}:${slug}`, 30, 60_000)) {
        return res.status(429).json({
          ok: false,
          error: 'Terlalu sering memuat riwayat pesanan. Silakan tunggu beberapa detik.',
        });
      }

      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({
          ok: false,
          error: 'Layanan status pesanan sedang tidak tersedia sementara.',
        });
      }

      const rawOrders = Array.isArray(req.body?.orders) ? req.body.orders : [];
      const checkRes = await checkPublicStorefrontOrderStatuses({
        adminClient,
        slug,
        orders: rawOrders,
      });

      if (checkRes.ok === false) {
        return res.status(checkRes.status).json({ ok: false, error: checkRes.error });
      }
      res.setHeader('Cache-Control', 'no-store');
      return res.json(checkRes);
    } catch (err: unknown) {
      console.error('[POST /api/public/store/:slug/orders/status-check] error:', err);
      return res.status(503).json({
        ok: false,
        error: 'Status riwayat pesanan belum dapat diperiksa saat ini.',
      });
    }
  });

  app.post('/api/public/store/:slug/orders/:orderCode/payment-sync', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params?.slug || '').trim().toLowerCase();
      const orderCode = String(req.params?.orderCode || '').trim().toUpperCase();
      const externalOrderId =
        typeof req.body?.externalOrderId === 'string' ? req.body.externalOrderId.trim() : '';
      const clientIp = extractClientIp(req);

      if (!consumePublicRateSlot(`pub-store-sync:${clientIp}:${orderCode}`, 20, 10 * 60_000)) {
        return res.status(429).json({
          ok: false,
          error: 'Terlalu sering memeriksa status pembayaran. Mohon tunggu beberapa detik.',
        });
      }

      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({
          ok: false,
          error: 'Layanan pemeriksaan pembayaran sedang tidak tersedia sementara.',
        });
      }

      const syncRes = await syncPublicOnlineStoreOrderPayment({
        adminClient,
        slug,
        orderCode,
        externalOrderId,
      });

      res.setHeader('Cache-Control', 'no-store');
      if (syncRes.ok === false) {
        return res.status(syncRes.status).json({ ok: false, error: syncRes.error });
      }
      return res.json(syncRes);
    } catch (err: unknown) {
      console.error('[POST /api/public/store/:slug/orders/:orderCode/payment-sync] error:', err);
      return res.status(503).json({
        ok: false,
        error: 'Status pembayaran belum dapat diperiksa saat ini. Silakan coba lagi sebentar lagi.',
      });
    }
  });

  // ============================================================================
  // PUBLIC ONLINE STORE DIGITAL MEMBER CARD CONFIG (Lazy, Read-Only, Rate-Limited)
  // ============================================================================
  app.get('/api/public/store/:slug/member-card-config', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params?.slug || '').trim().toLowerCase();
      const clientIp = extractClientIp(req);
      if (!consumePublicRateSlot(`pub-store-card-cfg:${clientIp}`, 40, 60_000)) {
        return res.status(429).json({ ok: false, error: 'Terlalu banyak permintaan.' });
      }
      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({ ok: false, error: 'Layanan sedang tidak tersedia.' });
      }

      let previewTenantId: string | null = null;
      if (String(req.query?.preview || '') === '1') {
        const authHeader = req.headers.authorization || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        if (token) {
          const { data: uData } = await adminClient.auth.getUser(token);
          if (uData?.user?.id) {
            const { data: prof } = await adminClient
              .from('profiles')
              .select('tenant_id')
              .eq('uuid', uData.user.id)
              .maybeSingle();
            if (prof?.tenant_id) {
              previewTenantId = String(prof.tenant_id);
            }
          }
        }
      }

      const cardRes = await getPublicStorefrontMemberCardConfig({
        adminClient,
        slug,
        allowUnpublishedPreviewForTenantId: previewTenantId,
      });

      if (cardRes.ok === false) {
        return res.status(cardRes.status).json({ ok: false, error: cardRes.error });
      }
      res.setHeader('Cache-Control', 'private, max-age=60');
      return res.json(cardRes);
    } catch (err: unknown) {
      console.error('[GET /api/public/store/:slug/member-card-config] error:', err);
      return res.status(503).json({ ok: false, error: 'Gagal memuat konfigurasi kartu member.' });
    }
  });

  // ============================================================================
  // PUBLIC ONLINE STORE CUSTOMER ACCOUNTS (Opt-in per Store, Terisolasi)
  // ============================================================================
  app.get('/api/public/store/:slug/auth/me', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params?.slug || '').trim().toLowerCase();
      const clientIp = extractClientIp(req);
      if (!consumePublicRateSlot(`pub-store-auth-me:${clientIp}`, 60, 60_000)) {
        return res.status(429).json({ ok: false, error: 'Terlalu banyak permintaan.' });
      }
      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({ ok: false, error: 'Layanan sedang tidak tersedia.' });
      }
      const meRes = await getPublicStorefrontCustomerMe({ adminClient, req, slug });
      res.setHeader('Cache-Control', 'no-store');
      if (meRes.ok === false) {
        return res.status(meRes.status).json({ ok: false, error: meRes.error });
      }
      return res.json(meRes);
    } catch (err: unknown) {
      console.error('[GET /api/public/store/:slug/auth/me] error:', err);
      return res.status(503).json({ ok: false, error: 'Gagal memeriksa sesi akun.' });
    }
  });

  app.post('/api/public/store/:slug/auth/register', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(410).json({
      ok: false,
      code: 'REGISTRATION_DISABLED',
      error:
        'Pendaftaran mandiri di etalase publik telah dinonaktifkan. Silakan gunakan Cek Data Member dan hubungi Admin untuk mendapatkan Nomor ID.',
    });
  });

  app.post('/api/public/store/:slug/auth/member-check', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params?.slug || '').trim().toLowerCase();
      const clientIp = extractClientIp(req);
      if (
        !consumePublicRateSlot(`pub-store-mcheck-ip:${clientIp}`, 15, 10 * 60_000) ||
        !consumePublicRateSlot(`pub-store-mcheck-slug:${clientIp}:${slug}`, 6, 10 * 60_000)
      ) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Terlalu banyak pengecekan data member. Silakan tunggu beberapa menit.',
        });
      }
      if (!verifySameOriginForStorefrontMutation(req)) {
        return res.status(403).json({
          ok: false,
          code: 'CSRF_FORBIDDEN',
          error: 'Permintaan tidak valid. Muat ulang halaman etalase lalu coba lagi.',
        });
      }
      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({ ok: false, error: 'Layanan pengecekan member sedang tidak tersedia.' });
      }
      const checkRes = await checkPublicStorefrontMember({
        adminClient,
        slug,
        phone: req.body?.phone,
      });
      res.setHeader('Cache-Control', 'no-store');
      if (checkRes.ok === false) {
        return res.status(checkRes.status).json({
          ok: false,
          code: checkRes.code,
          error: checkRes.error,
        });
      }
      return res.json(checkRes);
    } catch (err: unknown) {
      console.error('[POST /api/public/store/:slug/auth/member-check] error:', err);
      return res.status(503).json({ ok: false, error: 'Gagal memeriksa data member saat ini.' });
    }
  });

  app.post('/api/public/store/:slug/auth/login-lookup', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params?.slug || '').trim().toLowerCase();
      const clientIp = extractClientIp(req);
      if (
        !consumePublicRateSlot(`pub-store-llookup-ip:${clientIp}`, 20, 10 * 60_000) ||
        !consumePublicRateSlot(`pub-store-llookup-slug:${clientIp}:${slug}`, 8, 10 * 60_000)
      ) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Terlalu banyak percobaan pencarian akun. Silakan tunggu beberapa menit.',
        });
      }
      if (!verifySameOriginForStorefrontMutation(req)) {
        return res.status(403).json({
          ok: false,
          code: 'CSRF_FORBIDDEN',
          error: 'Permintaan tidak valid. Muat ulang halaman etalase lalu coba lagi.',
        });
      }
      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({ ok: false, error: 'Layanan login sedang tidak tersedia.' });
      }
      const lookupRes = await lookupPublicStorefrontLoginPhone({
        adminClient,
        slug,
        phone: req.body?.phone,
      });
      res.setHeader('Cache-Control', 'no-store');
      if (lookupRes.ok === false) {
        return res.status(lookupRes.status).json({
          ok: false,
          code: lookupRes.code,
          error: lookupRes.error,
        });
      }
      return res.json(lookupRes);
    } catch (err: unknown) {
      console.error('[POST /api/public/store/:slug/auth/login-lookup] error:', err);
      return res.status(503).json({ ok: false, error: 'Gagal memeriksa nomor akun saat ini.' });
    }
  });

  app.post('/api/public/store/:slug/auth/login', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params?.slug || '').trim().toLowerCase();
      const clientIp = extractClientIp(req);
      if (
        !consumePublicRateSlot(`pub-store-login-ip:${clientIp}`, 20, 15 * 60_000) ||
        !consumePublicRateSlot(`pub-store-login-slug:${clientIp}:${slug}`, 10, 15 * 60_000)
      ) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Terlalu banyak percobaan masuk. Silakan tunggu beberapa menit.',
        });
      }
      if (!verifySameOriginForStorefrontMutation(req)) {
        return res.status(403).json({
          ok: false,
          code: 'CSRF_FORBIDDEN',
          error: 'Permintaan tidak valid. Muat ulang halaman etalase lalu coba lagi.',
        });
      }
      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({ ok: false, error: 'Layanan masuk sedang tidak tersedia.' });
      }
      const loginRes = await loginPublicStorefrontCustomer({
        adminClient,
        req,
        res,
        slug,
        phone: req.body?.phone,
        password: req.body?.memberId ?? req.body?.password,
        clientIp,
      });
      res.setHeader('Cache-Control', 'no-store');
      if (loginRes.ok === false) {
        return res.status(loginRes.status).json({
          ok: false,
          code: loginRes.code,
          error: loginRes.error,
        });
      }
      return res.json(loginRes);
    } catch (err: unknown) {
      console.error('[POST /api/public/store/:slug/auth/login] error:', err);
      return res.status(503).json({ ok: false, error: 'Gagal memproses login saat ini.' });
    }
  });

  app.post('/api/public/store/:slug/auth/change-password', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params?.slug || '').trim().toLowerCase();
      const clientIp = extractClientIp(req);
      if (!consumePublicRateSlot(`pub-store-cpw:${clientIp}:${slug}`, 15, 15 * 60_000)) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Terlalu banyak percobaan ubah sandi. Silakan tunggu sebentar.',
        });
      }
      if (!verifySameOriginForStorefrontMutation(req)) {
        return res.status(403).json({
          ok: false,
          code: 'CSRF_FORBIDDEN',
          error: 'Permintaan tidak valid. Muat ulang halaman etalase lalu coba lagi.',
        });
      }
      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({ ok: false, error: 'Layanan sedang tidak tersedia.' });
      }
      const changeRes = await changePublicStorefrontCustomerPassword({
        adminClient,
        req,
        res,
        slug,
        currentPassword: req.body?.currentPassword,
        newPassword: req.body?.newPassword,
        clientIp,
      });
      res.setHeader('Cache-Control', 'no-store');
      if (changeRes.ok === false) {
        return res.status(changeRes.status).json({
          ok: false,
          code: changeRes.code,
          error: changeRes.error,
        });
      }
      return res.json(changeRes);
    } catch (err: unknown) {
      console.error('[POST /api/public/store/:slug/auth/change-password] error:', err);
      return res.status(503).json({ ok: false, error: 'Gagal memperbarui kata sandi.' });
    }
  });

  app.post('/api/public/store/:slug/auth/logout', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params?.slug || '').trim().toLowerCase();
      if (!verifySameOriginForStorefrontMutation(req)) {
        return res.status(403).json({ ok: false, error: 'Permintaan tidak valid.' });
      }
      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({ ok: false, error: 'Layanan sedang tidak tersedia.' });
      }
      const outRes = await logoutPublicStorefrontCustomer({ adminClient, req, res, slug });
      res.setHeader('Cache-Control', 'no-store');
      return res.json(outRes);
    } catch (err: unknown) {
      console.error('[POST /api/public/store/:slug/auth/logout] error:', err);
      return res.status(503).json({ ok: false, error: 'Gagal keluar dari sesi akun.' });
    }
  });

  app.get('/api/public/store/:slug/me/orders', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params?.slug || '').trim().toLowerCase();
      const clientIp = extractClientIp(req);
      if (!consumePublicRateSlot(`pub-store-me-orders:${clientIp}:${slug}`, 40, 60_000)) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Terlalu sering memuat riwayat pesanan akun.',
        });
      }
      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({ ok: false, error: 'Layanan sedang tidak tersedia.' });
      }
      const listRes = await listPublicStorefrontCustomerOrders({ adminClient, req, slug });
      res.setHeader('Cache-Control', 'no-store');
      if (listRes.ok === false) {
        return res.status(listRes.status).json({
          ok: false,
          code: listRes.code,
          error: listRes.error,
        });
      }
      return res.json(listRes);
    } catch (err: unknown) {
      console.error('[GET /api/public/store/:slug/me/orders] error:', err);
      return res.status(503).json({ ok: false, error: 'Gagal memuat riwayat pesanan akun.' });
    }
  });

  // Owner/Admin membuat akun tim (email + password langsung) untuk tenant-nya
  app.post('/api/team/create-member', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerProfile, tenant, isOwner } = ctx;

      const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      const rawLevel = typeof req.body?.level === 'string' ? req.body.level.trim() : '';
      const rawPosition = typeof req.body?.position === 'string' ? req.body.position.trim().slice(0, 50) : '';
      const rawBranchId = typeof req.body?.branchId === 'string' ? req.body.branchId.trim() : '';

      if (!rawName || rawName.length > 80) {
        return res.status(400).json({ error: 'Nama anggota tim wajib diisi (maks 80 karakter).' });
      }
      if (!EMAIL_REGEX.test(rawEmail)) {
        return res.status(400).json({ error: 'Format email tidak valid.' });
      }
      if (rawPassword.length < 6 || rawPassword.length > 128) {
        return res.status(400).json({ error: 'Password minimal 6 karakter.' });
      }
      if (!ALLOWED_ROLES.has(rawLevel)) {
        return res.status(400).json({ error: 'Role tidak valid. Pilih Kasir, Office, Produksi, atau Admin.' });
      }

      // Resolusi & validasi branch_id milik tenant (Non-Owner dikunci ke cabangnya sendiri)
      const branchRes = await resolveBranchForRequest(
        adminClient,
        callerProfile.tenant_id,
        callerProfile.branch_id,
        isOwner,
        rawBranchId
      );
      if (!branchRes.ok) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }
      if (!branchRes.branch.is_active) {
        return res.status(400).json({ error: 'Cabang tidak aktif di toko Anda.' });
      }
      const targetBranchId = branchRes.branch.id;

      // Cek aturan paket (Trial & Basic: 1 akun per role; Pro/Enterprise: kuota per cabang)
      const planCode = String(tenant.plan || 'trial').toLowerCase();
      const { data: planRow } = await adminClient
        .from('subscription_plans')
        .select('max_users_per_branch, enforce_one_per_role')
        .eq('code', planCode)
        .maybeSingle();

      const enforceOnePerRole = planRow ? Boolean(planRow.enforce_one_per_role) : ['trial', 'basic'].includes(planCode);
      const maxUsersPerBranch = planRow ? Number(planRow.max_users_per_branch) : Number(tenant.max_users || 4);

      if (enforceOnePerRole) {
        const { data: sameRoleProfile } = await adminClient
          .from('profiles')
          .select('id')
          .eq('tenant_id', callerProfile.tenant_id)
          .eq('level', rawLevel)
          .maybeSingle();
        if (sameRoleProfile) {
          return res.status(403).json({
            error: `Paket ${planCode.toUpperCase()} hanya mengizinkan maksimal 1 akun untuk role ${rawLevel}.`,
          });
        }
      }

      const { count: branchUserCount, error: countErr } = await adminClient
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', callerProfile.tenant_id)
        .eq('branch_id', targetBranchId);

      if (!countErr && typeof branchUserCount === 'number' && branchUserCount >= maxUsersPerBranch) {
        return res.status(403).json({
          error: `Batas kuota tim cabang (${maxUsersPerBranch} akun) pada paket ${planCode.toUpperCase()} telah tercapai.`,
        });
      }

      const { data: existingMember } = await adminClient
        .from('profiles')
        .select('id')
        .eq('tenant_id', callerProfile.tenant_id)
        .eq('email', rawEmail)
        .maybeSingle();

      if (existingMember) {
        return res.status(400).json({ error: 'Email tersebut sudah terdaftar sebagai anggota tim di toko Anda.' });
      }

      const { data: createdAuth, error: createAuthErr } = await adminClient.auth.admin.createUser({
        email: rawEmail,
        password: rawPassword,
        email_confirm: true,
        user_metadata: {
          full_name: rawName,
          tenant_id: callerProfile.tenant_id,
          branch_id: targetBranchId,
          role: rawLevel,
        },
      });

      if (createAuthErr || !createdAuth?.user) {
        const msg = createAuthErr?.message || 'Gagal membuat akun login.';
        const lower = msg.toLowerCase();
        console.error('[TeamCreateMember] Auth error:', msg);
        const friendly = lower.includes('already') || lower.includes('registered')
          ? 'Email tersebut sudah terdaftar di sistem login. Gunakan email lain.'
          : lower.includes('not allowed') || lower.includes('invalid api key') || lower.includes('unauthorized')
            ? 'Konfigurasi kunci server ditolak. Silakan hubungi tim developer.'
            : lower.includes('database error')
              ? 'Gagal memproses pembuatan akun tim di server. Silakan hubungi tim developer.'
              : msg;
        return res.status(400).json({ error: friendly });
      }

      const newUserId = createdAuth.user.id;
      const { data: insertedProfile, error: profileInsertErr } = await adminClient
        .from('profiles')
        .upsert(
          {
            uuid: newUserId,
            tenant_id: callerProfile.tenant_id,
            branch_id: targetBranchId,
            name: rawName,
            level: rawLevel,
            position: rawPosition || null,
            email: rawEmail,
          },
          { onConflict: 'uuid' }
        )
        .select('id, uuid, tenant_id, branch_id, name, level, position, email')
        .single();

      if (profileInsertErr || !insertedProfile) {
        await adminClient.auth.admin.deleteUser(newUserId);
        return res.status(403).json({
          error: profileInsertErr?.message || 'Gagal menyimpan profil tim karena batasan kuota.',
        });
      }

      return res.status(201).json({
        profile: {
          id: insertedProfile.uuid,
          name: insertedProfile.name,
          level: insertedProfile.level,
          position: insertedProfile.position || undefined,
          email: insertedProfile.email || rawEmail,
          tenantId: insertedProfile.tenant_id,
          branchId: insertedProfile.branch_id || targetBranchId,
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ error: msg });
    }
  });

  // Owner/Admin reset password anggota tim di tenant yang sama
  app.post('/api/team/reset-password', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerUser, callerProfile, tenant, isOwner } = ctx;

      const targetUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

      if (!UUID_REGEX.test(targetUserId)) {
        return res.status(400).json({ error: 'ID pengguna tidak valid.' });
      }
      if (targetUserId === callerUser.id) {
        return res.status(400).json({ error: 'Anda tidak dapat mereset password akun sendiri melalui menu Reset Password Tim.' });
      }
      if (tenant.owner_user_id && targetUserId === tenant.owner_user_id) {
        return res.status(403).json({ error: 'Password akun Owner utama tidak dapat direset oleh akun tim.' });
      }
      if (newPassword.length < 6 || newPassword.length > 128) {
        return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
      }

      const { data: targetProfile, error: targetErr } = await adminClient
        .from('profiles')
        .select('uuid, tenant_id, branch_id')
        .eq('uuid', targetUserId)
        .eq('tenant_id', callerProfile.tenant_id)
        .single();

      if (targetErr || !targetProfile) {
        return res.status(404).json({ error: 'Anggota tim tidak ditemukan di toko Anda.' });
      }
      if (!isOwner && callerProfile.branch_id && targetProfile.branch_id !== callerProfile.branch_id) {
        return res.status(403).json({ error: 'Admin cabang hanya dapat mereset password anggota tim di cabangnya sendiri.' });
      }

      const { error: updateErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        password: newPassword,
      });

      if (updateErr) {
        return res.status(400).json({ error: updateErr.message });
      }

      // Cabut seluruh sesi perangkat tertaut milik anggota tim yang password-nya direset
      await revokeAllDeviceSessionsForUser(adminClient, {
        targetUserId,
        actorUserId: callerUser.id,
        reason: 'password_changed',
      });

      return res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ error: msg });
    }
  });

  const generateTemporaryPassword = (length = 12): string => {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const digits = '23456789';
    const symbols = '!@#$%';
    const all = upper + lower + digits + symbols;
    const pick = (charset: string): string => {
      const bytes = crypto.randomBytes(1);
      return charset[bytes[0] % charset.length];
    };
    const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
    while (chars.length < length) {
      chars.push(pick(all));
    }
    // Fisher-Yates shuffle using cryptographic randomness
    for (let i = chars.length - 1; i > 0; i -= 1) {
      const j = crypto.randomBytes(1)[0] % (i + 1);
      const tmp = chars[i];
      chars[i] = chars[j];
      chars[j] = tmp;
    }
    return chars.join('');
  };

  const isMissingPasswordRequestTableError = (err: { code?: string; message?: string } | null | undefined): boolean => {
    if (!err) return false;
    const msg = (err.message || '').toLowerCase();
    return err.code === '42P01' || (msg.includes('password_change_requests') && (msg.includes('does not exist') || msg.includes('could not find')));
  };

  // Admin/Owner cek status izin ganti password 1 kali (request disetujui / wajib ganti dari reset acak)
  app.get('/api/account/password-change-status', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerUser, callerProfile } = ctx;

      const mustChangePassword = Boolean(callerUser.user_metadata?.must_change_password);
      const nowIso = new Date().toISOString();

      // Auto-expire approved requests past expires_at
      const { error: expireErr } = await adminClient
        .from('password_change_requests')
        .update({ status: 'expired', updated_at: nowIso })
        .eq('tenant_id', callerProfile.tenant_id)
        .eq('user_id', callerUser.id)
        .eq('status', 'approved')
        .lt('expires_at', nowIso);

      if (isMissingPasswordRequestTableError(expireErr)) {
        return res.json({
          mustChangePassword,
          canChangeNow: mustChangePassword,
          activeRequest: null,
          latestRequest: null,
          migrationMissing: true,
        });
      }

      const { data: rows, error: listErr } = await adminClient
        .from('password_change_requests')
        .select('*')
        .eq('tenant_id', callerProfile.tenant_id)
        .eq('user_id', callerUser.id)
        .order('created_at', { ascending: false })
        .limit(5);

      if (listErr) {
        if (isMissingPasswordRequestTableError(listErr)) {
          return res.json({
            mustChangePassword,
            canChangeNow: mustChangePassword,
            activeRequest: null,
            latestRequest: null,
            migrationMissing: true,
          });
        }
        return res.status(500).json({ error: listErr.message });
      }

      const list = rows || [];
      const activeApproved = list.find(
        (r: any) => r.status === 'approved' && (!r.expires_at || new Date(r.expires_at).getTime() > Date.now())
      ) || null;
      const activePending = list.find((r: any) => r.status === 'pending') || null;
      const latestRequest = list[0] || null;

      return res.json({
        mustChangePassword,
        canChangeNow: mustChangePassword || Boolean(activeApproved),
        activeRequest: activeApproved || activePending,
        latestRequest,
        migrationMissing: false,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Admin/Owner mengajukan permintaan ganti password 1 kali ke Tim Developer
  app.post('/api/account/password-change-request', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerUser, callerProfile, tenant } = ctx;

      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
      const nowIso = new Date().toISOString();

      await adminClient
        .from('password_change_requests')
        .update({ status: 'expired', updated_at: nowIso })
        .eq('tenant_id', callerProfile.tenant_id)
        .eq('user_id', callerUser.id)
        .eq('status', 'approved')
        .lt('expires_at', nowIso);

      const { data: existing, error: existErr } = await adminClient
        .from('password_change_requests')
        .select('id, status, expires_at')
        .eq('tenant_id', callerProfile.tenant_id)
        .eq('user_id', callerUser.id)
        .in('status', ['pending', 'approved'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existErr) {
        if (isMissingPasswordRequestTableError(existErr)) {
          return res.status(503).json({
            error: 'Tabel password_change_requests belum tersedia. Jalankan migrasi supabase_stage3_07_password_requests.sql di Supabase terlebih dahulu.',
          });
        }
        return res.status(500).json({ error: existErr.message });
      }

      if (existing) {
        const msg = existing.status === 'approved'
          ? 'Permintaan ganti password Anda sudah disetujui dan siap digunakan (1 kali).'
          : 'Permintaan ganti password Anda masih menunggu persetujuan Tim Developer.';
        return res.status(409).json({ error: msg });
      }

      const { data: inserted, error: insErr } = await adminClient
        .from('password_change_requests')
        .insert({
          tenant_id: callerProfile.tenant_id,
          user_id: callerUser.id,
          user_name: callerProfile.name || callerUser.email || 'Admin Owner',
          user_email: callerUser.email || '',
          tenant_name: tenant.name || 'Workspace Toko',
          reason: reason || 'Permintaan ganti password akun Admin/Owner toko.',
          status: 'pending',
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select('*')
        .single();

      if (insErr || !inserted) {
        return res.status(500).json({ error: insErr?.message || 'Gagal mengirim permintaan ganti password.' });
      }

      return res.status(201).json({ ok: true, request: inserted });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Admin/Owner mengganti password sendiri 1 kali (setelah reset acak developer ATAU request disetujui)
  app.post('/api/account/change-password-once', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerUser, callerProfile, tenant } = ctx;

      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

      if (newPassword.length < 6 || newPassword.length > 128) {
        return res.status(400).json({ error: 'Password baru minimal 6 karakter (maksimal 128 karakter).' });
      }
      if (newPassword !== confirmPassword) {
        return res.status(400).json({ error: 'Konfirmasi password tidak cocok dengan password baru.' });
      }

      const nowIso = new Date().toISOString();
      const mustChangePassword = Boolean(callerUser.user_metadata?.must_change_password);
      let claimedRequestId: string | null = null;

      if (!mustChangePassword) {
        const { data: approvedRow, error: findErr } = await adminClient
          .from('password_change_requests')
          .select('id, expires_at')
          .eq('tenant_id', callerProfile.tenant_id)
          .eq('user_id', callerUser.id)
          .eq('status', 'approved')
          .gt('expires_at', nowIso)
          .order('approved_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (findErr) {
          if (isMissingPasswordRequestTableError(findErr)) {
            return res.status(503).json({
              error: 'Tabel password_change_requests belum tersedia. Jalankan migrasi supabase_stage3_07_password_requests.sql.',
            });
          }
          return res.status(500).json({ error: findErr.message });
        }

        if (!approvedRow) {
          return res.status(403).json({
            error: 'Izin ganti password belum disetujui Tim Developer, sudah digunakan, atau telah kedaluwarsa.',
          });
        }

        // Klaim atomik 1x pakai agar tidak bisa dipakai dua kali bersamaan
        const { data: claimed, error: claimErr } = await adminClient
          .from('password_change_requests')
          .update({ status: 'used', used_at: nowIso, updated_at: nowIso })
          .eq('id', approvedRow.id)
          .eq('status', 'approved')
          .gt('expires_at', nowIso)
          .select('id')
          .maybeSingle();

        if (claimErr || !claimed) {
          return res.status(409).json({
            error: 'Izin ganti password sudah terpakai atau kedaluwarsa. Ajukan permintaan baru jika diperlukan.',
          });
        }
        claimedRequestId = claimed.id;
      }

      const existingMeta =
        callerUser.user_metadata && typeof callerUser.user_metadata === 'object'
          ? { ...callerUser.user_metadata }
          : {};

      const { error: updAuthErr } = await adminClient.auth.admin.updateUserById(callerUser.id, {
        password: newPassword,
        user_metadata: {
          ...existingMeta,
          must_change_password: false,
          password_changed_at: nowIso,
        },
      });

      if (updAuthErr) {
        if (claimedRequestId) {
          await adminClient
            .from('password_change_requests')
            .update({ status: 'approved', used_at: null, updated_at: new Date().toISOString() })
            .eq('id', claimedRequestId);
        }
        return res.status(400).json({ error: updAuthErr.message });
      }

      // Jika sedang wajib ganti password acak & kebetulan ada request approved, tandai juga used
      if (mustChangePassword) {
        await adminClient
          .from('password_change_requests')
          .update({ status: 'used', used_at: nowIso, updated_at: nowIso })
          .eq('tenant_id', callerProfile.tenant_id)
          .eq('user_id', callerUser.id)
          .eq('status', 'approved');
      }

      // Cabut semua sesi perangkat lain milik user yang mengganti password sendiri
      const currentDeviceSessionId =
        typeof req.headers['x-device-session-id'] === 'string'
          ? req.headers['x-device-session-id'].trim()
          : null;
      await revokeAllDeviceSessionsForUser(adminClient, {
        targetUserId: callerUser.id,
        actorUserId: callerUser.id,
        reason: 'password_changed',
        exceptSessionId: currentDeviceSessionId,
      });
      const callerAuthHeader = req.headers.authorization || '';
      const callerJwt = callerAuthHeader.startsWith('Bearer ') ? callerAuthHeader.slice(7).trim() : '';
      if (callerJwt) {
        await adminClient.auth.admin.signOut(callerJwt, 'others').catch(() => {});
      }

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerUser.email || '',
        actorRole: 'tenant_admin',
        action: mustChangePassword ? 'owner_temp_password_replaced' : 'owner_approved_password_changed',
        targetType: 'tenant',
        targetId: callerProfile.tenant_id,
        afterData: {
          tenantName: tenant.name,
          userId: callerUser.id,
          requestId: claimedRequestId,
        },
        ipAddress: req.ip || null,
      });

      return res.json({ ok: true });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Owner/Admin menghapus anggota tim dari tenant yang sama
  app.post('/api/team/delete-member', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerUser, callerProfile, tenant, isOwner } = ctx;

      const targetUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
      if (!UUID_REGEX.test(targetUserId)) {
        return res.status(400).json({ error: 'ID pengguna tidak valid.' });
      }
      if (targetUserId === callerUser.id) {
        return res.status(400).json({ error: 'Anda tidak dapat menghapus akun Anda sendiri.' });
      }
      if (tenant.owner_user_id && targetUserId === tenant.owner_user_id) {
        return res.status(403).json({ error: 'Akun Owner utama toko tidak dapat dihapus.' });
      }

      const { data: targetProfile, error: targetErr } = await adminClient
        .from('profiles')
        .select('uuid, tenant_id, branch_id')
        .eq('uuid', targetUserId)
        .eq('tenant_id', callerProfile.tenant_id)
        .single();

      if (targetErr || !targetProfile) {
        return res.status(404).json({ error: 'Anggota tim tidak ditemukan di toko Anda.' });
      }
      if (!isOwner && callerProfile.branch_id && targetProfile.branch_id !== callerProfile.branch_id) {
        return res.status(403).json({ error: 'Admin cabang hanya dapat menghapus anggota tim di cabangnya sendiri.' });
      }

      const { error: delProfileErr } = await adminClient
        .from('profiles')
        .delete()
        .eq('uuid', targetUserId)
        .eq('tenant_id', callerProfile.tenant_id);

      if (delProfileErr) {
        return res.status(500).json({ error: delProfileErr.message });
      }

      const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(targetUserId);
      if (delAuthErr) {
        return res.status(500).json({ error: delAuthErr.message });
      }

      return res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ error: msg });
    }
  });

  // ============================================================================
  // MANAJEMEN CABANG (BRANCHES) PER-TENANT
  // ============================================================================
  app.get('/api/branches', async (req: Request, res: Response) => {
    try {
      const { client: adminClient, reason } = getSupabaseAdmin();
      if (!adminClient) return res.status(503).json({ error: reason || 'Server belum terkonfigurasi.' });
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) return res.status(401).json({ error: 'Token otentikasi tidak ditemukan.' });

      const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
      if (userErr || !userData?.user) return res.status(401).json({ error: 'Sesi login tidak valid.' });

      const { data: callerProfile } = await adminClient
        .from('profiles')
        .select('tenant_id, branch_id, level')
        .eq('uuid', userData.user.id)
        .maybeSingle();
      if (!callerProfile?.tenant_id) return res.status(403).json({ error: 'Workspace tenant tidak ditemukan.' });

      const { data: tenantRow } = await adminClient
        .from('tenants')
        .select('owner_user_id')
        .eq('id', callerProfile.tenant_id)
        .maybeSingle();

      const isOwner = Boolean(
        tenantRow?.owner_user_id
          ? tenantRow.owner_user_id === userData.user.id
          : callerProfile.level === 'Admin'
      );

      let branchesQuery = adminClient
        .from('branches')
        .select('*')
        .eq('tenant_id', callerProfile.tenant_id)
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: true });

      // Non-Owner hanya menerima data cabang tempat akunnya ditugaskan
      if (!isOwner && callerProfile.branch_id) {
        branchesQuery = branchesQuery.eq('id', callerProfile.branch_id);
      }

      let profilesQuery = adminClient
        .from('profiles')
        .select('branch_id')
        .eq('tenant_id', callerProfile.tenant_id);
      if (!isOwner && callerProfile.branch_id) {
        profilesQuery = profilesQuery.eq('branch_id', callerProfile.branch_id);
      }

      const [branchesRes, profilesRes] = await Promise.all([branchesQuery, profilesQuery]);

      const counts = new Map<string, number>();
      for (const p of profilesRes.data || []) {
        if (p.branch_id) counts.set(p.branch_id, (counts.get(p.branch_id) || 0) + 1);
      }

      const branches = (branchesRes.data || []).map((b) => ({
        id: b.id,
        tenantId: b.tenant_id,
        name: b.name,
        code: b.code,
        address: b.address || '',
        phone: b.phone || '',
        isDefault: Boolean(b.is_default),
        isActive: Boolean(b.is_active),
        createdAt: b.created_at,
        userCount: counts.get(b.id) || 0,
      }));

      return res.json({ branches, isOwner });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  app.post('/api/branches', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false, requireOwner: true });
      if (!ctx) return;
      const { adminClient, callerProfile } = ctx;

      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
      const code = rawCode.replace(/[^A-Z0-9_-]/g, '').slice(0, 20);
      const address = typeof req.body?.address === 'string' ? req.body.address.trim().slice(0, 250) : '';
      const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : '';

      if (!name || name.length > 80) {
        return res.status(400).json({ error: 'Nama cabang wajib diisi (maks 80 karakter).' });
      }
      if (!code || code.length < 2) {
        return res.status(400).json({ error: 'Kode cabang wajib diisi (2-20 huruf/angka, contoh: CBG02).' });
      }

      const { data: created, error: createErr } = await adminClient
        .from('branches')
        .insert({
          tenant_id: callerProfile.tenant_id,
          name,
          code,
          address,
          phone,
          is_default: false,
          is_active: true,
        })
        .select('*')
        .single();

      if (createErr || !created) {
        const msg = createErr?.message || 'Gagal menambah cabang.';
        const statusCode = msg.toLowerCase().includes('kuota') ? 403 : 400;
        return res.status(statusCode).json({ error: msg });
      }

      // Pastikan urutan nota & metode pembayaran dasar cabang baru tersedia (idempoten dengan trigger SQL)
      const notaPrefix = computeBranchNotaPrefix(created);
      await adminClient
        .from('app_sequences')
        .upsert(
          {
            tenant_id: callerProfile.tenant_id,
            branch_id: created.id,
            name: 'order_nota',
            current_value: 1,
            prefix: notaPrefix,
          },
          { onConflict: 'tenant_id,branch_id,name', ignoreDuplicates: true }
        )
        .then(() => undefined, () => undefined);

      const { data: existingPm } = await adminClient
        .from('app_settings')
        .select('key')
        .eq('tenant_id', callerProfile.tenant_id)
        .eq('branch_id', created.id)
        .eq('key', 'paymentMethods')
        .maybeSingle();

      if (!existingPm) {
        await adminClient
          .from('app_settings')
          .insert({
            tenant_id: callerProfile.tenant_id,
            branch_id: created.id,
            key: 'paymentMethods',
            value: [{ id: 'cash-default', name: 'Tunai', type: 'Tunai', details: 'Pembayaran tunai di kasir' }],
          })
          .then(() => undefined, () => undefined);
      }

      return res.status(201).json({
        branch: {
          id: created.id,
          tenantId: created.tenant_id,
          name: created.name,
          code: created.code,
          address: created.address || '',
          phone: created.phone || '',
          isDefault: Boolean(created.is_default),
          isActive: Boolean(created.is_active),
          createdAt: created.created_at,
          userCount: 0,
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  app.patch('/api/branches/:branchId', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false });
      if (!ctx) return;
      const { adminClient, callerProfile, isOwner } = ctx;

      const branchId = String(req.params.branchId || '').trim();
      if (!UUID_REGEX.test(branchId)) {
        return res.status(400).json({ error: 'ID cabang tidak valid.' });
      }

      if (!isOwner && callerProfile.branch_id !== branchId) {
        return res.status(403).json({ error: 'Admin cabang hanya dapat mengubah alamat/nomor WA cabangnya sendiri.' });
      }

      const { data: existing } = await adminClient
        .from('branches')
        .select('*')
        .eq('id', branchId)
        .eq('tenant_id', callerProfile.tenant_id)
        .maybeSingle();

      if (!existing) {
        return res.status(404).json({ error: 'Cabang tidak ditemukan di workspace Anda.' });
      }

      const updates: Record<string, unknown> = {};
      if (req.body?.name !== undefined) {
        if (!isOwner) {
          return res.status(403).json({ error: 'Hanya Owner utama yang dapat mengubah nama cabang.' });
        }
        const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
        if (!name || name.length > 80) return res.status(400).json({ error: 'Nama cabang tidak valid.' });
        updates.name = name;
      }
      if (req.body?.address !== undefined) {
        updates.address = typeof req.body.address === 'string' ? req.body.address.trim().slice(0, 250) : '';
      }
      if (req.body?.phone !== undefined) {
        updates.phone = typeof req.body.phone === 'string' ? req.body.phone.trim().slice(0, 40) : '';
      }
      if (req.body?.isActive !== undefined) {
        if (!isOwner) {
          return res.status(403).json({ error: 'Hanya Owner utama yang dapat mengaktifkan/menonaktifkan cabang.' });
        }
        const nextActive = Boolean(req.body.isActive);
        if (!nextActive && existing.is_default) {
          return res.status(400).json({ error: 'Cabang Pusat default tidak dapat dinonaktifkan.' });
        }
        updates.is_active = nextActive;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'Tidak ada perubahan yang dikirim.' });
      }

      const { data: updated, error: updErr } = await adminClient
        .from('branches')
        .update(updates)
        .eq('id', branchId)
        .eq('tenant_id', callerProfile.tenant_id)
        .select('*')
        .single();

      if (updErr || !updated) {
        const msg = updErr?.message || 'Gagal memperbarui cabang.';
        return res.status(msg.toLowerCase().includes('kuota') ? 403 : 400).json({ error: msg });
      }

      return res.json({
        branch: {
          id: updated.id,
          tenantId: updated.tenant_id,
          name: updated.name,
          code: updated.code,
          address: updated.address || '',
          phone: updated.phone || '',
          isDefault: Boolean(updated.is_default),
          isActive: Boolean(updated.is_active),
          createdAt: updated.created_at,
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // ============================================================================
  // TENANT BILLING & SUBSCRIPTION (Admin/Owner tetap bisa akses meski SUSPENDED)
  // ============================================================================
  app.get('/api/billing/overview', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true, requireOwner: true });
      if (!ctx) return;
      const { adminClient, callerProfile, tenant } = ctx;

      const [plans, platformCfg, invoicesRes, txRes, historyRes, branchesRes] = await Promise.all([
        getActivePlans(adminClient),
        getBillingPlatformConfigs(adminClient),
        adminClient
          .from('subscription_invoices')
          .select('*')
          .eq('tenant_id', callerProfile.tenant_id)
          .order('created_at', { ascending: false })
          .limit(50),
        adminClient
          .from('payment_transactions')
          .select('*')
          .eq('tenant_id', callerProfile.tenant_id)
          .order('created_at', { ascending: false })
          .limit(50),
        adminClient
          .from('subscription_history')
          .select('*')
          .eq('tenant_id', callerProfile.tenant_id)
          .order('created_at', { ascending: false })
          .limit(50),
        adminClient
          .from('branches')
          .select('*')
          .eq('tenant_id', callerProfile.tenant_id)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true }),
      ]);

      const txChannelByInvoice = new Map<string, 'bank_transfer' | 'qris'>();
      for (const tx of txRes.data || []) {
        if (tx.invoice_id && !txChannelByInvoice.has(tx.invoice_id)) {
          txChannelByInvoice.set(tx.invoice_id, tx.payment_type === 'qris' ? 'qris' : 'bank_transfer');
        }
      }

      const invoices = (invoicesRes.data || []).map((inv) => {
        const meta = (inv.metadata && typeof inv.metadata === 'object' ? inv.metadata : {}) as Record<string, unknown>;
        const metaChannel = meta.paymentChannel === 'qris' ? 'qris' : undefined;
        const paymentChannel: 'bank_transfer' | 'qris' =
          metaChannel || txChannelByInvoice.get(inv.id) || 'bank_transfer';
        return {
          id: inv.id,
          invoiceNumber: inv.invoice_number,
          tenantId: inv.tenant_id,
          planCode: inv.plan_code,
          billingCycle: inv.billing_cycle,
          amount: inv.amount,
          currency: inv.currency,
          status: inv.status,
          provider: inv.provider,
          paymentChannel,
          metadata: meta,
          paymentProofPath: inv.payment_proof_path,
          paymentProofSignedUrl: null,
          paymentNote: inv.payment_note,
          rejectionReason: inv.rejection_reason,
          submittedAt: inv.submitted_at,
          verifiedByEmail: inv.verified_by_email,
          periodStart: inv.period_start,
          periodEnd: inv.period_end,
          dueAt: inv.due_at,
          paidAt: inv.paid_at,
          createdAt: inv.created_at,
        };
      });

      return res.json({
        tenant: {
          id: tenant.id,
          name: tenant.name,
          plan: tenant.plan,
          status: tenant.status,
          maxUsers: tenant.max_users,
          maxBranches: tenant.max_branches ?? 1,
          trialEndsAt: tenant.trial_ends_at,
          currentPeriodEnd: tenant.current_period_end,
          pastDueSince: tenant.past_due_since,
          gracePeriodEndsAt: tenant.grace_period_ends_at,
          autoRenew: Boolean(tenant.auto_renew),
          cancelledAt: tenant.cancelled_at,
          cancelAtPeriodEnd: Boolean(tenant.cancel_at_period_end),
        },
        plans,
        branches: (branchesRes.data || []).map((b) => ({
          id: b.id,
          tenantId: b.tenant_id,
          name: b.name,
          code: b.code,
          address: b.address || '',
          phone: b.phone || '',
          isDefault: Boolean(b.is_default),
          isActive: Boolean(b.is_active),
          createdAt: b.created_at,
        })),
        invoices,
        transactions: (txRes.data || []).map((tx) => ({
          id: tx.id,
          invoiceId: tx.invoice_id,
          tenantId: tx.tenant_id,
          provider: tx.provider,
          externalOrderId: tx.external_order_id,
          externalTransactionId: tx.external_transaction_id,
          idempotencyKey: tx.idempotency_key,
          amount: tx.amount,
          currency: tx.currency,
          paymentType: tx.payment_type,
          status: tx.status,
          snapToken: tx.snap_token,
          redirectUrl: tx.redirect_url,
          verifiedAt: tx.verified_at,
          createdAt: tx.created_at,
        })),
        history: (historyRes.data || []).map((h) => ({
          id: h.id,
          tenantId: h.tenant_id,
          eventType: h.event_type,
          fromPlan: h.from_plan,
          toPlan: h.to_plan,
          fromStatus: h.from_status,
          toStatus: h.to_status,
          invoiceId: h.invoice_id,
          actorEmail: h.actor_email,
          notes: h.notes,
          createdAt: h.created_at,
        })),
        billingAccounts: platformCfg.accounts,
        enforcement: platformCfg.enforcement,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  app.post('/api/billing/checkout', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true, requireOwner: true });
      if (!ctx) return;
      const { adminClient, callerUser, callerProfile, tenant } = ctx;

      const planCode = typeof req.body?.planCode === 'string' ? req.body.planCode.trim().toLowerCase() : '';
      const billingCycle: BillingCycle = req.body?.billingCycle === 'yearly' ? 'yearly' : 'monthly';
      const paymentChannel: 'bank_transfer' | 'qris' =
        req.body?.paymentChannel === 'qris' ? 'qris' : 'bank_transfer';
      const requesterName = typeof req.body?.requesterName === 'string' ? req.body.requesterName.trim() : '';
      const requesterCity = typeof req.body?.requesterCity === 'string' ? req.body.requesterCity.trim() : '';
      const businessName = typeof req.body?.businessName === 'string' ? req.body.businessName.trim() : '';
      // Simulasi & Midtrans dinonaktifkan sementara untuk member; seluruh checkout menggunakan Transfer Manual / QRIS
      const provider: BillingProviderType = 'manual_transfer';
      const idempotencyKey =
        (typeof req.headers['x-idempotency-key'] === 'string' ? req.headers['x-idempotency-key'] : '') ||
        (typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : '');

      if (!planCode) {
        return res.status(400).json({ error: 'Kode paket wajib dipilih.' });
      }

      const result = await createInvoiceAndCharge(adminClient, {
        tenantId: callerProfile.tenant_id,
        tenantName: tenant.name,
        callerUserId: callerUser.id,
        callerEmail: callerUser.email || '',
        callerName: callerProfile.name || tenant.name,
        planCode,
        billingCycle,
        provider,
        paymentChannel,
        requesterName,
        requesterCity,
        businessName,
        idempotencyKey,
      });

      return res.status(result.idempotent ? 200 : 201).json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat permintaan paket langganan.';
      return res.status(msg.includes('belum dikonfigurasi') ? 503 : 400).json({ error: msg });
    }
  });

  app.post('/api/billing/invoices/:invoiceId/confirm-whatsapp', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true, requireOwner: true });
      if (!ctx) return;
      const { adminClient, callerProfile } = ctx;

      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'ID tagihan tidak valid.' });

      const paymentNote = typeof req.body?.paymentNote === 'string' ? req.body.paymentNote : '';
      const updated = await confirmManualWhatsappProof(adminClient, {
        invoiceId,
        tenantId: callerProfile.tenant_id,
        paymentNote,
      });

      return res.json({ invoice: updated });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mencatat konfirmasi WhatsApp.' });
    }
  });

  app.post('/api/billing/invoices/:invoiceId/submit-proof', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true, requireOwner: true });
      if (!ctx) return;
      const { adminClient, callerProfile } = ctx;

      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'ID tagihan tidak valid.' });

      const paymentProofPath = typeof req.body?.paymentProofPath === 'string' ? req.body.paymentProofPath : '';
      const paymentNote = typeof req.body?.paymentNote === 'string' ? req.body.paymentNote : '';
      if (!paymentProofPath.trim()) {
        const updated = await confirmManualWhatsappProof(adminClient, {
          invoiceId,
          tenantId: callerProfile.tenant_id,
          paymentNote,
        });
        return res.json({ invoice: updated });
      }

      const updated = await submitManualTransferProof(adminClient, {
        invoiceId,
        tenantId: callerProfile.tenant_id,
        paymentProofPath,
        paymentNote,
      });

      return res.json({ invoice: updated });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengirim konfirmasi pembayaran.' });
    }
  });

  app.post('/api/billing/invoices/:invoiceId/simulate', async (_req: Request, res: Response) => {
    return res.status(403).json({
      error: 'Simulasi pembayaran tidak tersedia untuk member. Silakan lakukan konfirmasi pembayaran melalui WhatsApp tim developer.',
    });
  });

  app.post('/api/billing/invoices/:invoiceId/verify', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true, requireOwner: true });
      if (!ctx) return;
      const { adminClient, callerProfile, callerUser } = ctx;

      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'ID tagihan tidak valid.' });

      const { data: txRow } = await adminClient
        .from('payment_transactions')
        .select('*')
        .eq('invoice_id', invoiceId)
        .eq('tenant_id', callerProfile.tenant_id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!txRow) return res.status(404).json({ error: 'Transaksi pembayaran tidak ditemukan.' });

      const provider = txRow.provider as BillingProviderType;
      const statusCheck = await getPaymentProvider(provider).checkStatus(txRow.external_order_id, {
        externalTransactionId: txRow.external_transaction_id,
        status: txRow.status,
        amount: Number(txRow.amount),
        paymentType: txRow.payment_type,
      });

      if (statusCheck.status === 'settled') {
        const result = await approveInvoicePayment(adminClient, {
          invoiceId,
          actorUserId: callerUser.id,
          actorEmail: `${provider}_verify`,
          paymentType: statusCheck.paymentType || provider,
          externalTransactionId: statusCheck.externalTransactionId,
          reason: `Rekonsiliasi status ${provider}`,
        });
        return res.json({ ok: true, status: 'settled', result });
      }

      return res.json({ ok: true, status: statusCheck.status });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memverifikasi status transaksi.';
      return res.status(msg.includes('belum dikonfigurasi') ? 503 : 400).json({ error: msg });
    }
  });

  app.post('/api/billing/invoices/:invoiceId/cancel', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true, requireOwner: true });
      if (!ctx) return;
      const { adminClient, callerProfile } = ctx;

      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'ID tagihan tidak valid.' });

      const { data: inv } = await adminClient
        .from('subscription_invoices')
        .select('id, status')
        .eq('id', invoiceId)
        .eq('tenant_id', callerProfile.tenant_id)
        .maybeSingle();

      if (!inv) return res.status(404).json({ error: 'Tagihan tidak ditemukan.' });
      if (!['pending', 'rejected'].includes(inv.status)) {
        return res.status(400).json({ error: `Tagihan berstatus "${inv.status}" tidak dapat dibatalkan.` });
      }

      await adminClient
        .from('subscription_invoices')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('id', invoiceId);
      await adminClient
        .from('payment_transactions')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('invoice_id', invoiceId);

      return res.json({ ok: true });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  app.post('/api/billing/subscription/cancel', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true, requireOwner: true });
      if (!ctx) return;
      const { adminClient, callerUser, tenant } = ctx;

      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
      const nowIso = new Date().toISOString();

      const { error: updErr } = await adminClient
        .from('tenants')
        .update({
          cancel_at_period_end: true,
          cancelled_at: nowIso,
          auto_renew: false,
          updated_at: nowIso,
        })
        .eq('id', tenant.id);

      if (updErr) return res.status(500).json({ error: updErr.message });

      await adminClient.from('subscription_history').insert({
        tenant_id: tenant.id,
        event_type: 'cancel_requested',
        from_plan: tenant.plan,
        to_plan: tenant.plan,
        from_status: tenant.status,
        to_status: tenant.status,
        actor_user_id: callerUser.id,
        actor_email: callerUser.email || null,
        notes: reason || 'Owner meminta penghentian perpanjangan di akhir periode.',
      });

      return res.json({ ok: true, cancelledAt: nowIso });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  app.patch('/api/billing/subscription/auto-renew', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true, requireOwner: true });
      if (!ctx) return;
      const { adminClient, callerUser, tenant } = ctx;

      const autoRenew = Boolean(req.body?.autoRenew);
      const { error: updErr } = await adminClient
        .from('tenants')
        .update({
          auto_renew: autoRenew,
          ...(autoRenew ? { cancel_at_period_end: false } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', tenant.id);

      if (updErr) return res.status(500).json({ error: updErr.message });

      await adminClient.from('subscription_history').insert({
        tenant_id: tenant.id,
        event_type: autoRenew ? 'auto_renew_enabled' : 'auto_renew_disabled',
        from_plan: tenant.plan,
        to_plan: tenant.plan,
        from_status: tenant.status,
        to_status: tenant.status,
        actor_user_id: callerUser.id,
        actor_email: callerUser.email || null,
        notes: autoRenew
          ? 'Preferensi pengingat/perpanjangan otomatis diaktifkan (menunggu dukungan recurring gateway).'
          : 'Preferensi perpanjangan otomatis dimatikan.',
      });

      return res.json({ ok: true, autoRenew });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // ============================================================================
  // WEBHOOK PAYMENT GATEWAY (MIDTRANS & SIMULATION) - VERIFIKASI SIGNATURE
  // ============================================================================
  app.post('/api/payments/webhook/:provider', async (req: Request, res: Response) => {
    try {
      const { client: adminClient, reason } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({ error: reason || 'Server belum terkonfigurasi.' });
      }
      const rawProvider = String(req.params.provider || '').trim().toLowerCase();
      if (rawProvider !== 'midtrans' && rawProvider !== 'simulation') {
        return res.status(400).json({ error: 'Provider webhook tidak didukung.' });
      }

      const processed = await processVerifiedWebhook(adminClient, {
        provider: rawProvider,
        headers: req.headers,
        body: req.body,
      });

      if (!processed.ok) {
        return res.status(processed.statusCode).json({ error: processed.error });
      }
      return res.json({ ok: true, result: processed.result });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Webhook error.' });
    }
  });

  // ============================================================================
  // DEVELOPER / SUPER ADMIN ENDPOINTS
  // ============================================================================
  // Cek status Super Admin dari token login aktif (selalu diverifikasi server)
  app.get('/api/super-admin/check', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) {
        return res.status(401).json({ isSuperAdmin: false, error: 'Token otentikasi tidak ditemukan.' });
      }

      const supabaseUrl = cleanEnvValue(process.env.SUPABASE_URL) || cleanEnvValue(process.env.VITE_SUPABASE_URL);
      const serviceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
      const anonKey = cleanEnvValue(process.env.VITE_SUPABASE_ANON_KEY);
      const keyCheck = inspectServiceRoleKey(serviceRoleKey);
      const serviceRoleReady = Boolean(supabaseUrl && keyCheck.configured && !keyCheck.isWrongAnonKey);

      const { client: adminClient } = getSupabaseAdmin();
      const verifierClient =
        adminClient ||
        (supabaseUrl && anonKey
          ? createClient(supabaseUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
          : null);

      if (!verifierClient) {
        return res.status(503).json({
          isSuperAdmin: false,
          serviceRoleReady,
          keyRoleValid: !keyCheck.isWrongAnonKey,
          error: 'Konfigurasi Supabase server belum lengkap.',
        });
      }

      const { data: userData, error: userErr } = await verifierClient.auth.getUser(token);
      if (userErr || !userData?.user) {
        return res.status(401).json({
          isSuperAdmin: false,
          serviceRoleReady,
          keyRoleValid: !keyCheck.isWrongAnonKey,
          error: 'Sesi login tidak valid.',
        });
      }

      const callerEmail = (userData.user.email || '').trim().toLowerCase();
      const access = await resolveDeveloperAccess(adminClient, userData.user, { touchLastLogin: true });

      if (access.allowed === false) {
        return res.json({
          isSuperAdmin: false,
          deniedReason: 'reason' in access ? access.reason : 'Akses ditolak.',
          serviceRoleReady,
          keyRoleValid: !keyCheck.isWrongAnonKey,
        });
      }

      return res.json({
        isSuperAdmin: true,
        role: access.role,
        fullName: access.fullName,
        permissions: access.permissions,
        email: callerEmail,
        serviceRoleReady,
        keyRoleValid: !keyCheck.isWrongAnonKey,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ isSuperAdmin: false, error: msg });
    }
  });

  const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const parseSuperAdminPagination = (
    query: Request['query'],
    defaultLimit = 10,
    maxLimit = 100
  ): { page: number; limit: number; from: number; to: number } => {
    const rawPage = Number(query.page);
    const rawLimit = Number(query.limit);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1
        ? Math.min(maxLimit, Math.floor(rawLimit))
        : defaultLimit;
    const from = (page - 1) * limit;
    const to = from + limit - 1;
    return { page, limit, from, to };
  };

  const sanitizePostgrestSearch = (raw: unknown): string =>
    String(raw || '')
      .trim()
      .replace(/[,()%*'\\"]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  // Ringkasan tenant (server-side pagination default 10 terbaru), statistik SaaS, dan branding platform untuk Tim Developer
  app.get('/api/super-admin/overview', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'any' });
      if (!ctx) return;
      const { adminClient, callerEmail, callerRole, callerFullName, permissions } = ctx;

      const { page, limit, from, to } = parseSuperAdminPagination(req.query, 10, 100);
      const rawSearch = String(req.query.search || '').trim();
      const safeSearch = sanitizePostgrestSearch(rawSearch);
      const statusParam = String(req.query.status || 'all').trim().toLowerCase();
      const planParam = String(req.query.plan || 'all').trim().toLowerCase();

      const allowedStatuses = new Set(['active', 'trial', 'past_due', 'suspended']);
      const allowedPlans = new Set(['trial', 'basic', 'pro', 'enterprise']);

      let matchedTenantIdsFromProfiles: string[] = [];
      let matchedOwnerUuidsFromProfiles: string[] = [];
      if (safeSearch) {
        const { data: matchedProfiles } = await adminClient
          .from('profiles')
          .select('tenant_id, uuid')
          .or(`name.ilike.%${safeSearch}%,email.ilike.%${safeSearch}%`)
          .limit(200);
        if (Array.isArray(matchedProfiles)) {
          const tenantIdSet = new Set<string>();
          const uuidSet = new Set<string>();
          for (const p of matchedProfiles) {
            if (p.tenant_id && UUID_PATTERN.test(String(p.tenant_id))) tenantIdSet.add(String(p.tenant_id));
            if (p.uuid && UUID_PATTERN.test(String(p.uuid))) uuidSet.add(String(p.uuid));
          }
          matchedTenantIdsFromProfiles = Array.from(tenantIdSet);
          matchedOwnerUuidsFromProfiles = Array.from(uuidSet);
        }
      }

      const baseTenantSelectColumns =
        'id, name, owner_user_id, plan, status, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, max_users, max_branches, auto_renew, cancelled_at, cancel_at_period_end, data_retention_status, data_retention_note, storage_purged_at, storage_purged_by, created_at';
      const buildTenantsListQuery = (includeMenuOverrides: boolean) => {
        let q = adminClient
          .from('tenants')
          .select(
            includeMenuOverrides
              ? `${baseTenantSelectColumns}, menu_permissions_override`
              : baseTenantSelectColumns,
            { count: 'exact' }
          );

        if (allowedStatuses.has(statusParam)) {
          q = q.eq('status', statusParam);
        }
        if (allowedPlans.has(planParam)) {
          q = q.eq('plan', planParam);
        }
        if (safeSearch) {
          const orClauses: string[] = [`name.ilike.%${safeSearch}%`];
          if (UUID_PATTERN.test(rawSearch)) {
            orClauses.push(`id.eq.${rawSearch}`);
          }
          if (matchedTenantIdsFromProfiles.length > 0) {
            orClauses.push(`id.in.(${matchedTenantIdsFromProfiles.join(',')})`);
          }
          if (matchedOwnerUuidsFromProfiles.length > 0) {
            orClauses.push(`owner_user_id.in.(${matchedOwnerUuidsFromProfiles.join(',')})`);
          }
          q = q.or(orClauses.join(','));
        }
        return q.order('created_at', { ascending: false }).range(from, to);
      };

      const [
        initialTenantsRes,
        totalTenantsRes,
        activeTenantsRes,
        trialTenantsRes,
        pastDueTenantsRes,
        suspendedTenantsRes,
        totalUsersRes,
        totalOrdersRes,
        auditLogsCountRes,
        brandingRes,
      ] = await Promise.all([
        buildTenantsListQuery(true),
        adminClient.from('tenants').select('id', { count: 'exact', head: true }),
        adminClient.from('tenants').select('id', { count: 'exact', head: true }).eq('status', 'active'),
        adminClient.from('tenants').select('id', { count: 'exact', head: true }).eq('status', 'trial'),
        adminClient.from('tenants').select('id', { count: 'exact', head: true }).eq('status', 'past_due'),
        adminClient.from('tenants').select('id', { count: 'exact', head: true }).eq('status', 'suspended'),
        adminClient.from('profiles').select('id', { count: 'exact', head: true }),
        adminClient.from('orders').select('id', { count: 'exact', head: true }),
        adminClient.from('admin_audit_logs').select('id', { count: 'exact', head: true }),
        adminClient
          .from('platform_settings')
          .select('value, updated_at')
          .eq('key', 'branding')
          .maybeSingle(),
      ]);

      let tenantsRes: { data: Array<Record<string, any>> | null; count: number | null; error: { message?: string } | null } =
        initialTenantsRes;
      if (
        tenantsRes.error &&
        String(tenantsRes.error.message || '').toLowerCase().includes('menu_permissions_override')
      ) {
        tenantsRes = await buildTenantsListQuery(false);
      }

      if (tenantsRes.error) {
        return res.status(500).json({ error: `Gagal memuat daftar tenant: ${tenantsRes.error.message}` });
      }

      const tenantRows = tenantsRes.data || [];
      const pageTenantIds = tenantRows.map((t) => t.id).filter(Boolean);

      const profilesByTenant = new Map<
        string,
        Array<{ tenant_id: string; uuid: string | null; name: string; level: string; email: string | null }>
      >();
      const profileByUuid = new Map<string, { name: string; email: string | null }>();
      const branchCountsByTenant = new Map<string, number>();
      const orderCountsByTenant = new Map<string, number>();

      if (pageTenantIds.length > 0) {
        const [profilesRes, branchesRes, perTenantOrderCounts] = await Promise.all([
          adminClient
            .from('profiles')
            .select('tenant_id, uuid, name, level, email, created_at')
            .in('tenant_id', pageTenantIds),
          adminClient
            .from('branches')
            .select('tenant_id, is_active')
            .in('tenant_id', pageTenantIds),
          Promise.all(
            pageTenantIds.map(async (tid) => {
              const { count } = await adminClient
                .from('orders')
                .select('id', { count: 'exact', head: true })
                .eq('tenant_id', tid);
              return { tenantId: tid, count: count || 0 };
            })
          ),
        ]);

        if (profilesRes.error) {
          return res.status(500).json({ error: `Gagal memuat data profil pengguna: ${profilesRes.error.message}` });
        }

        for (const p of profilesRes.data || []) {
          if (p.uuid) {
            profileByUuid.set(p.uuid, { name: p.name || '', email: p.email || null });
          }
          if (p.tenant_id) {
            const list = profilesByTenant.get(p.tenant_id) || [];
            list.push(p);
            profilesByTenant.set(p.tenant_id, list);
          }
        }

        const missingOwnerIds = Array.from(
          new Set(
            tenantRows
              .map((t) => t.owner_user_id)
              .filter((uid): uid is string => Boolean(uid) && !profileByUuid.has(String(uid)))
          )
        );
        if (missingOwnerIds.length > 0) {
          const { data: extraOwners } = await adminClient
            .from('profiles')
            .select('uuid, name, email')
            .in('uuid', missingOwnerIds);
          for (const eo of extraOwners || []) {
            if (eo.uuid) {
              profileByUuid.set(eo.uuid, { name: eo.name || '', email: eo.email || null });
            }
          }
        }

        if (!branchesRes.error && branchesRes.data) {
          for (const b of branchesRes.data) {
            if (b.tenant_id && b.is_active !== false) {
              branchCountsByTenant.set(b.tenant_id, (branchCountsByTenant.get(b.tenant_id) || 0) + 1);
            }
          }
        }

        for (const oc of perTenantOrderCounts) {
          orderCountsByTenant.set(oc.tenantId, oc.count);
        }
      }

      const tenants = tenantRows.map((t) => {
        const tenantProfiles = profilesByTenant.get(t.id) || [];
        const ownerFromUid = t.owner_user_id ? profileByUuid.get(t.owner_user_id) : undefined;
        const ownerFallback = tenantProfiles.find((p) => p.level === 'Admin') || tenantProfiles[0];
        return {
          id: t.id,
          name: t.name,
          plan: t.plan,
          status: t.status,
          trialEndsAt: t.trial_ends_at,
          currentPeriodEnd: t.current_period_end,
          pastDueSince: t.past_due_since,
          gracePeriodEndsAt: t.grace_period_ends_at,
          maxUsers: t.max_users,
          maxBranches: t.max_branches ?? 1,
          autoRenew: Boolean(t.auto_renew),
          cancelledAt: t.cancelled_at,
          cancelAtPeriodEnd: Boolean(t.cancel_at_period_end),
          dataRetentionStatus: t.data_retention_status || 'none',
          dataRetentionNote: t.data_retention_note || null,
          storagePurgedAt: t.storage_purged_at || null,
          storagePurgedBy: t.storage_purged_by || null,
          menuOverrides: sanitizeTenantMenuOverrides(t.menu_permissions_override),
          createdAt: t.created_at,
          ownerUserId: t.owner_user_id,
          ownerName: ownerFromUid?.name || ownerFallback?.name || null,
          ownerEmail: ownerFromUid?.email || ownerFallback?.email || null,
          userCount: tenantProfiles.length,
          branchCount: branchCountsByTenant.get(t.id) || 1,
          orderCount: orderCountsByTenant.get(t.id) || 0,
        };
      });

      const tenantsTotal = typeof tenantsRes.count === 'number' ? tenantsRes.count : tenants.length;

      const stats = {
        totalTenants: totalTenantsRes.count || 0,
        activeTenants: activeTenantsRes.count || 0,
        trialTenants: trialTenantsRes.count || 0,
        pastDueTenants: pastDueTenantsRes.count || 0,
        suspendedTenants: suspendedTenantsRes.count || 0,
        totalUsers: totalUsersRes.count || 0,
        totalOrders: totalOrdersRes.count || 0,
      };

      const rawBranding = (brandingRes.data?.value || {}) as Record<string, unknown>;
      const sanitizedAssets = sanitizePlatformBrandingAssets(rawBranding.assets);
      const rawPlatformLogoUrl =
        typeof rawBranding.platformLogoUrl === 'string' ? rawBranding.platformLogoUrl.trim() : '';
      const resolvedLogoFullUrl = sanitizedAssets.logoFull?.url || rawPlatformLogoUrl;
      const platformBranding = {
        platformName: typeof rawBranding.platformName === 'string' && rawBranding.platformName.trim()
          ? rawBranding.platformName.trim()
          : DEFAULT_PLATFORM_BRANDING.platformName,
        platformSlogan: typeof rawBranding.platformSlogan === 'string' && rawBranding.platformSlogan.trim()
          ? rawBranding.platformSlogan.trim()
          : DEFAULT_PLATFORM_BRANDING.platformSlogan,
        platformLogoUrl: resolvedLogoFullUrl,
        loginLogoUrl:
          typeof rawBranding.loginLogoUrl === 'string' &&
          isSafePlatformBrandingAssetUrl(rawBranding.loginLogoUrl)
            ? rawBranding.loginLogoUrl.trim()
            : '',
        ...(isSafePlatformBrandingStoragePath(rawBranding.loginLogoStoragePath)
          ? { loginLogoStoragePath: rawBranding.loginLogoStoragePath.trim() }
          : {}),
        loginTopbar: sanitizeLoginTopbarConfig(rawBranding.loginTopbar),
        pageTitle: typeof rawBranding.pageTitle === 'string' ? rawBranding.pageTitle.trim() : '',
        appName: typeof rawBranding.appName === 'string' ? rawBranding.appName.trim() : '',
        shortName: typeof rawBranding.shortName === 'string' ? rawBranding.shortName.trim() : '',
        assets: sanitizedAssets,
        domains: sanitizePlatformDomainConfig(rawBranding.domains),
        supportContact: typeof rawBranding.supportContact === 'string' ? rawBranding.supportContact.trim() : '',
        visibility: sanitizePlatformBrandingVisibility(rawBranding.visibility),
        loginBackground: sanitizeLoginBackgroundConfig(rawBranding.loginBackground),
      };

      return res.json({
        callerEmail,
        callerRole,
        callerFullName,
        permissions,
        stats,
        tenants,
        tenantsPagination: {
          page,
          limit,
          total: tenantsTotal,
          totalPages: Math.max(1, Math.ceil(tenantsTotal / limit)),
        },
        auditLogsTotal: auditLogsCountRes.count || 0,
        platformBranding,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ error: msg });
    }
  });

  // Audit Log Tindakan Administratif dengan server-side pagination (default 10 log terakhir)
  app.get('/api/super-admin/audit-logs', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'any' });
      if (!ctx) return;
      const { adminClient } = ctx;

      const { page, limit, from, to } = parseSuperAdminPagination(req.query, 10, 100);
      const safeSearch = sanitizePostgrestSearch(req.query.search);
      const roleParam = String(req.query.role || 'all').trim().toLowerCase();

      let auditQuery = adminClient
        .from('admin_audit_logs')
        .select(
          'id, actor_email, actor_role, action, target_type, target_id, before_data, after_data, reason, created_at',
          { count: 'exact' }
        );

      if (roleParam === 'super_admin' || roleParam === 'support_admin') {
        auditQuery = auditQuery.eq('actor_role', roleParam);
      }

      if (safeSearch) {
        auditQuery = auditQuery.or(
          [
            `actor_email.ilike.%${safeSearch}%`,
            `action.ilike.%${safeSearch}%`,
            `target_type.ilike.%${safeSearch}%`,
            `target_id.ilike.%${safeSearch}%`,
            `reason.ilike.%${safeSearch}%`,
          ].join(',')
        );
      }

      const { data, count, error } = await auditQuery
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) {
        return res.status(500).json({ error: `Gagal memuat audit log: ${error.message}` });
      }

      const items = (data || []).map((a) => ({
        id: a.id,
        actorEmail: a.actor_email,
        actorRole: a.actor_role || null,
        action: a.action,
        targetType: a.target_type,
        targetId: a.target_id,
        beforeData: a.before_data,
        afterData: a.after_data,
        reason: a.reason,
        createdAt: a.created_at,
      }));

      const total = typeof count === 'number' ? count : items.length;

      return res.json({
        items,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat audit log.';
      return res.status(500).json({ error: msg });
    }
  });

  // Bersihkan Audit Log lama — sisakan 10 catatan terakhir (khusus Super Admin)
  app.post('/api/super-admin/audit-logs/prune', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient } = ctx;

      const KEEP_LATEST_COUNT = 10;
      const BATCH_FETCH_SIZE = 1000;
      const DELETE_CHUNK_SIZE = 200;
      const MAX_ITERATIONS = 25;

      let totalDeleted = 0;

      for (let iter = 0; iter < MAX_ITERATIONS; iter += 1) {
        const { data: olderRows, error: fetchError } = await adminClient
          .from('admin_audit_logs')
          .select('id')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(KEEP_LATEST_COUNT, KEEP_LATEST_COUNT + BATCH_FETCH_SIZE - 1);

        if (fetchError) {
          return res.status(500).json({
            error: `Gagal membaca daftar audit log lama: ${fetchError.message}`,
          });
        }

        const idsToDelete = (olderRows || [])
          .map((row) => row.id)
          .filter((id): id is string | number => id !== null && id !== undefined && String(id).trim() !== '');

        if (idsToDelete.length === 0) {
          break;
        }

        for (let i = 0; i < idsToDelete.length; i += DELETE_CHUNK_SIZE) {
          const chunk = idsToDelete.slice(i, i + DELETE_CHUNK_SIZE);
          const { error: deleteError } = await adminClient
            .from('admin_audit_logs')
            .delete()
            .in('id', chunk);

          if (deleteError) {
            return res.status(500).json({
              error: `Gagal menghapus sebagian audit log lama: ${deleteError.message}`,
            });
          }
          totalDeleted += chunk.length;
        }

        if (idsToDelete.length < BATCH_FETCH_SIZE) {
          break;
        }
      }

      const { count: remainingCount, error: countError } = await adminClient
        .from('admin_audit_logs')
        .select('id', { count: 'exact', head: true });

      if (countError) {
        return res.json({
          ok: true,
          deletedCount: totalDeleted,
          remainingCount: KEEP_LATEST_COUNT,
          keptLatest: KEEP_LATEST_COUNT,
        });
      }

      return res.json({
        ok: true,
        deletedCount: totalDeleted,
        remainingCount: typeof remainingCount === 'number' ? remainingCount : KEEP_LATEST_COUNT,
        keptLatest: KEEP_LATEST_COUNT,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal membersihkan audit log lama.';
      return res.status(500).json({ error: msg });
    }
  });

  // Ringkasan & Pengaturan Retensi Log Aktivitas Operasional (activity_logs) per Cabang (khusus Super Admin)
  app.get('/api/super-admin/activity-logs/retention', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;

      const { page, limit } = parseSuperAdminPagination(req.query, 10, 30);
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const onlyCustom = String(req.query.onlyCustom || '').toLowerCase() === 'true';

      const overviewRes = await getActivityLogRetentionOverview(ctx.adminClient, {
        page,
        limit,
        search,
        onlyCustom,
      });

      if (overviewRes.ok === false) {
        return res.status(overviewRes.status).json({ error: overviewRes.error });
      }

      return res.json(overviewRes.data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat pengaturan retensi log aktivitas.';
      return res.status(500).json({ error: msg });
    }
  });

  // Ubah Aturan Retensi Default (default 7 hari) atau Khusus Cabang (wajib konfirmasi eksplisit Developer)
  app.patch('/api/super-admin/activity-logs/retention', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const updateRes = await updateActivityLogRetentionPolicy(ctx.adminClient, {
        confirmed: body.confirmed,
        autoDeleteEnabled: body.autoDeleteEnabled,
        defaultRetentionDays: body.defaultRetentionDays,
        branchId: body.branchId,
        retentionDays: body.retentionDays,
        actorEmail: ctx.callerEmail,
      });

      if (updateRes.ok === false) {
        return res.status(updateRes.status).json({ error: updateRes.error });
      }

      const targetBranchId = typeof body.branchId === 'string' && body.branchId.trim() ? body.branchId.trim() : null;
      const autoDeleteChanged = updateRes.before.autoDeleteEnabled !== updateRes.after.autoDeleteEnabled;
      const auditAction = targetBranchId
        ? 'activity_log_branch_retention_updated'
        : autoDeleteChanged && body.defaultRetentionDays === undefined
          ? 'activity_log_auto_delete_toggled'
          : 'activity_log_default_retention_updated';
      const auditReasonParts: string[] = [];
      if (autoDeleteChanged) {
        auditReasonParts.push(
          updateRes.after.autoDeleteEnabled ? 'Auto-delete diaktifkan' : 'Auto-delete dinonaktifkan'
        );
      }
      if (body.defaultRetentionDays !== undefined) {
        auditReasonParts.push(`retensi default ${updateRes.after.defaultRetentionDays} hari per cabang`);
      }
      if (targetBranchId) {
        auditReasonParts.push(`retensi khusus cabang ${targetBranchId}`);
      }

      await writeAdminAuditLog(ctx.adminClient, {
        actorUserId: ctx.callerUser.id,
        actorEmail: ctx.callerEmail,
        actorRole: ctx.callerRole,
        action: auditAction,
        targetType: 'platform_settings',
        targetId: targetBranchId ? `${ACTIVITY_LOG_RETENTION_SETTINGS_KEY}:${targetBranchId}` : ACTIVITY_LOG_RETENTION_SETTINGS_KEY,
        beforeData: {
          autoDeleteEnabled: updateRes.before.autoDeleteEnabled,
          defaultRetentionDays: updateRes.before.defaultRetentionDays,
          branchOverride: targetBranchId ? updateRes.before.branchOverrides[targetBranchId] || null : undefined,
        },
        afterData: {
          autoDeleteEnabled: updateRes.after.autoDeleteEnabled,
          defaultRetentionDays: updateRes.after.defaultRetentionDays,
          branchOverride: targetBranchId ? updateRes.after.branchOverrides[targetBranchId] || null : undefined,
        },
        reason: auditReasonParts.join(' · ') || 'Perubahan pengaturan retensi activity_logs',
        ipAddress: req.ip || null,
      });

      return res.json({
        ok: true,
        policy: updateRes.after,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memperbarui aturan retensi log aktivitas.';
      return res.status(500).json({ error: msg });
    }
  });

  // Pembersihan Log Aktivitas Lama Bertahap per Batch (wajib konfirmasi eksplisit Developer)
  app.post('/api/super-admin/activity-logs/prune', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const pruneRes = await pruneExpiredActivityLogsInBatches(ctx.adminClient, {
        confirmed: body.confirmed,
        branchId: body.branchId,
        actorEmail: ctx.callerEmail,
      });

      if (pruneRes.ok === false) {
        return res.status(pruneRes.status).json({ error: pruneRes.error });
      }

      if (pruneRes.result.deletedCount > 0) {
        await writeAdminAuditLog(ctx.adminClient, {
          actorUserId: ctx.callerUser.id,
          actorEmail: ctx.callerEmail,
          actorRole: ctx.callerRole,
          action: 'activity_logs_pruned',
          targetType: pruneRes.result.scope === 'branch' ? 'branch' : 'activity_logs',
          targetId: pruneRes.result.branchId || 'all_branches',
          afterData: {
            deletedCount: pruneRes.result.deletedCount,
            batchesExecuted: pruneRes.result.batchesExecuted,
            processedBranches: pruneRes.result.processedBranches,
            remainingExpiredCount: pruneRes.result.remainingExpiredCount,
          },
          reason:
            pruneRes.result.scope === 'branch'
              ? `Pembersihan batch log cabang (${pruneRes.result.deletedCount} baris dihapus)`
              : `Pembersihan batch log semua cabang (${pruneRes.result.deletedCount} baris dihapus)`,
          ipAddress: req.ip || null,
        });
      }

      return res.json(pruneRes.result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal membersihkan log aktivitas lama.';
      return res.status(500).json({ error: msg });
    }
  });

  // Update brand SaaS global & latar belakang layar login (khusus Super Admin Owner)
  app.patch('/api/super-admin/branding', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const { data: existingRow } = await adminClient
        .from('platform_settings')
        .select('value')
        .eq('key', 'branding')
        .maybeSingle();

      const existingBranding = (existingRow?.value || {}) as Record<string, unknown>;
      const existingLoginBg = sanitizeLoginBackgroundConfig(existingBranding.loginBackground);
      const existingVisibility = sanitizePlatformBrandingVisibility(existingBranding.visibility);
      const existingAssets = sanitizePlatformBrandingAssets(existingBranding.assets);
      const existingDomains = sanitizePlatformDomainConfig(existingBranding.domains);
      const existingLoginTopbar = sanitizeLoginTopbarConfig(existingBranding.loginTopbar);

      let nextVisibility = existingVisibility;
      if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'visibility')) {
        const visValidation = validatePlatformBrandingVisibilityPayload(req.body.visibility);
        if ('error' in visValidation) {
          return res.status(400).json({ error: visValidation.error });
        }
        nextVisibility = visValidation.value;
      }

      const platformName = typeof req.body?.platformName === 'string'
        ? req.body.platformName.trim()
        : typeof existingBranding.platformName === 'string' && existingBranding.platformName.trim()
          ? existingBranding.platformName.trim()
          : DEFAULT_PLATFORM_BRANDING.platformName;
      const platformSlogan = typeof req.body?.platformSlogan === 'string'
        ? req.body.platformSlogan.trim()
        : typeof existingBranding.platformSlogan === 'string'
          ? existingBranding.platformSlogan.trim()
          : DEFAULT_PLATFORM_BRANDING.platformSlogan;
      const pageTitle = typeof req.body?.pageTitle === 'string'
        ? req.body.pageTitle.trim()
        : typeof existingBranding.pageTitle === 'string'
          ? existingBranding.pageTitle.trim()
          : '';
      const appName = typeof req.body?.appName === 'string'
        ? req.body.appName.trim()
        : typeof existingBranding.appName === 'string'
          ? existingBranding.appName.trim()
          : '';
      const shortName = typeof req.body?.shortName === 'string'
        ? req.body.shortName.trim()
        : typeof existingBranding.shortName === 'string'
          ? existingBranding.shortName.trim()
          : '';
      const supportContact = typeof req.body?.supportContact === 'string'
        ? req.body.supportContact.trim()
        : typeof existingBranding.supportContact === 'string'
          ? existingBranding.supportContact.trim()
          : '';

      const hasAssetsInBody = Boolean(req.body && Object.prototype.hasOwnProperty.call(req.body, 'assets'));
      let nextAssets = existingAssets;
      if (hasAssetsInBody) {
        const assetsValidation = validatePlatformBrandingAssetsPayload(req.body.assets);
        if ('error' in assetsValidation) {
          return res.status(400).json({ error: assetsValidation.error });
        }
        nextAssets = assetsValidation.value;
      }

      // Sinkronkan platformLogoUrl dengan assets.logoFull agar backward-compatible
      let platformLogoUrl = typeof req.body?.platformLogoUrl === 'string'
        ? req.body.platformLogoUrl.trim()
        : typeof existingBranding.platformLogoUrl === 'string'
          ? existingBranding.platformLogoUrl.trim()
          : '';

      if (hasAssetsInBody) {
        platformLogoUrl = nextAssets.logoFull?.url || '';
      } else if (
        typeof req.body?.platformLogoUrl === 'string' &&
        req.body.platformLogoUrl.trim() !== (existingAssets.logoFull?.url || '')
      ) {
        if (platformLogoUrl) {
          nextAssets = {
            ...nextAssets,
            logoFull: {
              url: platformLogoUrl,
              updatedAt: new Date().toISOString(),
            },
          };
        } else {
          const { logoFull: _removed, ...restAssets } = nextAssets;
          nextAssets = restAssets;
        }
      }

      if (nextVisibility.showPlatformName && !platformName) {
        return res.status(400).json({ error: 'Nama platform SaaS wajib diisi saat status tampilan aktif (maks 60 karakter).' });
      }
      if (platformName.length > 60) {
        return res.status(400).json({ error: 'Nama platform SaaS maksimal 60 karakter.' });
      }
      if (platformSlogan.length > 120) {
        return res.status(400).json({ error: 'Tagline / slogan platform maksimal 120 karakter.' });
      }
      if (pageTitle.length > 120) {
        return res.status(400).json({ error: 'Judul halaman maksimal 120 karakter.' });
      }
      if (appName.length > 60) {
        return res.status(400).json({ error: 'Nama aplikasi (manifest name) maksimal 60 karakter.' });
      }
      if (shortName.length > 20) {
        return res.status(400).json({ error: 'Short name aplikasi (manifest short_name) maksimal 20 karakter.' });
      }
      if (supportContact.length > 100) {
        return res.status(400).json({ error: 'Kontak dukungan maksimal 100 karakter.' });
      }
      if (!isSafePlatformLogoUrl(platformLogoUrl)) {
        return res.status(400).json({ error: 'URL atau data gambar logo platform tidak valid atau melebihi batas ukuran.' });
      }

      let nextLoginBackground = existingLoginBg;
      if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'loginBackground')) {
        const bgValidation = validateLoginBackgroundConfigPayload(req.body.loginBackground);
        if ('error' in bgValidation) {
          return res.status(400).json({ error: bgValidation.error });
        }
        nextLoginBackground = bgValidation.value;
      }

      let nextDomains = existingDomains;
      if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'domains')) {
        const domainValidation = validatePlatformDomainConfigPayload(req.body.domains);
        if ('error' in domainValidation) {
          return res.status(400).json({ error: domainValidation.error });
        }
        nextDomains = domainValidation.value;
      }

      const existingLoginLogoUrl =
        typeof existingBranding.loginLogoUrl === 'string' &&
        isSafePlatformBrandingAssetUrl(existingBranding.loginLogoUrl)
          ? existingBranding.loginLogoUrl.trim()
          : '';
      const existingLoginLogoStoragePath = isSafePlatformBrandingStoragePath(
        existingBranding.loginLogoStoragePath
      )
        ? existingBranding.loginLogoStoragePath.trim()
        : '';

      const hasLoginLogoUrlInBody = Boolean(
        req.body && Object.prototype.hasOwnProperty.call(req.body, 'loginLogoUrl')
      );
      let nextLoginLogoUrl = existingLoginLogoUrl;
      if (hasLoginLogoUrlInBody) {
        if (
          req.body.loginLogoUrl !== null &&
          req.body.loginLogoUrl !== undefined &&
          typeof req.body.loginLogoUrl !== 'string'
        ) {
          return res.status(400).json({ error: 'Format URL logo khusus layar login tidak valid.' });
        }
        const trimmedLoginLogo = typeof req.body.loginLogoUrl === 'string' ? req.body.loginLogoUrl.trim() : '';
        if (trimmedLoginLogo && !isSafePlatformBrandingAssetUrl(trimmedLoginLogo)) {
          return res.status(400).json({
            error: 'URL atau data gambar logo khusus layar login tidak valid atau melebihi batas ukuran.',
          });
        }
        nextLoginLogoUrl = trimmedLoginLogo;
      }

      let nextLoginLogoStoragePath = existingLoginLogoStoragePath;
      if (!nextLoginLogoUrl) {
        nextLoginLogoStoragePath = '';
      } else if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'loginLogoStoragePath')) {
        const rawPath = req.body.loginLogoStoragePath;
        if (rawPath === null || rawPath === undefined || rawPath === '') {
          nextLoginLogoStoragePath = '';
        } else if (!isSafePlatformBrandingStoragePath(rawPath)) {
          return res.status(400).json({ error: 'Path penyimpanan logo khusus layar login tidak valid.' });
        } else {
          nextLoginLogoStoragePath = rawPath.trim();
        }
      } else if (hasLoginLogoUrlInBody && nextLoginLogoUrl !== existingLoginLogoUrl) {
        nextLoginLogoStoragePath = '';
      }

      let nextLoginTopbar = existingLoginTopbar;
      if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'loginTopbar')) {
        const topbarValidation = validateLoginTopbarConfigPayload(req.body.loginTopbar);
        if ('error' in topbarValidation) {
          return res.status(400).json({ error: topbarValidation.error });
        }
        nextLoginTopbar = topbarValidation.value;
      }

      const nextBranding = {
        platformName,
        platformSlogan,
        platformLogoUrl,
        loginLogoUrl: nextLoginLogoUrl,
        ...(nextLoginLogoStoragePath ? { loginLogoStoragePath: nextLoginLogoStoragePath } : {}),
        loginTopbar: nextLoginTopbar,
        pageTitle,
        appName,
        shortName,
        assets: nextAssets,
        domains: nextDomains,
        supportContact,
        visibility: nextVisibility,
        loginBackground: nextLoginBackground || DEFAULT_LOGIN_BACKGROUND_CONFIG,
      };

      const { error: upsertErr } = await adminClient
        .from('platform_settings')
        .upsert(
          {
            key: 'branding',
            value: nextBranding,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'key' }
        );

      if (upsertErr) {
        return res.status(500).json({ error: `Gagal menyimpan brand platform: ${upsertErr.message}` });
      }

      // Bersihkan file unggahan latar login yang sudah dihapus agar tidak menyisakan file yatim
      const activeStoragePaths = new Set(
        nextBranding.loginBackground.items
          .map((item) => item.storagePath)
          .filter((p): p is string => isSafeLoginBackgroundStoragePath(p))
      );
      const candidatesToCleanup = new Set<string>();
      for (const prevItem of existingLoginBg.items) {
        if (
          isSafeLoginBackgroundStoragePath(prevItem.storagePath) &&
          !activeStoragePaths.has(prevItem.storagePath)
        ) {
          candidatesToCleanup.add(prevItem.storagePath);
        }
      }
      if (Array.isArray(req.body?.discardedStoragePaths)) {
        for (const rawPath of req.body.discardedStoragePaths) {
          if (
            isSafeLoginBackgroundStoragePath(rawPath) &&
            !activeStoragePaths.has(rawPath)
          ) {
            candidatesToCleanup.add(rawPath);
          }
        }
      }

      // Bersihkan file unggahan 8 aset branding & logo login lama yang diganti/direset (prefix platform-branding/)
      const activeBrandingAssetPaths = new Set(
        Object.values(nextAssets)
          .map((entry) => entry?.storagePath)
          .filter((p): p is string => isSafePlatformBrandingStoragePath(p))
      );
      if (isSafePlatformBrandingStoragePath(nextLoginLogoStoragePath)) {
        activeBrandingAssetPaths.add(nextLoginLogoStoragePath);
      }
      if (isSafePlatformBrandingStoragePath(nextLoginTopbar.logoStoragePath)) {
        activeBrandingAssetPaths.add(nextLoginTopbar.logoStoragePath);
      }
      for (const prevEntry of Object.values(existingAssets)) {
        if (
          isSafePlatformBrandingStoragePath(prevEntry?.storagePath) &&
          !activeBrandingAssetPaths.has(prevEntry.storagePath)
        ) {
          candidatesToCleanup.add(prevEntry.storagePath);
        }
      }
      if (
        isSafePlatformBrandingStoragePath(existingLoginLogoStoragePath) &&
        !activeBrandingAssetPaths.has(existingLoginLogoStoragePath)
      ) {
        candidatesToCleanup.add(existingLoginLogoStoragePath);
      }
      if (
        isSafePlatformBrandingStoragePath(existingLoginTopbar.logoStoragePath) &&
        !activeBrandingAssetPaths.has(existingLoginTopbar.logoStoragePath)
      ) {
        candidatesToCleanup.add(existingLoginTopbar.logoStoragePath);
      }
      if (Array.isArray(req.body?.discardedBrandingAssetPaths)) {
        for (const rawPath of req.body.discardedBrandingAssetPaths) {
          if (
            isSafePlatformBrandingStoragePath(rawPath) &&
            !activeBrandingAssetPaths.has(rawPath)
          ) {
            candidatesToCleanup.add(rawPath);
          }
        }
      }

      if (candidatesToCleanup.size > 0) {
        try {
          await adminClient.storage
            .from(LOGIN_BACKGROUND_STORAGE_BUCKET)
            .remove(Array.from(candidatesToCleanup));
        } catch {
          // Pembersihan file lama bersifat best-effort agar tidak menggagalkan penyimpanan utama
        }
      }

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        actorRole: callerRole,
        action: 'platform_branding_updated',
        targetType: 'platform_settings',
        targetId: 'branding',
        afterData: {
          platformName,
          platformSlogan,
          pageTitle,
          appName,
          shortName,
          supportContact,
          hasLogo: Boolean(platformLogoUrl),
          hasLoginLogo: Boolean(nextLoginLogoUrl),
          hasTopbarLogo: Boolean(nextLoginTopbar.logoUrl),
          showTopbarMarketingLink: nextLoginTopbar.showMarketingLink,
          showTopbarRegisterLink: nextLoginTopbar.showRegisterLink,
          customAssetSlots: Object.keys(nextAssets),
          configuredDomainKeys: Object.keys(nextDomains),
          visibility: nextVisibility,
          loginBackgroundMode: nextBranding.loginBackground.mode,
          loginBackgroundTotal: nextBranding.loginBackground.items.length,
          loginBackgroundActive: nextBranding.loginBackground.items.filter((i) => i.isActive).length,
        },
        ipAddress: req.ip || null,
      });

      return res.json({ platformBranding: nextBranding });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ error: msg });
    }
  });

  // Unggah salah satu dari 8 aset branding global (khusus Super Admin Owner)
  app.post('/api/super-admin/branding-assets/upload', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient } = ctx;

      const slot = req.body?.slot;
      const isCustomLoginSlot = slot === 'loginLogo' || slot === 'topbarLogo';
      if (!isCustomLoginSlot && !isPlatformBrandingAssetKey(slot)) {
        return res.status(400).json({ error: 'Slot aset branding tidak dikenal.' });
      }

      const rawBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : '';
      if (!rawBase64) {
        return res.status(400).json({ error: 'File aset branding tidak ditemukan.' });
      }

      const strippedBase64 = rawBase64.includes(',')
        ? rawBase64.slice(rawBase64.indexOf(',') + 1).trim()
        : rawBase64;

      if (!strippedBase64 || strippedBase64.length > 900_000) {
        return res.status(400).json({
          error: 'Ukuran file terlalu besar. Maksimal 600 KB untuk PNG/WEBP/JPG/ICO atau 250 KB untuk SVG.',
        });
      }

      const buffer = Buffer.from(strippedBase64, 'base64');
      if (!buffer.length) {
        return res.status(400).json({ error: 'Isi file aset tidak valid.' });
      }

      const detected = detectSafeBrandingAssetType(buffer);
      if (!detected) {
        return res.status(400).json({
          error: 'Format file tidak didukung atau mengandung konten tidak aman. Gunakan PNG, SVG bersih, WEBP, JPG, atau ICO.',
        });
      }

      const svgAllowedSlots = new Set(['logoFull', 'logoSquare', 'favicon', 'loginLogo', 'topbarLogo']);
      if (detected.mimeType === 'image/svg+xml' && !svgAllowedSlots.has(slot)) {
        return res.status(400).json({
          error: 'Slot ikon PWA / Apple Touch membutuhkan format gambar raster (PNG/WEBP) agar kompatibel di Android/iOS/TWA.',
        });
      }

      if (detected.mimeType === 'image/svg+xml') {
        if (buffer.length > PLATFORM_BRANDING_ASSET_MAX_SVG_BYTES) {
          return res.status(400).json({ error: 'Ukuran file SVG maksimal 250 KB.' });
        }
      } else if (buffer.length > PLATFORM_BRANDING_ASSET_MAX_BINARY_BYTES) {
        return res.status(400).json({ error: 'Ukuran file gambar maksimal 600 KB.' });
      }

      const safeSlotSlug = slot.replace(/[^a-zA-Z0-9_-]/g, '');
      const storagePath = `${PLATFORM_BRANDING_ASSET_STORAGE_PREFIX}${safeSlotSlug}-${Date.now()}-${crypto.randomUUID()}.${detected.ext}`;

      const { error: uploadError } = await adminClient.storage
        .from(PLATFORM_BRANDING_ASSET_STORAGE_BUCKET)
        .upload(storagePath, buffer, {
          contentType: detected.mimeType,
          cacheControl: '31536000',
          upsert: false,
        });

      if (uploadError) {
        const lowerMsg = String(uploadError.message || '').toLowerCase();
        if (lowerMsg.includes('bucket') && lowerMsg.includes('not found')) {
          return res.status(503).json({
            error: 'Penyimpanan aset publik (landing-assets) belum siap. Pastikan bucket sudah aktif atau gunakan tautan URL HTTPS.',
          });
        }
        return res.status(500).json({ error: `Gagal mengunggah aset branding: ${uploadError.message}` });
      }

      const { data: publicUrlData } = adminClient.storage
        .from(PLATFORM_BRANDING_ASSET_STORAGE_BUCKET)
        .getPublicUrl(storagePath);

      const publicUrl = publicUrlData?.publicUrl || '';
      if (!publicUrl) {
        return res.status(500).json({ error: 'Gagal membuat tautan publik untuk file aset yang diunggah.' });
      }

      return res.json({
        slot,
        url: publicUrl,
        storagePath,
        mimeType: detected.mimeType,
        sizeBytes: buffer.length,
        updatedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses unggahan aset branding.';
      return res.status(500).json({ error: msg });
    }
  });

  // Unggah file gambar/animasi latar belakang layar login global (khusus Super Admin Owner)
  app.post('/api/super-admin/login-backgrounds/upload', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient } = ctx;

      const rawBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : '';
      if (!rawBase64) {
        return res.status(400).json({ error: 'File latar belakang tidak ditemukan.' });
      }

      const strippedBase64 = rawBase64.includes(',')
        ? rawBase64.slice(rawBase64.indexOf(',') + 1).trim()
        : rawBase64;

      // Batas string base64 maks ~2,3 MB (cukup untuk GIF 1,5 MB setelah encoding base64 ~2,0 MB)
      if (!strippedBase64 || strippedBase64.length > 2_350_000) {
        return res.status(400).json({
          error: 'Ukuran file terlalu besar. Maksimal 450 KB untuk gambar statis atau 1,5 MB untuk animasi GIF.',
        });
      }

      const buffer = Buffer.from(strippedBase64, 'base64');
      if (!buffer.length) {
        return res.status(400).json({ error: 'Isi file latar belakang tidak valid.' });
      }

      const detected = detectSafeLoginBackgroundImageType(buffer);
      if (!detected) {
        return res.status(400).json({
          error: 'Format file tidak didukung atau rusak. Gunakan gambar JPEG, PNG, WEBP, atau animasi GIF.',
        });
      }

      if (detected.mimeType === 'image/gif') {
        if (buffer.length > LOGIN_BACKGROUND_MAX_GIF_FINAL_BYTES) {
          return res.status(400).json({
            error: 'Ukuran animasi GIF melebihi batas maksimal 1,5 MB.',
          });
        }
      } else if (buffer.length > LOGIN_BACKGROUND_MAX_STATIC_FINAL_BYTES) {
        return res.status(400).json({
          error: 'Ukuran gambar statis melebihi batas maksimal 450 KB setelah kompresi.',
        });
      }

      const storagePath = `${LOGIN_BACKGROUND_STORAGE_PREFIX}${Date.now()}-${crypto.randomUUID()}.${detected.ext}`;

      const { error: uploadError } = await adminClient.storage
        .from(LOGIN_BACKGROUND_STORAGE_BUCKET)
        .upload(storagePath, buffer, {
          contentType: detected.mimeType,
          cacheControl: '31536000',
          upsert: false,
        });

      if (uploadError) {
        const lowerMsg = String(uploadError.message || '').toLowerCase();
        if (lowerMsg.includes('bucket') && lowerMsg.includes('not found')) {
          return res.status(503).json({
            error: 'Penyimpanan aset publik belum siap. Pastikan penyimpanan aset halaman utama sudah aktif atau gunakan opsi tautan URL statis.',
          });
        }
        return res.status(500).json({
          error: `Gagal mengunggah latar belakang: ${uploadError.message}`,
        });
      }

      const { data: publicUrlData } = adminClient.storage
        .from(LOGIN_BACKGROUND_STORAGE_BUCKET)
        .getPublicUrl(storagePath);

      const publicUrl = publicUrlData?.publicUrl || '';
      if (!publicUrl) {
        return res.status(500).json({ error: 'Gagal membuat tautan publik untuk file yang diunggah.' });
      }

      return res.json({
        url: publicUrl,
        storagePath,
        mimeType: detected.mimeType,
        sizeBytes: buffer.length,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses unggahan latar belakang.';
      return res.status(500).json({ error: msg });
    }
  });

  // Update paket, status, kuota user, dan masa berlaku tenant tertentu (khusus Super Admin Owner)
  app.patch('/api/super-admin/tenants/:tenantId', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const tenantId = String(req.params.tenantId || '').trim();
      if (!UUID_REGEX.test(tenantId)) {
        return res.status(400).json({ error: 'ID tenant tidak valid.' });
      }

      const { data: beforeTenant } = await adminClient
        .from('tenants')
        .select('*')
        .eq('id', tenantId)
        .maybeSingle();

      if (!beforeTenant) {
        return res.status(404).json({ error: 'Tenant / toko tidak ditemukan.' });
      }

      const updates: Record<string, unknown> = {};

      if (req.body?.name !== undefined) {
        const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
        if (!name || name.length > 100) {
          return res.status(400).json({ error: 'Nama toko wajib diisi (maks 100 karakter).' });
        }
        updates.name = name;
      }

      if (req.body?.plan !== undefined) {
        const plan = typeof req.body.plan === 'string' ? req.body.plan.trim().toLowerCase() : '';
        if (!ALLOWED_TENANT_PLANS.has(plan)) {
          return res.status(400).json({ error: 'Paket tidak valid. Pilih trial, basic, pro, atau enterprise.' });
        }
        updates.plan = plan;
      }

      if (req.body?.status !== undefined) {
        const status = typeof req.body.status === 'string' ? req.body.status.trim().toLowerCase() : '';
        if (!ALLOWED_TENANT_STATUSES.has(status)) {
          return res.status(400).json({ error: 'Status tenant tidak valid. Pilih trial, active, past_due, atau suspended.' });
        }
        updates.status = status;
      }

      if (req.body?.maxUsers !== undefined) {
        const maxUsersNum = Number(req.body.maxUsers);
        if (!Number.isInteger(maxUsersNum) || maxUsersNum < 1 || maxUsersNum > 1000) {
          return res.status(400).json({ error: 'Batas jumlah akun tim (maxUsers) harus bilangan bulat 1 - 1000.' });
        }
        updates.max_users = maxUsersNum;
      }

      if (req.body?.maxBranches !== undefined) {
        const maxBranchesNum = Number(req.body.maxBranches);
        if (!Number.isInteger(maxBranchesNum) || maxBranchesNum < 1 || maxBranchesNum > 100) {
          return res.status(400).json({ error: 'Batas jumlah cabang harus bilangan bulat 1 - 100.' });
        }
        updates.max_branches = maxBranchesNum;
      }

      if (req.body?.trialEndsAt !== undefined) {
        const parsedTrial = parseOptionalIsoTimestamp(req.body.trialEndsAt);
        if (parsedTrial.ok === false) {
          return res.status(400).json({ error: parsedTrial.error });
        }
        updates.trial_ends_at = parsedTrial.value;
      }

      if (req.body?.currentPeriodEnd !== undefined) {
        const parsedPeriod = parseOptionalIsoTimestamp(req.body.currentPeriodEnd);
        if (parsedPeriod.ok === false) {
          return res.status(400).json({ error: parsedPeriod.error });
        }
        updates.current_period_end = parsedPeriod.value;
      }

      if (req.body?.menuOverrides !== undefined) {
        const validatedOverrides = validateTenantMenuOverridesPayload(req.body.menuOverrides);
        if (validatedOverrides.ok === false) {
          return res.status(400).json({ error: validatedOverrides.error });
        }
        updates.menu_permissions_override = validatedOverrides.value;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'Tidak ada perubahan data tenant yang dikirim.' });
      }

      const patchBaseColumns =
        'id, name, owner_user_id, plan, status, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, max_users, max_branches, auto_renew, cancelled_at, cancel_at_period_end, created_at';
      let updateRes: { data: Record<string, any> | null; error: { message?: string } | null } =
        await adminClient
          .from('tenants')
          .update(updates)
          .eq('id', tenantId)
          .select(`${patchBaseColumns}, menu_permissions_override`)
          .single();

      if (
        updateRes.error &&
        String(updateRes.error.message || '').toLowerCase().includes('menu_permissions_override')
      ) {
        if (updates.menu_permissions_override !== undefined) {
          return res.status(500).json({
            error:
              'Kolom menu_permissions_override belum tersedia di database. Jalankan migrasi supabase_stage3_17_tenant_menu_permissions.sql di Supabase SQL Editor terlebih dahulu.',
          });
        }
        updateRes = await adminClient
          .from('tenants')
          .update(updates)
          .eq('id', tenantId)
          .select(patchBaseColumns)
          .single();
      }

      const updatedTenant = updateRes.data;
      const updateErr = updateRes.error;

      if (updateErr || !updatedTenant) {
        return res.status(500).json({ error: `Gagal memperbarui data tenant: ${updateErr?.message || 'unknown error'}` });
      }

      const beforeMenuOverrides = sanitizeTenantMenuOverrides(beforeTenant.menu_permissions_override);
      const afterMenuOverrides = sanitizeTenantMenuOverrides(updatedTenant.menu_permissions_override);

      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';

      await Promise.all([
        adminClient.from('subscription_history').insert({
          tenant_id: tenantId,
          event_type: 'manual_override',
          from_plan: beforeTenant.plan,
          to_plan: updatedTenant.plan,
          from_status: beforeTenant.status,
          to_status: updatedTenant.status,
          actor_user_id: callerUser.id,
          actor_email: callerEmail,
          notes: reason || 'Pembaruan manual oleh Super Admin',
        }),
        writeAdminAuditLog(adminClient, {
          actorUserId: callerUser.id,
          actorEmail: callerEmail,
          actorRole: callerRole,
          action: 'tenant_manual_updated',
          targetType: 'tenant',
          targetId: tenantId,
          beforeData: {
            plan: beforeTenant.plan,
            status: beforeTenant.status,
            maxUsers: beforeTenant.max_users,
            maxBranches: beforeTenant.max_branches,
            trialEndsAt: beforeTenant.trial_ends_at,
            currentPeriodEnd: beforeTenant.current_period_end,
            menuOverrides: beforeMenuOverrides,
          },
          afterData: {
            plan: updatedTenant.plan,
            status: updatedTenant.status,
            maxUsers: updatedTenant.max_users,
            maxBranches: updatedTenant.max_branches,
            trialEndsAt: updatedTenant.trial_ends_at,
            currentPeriodEnd: updatedTenant.current_period_end,
            menuOverrides: afterMenuOverrides,
          },
          reason: reason || null,
          ipAddress: req.ip || null,
        }),
      ]);

      return res.json({
        tenant: {
          id: updatedTenant.id,
          name: updatedTenant.name,
          ownerUserId: updatedTenant.owner_user_id || null,
          plan: updatedTenant.plan,
          status: updatedTenant.status,
          trialEndsAt: updatedTenant.trial_ends_at,
          currentPeriodEnd: updatedTenant.current_period_end,
          pastDueSince: updatedTenant.past_due_since,
          gracePeriodEndsAt: updatedTenant.grace_period_ends_at,
          maxUsers: updatedTenant.max_users,
          maxBranches: updatedTenant.max_branches,
          autoRenew: Boolean(updatedTenant.auto_renew),
          cancelledAt: updatedTenant.cancelled_at,
          cancelAtPeriodEnd: Boolean(updatedTenant.cancel_at_period_end),
          menuOverrides: afterMenuOverrides,
          createdAt: updatedTenant.created_at,
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ error: msg });
    }
  });

  // Super Admin / Support Billing Config & Lightweight Counter Summary (Paket, Rekening SaaS, Enforcement, Badge Counts)
  app.get('/api/super-admin/billing', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'any' });
      if (!ctx) return;
      const { adminClient, callerRole } = ctx;

      const [
        plansRes,
        platformCfg,
        invoicesTotalRes,
        waitingVerificationRes,
        transactionsTotalRes,
        shadowCountRes,
        auditCountRes,
        pendingPwReqRes,
      ] = await Promise.all([
        adminClient.from('subscription_plans').select('*').order('sort_order', { ascending: true }),
        getBillingPlatformConfigs(adminClient),
        adminClient.from('subscription_invoices').select('id', { count: 'exact', head: true }),
        adminClient
          .from('subscription_invoices')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'waiting_verification'),
        adminClient.from('payment_transactions').select('id', { count: 'exact', head: true }),
        callerRole === 'super_admin'
          ? adminClient.from('subscription_shadow_logs').select('id', { count: 'exact', head: true })
          : Promise.resolve({ count: 0, error: null }),
        adminClient.from('admin_audit_logs').select('id', { count: 'exact', head: true }),
        callerRole === 'super_admin'
          ? adminClient
              .from('password_change_requests')
              .select('id', { count: 'exact', head: true })
              .eq('status', 'pending')
          : Promise.resolve({ count: 0, error: null }),
      ]);

      const pendingPasswordRequestsCount =
        pendingPwReqRes && !pendingPwReqRes.error && typeof pendingPwReqRes.count === 'number'
          ? pendingPwReqRes.count
          : 0;

      return res.json({
        plans: (plansRes.data || []).map(mapPlanRow),
        billingAccounts: platformCfg.accounts,
        enforcement: platformCfg.enforcement,
        counts: {
          invoicesTotal: invoicesTotalRes.count || 0,
          waitingVerification: waitingVerificationRes.count || 0,
          transactionsTotal: transactionsTotalRes.count || 0,
          shadowLogsTotal: shadowCountRes.count || 0,
          auditLogsTotal: auditCountRes.count || 0,
          pendingPasswordRequests: pendingPasswordRequestsCount,
        },
        auditLogsTotal: auditCountRes.count || 0,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Verifikasi Bayar: Daftar Invoice Langganan (server-side pagination default 10 terbaru, signedUrl scoped ke halaman aktif)
  app.get('/api/super-admin/invoices', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'any' });
      if (!ctx) return;
      const { adminClient } = ctx;

      const { page, limit, from, to } = parseSuperAdminPagination(req.query, 10, 100);
      const statusParam = String(req.query.status || 'all').trim().toLowerCase();
      const allowedStatuses = new Set(['waiting_verification', 'pending', 'paid', 'rejected', 'failed', 'expired']);

      let invQuery = adminClient
        .from('subscription_invoices')
        .select('*', { count: 'exact' });

      if (allowedStatuses.has(statusParam)) {
        invQuery = invQuery.eq('status', statusParam);
      }

      const [invoicesRes, allCountRes, waitingCountRes] = await Promise.all([
        invQuery.order('created_at', { ascending: false }).range(from, to),
        adminClient.from('subscription_invoices').select('id', { count: 'exact', head: true }),
        adminClient
          .from('subscription_invoices')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'waiting_verification'),
      ]);

      if (invoicesRes.error) {
        return res.status(500).json({ error: `Gagal memuat daftar tagihan: ${invoicesRes.error.message}` });
      }

      const invoiceRows = invoicesRes.data || [];
      const pageTenantIds = Array.from(new Set(invoiceRows.map((i) => i.tenant_id).filter(Boolean)));
      const pageInvoiceIds = invoiceRows.map((i) => i.id).filter(Boolean);

      const tenantMap = new Map<string, { name: string; ownerEmail: string | null }>();
      const txChannelByInvoice = new Map<string, 'bank_transfer' | 'qris'>();

      if (pageTenantIds.length > 0 || pageInvoiceIds.length > 0) {
        const [tenantsRes, profilesRes, txRes] = await Promise.all([
          pageTenantIds.length > 0
            ? adminClient.from('tenants').select('id, name, owner_user_id').in('id', pageTenantIds)
            : Promise.resolve({ data: [] as any[], error: null }),
          pageTenantIds.length > 0
            ? adminClient.from('profiles').select('tenant_id, uuid, level, email').in('tenant_id', pageTenantIds)
            : Promise.resolve({ data: [] as any[], error: null }),
          pageInvoiceIds.length > 0
            ? adminClient.from('payment_transactions').select('invoice_id, payment_type').in('invoice_id', pageInvoiceIds)
            : Promise.resolve({ data: [] as any[], error: null }),
        ]);

        const profileByUuid = new Map<string, string>();
        const adminEmailByTenant = new Map<string, string>();

        for (const p of profilesRes.data || []) {
          if (p.uuid && p.email) profileByUuid.set(p.uuid, p.email);
          if (p.tenant_id && p.level === 'Admin' && p.email && !adminEmailByTenant.has(p.tenant_id)) {
            adminEmailByTenant.set(p.tenant_id, p.email);
          }
        }

        const missingOwnerIds = Array.from(
          new Set(
            (tenantsRes.data || [])
              .map((t) => t.owner_user_id)
              .filter((uid): uid is string => Boolean(uid) && !profileByUuid.has(String(uid)))
          )
        );
        if (missingOwnerIds.length > 0) {
          const { data: extraOwners } = await adminClient
            .from('profiles')
            .select('uuid, email')
            .in('uuid', missingOwnerIds);
          for (const eo of extraOwners || []) {
            if (eo.uuid && eo.email) profileByUuid.set(eo.uuid, eo.email);
          }
        }

        for (const t of tenantsRes.data || []) {
          const ownerEmail =
            (t.owner_user_id && profileByUuid.get(t.owner_user_id)) || adminEmailByTenant.get(t.id) || null;
          tenantMap.set(t.id, { name: t.name, ownerEmail });
        }

        for (const tx of txRes.data || []) {
          if (tx.invoice_id && !txChannelByInvoice.has(tx.invoice_id)) {
            txChannelByInvoice.set(tx.invoice_id, tx.payment_type === 'qris' ? 'qris' : 'bank_transfer');
          }
        }
      }

      const items = await Promise.all(
        invoiceRows.map(async (inv) => {
          let signedUrl: string | null = null;
          if (inv.payment_proof_path) {
            const { data: signed } = await adminClient.storage
              .from('billing-proofs')
              .createSignedUrl(inv.payment_proof_path, 3600);
            signedUrl = signed?.signedUrl || null;
          }
          const tMeta = tenantMap.get(inv.tenant_id);
          const meta = (inv.metadata && typeof inv.metadata === 'object' ? inv.metadata : {}) as Record<string, unknown>;
          const metaChannel = meta.paymentChannel === 'qris' ? 'qris' : undefined;
          const paymentChannel: 'bank_transfer' | 'qris' =
            metaChannel || txChannelByInvoice.get(inv.id) || 'bank_transfer';
          return {
            id: inv.id,
            invoiceNumber: inv.invoice_number,
            tenantId: inv.tenant_id,
            tenantName: tMeta?.name || '-',
            ownerEmail: tMeta?.ownerEmail || null,
            planCode: inv.plan_code,
            billingCycle: inv.billing_cycle,
            amount: inv.amount,
            currency: inv.currency,
            status: inv.status,
            provider: inv.provider,
            paymentChannel,
            metadata: meta,
            paymentProofPath: inv.payment_proof_path,
            paymentProofSignedUrl: signedUrl,
            paymentNote: inv.payment_note,
            rejectionReason: inv.rejection_reason,
            submittedAt: inv.submitted_at,
            verifiedByEmail: inv.verified_by_email,
            periodStart: inv.period_start,
            periodEnd: inv.period_end,
            dueAt: inv.due_at,
            paidAt: inv.paid_at,
            createdAt: inv.created_at,
          };
        })
      );

      const total = typeof invoicesRes.count === 'number' ? invoicesRes.count : items.length;

      return res.json({
        items,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        counts: {
          all: allCountRes.count || 0,
          waitingVerification: waitingCountRes.count || 0,
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat daftar tagihan.' });
    }
  });

  // Verifikasi Bayar: Log Transaksi Pembayaran (server-side pagination default 10 terbaru)
  app.get('/api/super-admin/transactions', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'any' });
      if (!ctx) return;
      const { adminClient } = ctx;

      const { page, limit, from, to } = parseSuperAdminPagination(req.query, 10, 100);
      const { data, count, error } = await adminClient
        .from('payment_transactions')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) {
        return res.status(500).json({ error: `Gagal memuat log transaksi: ${error.message}` });
      }

      const items = (data || []).map((tx) => ({
        id: tx.id,
        invoiceId: tx.invoice_id,
        tenantId: tx.tenant_id,
        provider: tx.provider,
        externalOrderId: tx.external_order_id,
        externalTransactionId: tx.external_transaction_id,
        idempotencyKey: tx.idempotency_key,
        amount: tx.amount,
        currency: tx.currency,
        paymentType: tx.payment_type,
        status: tx.status,
        snapToken: tx.snap_token,
        redirectUrl: tx.redirect_url,
        verifiedAt: tx.verified_at,
        createdAt: tx.created_at,
      }));

      const total = typeof count === 'number' ? count : items.length;

      return res.json({
        items,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat log transaksi.' });
    }
  });

  // Shadow Mode & Lifecycle Logs (khusus Super Admin Owner, server-side pagination default 10 terbaru)
  app.get('/api/super-admin/shadow-logs', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient } = ctx;

      const { page, limit, from, to } = parseSuperAdminPagination(req.query, 10, 100);
      const { data, count, error } = await adminClient
        .from('subscription_shadow_logs')
        .select('*', { count: 'exact' })
        .order('evaluated_at', { ascending: false })
        .range(from, to);

      if (error) {
        return res.status(500).json({ error: `Gagal memuat shadow log: ${error.message}` });
      }

      const rows = data || [];
      const pageTenantIds = Array.from(new Set(rows.map((s) => s.tenant_id).filter(Boolean)));
      const tenantNameMap = new Map<string, string>();

      if (pageTenantIds.length > 0) {
        const { data: tenantRows } = await adminClient
          .from('tenants')
          .select('id, name')
          .in('id', pageTenantIds);
        for (const t of tenantRows || []) {
          tenantNameMap.set(t.id, t.name);
        }
      }

      const items = rows.map((s) => ({
        id: s.id,
        tenantId: s.tenant_id,
        tenantName: tenantNameMap.get(s.tenant_id) || '-',
        currentStatus: s.current_status,
        candidateStatus: s.candidate_status,
        reason: s.reason,
        evaluatedAt: s.evaluated_at,
      }));

      const total = typeof count === 'number' ? count : items.length;

      return res.json({
        items,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat shadow log.' });
    }
  });

  // Super Admin kelola harga & kuota paket secara dinamis (khusus Super Admin Owner)
  app.patch('/api/super-admin/plans/:code', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const code = String(req.params.code || '').trim().toLowerCase();
      if (!ALLOWED_TENANT_PLANS.has(code)) {
        return res.status(400).json({ error: 'Kode paket tidak valid.' });
      }

      const { data: beforePlan } = await adminClient
        .from('subscription_plans')
        .select('*')
        .eq('code', code)
        .maybeSingle();

      if (!beforePlan) return res.status(404).json({ error: 'Paket tidak ditemukan.' });

      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (req.body?.name !== undefined) {
        const name = String(req.body.name).trim();
        if (!name || name.length > 50) return res.status(400).json({ error: 'Nama paket tidak valid.' });
        updates.name = name;
      }
      if (req.body?.description !== undefined) {
        updates.description = String(req.body.description).trim().slice(0, 250);
      }
      if (req.body?.priceMonthly !== undefined) {
        const price = Number(req.body.priceMonthly);
        if (!Number.isInteger(price) || price < 0 || price > 100_000_000) {
          return res.status(400).json({ error: 'Harga bulanan harus bilangan bulat >= 0.' });
        }
        updates.price_monthly = price;
      }
      if (req.body?.maxBranches !== undefined) {
        const maxBranches = Number(req.body.maxBranches);
        if (!Number.isInteger(maxBranches) || maxBranches < 1 || maxBranches > 100) {
          return res.status(400).json({ error: 'Kuota cabang harus 1 - 100.' });
        }
        updates.max_branches = maxBranches;
      }
      if (req.body?.maxUsersPerBranch !== undefined) {
        const maxUsersPerBranch = Number(req.body.maxUsersPerBranch);
        if (!Number.isInteger(maxUsersPerBranch) || maxUsersPerBranch < 1 || maxUsersPerBranch > 500) {
          return res.status(400).json({ error: 'Kuota user per cabang harus 1 - 500.' });
        }
        updates.max_users_per_branch = maxUsersPerBranch;
      }
      if (req.body?.enforceOnePerRole !== undefined) {
        updates.enforce_one_per_role = Boolean(req.body.enforceOnePerRole);
      }
      if (req.body?.isActive !== undefined) {
        updates.is_active = Boolean(req.body.isActive);
      }

      const { data: updatedPlan, error: updErr } = await adminClient
        .from('subscription_plans')
        .update(updates)
        .eq('code', code)
        .select('*')
        .single();

      if (updErr || !updatedPlan) {
        return res.status(500).json({ error: updErr?.message || 'Gagal memperbarui paket.' });
      }

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        actorRole: callerRole,
        action: 'plan_updated',
        targetType: 'subscription_plan',
        targetId: code,
        beforeData: {
          priceMonthly: beforePlan.price_monthly,
          maxBranches: beforePlan.max_branches,
          maxUsersPerBranch: beforePlan.max_users_per_branch,
          enforceOnePerRole: beforePlan.enforce_one_per_role,
        },
        afterData: {
          priceMonthly: updatedPlan.price_monthly,
          maxBranches: updatedPlan.max_branches,
          maxUsersPerBranch: updatedPlan.max_users_per_branch,
          enforceOnePerRole: updatedPlan.enforce_one_per_role,
        },
        ipAddress: req.ip || null,
      });

      return res.json({ plan: mapPlanRow(updatedPlan) });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Super Admin kelola rekening transfer bank / QRIS SaaS resmi (khusus Super Admin Owner)
  app.patch('/api/super-admin/billing-accounts', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const rawAccounts = Array.isArray(req.body?.accounts) ? req.body.accounts : [];
      const qrisImageUrl = typeof req.body?.qrisImageUrl === 'string' ? req.body.qrisImageUrl.trim() : '';
      const instructions = typeof req.body?.instructions === 'string' ? req.body.instructions.trim().slice(0, 500) : '';

      if (!isSafePlatformLogoUrl(qrisImageUrl)) {
        return res.status(400).json({ error: 'URL atau gambar QRIS tidak valid atau terlalu besar.' });
      }

      const accounts = rawAccounts.slice(0, 10).map((acc: any, idx: number) => ({
        id: typeof acc?.id === 'string' && acc.id.trim() ? acc.id.trim().slice(0, 40) : `bank-${idx + 1}`,
        bankName: typeof acc?.bankName === 'string' ? acc.bankName.trim().slice(0, 60) : '',
        accountNumber: typeof acc?.accountNumber === 'string' ? acc.accountNumber.trim().slice(0, 50) : '',
        accountHolder: typeof acc?.accountHolder === 'string' ? acc.accountHolder.trim().slice(0, 80) : '',
        notes: typeof acc?.notes === 'string' ? acc.notes.trim().slice(0, 120) : '',
        isActive: acc?.isActive !== false,
      })).filter((acc: { bankName: string; accountNumber: string; accountHolder: string }) =>
        acc.bankName && acc.accountNumber && acc.accountHolder
      );

      const nextAccounts = {
        accounts,
        qrisImageUrl,
        instructions:
          instructions ||
          'Transfer sesuai nominal tagihan beserta kode invoice unik, lalu unggah bukti pembayaran.',
      };

      const { error: upsertErr } = await adminClient
        .from('platform_settings')
        .upsert(
          {
            key: 'billing_accounts',
            value: nextAccounts,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'key' }
        );

      if (upsertErr) return res.status(500).json({ error: upsertErr.message });

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        actorRole: callerRole,
        action: 'billing_accounts_updated',
        targetType: 'platform_settings',
        targetId: 'billing_accounts',
        afterData: { accountCount: accounts.length, hasQris: Boolean(qrisImageUrl) },
        ipAddress: req.ip || null,
      });

      return res.json({ billingAccounts: nextAccounts });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Super Admin / Support menyetujui bukti pembayaran manual (idempoten via apply_verified_subscription_payment)
  app.post('/api/super-admin/invoices/:invoiceId/approve', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'any' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'ID tagihan tidak valid.' });

      const { data: invRow } = await adminClient
        .from('subscription_invoices')
        .select('metadata')
        .eq('id', invoiceId)
        .maybeSingle();
      const invMeta = (invRow?.metadata && typeof invRow.metadata === 'object' ? invRow.metadata : {}) as Record<string, unknown>;
      const paymentType = invMeta.paymentChannel === 'qris' ? 'qris' : 'manual_transfer';

      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
      const result = await approveInvoicePayment(adminClient, {
        invoiceId,
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        actorRole: callerRole,
        paymentType,
        reason:
          reason ||
          `Disetujui ${callerRole === 'super_admin' ? 'Super Admin' : 'Admin Support'} setelah cek konfirmasi (${paymentType === 'qris' ? 'QRIS' : 'Transfer Manual'})`,
        ipAddress: req.ip || null,
      });

      return res.json({ ok: true, result });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyetujui pembayaran.' });
    }
  });

  // Super Admin / Support menolak bukti transfer manual dengan alasan
  app.post('/api/super-admin/invoices/:invoiceId/reject', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'any' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'ID tagihan tidak valid.' });

      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      const updated = await rejectManualInvoice(adminClient, {
        invoiceId,
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        actorRole: callerRole,
        reason,
        ipAddress: req.ip || null,
      });

      return res.json({ ok: true, invoice: updated });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menolak pembayaran.' });
    }
  });

  // Super Admin / Support (dengan izin can_extend_trial) memperpanjang masa trial tenant
  app.post('/api/super-admin/tenants/:tenantId/extend-trial', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'any', permission: 'extend_trial' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const tenantId = String(req.params.tenantId || '').trim();
      if (!UUID_REGEX.test(tenantId)) return res.status(400).json({ error: 'ID tenant tidak valid.' });

      const days = Number(req.body?.days || 1);
      const maxDays = callerRole === 'super_admin' ? 90 : 14;
      if (!Number.isInteger(days) || days < 1 || days > maxDays) {
        return res.status(400).json({
          error: `Jumlah hari perpanjangan trial harus 1 - ${maxDays} hari.`,
        });
      }

      const { data: beforeTenant } = await adminClient
        .from('tenants')
        .select('*')
        .eq('id', tenantId)
        .maybeSingle();

      if (!beforeTenant) return res.status(404).json({ error: 'Tenant tidak ditemukan.' });

      const baseMs = Math.max(
        Date.now(),
        beforeTenant.trial_ends_at ? new Date(beforeTenant.trial_ends_at).getTime() : 0
      );
      const nextTrialEnd = new Date(baseMs + days * 24 * 60 * 60 * 1000).toISOString();

      const { data: updatedTenant, error: updErr } = await adminClient
        .from('tenants')
        .update({
          status: 'trial',
          plan: 'trial',
          trial_ends_at: nextTrialEnd,
          updated_at: new Date().toISOString(),
        })
        .eq('id', tenantId)
        .select('*')
        .single();

      if (updErr || !updatedTenant) return res.status(500).json({ error: updErr?.message || 'Gagal memperpanjang trial.' });

      const reason = typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 300)
        : `Perpanjang masa uji coba +${days} hari oleh ${callerRole === 'super_admin' ? 'Super Admin' : 'Admin Support'}`;

      await Promise.all([
        adminClient.from('subscription_history').insert({
          tenant_id: tenantId,
          event_type: 'trial_extended',
          from_plan: beforeTenant.plan,
          to_plan: 'trial',
          from_status: beforeTenant.status,
          to_status: 'trial',
          actor_user_id: callerUser.id,
          actor_email: callerEmail,
          notes: reason,
        }),
        writeAdminAuditLog(adminClient, {
          actorUserId: callerUser.id,
          actorEmail: callerEmail,
          actorRole: callerRole,
          action: 'tenant_trial_extended',
          targetType: 'tenant',
          targetId: tenantId,
          beforeData: { status: beforeTenant.status, trialEndsAt: beforeTenant.trial_ends_at },
          afterData: { status: 'trial', trialEndsAt: nextTrialEnd },
          reason,
          ipAddress: req.ip || null,
        }),
      ]);

      return res.json({ ok: true, trialEndsAt: nextTrialEnd });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Super Admin: Reset password Admin/Owner toko ke password acak sementara (wajib ganti 1x saat login)
  app.post('/api/super-admin/tenants/:tenantId/reset-owner-password', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const tenantId = String(req.params.tenantId || '').trim();
      if (!UUID_REGEX.test(tenantId)) {
        return res.status(400).json({ error: 'ID tenant tidak valid.' });
      }

      const { data: tenantRow, error: tErr } = await adminClient
        .from('tenants')
        .select('id, name, owner_user_id')
        .eq('id', tenantId)
        .maybeSingle();

      if (tErr || !tenantRow) {
        return res.status(404).json({ error: 'Tenant tidak ditemukan.' });
      }

      let ownerUserId: string | null = tenantRow.owner_user_id || null;
      let ownerName = 'Admin Owner';
      let ownerEmail = '';

      if (ownerUserId) {
        const { data: ownerProf } = await adminClient
          .from('profiles')
          .select('uuid, name, email, level')
          .eq('tenant_id', tenantId)
          .eq('uuid', ownerUserId)
          .maybeSingle();
        if (ownerProf) {
          ownerName = ownerProf.name || ownerName;
          ownerEmail = ownerProf.email || '';
        }
      } else {
        const { data: fallbackAdmin } = await adminClient
          .from('profiles')
          .select('uuid, name, email, level')
          .eq('tenant_id', tenantId)
          .eq('level', 'Admin')
          .not('uuid', 'is', null)
          .order('id', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (fallbackAdmin?.uuid) {
          ownerUserId = fallbackAdmin.uuid;
          ownerName = fallbackAdmin.name || ownerName;
          ownerEmail = fallbackAdmin.email || '';
        }
      }

      if (!ownerUserId || !UUID_REGEX.test(ownerUserId)) {
        return res.status(404).json({ error: 'Akun login Admin/Owner untuk toko ini tidak ditemukan.' });
      }

      const { data: targetAuthData, error: getAuthErr } = await adminClient.auth.admin.getUserById(ownerUserId);
      if (getAuthErr || !targetAuthData?.user) {
        return res.status(404).json({ error: `Akun Auth owner tidak ditemukan: ${getAuthErr?.message || 'not found'}` });
      }

      ownerEmail = ownerEmail || targetAuthData.user.email || '';
      const existingMeta =
        targetAuthData.user.user_metadata && typeof targetAuthData.user.user_metadata === 'object'
          ? { ...targetAuthData.user.user_metadata }
          : {};

      const temporaryPassword = generateTemporaryPassword(12);
      const nowIso = new Date().toISOString();

      const { error: updateErr } = await adminClient.auth.admin.updateUserById(ownerUserId, {
        password: temporaryPassword,
        user_metadata: {
          ...existingMeta,
          must_change_password: true,
          temp_password_issued_at: nowIso,
          temp_password_issued_by: callerEmail,
        },
      });

      if (updateErr) {
        return res.status(500).json({ error: `Gagal mereset password owner: ${updateErr.message}` });
      }

      // Cabut seluruh sesi perangkat tertaut milik Owner yang password-nya direset
      await revokeAllDeviceSessionsForUser(adminClient, {
        targetUserId: ownerUserId,
        actorUserId: callerUser.id,
        reason: 'password_changed',
      });

      const reason = typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 300)
        : 'Reset password acak sementara oleh Super Admin (wajib ganti saat login).';

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        actorRole: callerRole,
        action: 'owner_temp_password_reset',
        targetType: 'tenant',
        targetId: tenantId,
        afterData: {
          tenantName: tenantRow.name,
          ownerUserId,
          ownerEmail,
          mustChangePassword: true,
        },
        reason,
        ipAddress: req.ip || null,
      });

      return res.json({
        ok: true,
        tenantId,
        tenantName: tenantRow.name,
        ownerName,
        ownerEmail,
        temporaryPassword,
        mustChangePassword: true,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Super Admin: Daftar permintaan ganti password 1x dari Admin/Owner toko (server-side pagination default 10 terbaru)
  app.get('/api/super-admin/password-requests', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient } = ctx;

      const { page, limit, from, to } = parseSuperAdminPagination(req.query, 10, 100);
      const nowIso = new Date().toISOString();
      const { error: expireErr } = await adminClient
        .from('password_change_requests')
        .update({ status: 'expired', updated_at: nowIso })
        .eq('status', 'approved')
        .lt('expires_at', nowIso);

      if (isMissingPasswordRequestTableError(expireErr)) {
        return res.json({
          requests: [],
          migrationMissing: true,
          pendingCount: 0,
          pagination: { page: 1, limit, total: 0, totalPages: 1 },
        });
      }

      const [listRes, pendingRes] = await Promise.all([
        adminClient
          .from('password_change_requests')
          .select('*', { count: 'exact' })
          .order('created_at', { ascending: false })
          .range(from, to),
        adminClient
          .from('password_change_requests')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending'),
      ]);

      if (listRes.error) {
        if (isMissingPasswordRequestTableError(listRes.error)) {
          return res.json({
            requests: [],
            migrationMissing: true,
            pendingCount: 0,
            pagination: { page: 1, limit, total: 0, totalPages: 1 },
          });
        }
        return res.status(500).json({ error: listRes.error.message });
      }

      const rows = listRes.data || [];
      const total = typeof listRes.count === 'number' ? listRes.count : rows.length;

      return res.json({
        requests: rows,
        migrationMissing: false,
        pendingCount: pendingRes.count || 0,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Super Admin: Setujui (berlaku 24 jam, 1x pakai) atau Tolak permintaan ganti password Admin/Owner
  app.patch('/api/super-admin/password-requests/:requestId', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const requestId = String(req.params.requestId || '').trim();
      if (!UUID_REGEX.test(requestId)) {
        return res.status(400).json({ error: 'ID permintaan tidak valid.' });
      }

      const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
      if (!decision) {
        return res.status(400).json({ error: 'Keputusan harus "approve" atau "reject".' });
      }

      const reviewNotes = typeof req.body?.reviewNotes === 'string' ? req.body.reviewNotes.trim().slice(0, 300) : '';
      const validHoursRaw = Number(req.body?.validHours || 24);
      const validHours = Number.isFinite(validHoursRaw) ? Math.min(72, Math.max(1, Math.trunc(validHoursRaw))) : 24;

      const { data: reqRow, error: getErr } = await adminClient
        .from('password_change_requests')
        .select('*')
        .eq('id', requestId)
        .maybeSingle();

      if (getErr) {
        if (isMissingPasswordRequestTableError(getErr)) {
          return res.status(503).json({
            error: 'Tabel password_change_requests belum tersedia. Jalankan migrasi supabase_stage3_07_password_requests.sql.',
          });
        }
        return res.status(500).json({ error: getErr.message });
      }

      if (!reqRow) {
        return res.status(404).json({ error: 'Permintaan ganti password tidak ditemukan.' });
      }
      if (reqRow.status !== 'pending') {
        return res.status(409).json({ error: `Permintaan ini sudah berstatus "${reqRow.status}".` });
      }

      const nowIso = new Date().toISOString();
      const expiresAt = decision === 'approve' ? new Date(Date.now() + validHours * 60 * 60 * 1000).toISOString() : null;

      const { data: updated, error: updErr } = await adminClient
        .from('password_change_requests')
        .update({
          status: decision === 'approve' ? 'approved' : 'rejected',
          reviewed_by_user_id: callerUser.id,
          reviewed_by_email: callerEmail,
          review_notes: reviewNotes || (decision === 'approve' ? `Disetujui untuk 1x ganti password (berlaku ${validHours} jam).` : 'Ditolak oleh Super Admin.'),
          approved_at: decision === 'approve' ? nowIso : null,
          expires_at: expiresAt,
          updated_at: nowIso,
        })
        .eq('id', requestId)
        .eq('status', 'pending')
        .select('*')
        .single();

      if (updErr || !updated) {
        return res.status(500).json({ error: updErr?.message || 'Gagal memperbarui status permintaan.' });
      }

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        actorRole: callerRole,
        action: decision === 'approve' ? 'owner_password_request_approved' : 'owner_password_request_rejected',
        targetType: 'tenant',
        targetId: reqRow.tenant_id,
        afterData: {
          requestId,
          ownerEmail: reqRow.user_email,
          status: updated.status,
          expiresAt,
        },
        reason: updated.review_notes || undefined,
        ipAddress: req.ip || null,
      });

      return res.json({ ok: true, request: updated });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Super Admin jalankan evaluasi shadow mode (khusus Super Admin Owner)
  app.post('/api/super-admin/lifecycle/evaluate-shadow', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const platformCfg = await getBillingPlatformConfigs(adminClient);
      const graceDays = Math.max(1, Number(platformCfg.enforcement.gracePeriodDays || 1));

      const { data: loggedCount, error: rpcErr } = await adminClient.rpc(
        'evaluate_tenant_subscription_shadow',
        { p_grace_days: graceDays }
      );

      if (rpcErr) return res.status(500).json({ error: rpcErr.message });

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        actorRole: callerRole,
        action: 'lifecycle_shadow_evaluated',
        targetType: 'system',
        targetId: 'subscription_shadow_logs',
        afterData: { newlyLogged: loggedCount || 0, graceDays },
        ipAddress: req.ip || null,
      });

      return res.json({ ok: true, newlyLogged: loggedCount || 0, mode: 'shadow' });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Super Admin / Support (dengan izin can_create_trial) membuat workspace tenant baru + akun Owner awal
  app.post('/api/super-admin/tenants/create', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'any', permission: 'create_trial' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const storeName = typeof req.body?.storeName === 'string' ? req.body.storeName.trim() : '';
      const ownerName = typeof req.body?.ownerName === 'string' ? req.body.ownerName.trim() : '';
      const ownerEmail = typeof req.body?.ownerEmail === 'string' ? req.body.ownerEmail.trim().toLowerCase() : '';
      const ownerPassword = typeof req.body?.ownerPassword === 'string' ? req.body.ownerPassword : '';
      const rawPlan = typeof req.body?.plan === 'string' ? req.body.plan.trim().toLowerCase() : 'trial';
      const rawStatus = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : '';
      const durationDaysRaw = Number(req.body?.durationDays);
      const reason =
        typeof req.body?.reason === 'string' && req.body.reason.trim()
          ? req.body.reason.trim().slice(0, 300)
          : `Pembuatan tenant & akun owner baru oleh ${callerRole === 'super_admin' ? 'Super Admin' : 'Admin Support'}`;

      if (!storeName || storeName.length < 2 || storeName.length > 100) {
        return res.status(400).json({ error: 'Nama usaha wajib diisi (2 - 100 karakter).' });
      }
      if (!ownerName || ownerName.length < 2 || ownerName.length > 80) {
        return res.status(400).json({ error: 'Nama pemilik wajib diisi (2 - 80 karakter).' });
      }
      if (!EMAIL_REGEX.test(ownerEmail)) {
        return res.status(400).json({ error: 'Format email pemilik tidak valid.' });
      }
      if (ownerPassword.length < 6 || ownerPassword.length > 128) {
        return res.status(400).json({ error: 'Password awal minimal 6 karakter (maks 128 karakter).' });
      }
      if (!ALLOWED_TENANT_PLANS.has(rawPlan)) {
        return res.status(400).json({ error: 'Paket awal tidak valid. Pilih trial, basic, pro, atau enterprise.' });
      }

      const targetStatus = rawStatus || (rawPlan === 'trial' ? 'trial' : 'active');
      if (targetStatus !== 'trial' && targetStatus !== 'active') {
        return res.status(400).json({ error: 'Status awal tenant hanya boleh trial atau active.' });
      }

      // Admin Support hanya boleh membuat akun paket Trial dengan durasi maksimal 14 hari
      if (callerRole !== 'super_admin') {
        if (rawPlan !== 'trial' || targetStatus !== 'trial') {
          return res.status(403).json({
            error: 'Admin Support hanya diizinkan membuat akun Uji Coba (Trial). Paket berbayar khusus Super Admin.',
          });
        }
      }

      const defaultDuration = rawPlan === 'trial' ? 1 : 30;
      const maxDurationAllowed = callerRole === 'super_admin' ? 3650 : 14;
      const durationDays =
        Number.isInteger(durationDaysRaw) && durationDaysRaw >= 1 && durationDaysRaw <= maxDurationAllowed
          ? durationDaysRaw
          : defaultDuration;

      // Pastikan email belum dipakai profil lain atau daftar Tim Developer
      const { data: existingDevMember } = await adminClient
        .from('developer_team_members')
        .select('id')
        .eq('email', ownerEmail)
        .maybeSingle();

      if (getSuperAdminEmails().has(ownerEmail) || existingDevMember) {
        return res.status(409).json({
          error: 'Email ini terdaftar sebagai akun Tim Developer / Super Admin. Gunakan email khusus pemilik toko.',
        });
      }

      const { data: existingProfile } = await adminClient
        .from('profiles')
        .select('id')
        .ilike('email', ownerEmail)
        .maybeSingle();
      if (existingProfile) {
        return res.status(409).json({ error: 'Email tersebut sudah terdaftar pada toko lain.' });
      }

      // Ambil kuota dari tabel subscription_plans agar dinamis sesuai database
      const { data: planRow } = await adminClient
        .from('subscription_plans')
        .select('code, max_branches, max_users_per_branch')
        .eq('code', rawPlan)
        .maybeSingle();

      const fallbackQuotas: Record<string, { branches: number; usersPerBranch: number }> = {
        trial: { branches: 1, usersPerBranch: 4 },
        basic: { branches: 1, usersPerBranch: 4 },
        pro: { branches: 3, usersPerBranch: 15 },
        enterprise: { branches: 5, usersPerBranch: 30 },
      };
      const q = fallbackQuotas[rawPlan] || fallbackQuotas.trial;
      const maxBranches = Math.max(1, Number(planRow?.max_branches ?? q.branches));
      const maxUsersPerBranch = Math.max(1, Number(planRow?.max_users_per_branch ?? q.usersPerBranch));
      const maxUsers = maxBranches * maxUsersPerBranch;

      // 1. Buat akun Auth di Supabase (langsung confirmed agar bisa langsung login)
      const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
        email: ownerEmail,
        password: ownerPassword,
        email_confirm: true,
        user_metadata: {
          store_name: storeName,
          full_name: ownerName,
          provisioned_by_super_admin: true,
        },
      });

      if (authErr || !createdAuth?.user) {
        const msg = (authErr?.message || '').toLowerCase();
        if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
          return res.status(409).json({ error: 'Email tersebut sudah terdaftar di sistem autentikasi.' });
        }
        return res.status(500).json({ error: authErr?.message || 'Gagal membuat akun login pemilik.' });
      }

      const newUserId = createdAuth.user.id;
      let createdTenantId: string | null = null;

      try {
        const endIso = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();

        // 2. Buat baris tenant
        const { data: newTenant, error: tenantErr } = await adminClient
          .from('tenants')
          .insert({
            name: storeName,
            owner_user_id: newUserId,
            plan: rawPlan,
            status: targetStatus,
            trial_ends_at: targetStatus === 'trial' ? endIso : null,
            current_period_end: targetStatus === 'active' ? endIso : null,
            max_users: maxUsers,
            max_branches: maxBranches,
            auto_renew: false,
          })
          .select(
            'id, name, owner_user_id, plan, status, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, max_users, max_branches, auto_renew, cancelled_at, cancel_at_period_end, created_at'
          )
          .single();

        if (tenantErr || !newTenant) {
          throw new Error(tenantErr?.message || 'Gagal membuat workspace tenant.');
        }
        createdTenantId = newTenant.id;

        // 3. Buat cabang pusat default
        const { data: defaultBranch, error: branchErr } = await adminClient
          .from('branches')
          .insert({
            tenant_id: createdTenantId,
            name: 'Cabang Pusat',
            code: 'PUSAT',
            is_default: true,
            is_active: true,
          })
          .select('id')
          .single();

        if (branchErr || !defaultBranch) {
          throw new Error(branchErr?.message || 'Gagal membuat cabang pusat default.');
        }

        // 4. Buat profil Admin / Owner
        const { error: profileErr } = await adminClient.from('profiles').insert({
          uuid: newUserId,
          tenant_id: createdTenantId,
          branch_id: defaultBranch.id,
          name: ownerName,
          level: 'Admin',
          position: 'Owner',
          email: ownerEmail,
        });
        if (profileErr) {
          throw new Error(profileErr.message || 'Gagal membuat profil owner.');
        }

        // 5. Inisialisasi sequence & pengaturan toko dasar (selaras Migrasi 08: per-cabang vs global)
        const shortTitle = storeName.slice(0, 15) || 'Toko Cetak';
        const upsertInitialAppSetting = async (
          key: string,
          branchId: string | null,
          value: unknown,
          onlyIfMissing = false
        ): Promise<void> => {
          let findQ = adminClient
            .from('app_settings')
            .select('id')
            .eq('tenant_id', createdTenantId)
            .eq('key', key);
          findQ = branchId ? findQ.eq('branch_id', branchId) : findQ.is('branch_id', null);
          const { data: existingSetting } = await findQ.maybeSingle();
          if (existingSetting?.id) {
            if (!onlyIfMissing) {
              await adminClient
                .from('app_settings')
                .update({ value })
                .eq('id', existingSetting.id);
            }
          } else {
            await adminClient.from('app_settings').insert({
              tenant_id: createdTenantId,
              branch_id: branchId,
              key,
              value,
            });
          }
        };

        await Promise.all([
          adminClient.from('app_sequences').upsert(
            {
              name: 'order_nota',
              tenant_id: createdTenantId,
              branch_id: defaultBranch.id,
              current_value: 1,
              prefix: 'INV-',
            },
            { onConflict: 'tenant_id,branch_id,name' }
          ),
          upsertInitialAppSetting('storeInfo', null, {
            name: storeName,
            shortTitle,
            slogan: 'Slogan Percetakan Anda',
            logoUrl: '',
            address: '',
            phone: '',
            email: ownerEmail,
            openHours: '',
          }),
          upsertInitialAppSetting('themeSettings', null, {
            primaryHex: '#db2777',
            presetId: 'magenta',
          }),
          upsertInitialAppSetting('paymentMethods', defaultBranch.id, [
            { id: 'cash-default', name: 'Tunai', type: 'Tunai', details: 'Pembayaran tunai di kasir' },
          ]),
          upsertInitialAppSetting('menuPermissions', null, createNewTenantMenuPermissions(), true),
          adminClient.from('subscription_history').insert({
            tenant_id: createdTenantId,
            event_type: targetStatus === 'trial' ? 'trial_started' : 'manual_override',
            from_plan: null,
            to_plan: rawPlan,
            from_status: null,
            to_status: targetStatus,
            actor_user_id: callerUser.id,
            actor_email: callerEmail,
            notes: `${reason} (${durationDays} hari)`,
          }),
          writeAdminAuditLog(adminClient, {
            actorUserId: callerUser.id,
            actorEmail: callerEmail,
            actorRole: callerRole,
            action: 'tenant_created_by_super_admin',
            targetType: 'tenant',
            targetId: createdTenantId,
            afterData: {
              storeName,
              ownerName,
              ownerEmail,
              plan: rawPlan,
              status: targetStatus,
              durationDays,
              maxUsers,
              maxBranches,
            },
            reason,
            ipAddress: req.ip || null,
          }),
        ]);

        return res.status(201).json({
          ok: true,
          tenant: {
            id: newTenant.id,
            name: newTenant.name,
            ownerUserId: newTenant.owner_user_id,
            ownerEmail,
            ownerName,
            plan: newTenant.plan,
            status: newTenant.status,
            trialEndsAt: newTenant.trial_ends_at,
            currentPeriodEnd: newTenant.current_period_end,
            maxUsers: newTenant.max_users,
            maxBranches: newTenant.max_branches,
            userCount: 1,
            branchCount: 1,
            orderCount: 0,
            createdAt: newTenant.created_at,
          },
        });
      } catch (provisionErr: unknown) {
        if (createdTenantId) {
          await adminClient.from('profiles').delete().eq('tenant_id', createdTenantId);
          await adminClient.from('branches').delete().eq('tenant_id', createdTenantId);
          await adminClient.from('tenants').delete().eq('id', createdTenantId);
        }
        await adminClient.auth.admin.deleteUser(newUserId);
        const msg = provisionErr instanceof Error ? provisionErr.message : 'Gagal menyiapkan workspace toko baru.';
        return res.status(500).json({ error: msg });
      }
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // ============================================================================
  // AUDIT DATA MEMBER (2-TINGKAT PEMBERSIHAN + ARSIP) — KHUSUS SUPER ADMIN OWNER
  // Server-side pagination (default 10 toko/halaman) & scoped Storage/DB lookup
  // ============================================================================
  app.get('/api/super-admin/member-audit', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient } = ctx;

      const { page, limit, from, to } = parseSuperAdminPagination(req.query, 10, 50);
      const rawSearch = String(req.query.search || '').trim();
      const safeSearch = sanitizePostgrestSearch(rawSearch).toLowerCase();
      const filterParam = String(req.query.filter || 'all').trim().toLowerCase();

      const [platformCfg, tenantsRes, matchedProfilesRes] = await Promise.all([
        getBillingPlatformConfigs(adminClient),
        adminClient
          .from('tenants')
          .select(
            'id, name, owner_user_id, plan, status, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, cancelled_at, data_retention_status, data_retention_note, data_retention_updated_at, data_retention_updated_by, storage_purged_at, storage_purged_by, created_at'
          )
          .order('created_at', { ascending: false }),
        safeSearch
          ? adminClient
              .from('profiles')
              .select('tenant_id, uuid')
              .or(`name.ilike.%${safeSearch}%,email.ilike.%${safeSearch}%`)
              .limit(200)
          : Promise.resolve({ data: [] as any[], error: null }),
      ]);

      if (tenantsRes.error) {
        return res.status(500).json({ error: `Gagal memuat audit data member: ${tenantsRes.error.message}` });
      }

      const graceDays = Math.max(1, Number(platformCfg.enforcement.gracePeriodDays || 1));

      const matchedTenantIdSet = new Set<string>();
      const matchedOwnerUuidSet = new Set<string>();
      for (const p of matchedProfilesRes.data || []) {
        if (p.tenant_id) matchedTenantIdSet.add(String(p.tenant_id));
        if (p.uuid) matchedOwnerUuidSet.add(String(p.uuid));
      }

      const evaluatedTenants = (tenantsRes.data || []).map((t) => {
        const baseEval = evaluateTenantCleanupEligibilityLocal(t, graceDays);
        const suspended = String(t.status || '').trim().toLowerCase() === 'suspended';
        const eligible = baseEval.eligible || suspended;
        const expiryRef = baseEval.expiredAt || t.current_period_end || t.trial_ends_at;
        const hasFuture = Boolean(expiryRef && Number.isFinite(Date.parse(expiryRef)) && Date.parse(expiryRef) > Date.now());
        const eligibilityCode = !baseEval.eligible && suspended ? 'suspended' : baseEval.code;
        const eligibilityReason =
          !baseEval.eligible && suspended
            ? hasFuture
              ? 'Member berstatus Suspend (masih memiliki sisa masa berlaku) — dapat diaudit atau dibersihkan secara manual oleh Developer.'
              : 'Member berstatus Suspend — memenuhi syarat audit dan pembersihan manual oleh Developer.'
            : baseEval.reason;
        const dataRetentionStatus = (t.data_retention_status || 'none') as 'none' | 'keep_archived' | 'storage_purged';
        return {
          tenant: t,
          suspended,
          eligible,
          eligibilityCode,
          eligibilityReason,
          expiredAt: baseEval.expiredAt,
          graceEndsAt: baseEval.graceEndsAt,
          daysPastGrace: baseEval.daysPastGrace,
          dataRetentionStatus,
        };
      });

      // Urutkan agar tenant layak diaudit tampil paling atas
      evaluatedTenants.sort((a, b) => {
        if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
        return b.daysPastGrace - a.daysPastGrace;
      });

      const summaryCounts = {
        totalTenants: evaluatedTenants.length,
        eligibleCount: evaluatedTenants.filter((i) => i.eligible).length,
        suspendedCount: evaluatedTenants.filter((i) => i.suspended).length,
        archivedCount: evaluatedTenants.filter((i) => i.dataRetentionStatus === 'keep_archived').length,
        storagePurgedCount: evaluatedTenants.filter((i) => i.dataRetentionStatus === 'storage_purged').length,
        protectedCount: evaluatedTenants.filter((i) => !i.eligible).length,
      };

      const filteredEvaluated = evaluatedTenants.filter((entry) => {
        if (filterParam === 'eligible' && !entry.eligible) return false;
        if (filterParam === 'suspended' && !entry.suspended) return false;
        if (filterParam === 'archived' && entry.dataRetentionStatus !== 'keep_archived') return false;
        if (filterParam === 'storage_purged' && entry.dataRetentionStatus !== 'storage_purged') return false;
        if (filterParam === 'protected' && entry.eligible) return false;
        if (!safeSearch) return true;
        const t = entry.tenant;
        const qLower = rawSearch.toLowerCase();
        return (
          String(t.name || '').toLowerCase().includes(qLower) ||
          String(t.id || '').toLowerCase().includes(qLower) ||
          matchedTenantIdSet.has(String(t.id)) ||
          (t.owner_user_id ? matchedOwnerUuidSet.has(String(t.owner_user_id)) : false)
        );
      });

      const totalFiltered = filteredEvaluated.length;
      const pageEntries = filteredEvaluated.slice(from, to + 1);
      const pageTenantIds = pageEntries.map((e) => e.tenant.id).filter(Boolean);

      const profilesByTenant = new Map<
        string,
        Array<{ uuid: string | null; name: string; level: string; email: string | null }>
      >();
      const profileByUuid = new Map<string, { name: string; email: string | null }>();
      const branchCountByTenant = new Map<string, number>();
      const orderCountByTenant = new Map<string, number>();
      const hasLogoByTenant = new Map<string, boolean>();
      const proofCountByTenant = new Map<string, number>();

      if (pageTenantIds.length > 0) {
        const [profilesRes, branchesRes, perTenantOrders, settingsRes, invoicesRes] = await Promise.all([
          adminClient
            .from('profiles')
            .select('tenant_id, uuid, name, level, email')
            .in('tenant_id', pageTenantIds),
          adminClient.from('branches').select('tenant_id').in('tenant_id', pageTenantIds),
          Promise.all(
            pageTenantIds.map(async (tid) => {
              const { count } = await adminClient
                .from('orders')
                .select('id', { count: 'exact', head: true })
                .eq('tenant_id', tid);
              return { tenantId: tid, count: count || 0 };
            })
          ),
          adminClient
            .from('app_settings')
            .select('tenant_id, value')
            .eq('key', 'storeInfo')
            .in('tenant_id', pageTenantIds),
          adminClient
            .from('subscription_invoices')
            .select('tenant_id, payment_proof_path')
            .in('tenant_id', pageTenantIds),
        ]);

        for (const p of profilesRes.data || []) {
          if (p.uuid) profileByUuid.set(p.uuid, { name: p.name || '', email: p.email || null });
          if (p.tenant_id) {
            const arr = profilesByTenant.get(p.tenant_id) || [];
            arr.push(p);
            profilesByTenant.set(p.tenant_id, arr);
          }
        }

        const missingOwnerIds = Array.from(
          new Set(
            pageEntries
              .map((e) => e.tenant.owner_user_id)
              .filter((uid): uid is string => Boolean(uid) && !profileByUuid.has(String(uid)))
          )
        );
        if (missingOwnerIds.length > 0) {
          const { data: extraOwners } = await adminClient
            .from('profiles')
            .select('uuid, name, email')
            .in('uuid', missingOwnerIds);
          for (const eo of extraOwners || []) {
            if (eo.uuid) profileByUuid.set(eo.uuid, { name: eo.name || '', email: eo.email || null });
          }
        }

        for (const b of branchesRes.data || []) {
          if (b.tenant_id) branchCountByTenant.set(b.tenant_id, (branchCountByTenant.get(b.tenant_id) || 0) + 1);
        }

        for (const oc of perTenantOrders) {
          orderCountByTenant.set(oc.tenantId, oc.count);
        }

        for (const s of settingsRes.data || []) {
          if (s.tenant_id && s.value && typeof s.value === 'object') {
            const logoUrl = String((s.value as Record<string, unknown>).logoUrl || '').trim();
            if (logoUrl) hasLogoByTenant.set(s.tenant_id, true);
          }
        }

        for (const inv of invoicesRes.data || []) {
          if (inv.tenant_id && typeof inv.payment_proof_path === 'string' && inv.payment_proof_path.trim()) {
            proofCountByTenant.set(inv.tenant_id, (proofCountByTenant.get(inv.tenant_id) || 0) + 1);
          }
        }
      }

      // Scan Storage dilakukan on-demand via /member-audit/:tenantId/storage saat tombol "Audit Data" diklik
      const items = pageEntries.map((entry) => {
        const t = entry.tenant;
        const tenantProfiles = profilesByTenant.get(t.id) || [];
        const ownerFromUid = t.owner_user_id ? profileByUuid.get(t.owner_user_id) : undefined;
        const ownerFallback = tenantProfiles.find((p) => p.level === 'Admin') || tenantProfiles[0];

        const hasLogoReference = Boolean(hasLogoByTenant.get(t.id));
        const invoiceProofCount = proofCountByTenant.get(t.id) || 0;

        return {
          tenantId: t.id,
          tenantName: t.name,
          ownerName: ownerFromUid?.name || ownerFallback?.name || null,
          ownerEmail: ownerFromUid?.email || ownerFallback?.email || null,
          plan: t.plan,
          status: t.status,
          createdAt: t.created_at,
          trialEndsAt: t.trial_ends_at,
          currentPeriodEnd: t.current_period_end,
          gracePeriodEndsAt: t.grace_period_ends_at,
          expiredAt: entry.expiredAt,
          graceEndsAt: entry.graceEndsAt,
          daysPastGrace: entry.daysPastGrace,
          eligible: entry.eligible,
          eligibilityCode: entry.eligibilityCode,
          eligibilityReason: entry.eligibilityReason,
          dataRetentionStatus: entry.dataRetentionStatus,
          dataRetentionNote: t.data_retention_note || null,
          dataRetentionUpdatedAt: t.data_retention_updated_at || null,
          dataRetentionUpdatedBy: t.data_retention_updated_by || null,
          storagePurgedAt: t.storage_purged_at || null,
          storagePurgedBy: t.storage_purged_by || null,
          userCount: tenantProfiles.length,
          branchCount: branchCountByTenant.get(t.id) || 0,
          orderCount: orderCountByTenant.get(t.id) || 0,
          storageFileCount: 0,
          storageBytes: 0,
          storageScanned: false,
          hasLogoReference,
          invoiceProofCount,
        };
      });

      return res.json({
        gracePeriodDays: graceDays,
        summary: {
          ...summaryCounts,
          eligibleStorageBytes: 0,
        },
        pagination: {
          page,
          limit,
          total: totalFiltered,
          totalPages: Math.max(1, Math.ceil(totalFiltered / limit)),
        },
        items,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat audit data member.' });
    }
  });

  // On-demand scan ukuran & jumlah file Storage untuk 1 tenant saja (dipanggil saat klik "Audit Data")
  app.get('/api/super-admin/member-audit/:tenantId/storage', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient } = ctx;

      const tenantId = String(req.params.tenantId || '').trim();
      if (!UUID_PATTERN.test(tenantId)) {
        return res.status(400).json({ error: 'ID tenant tidak valid.' });
      }

      const [logos, proofs] = await Promise.all([
        listStorageObjectsRecursive(adminClient, 'store-logos', tenantId),
        listStorageObjectsRecursive(adminClient, 'billing-proofs', tenantId),
      ]);

      const storageFileCount = logos.length + proofs.length;
      const storageBytes =
        logos.reduce((s, o) => s + o.size, 0) + proofs.reduce((s, o) => s + o.size, 0);

      return res.json({
        tenantId,
        storageFileCount,
        storageBytes,
        storageScanned: true,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memeriksa ukuran Storage.' });
    }
  });

  // Opsi Arsip ("Biarkan Data Tersimpan") atau Reset Status Retensi
  app.patch('/api/super-admin/member-audit/:tenantId/retention', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const tenantId = String(req.params.tenantId || '').trim();
      if (!UUID_REGEX.test(tenantId)) {
        return res.status(400).json({ error: 'ID tenant tidak valid.' });
      }

      const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
      if (nextStatus !== 'keep_archived' && nextStatus !== 'none') {
        return res.status(400).json({ error: 'Status retensi hanya boleh keep_archived atau none.' });
      }
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';

      const { data: beforeTenant } = await adminClient
        .from('tenants')
        .select('id, name, status, data_retention_status, data_retention_note')
        .eq('id', tenantId)
        .maybeSingle();

      if (!beforeTenant) {
        return res.status(404).json({ error: 'Tenant tidak ditemukan.' });
      }

      const nowIso = new Date().toISOString();
      const { error: updErr } = await adminClient
        .from('tenants')
        .update({
          data_retention_status: nextStatus,
          data_retention_note: note || null,
          data_retention_updated_at: nowIso,
          data_retention_updated_by: callerEmail,
          updated_at: nowIso,
        })
        .eq('id', tenantId);

      if (updErr) {
        return res.status(500).json({ error: `Gagal memperbarui status retensi: ${updErr.message}` });
      }

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        actorRole: callerRole,
        action: nextStatus === 'keep_archived' ? 'tenant_retention_keep_archived' : 'tenant_retention_reset',
        targetType: 'tenant',
        targetId: tenantId,
        beforeData: {
          tenantName: beforeTenant.name,
          dataRetentionStatus: beforeTenant.data_retention_status,
          dataRetentionNote: beforeTenant.data_retention_note,
        },
        afterData: {
          tenantName: beforeTenant.name,
          dataRetentionStatus: nextStatus,
          dataRetentionNote: note || null,
        },
        reason:
          note ||
          (nextStatus === 'keep_archived'
            ? 'Ditandai Biarkan Data Tersimpan (Arsip)'
            : 'Status retensi dikembalikan ke normal'),
        ipAddress: req.ip || null,
      });

      return res.json({
        ok: true,
        tenantId,
        dataRetentionStatus: nextStatus,
        dataRetentionNote: note || null,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui status retensi.' });
    }
  });

  // Tingkat 1: Hapus Aset Storage Saja (record tenant & database bisnis tetap utuh)
  app.post('/api/super-admin/member-audit/:tenantId/purge-storage', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const tenantId = String(req.params.tenantId || '').trim();
      if (!UUID_REGEX.test(tenantId)) {
        return res.status(400).json({ error: 'ID tenant tidak valid.' });
      }

      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
      const platformCfg = await getBillingPlatformConfigs(adminClient);
      const graceDays = Math.max(1, Number(platformCfg.enforcement.gracePeriodDays || 1));

      const { data: targetTenant } = await adminClient
        .from('tenants')
        .select('id, name, status, data_retention_status, data_retention_note')
        .eq('id', tenantId)
        .maybeSingle();

      if (!targetTenant) {
        return res.status(404).json({ error: 'Tenant tidak ditemukan.' });
      }

      const isSuspendedTarget = String(targetTenant.status || '').toLowerCase() === 'suspended';

      // Validasi & bersihkan referensi database secara atomik via RPC (enforced di DB!)
      const { data: rpcResult, error: rpcErr } = await adminClient.rpc('purge_tenant_storage_references', {
        p_tenant_id: tenantId,
        p_actor_user_id: callerUser.id,
        p_actor_email: callerEmail,
        p_actor_role: callerRole,
        p_grace_days: graceDays,
        p_reason: reason || 'Pembersihan aset Storage Tingkat 1 (Audit Data Member)',
      });

      let payload: {
        tenant_name?: string;
        previous_logo_url?: string | null;
        cleared_proof_paths?: string[];
        cleared_invoice_rows?: number;
      } = {};

      if (rpcErr) {
        const msg = rpcErr.message || 'Gagal membersihkan referensi storage tenant.';
        const isIneligible = msg.toLowerCase().includes('tidak memenuhi syarat');

        // Izinkan pembersihan manual Tingkat 1 untuk member berstatus Suspend tanpa mengubah skema DB
        if (isIneligible && isSuspendedTarget) {
          const nowIso = new Date().toISOString();
          let previousLogoUrl: string | null = null;

          const { data: storeSetting } = await adminClient
            .from('app_settings')
            .select('key, value')
            .eq('tenant_id', tenantId)
            .eq('key', 'storeInfo')
            .maybeSingle();

          if (storeSetting && storeSetting.value && typeof storeSetting.value === 'object') {
            const valObj = storeSetting.value as Record<string, unknown>;
            if (typeof valObj.logoUrl === 'string' && valObj.logoUrl.trim()) {
              previousLogoUrl = valObj.logoUrl.trim();
              await adminClient
                .from('app_settings')
                .update({ value: { ...valObj, logoUrl: '' } })
                .eq('tenant_id', tenantId)
                .eq('key', 'storeInfo');
            }
          }

          const { data: proofRows } = await adminClient
            .from('subscription_invoices')
            .select('id, payment_proof_path')
            .eq('tenant_id', tenantId)
            .not('payment_proof_path', 'is', null);

          const clearedProofPaths = (proofRows || [])
            .map((r: { payment_proof_path?: string | null }) =>
              typeof r.payment_proof_path === 'string' ? r.payment_proof_path.trim() : ''
            )
            .filter((p: string) => p.length > 0);

          let clearedInvoiceRows = 0;
          if (clearedProofPaths.length > 0) {
            const { data: updatedInv } = await adminClient
              .from('subscription_invoices')
              .update({ payment_proof_path: null, updated_at: nowIso })
              .eq('tenant_id', tenantId)
              .not('payment_proof_path', 'is', null)
              .select('id');
            clearedInvoiceRows = Array.isArray(updatedInv) ? updatedInv.length : clearedProofPaths.length;
          }

          const finalNote = reason || 'Pembersihan aset Storage Tingkat 1 (Member Suspend)';
          const { error: updTenantErr } = await adminClient
            .from('tenants')
            .update({
              data_retention_status: 'storage_purged',
              storage_purged_at: nowIso,
              storage_purged_by: callerEmail,
              data_retention_note: finalNote,
              data_retention_updated_at: nowIso,
              data_retention_updated_by: callerEmail,
              updated_at: nowIso,
            })
            .eq('id', tenantId);

          if (updTenantErr) {
            return res.status(500).json({ error: `Gagal memperbarui status retensi tenant: ${updTenantErr.message}` });
          }

          await writeAdminAuditLog(adminClient, {
            actorUserId: callerUser.id,
            actorEmail: callerEmail,
            actorRole: callerRole,
            action: 'tenant_storage_purged',
            targetType: 'tenant',
            targetId: tenantId,
            beforeData: {
              tenantName: targetTenant.name,
              status: targetTenant.status,
              dataRetentionStatus: targetTenant.data_retention_status,
            },
            afterData: {
              tenantName: targetTenant.name,
              dataRetentionStatus: 'storage_purged',
              clearedInvoiceRows,
              hadLogoReference: Boolean(previousLogoUrl),
            },
            reason: `[Status Suspend] ${finalNote}`,
            ipAddress: req.ip || null,
          });

          payload = {
            tenant_name: String(targetTenant.name || ''),
            previous_logo_url: previousLogoUrl,
            cleared_proof_paths: clearedProofPaths,
            cleared_invoice_rows: clearedInvoiceRows,
          };
        } else {
          const statusCode = isIneligible ? 409 : 400;
          return res.status(statusCode).json({ error: msg });
        }
      } else {
        payload = (rpcResult || {}) as typeof payload;
      }

      const storageResult = await removeTenantStorageAssets(adminClient, tenantId, {
        logoUrl: payload.previous_logo_url || null,
        proofPaths: Array.isArray(payload.cleared_proof_paths) ? payload.cleared_proof_paths : [],
      });

      return res.json({
        ok: true,
        tenantId,
        tenantName: payload.tenant_name || String(targetTenant.name || ''),
        clearedInvoiceRows: payload.cleared_invoice_rows || 0,
        removedLogos: storageResult.removedLogos,
        removedProofs: storageResult.removedProofs,
        removedBytes: storageResult.removedBytes,
        storageWarnings: storageResult.errors,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menghapus aset storage.' });
    }
  });

  // Tingkat 2: Hapus Permanen Member Kedaluwarsa / Suspend (FK-safe RPC + Storage + Orphan Auth Users)
  app.post('/api/super-admin/member-audit/:tenantId/delete-permanent', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const tenantId = String(req.params.tenantId || '').trim();
      if (!UUID_REGEX.test(tenantId)) {
        return res.status(400).json({ error: 'ID tenant tidak valid.' });
      }

      const confirmTenantName =
        typeof req.body?.confirmTenantName === 'string' ? req.body.confirmTenantName.trim() : '';
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';

      const { data: targetTenant } = await adminClient
        .from('tenants')
        .select('id, name, status, trial_ends_at, current_period_end, grace_period_ends_at')
        .eq('id', tenantId)
        .maybeSingle();

      if (!targetTenant) {
        return res.status(404).json({ error: 'Tenant tidak ditemukan.' });
      }

      if (!confirmTenantName || confirmTenantName !== String(targetTenant.name || '').trim()) {
        return res.status(400).json({
          error: 'Konfirmasi nama toko tidak cocok. Ketik nama toko persis seperti tertera untuk menghapus permanen.',
        });
      }

      const platformCfg = await getBillingPlatformConfigs(adminClient);
      const graceDays = Math.max(1, Number(platformCfg.enforcement.gracePeriodDays || 1));
      const isSuspendedTarget = String(targetTenant.status || '').toLowerCase() === 'suspended';

      // Hapus seluruh data DB tenant secara atomik & aman dari FK via RPC
      let { data: rpcResult, error: rpcErr } = await adminClient.rpc('delete_expired_tenant_permanently', {
        p_tenant_id: tenantId,
        p_actor_user_id: callerUser.id,
        p_actor_email: callerEmail,
        p_actor_role: callerRole,
        p_grace_days: graceDays,
        p_reason: reason || 'Hapus permanen member kedaluwarsa Tingkat 2 (Audit Data Member)',
      });

      // Izinkan hapus permanen manual bagi member berstatus Suspend melalui RPC FK-safe tanpa ubah skema DB
      if (rpcErr && isSuspendedTarget && (rpcErr.message || '').toLowerCase().includes('tidak memenuhi syarat')) {
        const pastIso = new Date(Date.now() - (graceDays + 2) * 24 * 60 * 60 * 1000).toISOString();
        const { error: prepErr } = await adminClient
          .from('tenants')
          .update({
            trial_ends_at: pastIso,
            current_period_end: pastIso,
            grace_period_ends_at: pastIso,
          })
          .eq('id', tenantId);

        if (!prepErr) {
          const retry = await adminClient.rpc('delete_expired_tenant_permanently', {
            p_tenant_id: tenantId,
            p_actor_user_id: callerUser.id,
            p_actor_email: callerEmail,
            p_actor_role: callerRole,
            p_grace_days: graceDays,
            p_reason: `[Status Suspend] ${reason || 'Hapus permanen member berstatus Suspend (Audit Data Member)'}`,
          });

          if (retry.error) {
            // Kembalikan timestamp asli jika penghapusan atomik gagal
            await adminClient
              .from('tenants')
              .update({
                trial_ends_at: targetTenant.trial_ends_at,
                current_period_end: targetTenant.current_period_end,
                grace_period_ends_at: targetTenant.grace_period_ends_at,
              })
              .eq('id', tenantId);
          }
          rpcResult = retry.data;
          rpcErr = retry.error;
        }
      }

      if (rpcErr) {
        const msg = rpcErr.message || 'Gagal menghapus permanen tenant.';
        const statusCode = msg.toLowerCase().includes('tidak memenuhi syarat') ? 409 : 400;
        return res.status(statusCode).json({ error: msg });
      }

      const payload = (rpcResult || {}) as {
        tenant_name?: string;
        deleted_profile_count?: number;
        deleted_branch_count?: number;
        deleted_order_count?: number;
        previous_logo_url?: string | null;
        cleared_proof_paths?: string[];
        auth_user_ids_to_delete?: string[];
      };

      // Hapus aset di Storage (store-logos & billing-proofs)
      const storageResult = await removeTenantStorageAssets(adminClient, tenantId, {
        logoUrl: payload.previous_logo_url || null,
        proofPaths: Array.isArray(payload.cleared_proof_paths) ? payload.cleared_proof_paths : [],
      });

      // Hapus akun login yatim yang sudah disaring aman oleh RPC (tidak menyentuh Tim Developer / multi-tenant)
      const safeUids = Array.isArray(payload.auth_user_ids_to_delete) ? payload.auth_user_ids_to_delete : [];
      let deletedAuthUsers = 0;
      const authWarnings: string[] = [];
      for (const uid of safeUids) {
        if (typeof uid !== 'string' || !UUID_REGEX.test(uid)) continue;
        // Double-guard tambahan: jangan pernah hapus caller sendiri
        if (uid === callerUser.id) continue;
        const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(uid);
        if (delAuthErr) {
          authWarnings.push(`${uid.slice(0, 8)}: ${delAuthErr.message}`);
        } else {
          deletedAuthUsers += 1;
        }
      }

      return res.json({
        ok: true,
        tenantId,
        tenantName: payload.tenant_name || targetTenant.name,
        deletedProfiles: payload.deleted_profile_count || 0,
        deletedBranches: payload.deleted_branch_count || 0,
        deletedOrders: payload.deleted_order_count || 0,
        removedLogos: storageResult.removedLogos,
        removedProofs: storageResult.removedProofs,
        removedBytes: storageResult.removedBytes,
        deletedAuthUsers,
        warnings: [...storageResult.errors, ...authWarnings],
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menghapus permanen tenant.' });
    }
  });

  // ============================================================================
  // TIM DEVELOPER (RBAC SUPER ADMIN & ADMIN SUPPORT) — KHUSUS SUPER ADMIN OWNER
  // ============================================================================
  app.get('/api/super-admin/team', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient } = ctx;

      const { data, error } = await adminClient
        .from('developer_team_members')
        .select('*')
        .order('role', { ascending: true })
        .order('created_at', { ascending: true });

      if (error) {
        return res.status(500).json({ error: `Gagal memuat Tim Developer: ${error.message}` });
      }

      const members = (data || []).map((m) => ({
        id: m.id,
        userId: m.user_id || null,
        email: m.email,
        fullName: m.full_name,
        role: m.role === 'super_admin' ? 'super_admin' : 'support_admin',
        canCreateTrial: m.role === 'super_admin' ? true : Boolean(m.can_create_trial),
        canExtendTrial: m.role === 'super_admin' ? true : Boolean(m.can_extend_trial),
        isActive: m.is_active !== false,
        notes: m.notes || null,
        createdByEmail: m.created_by_email || null,
        lastLoginAt: m.last_login_at || null,
        createdAt: m.created_at,
        updatedAt: m.updated_at,
      }));

      return res.json({ members });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat Tim Developer.' });
    }
  });

  app.post('/api/super-admin/team', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
      const role = req.body?.role === 'super_admin' ? 'super_admin' : 'support_admin';
      const canCreateTrial = role === 'super_admin' ? true : Boolean(req.body?.canCreateTrial);
      const canExtendTrial = role === 'super_admin' ? true : Boolean(req.body?.canExtendTrial);
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 300) : '';
      const initialPassword = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!EMAIL_REGEX.test(email)) {
        return res.status(400).json({ error: 'Format email anggota tim tidak valid.' });
      }
      if (!fullName || fullName.length < 2 || fullName.length > 80) {
        return res.status(400).json({ error: 'Nama lengkap wajib diisi (2 - 80 karakter).' });
      }
      if (initialPassword && (initialPassword.length < 6 || initialPassword.length > 128)) {
        return res.status(400).json({ error: 'Password awal minimal 6 karakter (maks 128 karakter).' });
      }

      const { data: existing } = await adminClient
        .from('developer_team_members')
        .select('id')
        .eq('email', email)
        .maybeSingle();

      if (existing) {
        return res.status(409).json({ error: 'Email tersebut sudah terdaftar dalam Tim Developer.' });
      }

      let linkedUserId: string | null = null;
      let authAccountCreated = false;

      if (initialPassword) {
        const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
          email,
          password: initialPassword,
          email_confirm: true,
          user_metadata: {
            full_name: fullName,
            developer_role: role,
          },
        });
        if (authErr) {
          const msg = (authErr.message || '').toLowerCase();
          if (!msg.includes('already') && !msg.includes('registered') && !msg.includes('exists')) {
            return res.status(500).json({ error: `Gagal membuat akun login Supabase Auth: ${authErr.message}` });
          }
        } else if (createdAuth?.user?.id) {
          linkedUserId = createdAuth.user.id;
          authAccountCreated = true;
        }
      }

      const { data: inserted, error: insErr } = await adminClient
        .from('developer_team_members')
        .insert({
          user_id: linkedUserId,
          email,
          full_name: fullName,
          role,
          can_create_trial: canCreateTrial,
          can_extend_trial: canExtendTrial,
          is_active: true,
          notes: notes || null,
          created_by_email: callerEmail,
        })
        .select('*')
        .single();

      if (insErr || !inserted) {
        if (authAccountCreated && linkedUserId) {
          await adminClient.auth.admin.deleteUser(linkedUserId);
        }
        return res.status(500).json({ error: insErr?.message || 'Gagal menambahkan anggota Tim Developer.' });
      }

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        actorRole: callerRole,
        action: 'developer_team_member_added',
        targetType: 'developer_team_member',
        targetId: inserted.id,
        afterData: {
          email: inserted.email,
          fullName: inserted.full_name,
          role: inserted.role,
          canCreateTrial: inserted.can_create_trial,
          canExtendTrial: inserted.can_extend_trial,
          authAccountCreated,
        },
        reason: notes || `Menambahkan ${fullName} sebagai ${role}`,
        ipAddress: req.ip || null,
      });

      return res.status(201).json({
        ok: true,
        authAccountCreated,
        member: {
          id: inserted.id,
          userId: inserted.user_id || null,
          email: inserted.email,
          fullName: inserted.full_name,
          role: inserted.role,
          canCreateTrial: inserted.role === 'super_admin' ? true : Boolean(inserted.can_create_trial),
          canExtendTrial: inserted.role === 'super_admin' ? true : Boolean(inserted.can_extend_trial),
          isActive: inserted.is_active !== false,
          notes: inserted.notes || null,
          createdByEmail: inserted.created_by_email || null,
          lastLoginAt: inserted.last_login_at || null,
          createdAt: inserted.created_at,
          updatedAt: inserted.updated_at,
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menambah anggota tim.' });
    }
  });

  app.patch('/api/super-admin/team/:memberId', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const memberId = String(req.params.memberId || '').trim();
      if (!UUID_REGEX.test(memberId)) {
        return res.status(400).json({ error: 'ID anggota tim tidak valid.' });
      }

      const { data: beforeRow } = await adminClient
        .from('developer_team_members')
        .select('*')
        .eq('id', memberId)
        .maybeSingle();

      if (!beforeRow) {
        return res.status(404).json({ error: 'Anggota Tim Developer tidak ditemukan.' });
      }

      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };

      if (req.body?.fullName !== undefined) {
        const fn = typeof req.body.fullName === 'string' ? req.body.fullName.trim() : '';
        if (!fn || fn.length < 2 || fn.length > 80) {
          return res.status(400).json({ error: 'Nama lengkap wajib 2 - 80 karakter.' });
        }
        updates.full_name = fn;
      }

      const nextRole =
        req.body?.role !== undefined
          ? req.body.role === 'super_admin'
            ? 'super_admin'
            : 'support_admin'
          : beforeRow.role;

      if (req.body?.role !== undefined) {
        updates.role = nextRole;
      }

      if (nextRole === 'super_admin') {
        updates.can_create_trial = true;
        updates.can_extend_trial = true;
      } else {
        if (req.body?.canCreateTrial !== undefined) {
          updates.can_create_trial = Boolean(req.body.canCreateTrial);
        }
        if (req.body?.canExtendTrial !== undefined) {
          updates.can_extend_trial = Boolean(req.body.canExtendTrial);
        }
      }

      if (req.body?.isActive !== undefined) {
        updates.is_active = Boolean(req.body.isActive);
      }

      if (req.body?.notes !== undefined) {
        const n = typeof req.body.notes === 'string' ? req.body.notes.trim().slice(0, 300) : '';
        updates.notes = n || null;
      }

      // Cegah Super Admin menonaktifkan / menurunkan perannya sendiri secara tidak sengaja
      if (
        beforeRow.email === callerEmail &&
        (updates.is_active === false || updates.role === 'support_admin')
      ) {
        return res.status(400).json({
          error: 'Anda tidak dapat menonaktifkan atau menurunkan peran akun Super Admin yang sedang Anda gunakan.',
        });
      }

      const { data: updated, error: updErr } = await adminClient
        .from('developer_team_members')
        .update(updates)
        .eq('id', memberId)
        .select('*')
        .single();

      if (updErr || !updated) {
        return res.status(400).json({ error: updErr?.message || 'Gagal memperbarui anggota Tim Developer.' });
      }

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        actorRole: callerRole,
        action: 'developer_team_member_updated',
        targetType: 'developer_team_member',
        targetId: memberId,
        beforeData: {
          email: beforeRow.email,
          fullName: beforeRow.full_name,
          role: beforeRow.role,
          canCreateTrial: beforeRow.can_create_trial,
          canExtendTrial: beforeRow.can_extend_trial,
          isActive: beforeRow.is_active,
        },
        afterData: {
          email: updated.email,
          fullName: updated.full_name,
          role: updated.role,
          canCreateTrial: updated.can_create_trial,
          canExtendTrial: updated.can_extend_trial,
          isActive: updated.is_active,
        },
        reason: typeof req.body?.reason === 'string' && req.body.reason.trim() ? req.body.reason.trim().slice(0, 300) : null,
        ipAddress: req.ip || null,
      });

      return res.json({
        ok: true,
        member: {
          id: updated.id,
          userId: updated.user_id || null,
          email: updated.email,
          fullName: updated.full_name,
          role: updated.role,
          canCreateTrial: updated.role === 'super_admin' ? true : Boolean(updated.can_create_trial),
          canExtendTrial: updated.role === 'super_admin' ? true : Boolean(updated.can_extend_trial),
          isActive: updated.is_active !== false,
          notes: updated.notes || null,
          createdByEmail: updated.created_by_email || null,
          lastLoginAt: updated.last_login_at || null,
          createdAt: updated.created_at,
          updatedAt: updated.updated_at,
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui anggota tim.' });
    }
  });

  app.delete('/api/super-admin/team/:memberId', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail, callerRole } = ctx;

      const memberId = String(req.params.memberId || '').trim();
      if (!UUID_REGEX.test(memberId)) {
        return res.status(400).json({ error: 'ID anggota tim tidak valid.' });
      }

      const { data: beforeRow } = await adminClient
        .from('developer_team_members')
        .select('*')
        .eq('id', memberId)
        .maybeSingle();

      if (!beforeRow) {
        return res.status(404).json({ error: 'Anggota Tim Developer tidak ditemukan.' });
      }

      if (beforeRow.email === callerEmail) {
        return res.status(400).json({
          error: 'Anda tidak dapat menghapus akun Super Admin yang sedang Anda gunakan.',
        });
      }

      const { error: delErr } = await adminClient
        .from('developer_team_members')
        .delete()
        .eq('id', memberId);

      if (delErr) {
        return res.status(400).json({ error: delErr.message || 'Gagal menghapus anggota Tim Developer.' });
      }

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        actorRole: callerRole,
        action: 'developer_team_member_removed',
        targetType: 'developer_team_member',
        targetId: memberId,
        beforeData: {
          email: beforeRow.email,
          fullName: beforeRow.full_name,
          role: beforeRow.role,
          isActive: beforeRow.is_active,
        },
        afterData: { removed: true },
        reason: `Menghapus ${beforeRow.email} dari Tim Developer`,
        ipAddress: req.ip || null,
      });

      return res.json({ ok: true, id: memberId });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menghapus anggota tim.' });
    }
  });

  // ============================================================================
  // TENANT EXCEL BACKUP IMPORT ROUTES (Per-Cabang, Terisolasi Penuh)
  // ============================================================================
  app.get('/api/tenant/import-backup/status', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerProfile, tenant, isOwner } = ctx;
      const tenantId = callerProfile.tenant_id as string;

      const requestedBranchId = typeof req.query?.branchId === 'string' ? req.query.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        adminClient,
        tenantId,
        callerProfile.branch_id,
        isOwner,
        requestedBranchId
      );
      if (!branchRes.ok) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }
      const targetBranch = branchRes.branch;

      const countTables = [
        'categories',
        'products',
        'finishings',
        'customers',
        'suppliers',
        'inventory',
        'employees',
        'orders',
        'receivables',
        'expenses',
        'attendance',
      ];

      const [countResults, storeInfoRes] = await Promise.all([
        Promise.all(
          countTables.map(async (tbl) => {
            const { count, error } = await adminClient
              .from(tbl)
              .select('*', { count: 'exact', head: true })
              .eq('tenant_id', tenantId)
              .eq('branch_id', targetBranch.id);
            if (error && (error.message || '').toLowerCase().includes('branch_id')) {
              const fallback = await adminClient
                .from(tbl)
                .select('*', { count: 'exact', head: true })
                .eq('tenant_id', tenantId);
              return { table: tbl, count: fallback.error ? 0 : (fallback.count || 0) };
            }
            return { table: tbl, count: error ? 0 : (count || 0) };
          })
        ),
        adminClient
          .from('app_settings')
          .select('value')
          .eq('tenant_id', tenantId)
          .is('branch_id', null)
          .eq('key', 'storeInfo')
          .maybeSingle(),
      ]);

      const existingCounts: Record<string, number> = {};
      let totalExistingKeyRows = 0;
      for (const item of countResults) {
        existingCounts[item.table] = item.count;
        totalExistingKeyRows += item.count;
      }

      return res.json({
        ok: true,
        tenantId,
        tenantName: tenant.name,
        defaultBranchId: targetBranch.id,
        defaultBranchName: targetBranch.name,
        targetBranchId: targetBranch.id,
        targetBranchName: targetBranch.name,
        targetBranchCode: targetBranch.code,
        isDefaultBranch: targetBranch.is_default,
        existingCounts,
        totalExistingKeyRows,
        existingStoreInfo:
          storeInfoRes.data?.value && typeof storeInfoRes.data.value === 'object'
            ? storeInfoRes.data.value
            : null,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memeriksa status data toko aktif.',
      });
    }
  });

  app.get('/api/tenant/export-backup/table', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerProfile, isOwner } = ctx;
      const tenantId = callerProfile.tenant_id as string;

      const requestedBranchId = typeof req.query?.branchId === 'string' ? req.query.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        adminClient,
        tenantId,
        callerProfile.branch_id,
        isOwner,
        requestedBranchId
      );
      if (!branchRes.ok) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }
      const targetBranch = branchRes.branch;

      const rawTable = typeof req.query?.table === 'string' ? req.query.table.trim() : '';
      const isAllowedExportTable = rawTable === 'profiles' || IMPORTABLE_TABLES_ALLOWLIST.has(rawTable);
      if (!rawTable || !isAllowedExportTable) {
        return res.status(400).json({ error: 'Jenis data tidak valid untuk diekspor.' });
      }

      const spec = BACKUP_TABLE_SPEC_MAP[rawTable];
      if (!spec) {
        return res.status(400).json({ error: 'Konfigurasi data tidak ditemukan.' });
      }

      const rawOffset = Number(req.query?.offset ?? 0);
      const rawLimit = Number(req.query?.limit ?? 1000);
      const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.trunc(rawOffset) : 0;
      const limit = Number.isFinite(rawLimit) ? Math.min(1000, Math.max(1, Math.trunc(rawLimit))) : 1000;

      const selectCols =
        rawTable === 'profiles'
          ? 'id, uuid, name, level, position, email, created_at'
          : spec.pkMode === 'auto_id'
          ? ['id', ...spec.columns.map((c) => c.name)].map((c) => `"${c}"`).join(', ')
          : spec.columns.map((c) => `"${c.name}"`).join(', ');

      const orderCol = spec.pkMode === 'auto_id' || rawTable === 'profiles'
        ? 'id'
        : spec.compositePkCol || spec.columns[0].name;

      let exportQuery = adminClient
        .from(rawTable)
        .select(selectCols, { count: 'exact' })
        .eq('tenant_id', tenantId);

      if (rawTable === 'app_settings') {
        exportQuery = exportQuery.or(`branch_id.eq.${targetBranch.id},branch_id.is.null`);
      } else {
        exportQuery = exportQuery.eq('branch_id', targetBranch.id);
      }

      let { data, count, error } = await exportQuery
        .order(orderCol, { ascending: true })
        .range(offset, offset + limit - 1);

      // Fallback kompatibilitas sementara bila SQL migrasi 08 belum dijalankan
      if (error && (error.message || '').toLowerCase().includes('branch_id')) {
        const fb = await adminClient
          .from(rawTable)
          .select(selectCols, { count: 'exact' })
          .eq('tenant_id', tenantId)
          .order(orderCol, { ascending: true })
          .range(offset, offset + limit - 1);
        data = fb.data;
        count = fb.count;
        error = fb.error;
      }

      if (error) {
        return res.status(500).json({ error: `Gagal mengambil data ${spec.displayName}.` });
      }

      const rows = Array.isArray(data) ? data : [];
      const totalCount = typeof count === 'number' ? count : offset + rows.length;
      const hasMore = offset + rows.length < totalCount;

      return res.json({
        ok: true,
        table: rawTable,
        branchId: targetBranch.id,
        branchName: targetBranch.name,
        rows,
        totalCount,
        hasMore,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyiapkan data cadangan.',
      });
    }
  });

  app.post('/api/tenant/import-backup/reset', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerProfile, tenant, isOwner } = ctx;
      const tenantId = callerProfile.tenant_id as string;

      if (req.body?.confirmReset !== true) {
        return res.status(400).json({ error: 'Konfirmasi pembersihan data wajib dikirim.' });
      }

      const requestedBranchId = typeof req.body?.branchId === 'string' ? req.body.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        adminClient,
        tenantId,
        callerProfile.branch_id,
        isOwner,
        requestedBranchId
      );
      if (!branchRes.ok) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }
      const targetBranch = branchRes.branch;

      const mode = req.body?.mode === 'standalone_reset' ? 'standalone_reset' : 'before_import';

      if (mode === 'standalone_reset') {
        const typedName = typeof req.body?.confirmStoreName === 'string' ? req.body.confirmStoreName.trim() : '';
        const { data: storeInfoRow } = await adminClient
          .from('app_settings')
          .select('value')
          .eq('tenant_id', tenantId)
          .is('branch_id', null)
          .eq('key', 'storeInfo')
          .maybeSingle();

        const allowedNames = new Set<string>();
        if (tenant.name && tenant.name.trim()) allowedNames.add(tenant.name.trim());
        if (targetBranch.name && targetBranch.name.trim()) allowedNames.add(targetBranch.name.trim());
        const storeInfoObj =
          storeInfoRow?.value && typeof storeInfoRow.value === 'object'
            ? (storeInfoRow.value as { name?: unknown })
            : null;
        if (typeof storeInfoObj?.name === 'string' && storeInfoObj.name.trim()) {
          allowedNames.add(storeInfoObj.name.trim());
        }

        if (!typedName || !allowedNames.has(typedName)) {
          return res.status(400).json({
            error: 'Nama toko/cabang konfirmasi tidak sesuai. Ketik nama toko atau cabang dengan tepat untuk melanjutkan reset.',
          });
        }
      }

      const clearedTables: string[] = [];
      const errors: Array<{ table: string; error: string }> = [];

      // Hapus seluruh data operasional HANYA milik cabang target (tidak menyentuh cabang lain, tenants, branches, profiles, maupun setting global!)
      for (const table of RESET_ORDER_TABLES) {
        const query = adminClient
          .from(table)
          .delete()
          .eq('tenant_id', tenantId)
          .eq('branch_id', targetBranch.id);

        const { error } = await query;
        if (error) {
          errors.push({ table, error: error.message });
        } else {
          clearedTables.push(table);
        }
      }

      // Pada reset penuh mandiri, siapkan kembali nomor nota mulai 1 (prefix cabang) dan metode bayar dasar Tunai
      if (mode === 'standalone_reset') {
        const branchPrefix = computeBranchNotaPrefix(targetBranch);
        await Promise.all([
          adminClient.from('app_sequences').upsert(
            {
              name: 'order_nota',
              tenant_id: tenantId,
              branch_id: targetBranch.id,
              current_value: 1,
              prefix: branchPrefix,
            },
            { onConflict: 'tenant_id,branch_id,name' }
          ),
          adminClient.from('app_settings').insert({
            key: 'paymentMethods',
            tenant_id: tenantId,
            branch_id: targetBranch.id,
            value: [{ id: 'cash-default', name: 'Tunai', type: 'Tunai', details: 'Pembayaran tunai di kasir' }],
          }),
        ]);
      }

      return res.json({
        ok: errors.length === 0,
        branchId: targetBranch.id,
        branchName: targetBranch.name,
        clearedTables,
        errors,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal membersihkan data operasional cabang.',
      });
    }
  });

  app.post('/api/tenant/import-backup/batch', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerProfile, isOwner } = ctx;
      const tenantId = callerProfile.tenant_id as string;

      const requestedBranchId = typeof req.body?.branchId === 'string' ? req.body.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        adminClient,
        tenantId,
        callerProfile.branch_id,
        isOwner,
        requestedBranchId
      );
      if (!branchRes.ok) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }
      const targetBranch = branchRes.branch;

      const rawTable = typeof req.body?.table === 'string' ? req.body.table.trim() : '';
      if (!rawTable || !IMPORTABLE_TABLES_ALLOWLIST.has(rawTable)) {
        return res.status(400).json({ error: `Tabel "${rawTable}" tidak diizinkan untuk impor backup.` });
      }

      const spec = BACKUP_TABLE_SPEC_MAP[rawTable];
      if (!spec || spec.pkMode === 'skip_profiles') {
        return res.status(400).json({ error: `Spesifikasi tabel "${rawTable}" tidak valid.` });
      }

      const rawRows = req.body?.rows;
      if (!Array.isArray(rawRows) || rawRows.length === 0) {
        return res.status(400).json({ error: 'Batch baris tidak boleh kosong.' });
      }
      if (rawRows.length > 500) {
        return res.status(400).json({ error: 'Maksimal 500 baris per permintaan batch.' });
      }

      interface PreparedBatchRow {
        rowNumber: number;
        oldId: number | string | null;
        payload: Record<string, unknown>;
      }

      const prepared: PreparedBatchRow[] = [];
      const rowErrors: Array<{ rowNumber: number; error: string }> = [];

      for (let i = 0; i < rawRows.length; i++) {
        const entry = rawRows[i];
        if (!entry || typeof entry !== 'object') {
          rowErrors.push({ rowNumber: i + 1, error: 'Format baris bukan objek valid.' });
          continue;
        }
        const entryObj = entry as Record<string, unknown>;
        const rowNumber =
          typeof entryObj.__rowNumber === 'number' && Number.isFinite(entryObj.__rowNumber)
            ? entryObj.__rowNumber
            : i + 1;
        const oldId =
          typeof entryObj.__oldId === 'number' || typeof entryObj.__oldId === 'string'
            ? entryObj.__oldId
            : null;
        const sourceData =
          entryObj.data && typeof entryObj.data === 'object'
            ? (entryObj.data as Record<string, unknown>)
            : entryObj;

        // Filter ketat app_settings:
        // - Key global (storeInfo, themeSettings, menuPermissions, notificationSettings) hanya diimpor jika Owner me-restore Cabang Pusat
        // - Key operasional selalu masuk ke branch_id target
        let isGlobalSettingRow = false;
        if (rawTable === 'app_settings') {
          const settingKey = typeof sourceData.key === 'string' ? sourceData.key.trim() : '';
          if (!ACTIVE_APP_SETTINGS_KEYS.has(settingKey)) {
            continue;
          }
          if (GLOBAL_APP_SETTINGS_KEYS.has(settingKey)) {
            if (!isOwner || !targetBranch.is_default) {
              continue;
            }
            isGlobalSettingRow = true;
          }
        }

        const sanitized: Record<string, unknown> = {
          tenant_id: tenantId,
          branch_id: isGlobalSettingRow ? null : targetBranch.id,
        };

        let rowValid = true;
        for (const col of spec.columns) {
          const coerced = coerceColumnValue(sourceData[col.name], col);
          if (!coerced.ok) {
            rowErrors.push({ rowNumber, error: coerced.error });
            rowValid = false;
            break;
          }
          sanitized[col.name] = coerced.value;
        }

        if (!rowValid) continue;

        if (rawTable === 'app_settings' && String(sanitized.key || '').trim() === 'stockOpnameLogs') {
          const rawLogs = sanitized.value;
          sanitized.value = Array.isArray(rawLogs)
            ? rawLogs
                .filter(
                  (item): item is Record<string, unknown> =>
                    Boolean(item) && typeof item === 'object' && !Array.isArray(item)
                )
                .slice(0, 500)
            : [];
        }

        if (rawTable === 'app_sequences' && String(sanitized.name || '').trim() === 'order_nota') {
          if (!String(sanitized.prefix || '').trim()) {
            sanitized.prefix = computeBranchNotaPrefix(targetBranch);
          }
        }

        // Pastikan kolom id tidak pernah dikirim untuk tabel auto_id agar bebas bentrok antar tenant/cabang
        if (spec.pkMode === 'auto_id') {
          delete sanitized.id;
        }

        prepared.push({ rowNumber, oldId, payload: sanitized });
      }

      if (prepared.length === 0) {
        return res.json({
          ok: rowErrors.length === 0,
          table: rawTable,
          branchId: targetBranch.id,
          insertedCount: 0,
          failedCount: rowErrors.length,
          idMappings: [],
          rowErrors,
        });
      }

      let insertedCount = 0;
      const idMappings: Array<{ oldId: number | string; newId: number }> = [];

      if (rawTable === 'app_settings') {
        // app_settings menggunakan partial unique index (global vs branch), jadi lakukan select -> update/insert aman
        for (const item of prepared) {
          const settingKey = String(item.payload.key || '');
          const rowBranchId = item.payload.branch_id as string | null;
          let findQ = adminClient
            .from('app_settings')
            .select('id')
            .eq('tenant_id', tenantId)
            .eq('key', settingKey);
          findQ = rowBranchId ? findQ.eq('branch_id', rowBranchId) : findQ.is('branch_id', null);

          const { data: existingSetting } = await findQ.maybeSingle();
          if (existingSetting?.id) {
            const { error: updErr } = await adminClient
              .from('app_settings')
              .update({ value: item.payload.value })
              .eq('id', existingSetting.id);
            if (updErr) {
              rowErrors.push({ rowNumber: item.rowNumber, error: updErr.message });
            } else {
              insertedCount += 1;
            }
          } else {
            const { error: insErr } = await adminClient
              .from('app_settings')
              .insert(item.payload);
            if (insErr) {
              rowErrors.push({ rowNumber: item.rowNumber, error: insErr.message });
            } else {
              insertedCount += 1;
            }
          }
        }
      } else if (spec.pkMode === 'auto_id') {
        const writeAutoChunk = async (chunk: PreparedBatchRow[]): Promise<void> => {
          const { data, error } = await adminClient
            .from(rawTable)
            .insert(chunk.map((item) => item.payload))
            .select('id');

          if (!error && Array.isArray(data)) {
            insertedCount += data.length;
            if (spec.needsIdMap) {
              for (let idx = 0; idx < Math.min(chunk.length, data.length); idx++) {
                const oldKey = chunk[idx].oldId;
                const newIdVal = Number((data[idx] as { id?: unknown }).id);
                if (oldKey !== null && Number.isFinite(newIdVal)) {
                  idMappings.push({ oldId: oldKey, newId: newIdVal });
                }
              }
            }
            return;
          }

          if (chunk.length > 50) {
            for (let s = 0; s < chunk.length; s += 50) {
              await writeAutoChunk(chunk.slice(s, s + 50));
            }
            return;
          }

          if (chunk.length > 1) {
            for (const single of chunk) {
              await writeAutoChunk([single]);
            }
            return;
          }

          rowErrors.push({
            rowNumber: chunk[0].rowNumber,
            error: error?.message || 'Gagal menyimpan baris.',
          });
        };

        await writeAutoChunk(prepared);
      } else {
        const pkCol = spec.compositePkCol!;
        const dedupMap = new Map<string, PreparedBatchRow>();
        for (const item of prepared) {
          const pkVal = String(item.payload[pkCol] ?? '');
          dedupMap.set(pkVal, item);
        }
        const dedupedRows = Array.from(dedupMap.values());
        const onConflictTarget = rawTable === 'app_sequences'
          ? `tenant_id,branch_id,${pkCol}`
          : `tenant_id,${pkCol}`;

        // Proteksi lintas cabang: tolak/blokir baris yang PK-nya (tenant_id, id) sudah dipakai cabang lain
        let rowsToUpsert: PreparedBatchRow[] = dedupedRows;
        if (rawTable !== 'app_sequences' && dedupedRows.length > 0) {
          const pkValues = dedupedRows
            .map((item) => item.payload[pkCol])
            .filter((v) => v !== null && v !== undefined && String(v) !== '');

          if (pkValues.length > 0) {
            const conflictBranchByPk = new Map<string, string>();
            let branchColumnMissing = false;

            for (let offset = 0; offset < pkValues.length; offset += 200) {
              const slice = pkValues.slice(offset, offset + 200);
              const { data: conflictRows, error: conflictErr } = await adminClient
                .from(rawTable)
                .select(`${pkCol}, branch_id`)
                .eq('tenant_id', tenantId)
                .in(pkCol, slice)
                .neq('branch_id', targetBranch.id);

              if (conflictErr) {
                if (String(conflictErr.message || '').toLowerCase().includes('branch_id')) {
                  branchColumnMissing = true;
                  break;
                }
                return res.status(500).json({
                  error: `Gagal memeriksa bentrok ID lintas cabang pada ${spec.displayName}: ${conflictErr.message}`,
                });
              }

              for (const row of ((conflictRows || []) as unknown as Array<Record<string, unknown>>)) {
                const existingPk = String(row[pkCol] ?? '');
                const otherBranchId = String(row.branch_id || '');
                if (existingPk) {
                  conflictBranchByPk.set(existingPk, otherBranchId);
                }
              }
            }

            if (!branchColumnMissing && conflictBranchByPk.size > 0) {
              const otherBranchIds = Array.from(
                new Set(Array.from(conflictBranchByPk.values()).filter(Boolean))
              );
              const branchNameById = new Map<string, string>();
              if (otherBranchIds.length > 0) {
                const { data: branchRows } = await adminClient
                  .from('branches')
                  .select('id, name, code')
                  .eq('tenant_id', tenantId)
                  .in('id', otherBranchIds);
                for (const br of (branchRows || []) as Array<{
                  id: string;
                  name?: string | null;
                  code?: string | null;
                }>) {
                  const label = br.name ? (br.code ? `${br.name} (${br.code})` : br.name) : br.id;
                  branchNameById.set(br.id, label);
                }
              }

              const safeRows: PreparedBatchRow[] = [];
              for (const item of dedupedRows) {
                const pkStr = String(item.payload[pkCol] ?? '');
                if (conflictBranchByPk.has(pkStr)) {
                  const otherId = conflictBranchByPk.get(pkStr) || '';
                  const otherLabel = branchNameById.get(otherId) || 'cabang lain';
                  rowErrors.push({
                    rowNumber: item.rowNumber,
                    error: `Diblokir lintas cabang: ID "${pkStr}" sudah digunakan di ${otherLabel}. Data cabang lain tidak ditimpa.`,
                  });
                } else {
                  safeRows.push(item);
                }
              }
              rowsToUpsert = safeRows;
            }
          }
        }

        const writeUpsertChunk = async (chunk: PreparedBatchRow[]): Promise<void> => {
          const { error } = await adminClient
            .from(rawTable)
            .upsert(
              chunk.map((item) => item.payload),
              { onConflict: onConflictTarget }
            );

          if (!error) {
            insertedCount += chunk.length;
            return;
          }

          if (chunk.length > 50) {
            for (let s = 0; s < chunk.length; s += 50) {
              await writeUpsertChunk(chunk.slice(s, s + 50));
            }
            return;
          }

          if (chunk.length > 1) {
            for (const single of chunk) {
              await writeUpsertChunk([single]);
            }
            return;
          }

          rowErrors.push({
            rowNumber: chunk[0].rowNumber,
            error: error?.message || 'Gagal menyimpan baris.',
          });
        };

        if (rowsToUpsert.length > 0) {
          await writeUpsertChunk(rowsToUpsert);
        }
      }

      return res.json({
        ok: rowErrors.length === 0,
        table: rawTable,
        branchId: targetBranch.id,
        insertedCount,
        failedCount: rowErrors.length,
        idMappings,
        rowErrors,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses batch impor.',
      });
    }
  });

  // ============================================================================
  // LAPORAN SEMUA CABANG (READ-ONLY, KHUSUS OWNER UTAMA)
  // ============================================================================
  const ownerConsolidatedCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();
  const OWNER_CONSOLIDATED_CACHE_TTL_MS = 45 * 1000;
  const OWNER_CONSOLIDATED_CACHE_MAX_ENTRIES = 100;

  app.get('/api/owner/consolidated-report', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true, requireOwner: true });
      if (!ctx) return;
      const { adminClient, callerProfile, tenant } = ctx;
      const tenantId = callerProfile.tenant_id as string;

      const rawStart = typeof req.query?.startDate === 'string' ? req.query.startDate.trim() : '';
      const rawEnd = typeof req.query?.endDate === 'string' ? req.query.endDate.trim() : '';
      const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
      const normalizeCalendarDate = (raw: string): string => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
        const parsed = new Date(`${raw}T00:00:00.000Z`);
        if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw) {
          return '';
        }
        return raw;
      };
      let startDate = normalizeCalendarDate(rawStart);
      let endDate = normalizeCalendarDate(rawEnd);
      if (startDate && endDate && startDate > endDate) {
        const tmp = startDate;
        startDate = endDate;
        endDate = tmp;
      }
      const hasStart = Boolean(startDate);
      const hasEnd = Boolean(endDate);

      // Hitung batas atas eksklusif (endDate + 1 hari) agar filter ISO string sargable pada indeks B-Tree
      const endExclusive = (() => {
        if (!hasEnd) return '';
        const d = new Date(`${endDate}T00:00:00.000Z`);
        if (Number.isNaN(d.getTime())) return '';
        d.setUTCDate(d.getUTCDate() + 1);
        return d.toISOString().slice(0, 10);
      })();

      const cacheKey = `${tenantId}::${startDate || 'ALL'}::${endDate || 'ALL'}`;
      const nowMs = Date.now();
      if (!forceRefresh) {
        const cached = ownerConsolidatedCache.get(cacheKey);
        if (cached && cached.expiresAt > nowMs) {
          return res.json({
            ...cached.payload,
            meta: {
              ...((cached.payload.meta as Record<string, unknown>) || {}),
              cached: true,
            },
          });
        }
        if (cached) {
          ownerConsolidatedCache.delete(cacheKey);
        }
      }

      type BranchAgg = {
        branchId: string;
        name: string;
        code: string;
        address: string;
        phone: string;
        isDefault: boolean;
        isActive: boolean;
        teamCount: number;
        customerCount: number;
        productCount: number;
        totalOrders: number;
        totalSales: number;
        totalPaid: number;
        totalReceivables: number;
        totalExpenses: number;
        netProfit: number;
        totalCashBalance: number | null;
        supplierDebt: number;
        manualBankDebt: number;
        totalDebt: number;
        unprocessedCount: number;
        inProductionCount: number;
        completedCount: number;
      };

      type RecentOrderItem = {
        id: string;
        branchId: string;
        branchName: string;
        customer: string;
        orderDate: string;
        totalPrice: number;
        paymentStatus: string;
        productionStatus: string;
      };

      const computeGrandTotals = (branchesSummary: BranchAgg[]) => {
        let hasAnyCashBalance = false;
        const reduced = branchesSummary.reduce(
          (acc, b) => {
            if (typeof b.totalCashBalance === 'number' && Number.isFinite(b.totalCashBalance)) {
              hasAnyCashBalance = true;
            }
            return {
              totalBranches: acc.totalBranches + 1,
              activeBranches: acc.activeBranches + (b.isActive ? 1 : 0),
              teamCount: acc.teamCount + b.teamCount,
              customerCount: acc.customerCount + b.customerCount,
              productCount: acc.productCount + b.productCount,
              totalOrders: acc.totalOrders + b.totalOrders,
              totalSales: acc.totalSales + b.totalSales,
              totalPaid: acc.totalPaid + b.totalPaid,
              totalReceivables: acc.totalReceivables + b.totalReceivables,
              totalExpenses: acc.totalExpenses + b.totalExpenses,
              netProfit: acc.netProfit + b.netProfit,
              totalCashBalance:
                acc.totalCashBalance +
                (typeof b.totalCashBalance === 'number' && Number.isFinite(b.totalCashBalance) ? b.totalCashBalance : 0),
              supplierDebt: acc.supplierDebt + b.supplierDebt,
              manualBankDebt: acc.manualBankDebt + b.manualBankDebt,
              totalDebt: acc.totalDebt + b.totalDebt,
              unprocessedCount: acc.unprocessedCount + b.unprocessedCount,
              inProductionCount: acc.inProductionCount + b.inProductionCount,
              completedCount: acc.completedCount + b.completedCount,
            };
          },
          {
            totalBranches: 0,
            activeBranches: 0,
            teamCount: 0,
            customerCount: 0,
            productCount: 0,
            totalOrders: 0,
            totalSales: 0,
            totalPaid: 0,
            totalReceivables: 0,
            totalExpenses: 0,
            netProfit: 0,
            totalCashBalance: 0,
            supplierDebt: 0,
            manualBankDebt: 0,
            totalDebt: 0,
            unprocessedCount: 0,
            inProductionCount: 0,
            completedCount: 0,
          }
        );
        return {
          ...reduced,
          totalCashBalance: hasAnyCashBalance ? reduced.totalCashBalance : null,
        };
      };

      // Hidrasi Kas Riil (via RPC 12 get_branch_cash_balances pakai JWT owner) & Hutang (fallback bila RPC 11 lama)
      const hydrateBranchCashAndDebts = async (
        branchesSummary: BranchAgg[],
        options: { needsDebts: boolean }
      ): Promise<void> => {
        if (branchesSummary.length === 0) return;
        const defaultBranchId =
          branchesSummary.find((b) => b.isDefault)?.branchId || branchesSummary[0]?.branchId || '';
        const byId = new Map<string, BranchAgg>();
        branchesSummary.forEach((b) => byId.set(b.branchId, b));

        const tasks: Promise<void>[] = [];

        // 1. Hidrasi saldo kas riil tiap cabang memakai RPC 12 (SECURITY INVOKER, patuh RLS owner)
        const authHeader = req.headers.authorization || '';
        const supabaseUrl = cleanEnvValue(process.env.SUPABASE_URL) || cleanEnvValue(process.env.VITE_SUPABASE_URL);
        const anonKey = cleanEnvValue(process.env.SUPABASE_ANON_KEY) || cleanEnvValue(process.env.VITE_SUPABASE_ANON_KEY);
        if (authHeader.startsWith('Bearer ') && supabaseUrl && anonKey) {
          const userScopedClient = createClient(supabaseUrl, anonKey, {
            auth: { autoRefreshToken: false, persistSession: false },
            global: { headers: { Authorization: authHeader } },
          });
          tasks.push(
            Promise.all(
              branchesSummary.map(async (b) => {
                try {
                  const cashRes = await userScopedClient.rpc('get_branch_cash_balances', {
                    p_branch_id: b.branchId,
                    p_as_of_date: null,
                  });
                  if (!cashRes.error && cashRes.data && typeof cashRes.data === 'object') {
                    const totalLiquid = Number((cashRes.data as any).totalStoreLiquidCash);
                    if (Number.isFinite(totalLiquid)) {
                      b.totalCashBalance = totalLiquid;
                    }
                  }
                } catch {
                  // RPC 12 belum terpasang — biarkan null secara aman
                }
              })
            ).then(() => undefined)
          );
        }

        // 2. Hidrasi hutang pemasok + hutang bank/manual jika belum tersedia dari RPC 11
        if (options.needsDebts) {
          tasks.push(
            (async () => {
              const [sbRes, debtRes] = await Promise.all([
                adminClient
                  .from('supplier_bills')
                  .select('branch_id, "totalAmount", payments')
                  .eq('tenant_id', tenantId),
                adminClient
                  .from('debts')
                  .select('branch_id, value')
                  .eq('tenant_id', tenantId),
              ]);
              if (!sbRes.error && Array.isArray(sbRes.data)) {
                for (const row of sbRes.data as Array<{
                  branch_id?: string | null;
                  totalAmount?: number | null;
                  payments?: Array<{ amount?: number | string | null }> | null;
                }>) {
                  const target = (row.branch_id && byId.get(row.branch_id)) || byId.get(defaultBranchId);
                  if (!target) continue;
                  const totalAmt = Number(row.totalAmount || 0) || 0;
                  const paidAmt = Array.isArray(row.payments)
                    ? row.payments.reduce((s, p) => s + (Number(p?.amount || 0) || 0), 0)
                    : 0;
                  const rem = Math.max(0, totalAmt - paidAmt);
                  target.supplierDebt += rem;
                }
              }
              if (!debtRes.error && Array.isArray(debtRes.data)) {
                for (const row of debtRes.data as Array<{
                  branch_id?: string | null;
                  value?: number | null;
                }>) {
                  const target = (row.branch_id && byId.get(row.branch_id)) || byId.get(defaultBranchId);
                  if (!target) continue;
                  target.manualBankDebt += Math.max(0, Number(row.value || 0) || 0);
                }
              }
              branchesSummary.forEach((b) => {
                b.totalDebt = b.supplierDebt + b.manualBankDebt;
              });
            })()
          );
        }

        if (tasks.length > 0) {
          await Promise.all(tasks);
        }
      };

      const storeInCache = (payload: Record<string, unknown>) => {
        if (ownerConsolidatedCache.size >= OWNER_CONSOLIDATED_CACHE_MAX_ENTRIES) {
          const oldestKey = ownerConsolidatedCache.keys().next().value;
          if (oldestKey !== undefined) ownerConsolidatedCache.delete(oldestKey);
        }
        ownerConsolidatedCache.set(cacheKey, {
          expiresAt: Date.now() + OWNER_CONSOLIDATED_CACHE_TTL_MS,
          payload,
        });
      };

      // Jalur Utama (Fase 4): 1 round-trip agregasi SQL langsung di PostgreSQL (tanpa batas 20.000 baris)
      const rpcRes = await adminClient.rpc('get_owner_consolidated_report', {
        p_tenant_id: tenantId,
        p_start_date: hasStart ? startDate : null,
        p_end_date: hasEnd ? endDate : null,
      });

      if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object') {
        const rpcData = rpcRes.data as { branches?: unknown[]; recentOrders?: unknown[] };
        const rawBranches = Array.isArray(rpcData.branches) ? rpcData.branches : [];
        const rpcIncludesDebts = rawBranches.length > 0 && rawBranches.every((raw: any) => typeof raw?.totalDebt === 'number');
        const branchesSummary: BranchAgg[] = rawBranches.map((raw: any) => {
          const totalSales = Number(raw?.totalSales || 0) || 0;
          const totalExpenses = Number(raw?.totalExpenses || 0) || 0;
          const supplierDebt = Number(raw?.supplierDebt || 0) || 0;
          const manualBankDebt = Number(raw?.manualBankDebt || 0) || 0;
          return {
            branchId: String(raw?.branchId || ''),
            name: String(raw?.name || ''),
            code: String(raw?.code || ''),
            address: String(raw?.address || ''),
            phone: String(raw?.phone || ''),
            isDefault: Boolean(raw?.isDefault),
            isActive: Boolean(raw?.isActive),
            teamCount: Number(raw?.teamCount || 0) || 0,
            customerCount: Number(raw?.customerCount || 0) || 0,
            productCount: Number(raw?.productCount || 0) || 0,
            totalOrders: Number(raw?.totalOrders || 0) || 0,
            totalSales,
            totalPaid: Number(raw?.totalPaid || 0) || 0,
            totalReceivables: Number(raw?.totalReceivables || 0) || 0,
            totalExpenses,
            netProfit: totalSales - totalExpenses,
            totalCashBalance: null,
            supplierDebt,
            manualBankDebt,
            totalDebt: Number(raw?.totalDebt ?? supplierDebt + manualBankDebt) || 0,
            unprocessedCount: Number(raw?.unprocessedCount || 0) || 0,
            inProductionCount: Number(raw?.inProductionCount || 0) || 0,
            completedCount: Number(raw?.completedCount || 0) || 0,
          };
        });

        await hydrateBranchCashAndDebts(branchesSummary, { needsDebts: !rpcIncludesDebts });

        const recentOrders: RecentOrderItem[] = Array.isArray(rpcData.recentOrders)
          ? rpcData.recentOrders.slice(0, 20).map((raw: any) => ({
              id: String(raw?.id || ''),
              branchId: String(raw?.branchId || ''),
              branchName: String(raw?.branchName || 'Cabang Utama'),
              customer: String(raw?.customer || 'Pelanggan'),
              orderDate: String(raw?.orderDate || ''),
              totalPrice: Number(raw?.totalPrice || 0) || 0,
              paymentStatus: String(raw?.paymentStatus || 'Belum Diproses'),
              productionStatus: String(raw?.productionStatus || 'Belum Diproses'),
            }))
          : [];

        const payload = {
          ok: true,
          tenantName: tenant.name,
          period: {
            startDate: hasStart ? startDate : null,
            endDate: hasEnd ? endDate : null,
          },
          grandTotals: computeGrandTotals(branchesSummary),
          branches: branchesSummary,
          recentOrders,
          meta: {
            engine: 'rpc',
            cached: false,
            truncated: false,
          },
        };
        storeInCache(payload);
        return res.json(payload);
      }

      // Jalur Fallback Teroptimasi (bila SQL Migrasi 11 belum dijalankan di Supabase):
      // Mendorong filter tanggal langsung ke PostgreSQL, count head-only untuk master data,
      // dan hidrasi receivables berdasar order ID secara bertahap (chunk 200).
      const MAX_FALLBACK_ROWS = 50000;
      let isFallbackTruncated = false;

      const fetchFilteredTenantRows = async <T,>(
        table: string,
        selectCols: string,
        applyFilter?: (q: any) => any
      ): Promise<T[]> => {
        const rows: T[] = [];
        const pageSize = 1000;
        let from = 0;
        while (from < MAX_FALLBACK_ROWS) {
          let query: any = adminClient
            .from(table)
            .select(selectCols)
            .eq('tenant_id', tenantId);
          if (applyFilter) {
            query = applyFilter(query);
          }
          const { data, error } = await query.range(from, from + pageSize - 1);
          if (error || !Array.isArray(data) || data.length === 0) break;
          rows.push(...(data as T[]));
          if (data.length < pageSize) break;
          from += pageSize;
          if (from >= MAX_FALLBACK_ROWS) {
            isFallbackTruncated = true;
          }
        }
        return rows;
      };

      const [branchesRes, orders, expenses] = await Promise.all([
        adminClient
          .from('branches')
          .select('id, name, code, address, phone, is_default, is_active')
          .eq('tenant_id', tenantId)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true }),
        fetchFilteredTenantRows<{
          id: string;
          branch_id?: string | null;
          customer?: string | null;
          orderDate?: string | null;
          totalPrice?: number | null;
        }>('orders', 'id, branch_id, customer, "orderDate", "totalPrice"', (q) => {
          let next = q;
          if (hasStart) next = next.gte('orderDate', startDate);
          if (endExclusive) next = next.lt('orderDate', endExclusive);
          return next.order('orderDate', { ascending: false });
        }),
        fetchFilteredTenantRows<{
          id: number;
          branch_id?: string | null;
          date?: string | null;
          amount?: number | null;
          category?: string | null;
        }>('expenses', 'id, branch_id, date, amount, category', (q) => {
          let next = q;
          if (hasStart) next = next.gte('date', startDate);
          if (endExclusive) next = next.lt('date', endExclusive);
          return next;
        }),
      ]);

      const branchList = branchesRes.data || [];
      const defaultBranchId = branchList.find((b) => b.is_default)?.id || branchList[0]?.id || 'default';

      const aggMap = new Map<string, BranchAgg>();
      for (const b of branchList) {
        aggMap.set(b.id, {
          branchId: b.id,
          name: b.name,
          code: b.code,
          address: b.address || '',
          phone: b.phone || '',
          isDefault: Boolean(b.is_default),
          isActive: Boolean(b.is_active),
          teamCount: 0,
          customerCount: 0,
          productCount: 0,
          totalOrders: 0,
          totalSales: 0,
          totalPaid: 0,
          totalReceivables: 0,
          totalExpenses: 0,
          netProfit: 0,
          totalCashBalance: null,
          supplierDebt: 0,
          manualBankDebt: 0,
          totalDebt: 0,
          unprocessedCount: 0,
          inProductionCount: 0,
          completedCount: 0,
        });
      }

      const resolveAgg = (branchId?: string | null): BranchAgg | undefined => {
        if (branchId && aggMap.has(branchId)) return aggMap.get(branchId);
        return aggMap.get(defaultBranchId);
      };

      // Hitung jumlah tim, pelanggan, dan produk per cabang dengan count head-only (tanpa transfer payload baris)
      const countPerBranch = async (
        table: 'profiles' | 'customers' | 'products',
        targetField: 'teamCount' | 'customerCount' | 'productCount'
      ) => {
        const [perBranchCounts, nullBranchRes] = await Promise.all([
          Promise.all(
            branchList.map(async (b) => {
              const { count } = await adminClient
                .from(table)
                .select('id', { count: 'exact', head: true })
                .eq('tenant_id', tenantId)
                .eq('branch_id', b.id);
              return { branchId: b.id, count: count || 0 };
            })
          ),
          adminClient
            .from(table)
            .select('id', { count: 'exact', head: true })
            .eq('tenant_id', tenantId)
            .is('branch_id', null),
        ]);
        for (const item of perBranchCounts) {
          const agg = aggMap.get(item.branchId);
          if (agg) agg[targetField] += item.count;
        }
        const defaultAgg = aggMap.get(defaultBranchId);
        if (defaultAgg && (nullBranchRes.count || 0) > 0) {
          defaultAgg[targetField] += nullBranchRes.count || 0;
        }
      };

      // Hidrasi receivables hanya untuk order ID pada periode terpilih secara bertahap (chunk 200)
      type FallbackReceivable = {
        id: string;
        amount?: number | null;
        discount?: number | null;
        payments?: Array<{ amount?: number | string | null }> | null;
        paymentStatus?: string | null;
        productionStatus?: string | null;
      };
      const receivableById = new Map<string, FallbackReceivable>();
      const orderIds = Array.from(new Set(orders.map((o) => o.id).filter(Boolean)));
      const hydrateReceivables = async () => {
        const chunkSize = 200;
        const concurrency = 4;
        const chunks: string[][] = [];
        for (let i = 0; i < orderIds.length; i += chunkSize) {
          chunks.push(orderIds.slice(i, i + chunkSize));
        }
        for (let i = 0; i < chunks.length; i += concurrency) {
          const sliceGroup = chunks.slice(i, i + concurrency);
          const results = await Promise.all(
            sliceGroup.map((ids) =>
              adminClient
                .from('receivables')
                .select('id, amount, discount, payments, "paymentStatus", "productionStatus"')
                .eq('tenant_id', tenantId)
                .in('id', ids)
            )
          );
          for (const r of results) {
            if (!r.error && Array.isArray(r.data)) {
              for (const row of r.data as FallbackReceivable[]) {
                receivableById.set(row.id, row);
              }
            }
          }
        }
      };

      await Promise.all([
        countPerBranch('profiles', 'teamCount'),
        countPerBranch('customers', 'customerCount'),
        countPerBranch('products', 'productCount'),
        hydrateReceivables(),
      ]);

      const recentOrders: RecentOrderItem[] = [];

      for (const o of orders) {
        const agg = resolveAgg(o.branch_id);
        if (!agg) continue;

        const rec = receivableById.get(o.id);
        const grossTotal = Number(rec?.amount ?? o.totalPrice ?? 0) || 0;
        const discount = Math.max(0, Number(rec?.discount ?? 0) || 0);
        const orderTotal = Math.max(0, grossTotal - discount);
        const paid = Array.isArray(rec?.payments)
          ? rec.payments.reduce((sum, p) => sum + (Number(p?.amount ?? 0) || 0), 0)
          : 0;
        const remaining = Math.max(0, orderTotal - paid);
        const prodStatus = String(rec?.productionStatus || 'Belum Diproses');
        const payStatus = rec
          ? String(rec.paymentStatus || (remaining <= 0 ? 'Lunas' : 'Belum Lunas'))
          : 'Belum Diproses';

        agg.totalOrders += 1;
        agg.totalSales += orderTotal;
        agg.totalPaid += paid;
        agg.totalReceivables += remaining;

        if (!rec || prodStatus === 'Belum Diproses') {
          agg.unprocessedCount += 1;
        } else if (prodStatus === 'Telah Dikirim' || prodStatus === 'Data Lama') {
          agg.completedCount += 1;
        } else {
          agg.inProductionCount += 1;
        }

        if (recentOrders.length < 20) {
          recentOrders.push({
            id: o.id,
            branchId: agg.branchId,
            branchName: agg.name,
            customer: String(o.customer || 'Pelanggan'),
            orderDate: String(o.orderDate || ''),
            totalPrice: orderTotal,
            paymentStatus: payStatus,
            productionStatus: prodStatus,
          });
        }
      }

      for (const ex of expenses) {
        if (ex.category === 'Investasi Aset (CapEx)') continue;
        const agg = resolveAgg(ex.branch_id);
        if (!agg) continue;
        agg.totalExpenses += Number(ex.amount || 0) || 0;
      }

      const branchesSummary = Array.from(aggMap.values()).map((a) => ({
        ...a,
        netProfit: a.totalSales - a.totalExpenses,
      }));

      await hydrateBranchCashAndDebts(branchesSummary, { needsDebts: true });

      const payload = {
        ok: true,
        tenantName: tenant.name,
        period: {
          startDate: hasStart ? startDate : null,
          endDate: hasEnd ? endDate : null,
        },
        grandTotals: computeGrandTotals(branchesSummary),
        branches: branchesSummary,
        recentOrders,
        meta: {
          engine: 'fallback',
          cached: false,
          truncated: isFallbackTruncated,
        },
      };
      storeInCache(payload);
      return res.json(payload);
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat laporan gabungan semua cabang.',
      });
    }
  });

  // ============================================================================
  // TENANT ADD-ON STATUS & ARTIFICIAL INTELLIGENCE ASSISTANT SETTINGS
  // ============================================================================
  const TENANT_ADDONS_STATUS_CACHE_TTL_MS = 60_000;
  const TENANT_ADDONS_STATUS_CACHE_MAX_ENTRIES = 500;
  type TenantAddonsStatusCacheEntry = {
    windowKey: string;
    checkedAt: number;
    version: string;
    etag: string;
    payload: {
      ok: true;
      version: string;
      etag: string;
      checkedAt: string;
      addonsSchemaNotReady: boolean;
      tenantStatus: string;
      tenantExpiry: string | null;
      tenantActive: boolean;
      tenantRemainingDays: number | null;
      addons: Record<
        string,
        {
          canAccess?: boolean;
          isEnabled?: boolean;
          revokedByDeveloper?: boolean;
          disabledByOwner?: boolean;
          startsAt?: string | null;
          expiresAt?: string | null;
          effectiveExpiry?: string | null;
          lockReason?: string | null;
        }
      >;
    };
  };
  const tenantAddonsStatusCache = new Map<string, TenantAddonsStatusCacheEntry>();

  const clearTenantAddonsStatusCache = (tenantId?: string) => {
    if (!tenantId) {
      tenantAddonsStatusCache.clear();
      return;
    }
    tenantAddonsStatusCache.delete(tenantId);
  };

  const buildTenantAddonsWindowKey = (tenantSnapshot: {
    id: string;
    plan?: string | null;
    status?: string | null;
    trial_ends_at?: string | null;
    current_period_end?: string | null;
  }) =>
    [
      tenantSnapshot.id,
      String(tenantSnapshot.plan || '').trim().toLowerCase(),
      String(tenantSnapshot.status || '').trim().toLowerCase(),
      String(tenantSnapshot.trial_ends_at ?? ''),
      String(tenantSnapshot.current_period_end ?? ''),
    ].join('|');

  const isCachedAddonsMapPastExpiry = (
    addons: Record<string, { canAccess?: boolean; effectiveExpiry?: string | null; expiresAt?: string | null }>,
    nowMs: number
  ): boolean => {
    for (const entry of Object.values(addons)) {
      if (!entry?.canAccess) continue;
      const rawExpiry = entry.effectiveExpiry || entry.expiresAt;
      if (!rawExpiry) continue;
      const expiryMs = Date.parse(rawExpiry);
      if (Number.isFinite(expiryMs) && expiryMs <= nowMs) {
        return true;
      }
    }
    return false;
  };

  const computeTenantAddonsVersionAndEtag = (params: {
    windowKey: string;
    addonsSchemaNotReady: boolean;
    globalKillSwitch: boolean;
    globalKillSwitchReason: string;
    records: Record<string, { updatedAt?: string | null; isEnabled?: boolean; revokedByDeveloper?: boolean; disabledByOwner?: boolean; startsAt?: string | null; expiresAt?: string | null }>;
    accessMap: Record<string, { canAccess?: boolean; lockReason?: string | null; effectiveExpiry?: string | null }>;
  }): { version: string; etag: string } => {
    const orderedCodes = ['ai_assistant', 'online_order', 'midtrans_gateway', 'online_store'];
    const parts = [
      params.windowKey,
      params.addonsSchemaNotReady ? 'schema0' : 'schema1',
      params.globalKillSwitch ? 'ks1' : 'ks0',
      params.globalKillSwitchReason || '',
    ];
    for (const code of orderedCodes) {
      const rec = params.records[code];
      const acc = params.accessMap[code];
      parts.push(
        [
          code,
          acc?.canAccess ? '1' : '0',
          rec?.isEnabled ? '1' : '0',
          rec?.revokedByDeveloper ? '1' : '0',
          rec?.disabledByOwner ? '1' : '0',
          rec?.startsAt || '',
          rec?.expiresAt || '',
          acc?.effectiveExpiry || '',
          acc?.lockReason || '',
          rec?.updatedAt || '',
        ].join(':')
      );
    }
    const digest = crypto.createHash('sha1').update(parts.join('||')).digest('hex').slice(0, 16);
    return {
      version: digest,
      etag: `W/"addons-${digest}"`,
    };
  };

  const doesIfNoneMatchHit = (ifNoneMatchHeader: string | undefined, targetEtag: string): boolean => {
    if (!ifNoneMatchHeader) return false;
    const normalizeTag = (raw: string) => raw.trim().replace(/^W\//i, '');
    const normalizedTarget = normalizeTag(targetEtag);
    return ifNoneMatchHeader
      .split(',')
      .map((part) => part.trim())
      .some((part) => part === '*' || normalizeTag(part) === normalizedTarget);
  };

  const loadAndCacheTenantAddonsSnapshot = async (params: {
    adminClient: SupabaseClient;
    tenantSnapshot: {
      id: string;
      plan?: string | null;
      status?: string | null;
      trial_ends_at?: string | null;
      current_period_end?: string | null;
    };
    forceFresh?: boolean;
  }): Promise<TenantAddonsStatusCacheEntry> => {
    const windowKey = buildTenantAddonsWindowKey(params.tenantSnapshot);
    const nowMs = Date.now();

    if (!params.forceFresh) {
      const cached = tenantAddonsStatusCache.get(params.tenantSnapshot.id);
      if (
        cached &&
        cached.windowKey === windowKey &&
        nowMs - cached.checkedAt < TENANT_ADDONS_STATUS_CACHE_TTL_MS &&
        !isCachedAddonsMapPastExpiry(cached.payload.addons, nowMs)
      ) {
        return cached;
      }
    }

    const tenantWindow = resolveTenantSubscriptionWindow(params.tenantSnapshot);
    const addonsBundle = await loadTenantEffectiveAddonsBundle({
      adminClient: params.adminClient,
      tenant: params.tenantSnapshot,
      bypassPlatformConfigCache: Boolean(params.forceFresh),
    });

    const { version, etag } = computeTenantAddonsVersionAndEtag({
      windowKey,
      addonsSchemaNotReady: addonsBundle.addonsSchemaNotReady,
      globalKillSwitch: addonsBundle.platformConfig.globalKillSwitch,
      globalKillSwitchReason: addonsBundle.platformConfig.globalKillSwitchReason,
      records: addonsBundle.records,
      accessMap: addonsBundle.accessMap,
    });

    const checkedAtIso = new Date(nowMs).toISOString();
    const entry: TenantAddonsStatusCacheEntry = {
      windowKey,
      checkedAt: nowMs,
      version,
      etag,
      payload: {
        ok: true,
        version,
        etag,
        checkedAt: checkedAtIso,
        addonsSchemaNotReady: addonsBundle.addonsSchemaNotReady,
        tenantStatus: tenantWindow.statusNormalized,
        tenantExpiry: tenantWindow.tenantExpiry,
        tenantActive: tenantWindow.tenantActive,
        tenantRemainingDays: tenantWindow.remainingDays,
        addons: addonsBundle.accessMap,
      },
    };

    if (tenantAddonsStatusCache.size >= TENANT_ADDONS_STATUS_CACHE_MAX_ENTRIES) {
      const oldestKey = tenantAddonsStatusCache.keys().next().value;
      if (oldestKey) tenantAddonsStatusCache.delete(oldestKey);
    }
    tenantAddonsStatusCache.set(params.tenantSnapshot.id, entry);

    if (addonsBundle.accessMap.online_store) {
      primeTenantOnlineStoreAccessCache(
        params.tenantSnapshot,
        addonsBundle.accessMap.online_store,
        addonsBundle.addonsSchemaNotReady
      );
    }

    return entry;
  };

  app.get('/api/tenant/addons/status', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const forceFresh = req.query?.fresh === '1' || req.query?.fresh === 'true';
      const tenantSnapshot = {
        id: ctx.tenant.id,
        plan: ctx.tenant.plan,
        status: ctx.tenant.status,
        trial_ends_at: ctx.tenant.trial_ends_at ?? null,
        current_period_end: ctx.tenant.current_period_end ?? null,
      };

      const entry = await loadAndCacheTenantAddonsSnapshot({
        adminClient: ctx.adminClient,
        tenantSnapshot,
        forceFresh,
      });

      res.setHeader('ETag', entry.etag);
      res.setHeader('Cache-Control', 'private, no-cache');

      const ifNoneMatch =
        typeof req.headers['if-none-match'] === 'string'
          ? req.headers['if-none-match']
          : undefined;
      if (!forceFresh && doesIfNoneMatchHit(ifNoneMatch, entry.etag)) {
        return res.status(304).end();
      }

      return res.json(entry.payload);
    } catch (err: unknown) {
      return res.status(500).json({
        error:
          err instanceof Error ? err.message : 'Gagal memuat status Add-on tenant.',
      });
    }
  });

  // ============================================================================
  // TENANT MIDTRANS PAYMENT GATEWAY CONFIG (FASE B — STRICT OWNER-ONLY)
  // Terpisah total dari Midtrans SaaS Billing (MIDTRANS_SERVER_KEY)
  // ============================================================================
  app.get('/api/tenant/midtrans/config', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, {
        allowSuspended: true,
        requireOwner: true,
        strictOwnerOnly: true,
      });
      if (!ctx) return;

      const payload = await getOwnerMidtransGatewayConfig({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
      });
      return res.json(payload);
    } catch (err: unknown) {
      console.error('[GET /api/tenant/midtrans/config] error:', err);
      return res.status(500).json({
        error: 'Gagal memuat konfigurasi Midtrans saat ini. Silakan coba beberapa saat lagi.',
      });
    }
  });

  app.put('/api/tenant/midtrans/config', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, {
        allowSuspended: false,
        requireOwner: true,
        strictOwnerOnly: true,
      });
      if (!ctx) return;

      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

      const saveRes = await saveOwnerMidtransGatewayConfig({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        actorUserId: ctx.callerUser.id,
        actorEmail: ctx.callerUser.email || ctx.callerProfile.name || 'owner',
        input: {
          environment: body.environment,
          merchantId: body.merchantId,
          clientKey: body.clientKey,
          serverKey: body.serverKey,
          isEnabledByOwner: body.isEnabledByOwner,
          allowedPaymentMethods: body.allowedPaymentMethods,
          feeConfig: body.feeConfig,
        },
      });

      if (saveRes.ok === false) {
        return res.status(saveRes.status).json({ error: saveRes.error });
      }

      return res.json(saveRes);
    } catch (err: unknown) {
      console.error('[PUT /api/tenant/midtrans/config] error:', err);
      return res.status(500).json({
        error: 'Gagal menyimpan konfigurasi Midtrans saat ini. Silakan coba beberapa saat lagi.',
      });
    }
  });

  app.post('/api/tenant/midtrans/toggle', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, {
        allowSuspended: false,
        requireOwner: true,
        strictOwnerOnly: true,
      });
      if (!ctx) return;

      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      if (typeof body.isEnabledByOwner !== 'boolean') {
        return res.status(400).json({ error: 'Pilihan status aktif Midtrans tidak valid.' });
      }

      const toggleRes = await toggleOwnerMidtransGateway({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        actorUserId: ctx.callerUser.id,
        actorEmail: ctx.callerUser.email || ctx.callerProfile.name || 'owner',
        isEnabledByOwner: body.isEnabledByOwner,
      });

      if (toggleRes.ok === false) {
        return res.status(toggleRes.status).json({ error: toggleRes.error });
      }

      return res.json(toggleRes);
    } catch (err: unknown) {
      console.error('[POST /api/tenant/midtrans/toggle] error:', err);
      return res.status(500).json({
        error: 'Gagal memperbarui status aktif Midtrans saat ini. Silakan coba beberapa saat lagi.',
      });
    }
  });

  app.post('/api/tenant/midtrans/test-connection', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, {
        allowSuspended: false,
        requireOwner: true,
        strictOwnerOnly: true,
      });
      if (!ctx) return;

      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

      const testRes = await runOwnerMidtransConnectionTest({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        actorUserId: ctx.callerUser.id,
        actorEmail: ctx.callerUser.email || ctx.callerProfile.name || 'owner',
        input: {
          environment: body.environment,
          merchantId: body.merchantId,
          clientKey: body.clientKey,
          serverKey: body.serverKey,
        },
      });

      if (testRes.ok === false) {
        return res.status(testRes.status).json({ error: testRes.error });
      }

      return res.json(testRes);
    } catch (err: unknown) {
      console.error('[POST /api/tenant/midtrans/test-connection] error:', err);
      return res.status(500).json({
        error: 'Gagal menguji koneksi Midtrans saat ini. Silakan coba beberapa saat lagi.',
      });
    }
  });

  // ============================================================================
  // TENANT ADD-ON OWNER SELF-TOGGLE & ONLINE STORE MANAGEMENT
  // ============================================================================
  app.post('/api/tenant/addons/:addonCode/owner-toggle', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, {
        allowSuspended: false,
        requireOwner: true,
        strictOwnerOnly: true,
      });
      if (!ctx) return;

      const rawCode = String(req.params?.addonCode || '').trim().toLowerCase();
      if (!isValidAddonCode(rawCode)) {
        return res.status(400).json({ error: 'Kode add-on tidak valid.' });
      }

      const enabled =
        typeof req.body?.enabled === 'boolean'
          ? req.body.enabled
          : typeof req.body?.isOwnerEnabled === 'boolean'
            ? req.body.isOwnerEnabled
            : false;

      const tenantSnapshot = {
        id: ctx.tenant.id,
        plan: ctx.tenant.plan,
        status: ctx.tenant.status,
        trial_ends_at: ctx.tenant.trial_ends_at ?? null,
        current_period_end: ctx.tenant.current_period_end ?? null,
      };

      // Validasi kondisi otoritatif sebelum toggle: tidak boleh mengaktifkan add-on yang belum aktif / dicabut Developer
      const { data: existingRow, error: readErr } = await ctx.adminClient
        .from('tenant_addons')
        .select('id, is_enabled, revoked_by_developer, disabled_by_owner')
        .eq('tenant_id', ctx.tenant.id)
        .eq('addon_code', rawCode)
        .maybeSingle();

      if (readErr) {
        return res.status(500).json({ error: readErr.message || 'Gagal memeriksa status add-on.' });
      }

      if (!existingRow || !existingRow.is_enabled || existingRow.revoked_by_developer) {
        clearTenantAddonsStatusCache(ctx.tenant.id);
        if (rawCode === 'online_store') {
          clearTenantOnlineStoreAccessCache(ctx.tenant.id);
        }
        const latestSnapshot = await loadAndCacheTenantAddonsSnapshot({
          adminClient: ctx.adminClient,
          tenantSnapshot,
          forceFresh: true,
        }).catch(() => null);
        return res.status(403).json({
          error: existingRow?.revoked_by_developer
            ? 'Add-on ini sedang dicabut oleh Developer sehingga saklar Owner tidak dapat diubah.'
            : 'Add-on ini belum diaktifkan oleh Developer pada akun toko Anda.',
          ...(latestSnapshot
            ? {
                addons: latestSnapshot.payload.addons,
                access: latestSnapshot.payload.addons[rawCode] || null,
                version: latestSnapshot.version,
                etag: latestSnapshot.etag,
                checkedAt: latestSnapshot.payload.checkedAt,
              }
            : {}),
        });
      }

      const { error: updateErr } = await ctx.adminClient
        .from('tenant_addons')
        .update({
          disabled_by_owner: !enabled,
          updated_by_email: ctx.callerUser.email || null,
          updated_at: new Date().toISOString(),
        })
        .eq('tenant_id', ctx.tenant.id)
        .eq('addon_code', rawCode);

      if (updateErr) {
        return res.status(500).json({ error: updateErr.message || 'Gagal memperbarui status add-on.' });
      }

      clearTenantAddonsStatusCache(ctx.tenant.id);
      if (rawCode === 'online_store') {
        clearTenantOnlineStoreAccessCache(ctx.tenant.id);
      }

      const freshSnapshot = await loadAndCacheTenantAddonsSnapshot({
        adminClient: ctx.adminClient,
        tenantSnapshot,
        forceFresh: true,
      });

      res.setHeader('ETag', freshSnapshot.etag);
      res.setHeader('Cache-Control', 'private, no-cache');
      return res.json({
        ok: true,
        addonCode: rawCode,
        disabledByOwner: !enabled,
        access: freshSnapshot.payload.addons[rawCode] || null,
        addons: freshSnapshot.payload.addons,
        version: freshSnapshot.version,
        etag: freshSnapshot.etag,
        checkedAt: freshSnapshot.payload.checkedAt,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui status add-on.',
      });
    }
  });

  app.get('/api/tenant/online-store/config', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;

      const forceFresh = req.query?.fresh === '1' || req.query?.fresh === 'true';
      const bundle = await getTenantOnlineStoreBundle({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          name: ctx.tenant.name,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        fresh: forceFresh,
      });

      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ok: true, ...bundle });
    } catch (err: unknown) {
      console.error('[GET /api/tenant/online-store/config] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat konfigurasi Online Store.',
      });
    }
  });

  app.post('/api/tenant/online-store/initialize', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false });
      if (!ctx) return;

      const targetBranchId =
        typeof req.body?.targetBranchId === 'string' ? req.body.targetBranchId.trim() : null;

      const initRes = await initializeTenantOnlineStore({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          name: ctx.tenant.name,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        targetBranchId,
        actorUserId: ctx.callerUser.id,
        actorEmail: ctx.callerUser.email || '',
      });

      if (initRes.ok === false) {
        return res.status(initRes.status).json({ error: initRes.error });
      }
      return res.status(initRes.created ? 201 : 200).json(initRes);
    } catch (err: unknown) {
      console.error('[POST /api/tenant/online-store/initialize] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal membuat toko online.',
      });
    }
  });

  app.put('/api/tenant/online-store/config', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false });
      if (!ctx) return;

      const patch =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

      const saveRes = await saveTenantOnlineStoreConfig({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          name: ctx.tenant.name,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        patch,
        actorUserId: ctx.callerUser.id,
        actorEmail: ctx.callerUser.email || '',
      });

      if (saveRes.ok === false) {
        return res.status(saveRes.status).json({ error: saveRes.error });
      }
      return res.json(saveRes);
    } catch (err: unknown) {
      console.error('[PUT /api/tenant/online-store/config] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan toko online.',
      });
    }
  });

  app.post('/api/tenant/online-store/assets/upload', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false });
      if (!ctx) return;

      const rawKind = String(req.body?.assetKind ?? req.body?.assetType ?? '').trim().toLowerCase();
      if (
        rawKind !== 'logo' &&
        rawKind !== 'banner' &&
        rawKind !== 'product' &&
        rawKind !== 'card_front' &&
        rawKind !== 'card_back'
      ) {
        return res.status(400).json({
          error: 'Jenis aset tidak valid (gunakan logo, banner, product, card_front, atau card_back).',
        });
      }
      const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
      if (!dataUrl) {
        return res.status(400).json({ error: 'Data gambar tidak ditemukan. Silakan pilih file PNG, JPG, atau WebP.' });
      }
      const productId =
        req.body?.productId !== undefined && req.body?.productId !== null
          ? Number(req.body.productId)
          : null;

      const uploadRes = await uploadTenantOnlineStoreAsset({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        assetKind: rawKind,
        dataUrl,
        productId,
      });

      if (uploadRes.ok === false) {
        return res.status(uploadRes.status).json({ error: uploadRes.error });
      }
      return res.json(uploadRes);
    } catch (err: unknown) {
      console.error('[POST /api/tenant/online-store/assets/upload] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal mengunggah gambar toko online.',
      });
    }
  });

  app.get('/api/tenant/online-store/member-card-config', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;

      const cardRes = await getTenantOnlineStoreMemberCardConfig({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
      });

      res.setHeader('Cache-Control', 'no-store');
      if (cardRes.ok === false) {
        return res.status(cardRes.status).json({ error: cardRes.error });
      }
      return res.json(cardRes);
    } catch (err: unknown) {
      console.error('[GET /api/tenant/online-store/member-card-config] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat konfigurasi kartu member.',
      });
    }
  });

  app.put('/api/tenant/online-store/member-card-config', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false });
      if (!ctx) return;

      const patch = req.body && typeof req.body === 'object' ? req.body : {};
      const saveRes = await saveTenantOnlineStoreMemberCardConfig({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        patch,
        actorEmail: ctx.callerUser.email || '',
      });

      res.setHeader('Cache-Control', 'no-store');
      if (saveRes.ok === false) {
        return res.status(saveRes.status).json({ error: saveRes.error });
      }
      return res.json(saveRes);
    } catch (err: unknown) {
      console.error('[PUT /api/tenant/online-store/member-card-config] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi kartu member.',
      });
    }
  });

  app.get('/api/tenant/online-store/assets', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;

      const listRes = await listTenantOnlineStoreAssets({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
      });

      if (listRes.ok === false) {
        return res.status(listRes.status).json({ error: listRes.error });
      }
      res.setHeader('Cache-Control', 'no-store');
      return res.json(listRes);
    } catch (err: unknown) {
      console.error('[GET /api/tenant/online-store/assets] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat daftar aset gambar toko online.',
      });
    }
  });

  app.delete('/api/tenant/online-store/assets', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false });
      if (!ctx) return;

      const storagePath =
        typeof req.body?.storagePath === 'string'
          ? req.body.storagePath.trim()
          : typeof req.query?.storagePath === 'string'
            ? req.query.storagePath.trim()
            : '';

      if (!storagePath) {
        return res.status(400).json({ error: 'Path file storage wajib diisi.' });
      }

      const delRes = await deleteTenantOnlineStoreAsset({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        storagePath,
      });

      if (delRes.ok === false) {
        return res.status(delRes.status).json({ error: delRes.error });
      }
      return res.json(delRes);
    } catch (err: unknown) {
      console.error('[DELETE /api/tenant/online-store/assets] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus file dari storage.',
      });
    }
  });

  app.get('/api/tenant/online-store/summary', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const requestedBranch =
        typeof req.query?.branchId === 'string' && UUID_REGEX.test(req.query.branchId.trim())
          ? req.query.branchId.trim()
          : null;
      const effectiveBranchId = ctx.isOwner
        ? requestedBranch
        : ctx.callerProfile.branch_id || null;

      const forceFresh = req.query?.fresh === '1' || req.query?.fresh === 'true';
      const bundle = await getTenantOnlineStoreBundle({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          name: ctx.tenant.name,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        branchId: effectiveBranchId,
        includeTemplatesAndBranches: false,
        fresh: forceFresh,
      });

      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        ok: true,
        schemaNotReady: bundle.schemaNotReady,
        addonAccess: bundle.addonAccess,
        store: bundle.store
          ? {
              id: bundle.store.id,
              slug: bundle.store.slug,
              storeDisplayName: bundle.store.storeDisplayName,
              targetBranchId: bundle.store.targetBranchId,
              isPublished: bundle.store.isPublished,
              isOpen: bundle.store.isOpen,
              customerAccountsEnabled: bundle.store.customerAccountsEnabled,
              whatsappNumber: bundle.store.whatsappNumber,
              logoUrl: bundle.store.logoUrl,
            }
          : null,
        publishedProductCount: bundle.publishedProductCount,
        pendingOrdersCount: bundle.pendingOrdersCount,
        paidUnconfirmedCount: bundle.paidUnconfirmedCount,
        pendingCustomerAccountsCount: bundle.pendingCustomerAccountsCount,
      });
    } catch (err: unknown) {
      console.error('[GET /api/tenant/online-store/summary] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat ringkasan Online Store.',
      });
    }
  });

  app.get('/api/tenant/online-store/products', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;

      const listRes = await listTenantOnlineStoreProducts({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
      });

      if (listRes.ok === false) {
        return res.status(listRes.status).json({ error: listRes.error });
      }
      return res.json(listRes);
    } catch (err: unknown) {
      console.error('[GET /api/tenant/online-store/products] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat daftar katalog produk publik.',
      });
    }
  });

  app.put('/api/tenant/online-store/products', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false });
      if (!ctx) return;

      const items = Array.isArray(req.body?.items)
        ? (req.body.items as Array<Record<string, unknown>>)
        : [];

      const saveRes = await saveTenantOnlineStoreProductsBatch({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        items,
      });

      if (saveRes.ok === false) {
        return res.status(saveRes.status).json({ error: saveRes.error });
      }
      return res.json(saveRes);
    } catch (err: unknown) {
      console.error('[PUT /api/tenant/online-store/products] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan kurasi produk publik.',
      });
    }
  });

  // Backup & Restore JSON Khusus Online Store (Terisolasi dari Restore POS & Aplikasi Lama)
  app.get('/api/tenant/online-store/backup/export', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;

      const exportRes = await exportTenantOnlineStoreBackup({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          name: ctx.tenant.name,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
      });

      if (exportRes.ok === false) {
        return res.status(exportRes.status).json({ error: exportRes.error });
      }
      res.setHeader('Cache-Control', 'no-store');
      return res.json(exportRes);
    } catch (err: unknown) {
      console.error('[GET /api/tenant/online-store/backup/export] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyiapkan file backup Online Store.',
      });
    }
  });

  app.post('/api/tenant/online-store/backup/preview', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false });
      if (!ctx) return;
      if (!ctx.isOwner) {
        return res.status(403).json({
          error: 'Hanya Owner Toko yang dapat melakukan pemulihan konfigurasi & katalog Online Store.',
        });
      }

      const rawBackup =
        req.body && typeof req.body === 'object' && 'backup' in req.body
          ? (req.body as { backup: unknown }).backup
          : req.body;

      const previewRes = await previewTenantOnlineStoreRestore({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        rawBackup,
      });

      if (previewRes.ok === false) {
        return res.status(previewRes.status).json({ error: previewRes.error });
      }
      res.setHeader('Cache-Control', 'no-store');
      return res.json(previewRes);
    } catch (err: unknown) {
      console.error('[POST /api/tenant/online-store/backup/preview] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memvalidasi file backup Online Store.',
      });
    }
  });

  app.post('/api/tenant/online-store/backup/restore', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false });
      if (!ctx) return;
      if (!ctx.isOwner) {
        return res.status(403).json({
          error: 'Hanya Owner Toko yang dapat melakukan pemulihan konfigurasi & katalog Online Store.',
        });
      }

      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

      const restoreRes = await executeTenantOnlineStoreRestoreChunk({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        actorUserId: ctx.callerUser.id,
        actorEmail: ctx.callerUser.email || '',
        applyConfig: body.applyConfig === true,
        config:
          body.config && typeof body.config === 'object' && !Array.isArray(body.config)
            ? (body.config as Record<string, unknown>)
            : null,
        replaceExistingCuration: body.replaceExistingCuration === true,
        chunkIndex: Number(body.chunkIndex ?? 0),
        items: Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [],
      });

      if (restoreRes.ok === false) {
        return res.status(restoreRes.status).json({ error: restoreRes.error });
      }
      return res.json(restoreRes);
    } catch (err: unknown) {
      console.error('[POST /api/tenant/online-store/backup/restore] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memulihkan batch backup Online Store.',
      });
    }
  });

  app.get('/api/tenant/online-store/orders', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const requestedBranch =
        typeof req.query?.branchId === 'string' && UUID_REGEX.test(req.query.branchId.trim())
          ? req.query.branchId.trim()
          : null;
      const statusFilter = typeof req.query?.status === 'string' ? req.query.status.trim() : null;
      const rawBucket = typeof req.query?.bucket === 'string' ? req.query.bucket.trim() : '';
      const bucketFilter =
        rawBucket === 'action_required' ||
        rawBucket === 'paid_unconfirmed' ||
        rawBucket === 'wa_action' ||
        rawBucket === 'midtrans_pending' ||
        rawBucket === 'converted' ||
        rawBucket === 'cancelled' ||
        rawBucket === 'all'
          ? rawBucket
          : null;
      const parsedLimit = Number(req.query?.limit);
      const parsedOffset = Number(req.query?.offset);
      const searchFilter = typeof req.query?.search === 'string' ? req.query.search.trim() : null;

      const effectiveBranchId = ctx.isOwner
        ? requestedBranch
        : ctx.callerProfile.branch_id || null;

      const listRes = await listTenantOnlineStoreOrders({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        branchId: effectiveBranchId,
        isOwner: ctx.isOwner,
        status: statusFilter,
        bucket: bucketFilter,
        limit: Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 40,
        offset: Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0,
        search: searchFilter,
      });

      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ok: true, ...listRes });
    } catch (err: unknown) {
      console.error('[GET /api/tenant/online-store/orders] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat inbox pesanan Online Store.',
      });
    }
  });

  app.patch('/api/tenant/online-store/orders/:orderId', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: false });
      if (!ctx) return;

      const orderId = String(req.params?.orderId || '').trim();
      if (!UUID_REGEX.test(orderId)) {
        return res.status(400).json({ error: 'ID pesanan tidak valid.' });
      }

      const acknowledgeOnly = req.body?.acknowledgeOnly === true;
      const rawStatus = String(req.body?.status || '').trim();
      const validatedStatus =
        rawStatus === 'pending_review' ||
        rawStatus === 'confirmed' ||
        rawStatus === 'converted_to_pos' ||
        rawStatus === 'cancelled'
          ? rawStatus
          : undefined;

      if (!acknowledgeOnly && !validatedStatus) {
        return res.status(400).json({ error: 'Status pesanan tidak valid.' });
      }

      const linkedPosOrderId =
        typeof req.body?.linkedPosOrderId === 'string' ? req.body.linkedPosOrderId.trim() : null;
      const posCustomerName =
        typeof req.body?.posCustomerName === 'string' ? req.body.posCustomerName.trim() : null;

      const updRes = await updateTenantOnlineStoreOrderStatus({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        branchId: ctx.callerProfile.branch_id || null,
        isOwner: ctx.isOwner,
        orderId,
        status: validatedStatus,
        acknowledgeOnly,
        linkedPosOrderId,
        posCustomerName,
        actorEmail: ctx.callerUser.email || '',
      });

      if (updRes.ok === false) {
        return res.status(updRes.status).json({ error: updRes.error });
      }
      return res.json(updRes);
    } catch (err: unknown) {
      console.error('[PATCH /api/tenant/online-store/orders/:orderId] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui status pesanan online.',
      });
    }
  });

  app.post('/api/tenant/online-store/orders/:orderId/payment-sync', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: false });
      if (!ctx) return;

      const orderId = String(req.params?.orderId || '').trim();
      if (!UUID_REGEX.test(orderId)) {
        return res.status(400).json({ error: 'ID pesanan tidak valid.' });
      }

      const syncRes = await syncTenantOnlineStoreOrderPayment({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        branchId: ctx.callerProfile.branch_id || null,
        isOwner: ctx.isOwner,
        orderId,
      });

      res.setHeader('Cache-Control', 'no-store');
      if (syncRes.ok === false) {
        return res.status(syncRes.status).json({ error: syncRes.error });
      }
      return res.json(syncRes);
    } catch (err: unknown) {
      console.error('[POST /api/tenant/online-store/orders/:orderId/payment-sync] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memeriksa status pembayaran Midtrans.',
      });
    }
  });

  // ============================================================================
  // TENANT ONLINE STORE CUSTOMER VERIFICATION & APPROVAL (Satu Pintu Online Store)
  // RBAC: Mengikuti izin akses halaman Online Store (Owner / menuPermissions)
  // ============================================================================
  app.get('/api/tenant/online-store/customers', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const statusFilter = typeof req.query?.status === 'string' ? req.query.status.trim() : null;
      const search = typeof req.query?.search === 'string' ? req.query.search.trim() : null;

      const listRes = await listTenantOnlineStoreCustomerAccounts({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          name: ctx.tenant.name,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        callerBranchId: ctx.callerProfile.branch_id || null,
        isOwner: ctx.isOwner,
        userLevel: String(ctx.callerProfile.level || ''),
        statusFilter,
        search,
      });

      res.setHeader('Cache-Control', 'no-store');
      if (listRes.ok === false) {
        return res.status(listRes.status).json({ error: listRes.error });
      }
      return res.json(listRes);
    } catch (err: unknown) {
      console.error('[GET /api/tenant/online-store/customers] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat daftar verifikasi pelanggan Online Store.',
      });
    }
  });

  app.get('/api/tenant/online-store/customers/branch-candidates', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const query = typeof req.query?.q === 'string' ? req.query.q.trim() : '';
      const searchRes = await searchTenantBranchCustomersForLinking({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          name: ctx.tenant.name,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        callerBranchId: ctx.callerProfile.branch_id || null,
        isOwner: ctx.isOwner,
        userLevel: String(ctx.callerProfile.level || ''),
        query,
      });

      res.setHeader('Cache-Control', 'no-store');
      if (searchRes.ok === false) {
        return res.status(searchRes.status).json({ error: searchRes.error });
      }
      return res.json(searchRes);
    } catch (err: unknown) {
      console.error('[GET /api/tenant/online-store/customers/branch-candidates] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal mencari data pelanggan cabang.',
      });
    }
  });

  app.post('/api/tenant/online-store/customers/issue-from-pos', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: false });
      if (!ctx) return;

      const customerId = Number(req.body?.customerId);
      if (!Number.isInteger(customerId) || customerId <= 0) {
        return res.status(400).json({ error: 'ID pelanggan POS tidak valid.' });
      }

      const issueRes = await issueMemberIdFromPosCustomer({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          name: ctx.tenant.name,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        callerUserId: ctx.callerUser.id,
        callerEmail: ctx.callerUser.email || '',
        callerBranchId: ctx.callerProfile.branch_id || null,
        isOwner: ctx.isOwner,
        userLevel: String(ctx.callerProfile.level || ''),
        customerId,
        adminNote: typeof req.body?.adminNote === 'string' ? req.body.adminNote : undefined,
      });

      res.setHeader('Cache-Control', 'no-store');
      if (issueRes.ok === false) {
        return res.status(issueRes.status).json({ error: issueRes.error });
      }
      return res.status(201).json(issueRes);
    } catch (err: unknown) {
      console.error('[POST /api/tenant/online-store/customers/issue-from-pos] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menerbitkan Nomor ID member.',
      });
    }
  });

  app.post('/api/tenant/online-store/customers/:accountId/approve', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: false });
      if (!ctx) return;

      const accountId = String(req.params?.accountId || '').trim();
      if (!UUID_REGEX.test(accountId)) {
        return res.status(400).json({ error: 'ID akun pelanggan tidak valid.' });
      }

      const rawLinkMode = String(req.body?.linkMode || 'none').trim();
      const linkMode: 'existing' | 'create_new' | 'none' =
        rawLinkMode === 'existing' || rawLinkMode === 'create_new' ? rawLinkMode : 'none';

      const approveRes = await approveTenantOnlineStoreCustomerAccount({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          name: ctx.tenant.name,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        callerUserId: ctx.callerUser.id,
        callerEmail: ctx.callerUser.email || '',
        callerBranchId: ctx.callerProfile.branch_id || null,
        isOwner: ctx.isOwner,
        userLevel: String(ctx.callerProfile.level || ''),
        accountId,
        approvedLevel: req.body?.approvedLevel,
        linkMode,
        linkedCustomerId:
          req.body?.linkedCustomerId !== undefined && req.body?.linkedCustomerId !== null
            ? Number(req.body.linkedCustomerId)
            : null,
        syncLevelToPosCustomer: false,
        adminNote: typeof req.body?.adminNote === 'string' ? req.body.adminNote : undefined,
      });

      res.setHeader('Cache-Control', 'no-store');
      if (approveRes.ok === false) {
        return res.status(approveRes.status).json({ error: approveRes.error });
      }
      return res.json(approveRes);
    } catch (err: unknown) {
      console.error('[POST /api/tenant/online-store/customers/:accountId/approve] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyetujui akun pelanggan.',
      });
    }
  });

  app.post('/api/tenant/online-store/customers/:accountId/reset-password', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: false });
      if (!ctx) return;

      const accountId = String(req.params?.accountId || '').trim();
      if (!UUID_REGEX.test(accountId)) {
        return res.status(400).json({ error: 'ID akun pelanggan tidak valid.' });
      }

      const resetRes = await resetTenantOnlineStoreCustomerPassword({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          name: ctx.tenant.name,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        callerUserId: ctx.callerUser.id,
        callerEmail: ctx.callerUser.email || '',
        callerBranchId: ctx.callerProfile.branch_id || null,
        isOwner: ctx.isOwner,
        userLevel: String(ctx.callerProfile.level || ''),
        accountId,
      });

      res.setHeader('Cache-Control', 'no-store');
      if (resetRes.ok === false) {
        return res.status(resetRes.status).json({ error: resetRes.error });
      }
      return res.json(resetRes);
    } catch (err: unknown) {
      console.error('[POST /api/tenant/online-store/customers/:accountId/reset-password] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal mereset sandi sementara pelanggan.',
      });
    }
  });

  app.patch('/api/tenant/online-store/customers/:accountId', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: false });
      if (!ctx) return;

      const accountId = String(req.params?.accountId || '').trim();
      if (!UUID_REGEX.test(accountId)) {
        return res.status(400).json({ error: 'ID akun pelanggan tidak valid.' });
      }

      const rawAction = String(req.body?.action || '').trim();
      if (
        rawAction !== 'reject' &&
        rawAction !== 'suspend' &&
        rawAction !== 'reactivate' &&
        rawAction !== 'unlock' &&
        rawAction !== 'update_link_level'
      ) {
        return res.status(400).json({ error: 'Aksi perubahan akun pelanggan tidak valid.' });
      }

      const updRes = await updateTenantOnlineStoreCustomerAccount({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          name: ctx.tenant.name,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        callerUserId: ctx.callerUser.id,
        callerEmail: ctx.callerUser.email || '',
        callerBranchId: ctx.callerProfile.branch_id || null,
        isOwner: ctx.isOwner,
        userLevel: String(ctx.callerProfile.level || ''),
        accountId,
        action: rawAction,
        approvedLevel: req.body?.approvedLevel,
        linkedCustomerId:
          req.body?.linkedCustomerId === undefined
            ? undefined
            : req.body?.linkedCustomerId === null
              ? null
              : Number(req.body.linkedCustomerId),
        syncLevelToPosCustomer: false,
        rejectionReason:
          typeof req.body?.rejectionReason === 'string' ? req.body.rejectionReason : undefined,
        adminNote: typeof req.body?.adminNote === 'string' ? req.body.adminNote : undefined,
      });

      res.setHeader('Cache-Control', 'no-store');
      if (updRes.ok === false) {
        return res.status(updRes.status).json({ error: updRes.error });
      }
      return res.json(updRes);
    } catch (err: unknown) {
      console.error('[PATCH /api/tenant/online-store/customers/:accountId] error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui akun pelanggan.',
      });
    }
  });

  // ============================================================================
  // TENANT ORDER MIDTRANS PAYMENTS (FASE C — RECEIVABLES & ISOLATED WEBHOOK)
  // Terpisah total dari SaaS Billing (/api/payments/webhook/:provider)
  // ============================================================================
  const canMemberManageOrderPayments = (isOwner: boolean, level: unknown): boolean => {
    if (isOwner) return true;
    const norm = String(level || '').trim();
    return norm === 'Admin' || norm === 'Kasir';
  };

  app.get('/api/tenant/order-payments/availability', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      if (!canMemberManageOrderPayments(ctx.isOwner, ctx.callerProfile.level)) {
        return res.status(403).json({
          error: 'Peran Anda tidak memiliki akses ke fitur pembayaran online Midtrans.',
        });
      }

      const payload = await getTenantOrderMidtransAvailability({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
      });
      return res.json(payload);
    } catch (err: unknown) {
      console.error('[GET /api/tenant/order-payments/availability] error:', err);
      return res.status(500).json({
        error: 'Gagal memeriksa ketersediaan pembayaran online saat ini. Silakan coba beberapa saat lagi.',
      });
    }
  });

  app.get('/api/tenant/order-payments/order/:orderId', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      if (!canMemberManageOrderPayments(ctx.isOwner, ctx.callerProfile.level)) {
        return res.status(403).json({
          error: 'Peran Anda tidak memiliki akses ke transaksi pembayaran nota.',
        });
      }

      const orderId = decodeURIComponent(String(req.params.orderId || '').trim());
      const result = await listTenantOrderPaymentTransactions({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        callerBranchId: ctx.callerProfile.branch_id ?? null,
        isOwner: ctx.isOwner,
        orderId,
      });

      if (result.ok === false) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err: unknown) {
      console.error('[GET /api/tenant/order-payments/order/:orderId] error:', err);
      return res.status(500).json({
        error: 'Gagal memuat riwayat transaksi pembayaran online. Silakan coba beberapa saat lagi.',
      });
    }
  });

  app.post('/api/tenant/order-payments/checkout', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: false });
      if (!ctx) return;

      if (!canMemberManageOrderPayments(ctx.isOwner, ctx.callerProfile.level)) {
        return res.status(403).json({
          error: 'Peran Anda tidak memiliki izin membuat pembayaran online Midtrans.',
        });
      }

      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const headerIdempotency =
        typeof req.headers['x-idempotency-key'] === 'string'
          ? req.headers['x-idempotency-key'].trim()
          : '';

      const result = await createTenantOrderMidtransCheckout({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        callerUserId: ctx.callerUser.id,
        callerLabel: ctx.callerProfile.name || ctx.callerUser.email || 'Staff',
        callerBranchId: ctx.callerProfile.branch_id ?? null,
        isOwner: ctx.isOwner,
        input: {
          orderId: body.orderId,
          amount: body.amount,
          selectedChannel: body.selectedChannel,
          paymentStage: body.paymentStage,
          channelSource: body.channelSource || 'receivables',
          idempotencyKey: body.idempotencyKey || headerIdempotency,
        },
      });

      if (result.ok === false) {
        return res
          .status(result.status)
          .json({ error: result.error, schemaNotReady: result.schemaNotReady });
      }
      return res.json(result);
    } catch (err: unknown) {
      console.error('[POST /api/tenant/order-payments/checkout] error:', err);
      const status =
        err && typeof err === 'object' && 'suggestedStatus' in err && typeof (err as { suggestedStatus?: unknown }).suggestedStatus === 'number'
          ? (err as { suggestedStatus: number }).suggestedStatus
          : 500;
      return res.status(status).json({
        error: 'Koneksi ke layanan pembayaran sedang bermasalah. Silakan coba beberapa saat lagi.',
      });
    }
  });

  app.post(
    '/api/tenant/order-payments/:externalOrderId/sync',
    async (req: Request, res: Response) => {
      try {
        const ctx = await authenticateTenantMember(req, res, { allowSuspended: false });
        if (!ctx) return;

        if (!canMemberManageOrderPayments(ctx.isOwner, ctx.callerProfile.level)) {
          return res.status(403).json({
            error: 'Peran Anda tidak memiliki izin menyinkronkan status pembayaran Midtrans.',
          });
        }

        const externalOrderId = decodeURIComponent(
          String(req.params.externalOrderId || '').trim()
        );
        const result = await syncTenantOrderPaymentStatus({
          adminClient: ctx.adminClient,
          tenant: {
            id: ctx.tenant.id,
            plan: ctx.tenant.plan,
            status: ctx.tenant.status,
            trial_ends_at: ctx.tenant.trial_ends_at ?? null,
            current_period_end: ctx.tenant.current_period_end ?? null,
          },
          callerBranchId: ctx.callerProfile.branch_id ?? null,
          isOwner: ctx.isOwner,
          externalOrderId,
        });

        if (result.ok === false) {
          return res
            .status(result.status)
            .json({ error: result.error, schemaNotReady: result.schemaNotReady });
        }
        return res.json(result);
      } catch (err: unknown) {
        console.error('[POST /api/tenant/order-payments/:externalOrderId/sync] error:', err);
        const status =
          err && typeof err === 'object' && 'suggestedStatus' in err && typeof (err as { suggestedStatus?: unknown }).suggestedStatus === 'number'
            ? (err as { suggestedStatus: number }).suggestedStatus
            : 500;
        return res.status(status).json({
          error: 'Status pembayaran belum dapat diperiksa saat ini. Silakan coba beberapa saat lagi.',
        });
      }
    }
  );

  // Webhook khusus pembayaran pesanan pelanggan per-tenant (TERPISAH TOTAL dari SaaS Billing)
  app.post('/api/tenant-payments/webhook/midtrans', async (req: Request, res: Response) => {
    try {
      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        console.error('[POST /api/tenant-payments/webhook/midtrans] Admin client unavailable.');
        return res.status(503).json({ error: 'Layanan penerima notifikasi pembayaran belum siap.' });
      }

      const rawExternalOrderId =
        typeof req.body?.order_id === 'string' ? req.body.order_id.trim() : '';

      // Routing terisolasi untuk transaksi Online Store Midtrans (prefix `OS-`),
      // tanpa mengubah alur webhook POS `/cek-order` (`NLA-...`) yang sudah berjalan.
      if (rawExternalOrderId.startsWith('OS-')) {
        const osProcessed = await processOnlineStoreMidtransWebhook({
          adminClient,
          body: req.body,
        });
        if (osProcessed.ok === false) {
          return res.status(osProcessed.statusCode).json({ error: osProcessed.error });
        }
        return res.json({ ok: true, result: osProcessed.result });
      }

      const processed = await processTenantMidtransOrderWebhook({
        adminClient,
        body: req.body,
      });

      if (processed.ok === false) {
        return res.status(processed.statusCode).json({ error: processed.error });
      }

      return res.json({ ok: true, result: processed.result });
    } catch (err: unknown) {
      console.error('[POST /api/tenant-payments/webhook/midtrans] error:', err);
      return res.status(500).json({
        error: 'Terjadi kendala saat memproses notifikasi pembayaran.',
      });
    }
  });

  app.get('/api/tenant-ai/settings', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const [platformConfig, entitlement, settings, onlineOrderControl] = await Promise.all([
        loadPlatformAiConfig(ctx.adminClient),
        loadTenantAiEntitlement(ctx.adminClient, ctx.tenant.id),
        loadTenantAiSettings(ctx.adminClient, ctx.tenant.id),
        loadTenantOnlineOrderControl(ctx.adminClient, ctx.tenant.id),
      ]);

      const addonsBundle = await loadTenantEffectiveAddonsBundle({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        platformConfig,
        legacyAiEntitlement: entitlement,
        legacyOnlineOrderControl: onlineOrderControl,
      });

      const access = evaluateEffectiveAiAccess({
        tenantPlan: ctx.tenant.plan,
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        platformConfig,
        entitlement,
        addonRecord: addonsBundle.addonsSchemaNotReady ? null : addonsBundle.records.ai_assistant,
        menuOverrides: ctx.tenant.menuOverrides,
      });

      const onlineOrderAccess = evaluateEffectiveOnlineOrderAccess({
        tenantPlan: ctx.tenant.plan,
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        control: onlineOrderControl,
        addonRecord: addonsBundle.addonsSchemaNotReady ? null : addonsBundle.records.online_order,
      });

      return res.json({
        ok: true,
        settings,
        labels: deriveTenantAiLabels(settings.baseName),
        access,
        onlineOrderAccess,
        addons: addonsBundle.accessMap,
        addonsSchemaNotReady: addonsBundle.addonsSchemaNotReady,
        canEdit: ctx.isOwner,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal memuat pengaturan Tenant Artificial Intelligence Assistant.',
      });
    }
  });

  app.put('/api/tenant-ai/settings', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, {
        allowSuspended: false,
        requireOwner: true,
      });
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const input =
        body.settings && typeof body.settings === 'object'
          ? (body.settings as Record<string, unknown>)
          : body;

      const saveRes = await saveTenantAiSettings({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        input,
        actorName: ctx.callerProfile.name || 'Owner',
      });

      if (saveRes.ok === false) {
        return res.status(saveRes.status).json({ error: saveRes.error });
      }

      const [platformConfig, entitlement, onlineOrderControl] = await Promise.all([
        loadPlatformAiConfig(ctx.adminClient),
        loadTenantAiEntitlement(ctx.adminClient, ctx.tenant.id),
        loadTenantOnlineOrderControl(ctx.adminClient, ctx.tenant.id),
      ]);

      const addonsBundle = await loadTenantEffectiveAddonsBundle({
        adminClient: ctx.adminClient,
        tenant: {
          id: ctx.tenant.id,
          plan: ctx.tenant.plan,
          status: ctx.tenant.status,
          trial_ends_at: ctx.tenant.trial_ends_at ?? null,
          current_period_end: ctx.tenant.current_period_end ?? null,
        },
        platformConfig,
        legacyAiEntitlement: entitlement,
        legacyOnlineOrderControl: onlineOrderControl,
      });

      const access = evaluateEffectiveAiAccess({
        tenantPlan: ctx.tenant.plan,
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        platformConfig,
        entitlement,
        addonRecord: addonsBundle.addonsSchemaNotReady ? null : addonsBundle.records.ai_assistant,
        menuOverrides: ctx.tenant.menuOverrides,
      });

      const onlineOrderAccess = evaluateEffectiveOnlineOrderAccess({
        tenantPlan: ctx.tenant.plan,
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        control: onlineOrderControl,
        addonRecord: addonsBundle.addonsSchemaNotReady ? null : addonsBundle.records.online_order,
      });

      return res.json({
        ok: true,
        settings: saveRes.settings,
        labels: deriveTenantAiLabels(saveRes.settings.baseName),
        access,
        onlineOrderAccess,
        addons: addonsBundle.accessMap,
        addonsSchemaNotReady: addonsBundle.addonsSchemaNotReady,
        canEdit: true,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan pengaturan Tenant Artificial Intelligence Assistant.',
      });
    }
  });

  // ============================================================================
  // OWNER ON-DEMAND AI ANALYST (KHUSUS OWNER UTAMA, HUMAN-IN-THE-LOOP, READ-ONLY)
  // ============================================================================
  app.get('/api/owner/ai-analyst/status', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false, requireOwner: true });
      if (!ctx) return;

      const requestedBranchId =
        typeof req.query?.branchId === 'string' ? req.query.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (branchRes.ok === false) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const statusPayload = await getOwnerNalaAnalystStatus({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        tenantPlan: ctx.tenant.plan,
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        menuOverrides: ctx.tenant.menuOverrides,
        branch: {
          id: branchRes.branch.id,
          name: branchRes.branch.name,
        },
      });
      return res.json(statusPayload);
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memeriksa status AI Analyst.',
      });
    }
  });

  app.post('/api/owner/ai-analyst/analyze', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false, requireOwner: true });
      if (!ctx) return;

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as OwnerNalaAnalyzeRequest;
      const requestedBranchId =
        typeof body.branchId === 'string' && body.branchId.trim()
          ? body.branchId.trim()
          : typeof body.digest?.context?.branchId === 'string'
          ? body.digest.context.branchId.trim()
          : '';

      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (branchRes.ok === false) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const result = await runOwnerNalaAnalyst({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        tenantPlan: ctx.tenant.plan,
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        menuOverrides: ctx.tenant.menuOverrides,
        branch: {
          id: branchRes.branch.id,
          name: branchRes.branch.name,
        },
        requestBody: body,
      });

      if (result.ok === false) {
        return res.status(result.status).json({
          ok: false,
          code: result.code,
          error: result.error,
          ...(result.quota ? { quota: result.quota } : {}),
        });
      }

      return res.json(result);
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memproses analisis Nala AI Analyst.',
      });
    }
  });

  // ============================================================================
  // NALA AI CENTER — SIMULASI HARGA (KHUSUS OWNER & ADMIN, ON-DEMAND, READ-ONLY)
  // ============================================================================
  app.get('/api/sales/price-assistant/status', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, {
        allowSuspended: false,
        requireAdminOrOwner: true,
      });
      if (!ctx) return;

      const requestedBranchId =
        typeof req.query?.branchId === 'string' ? req.query.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (branchRes.ok === false) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const statusPayload = await getPriceAssistantStatus({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        tenantPlan: ctx.tenant.plan || 'starter',
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        menuOverrides: ctx.tenant.menuOverrides,
        branch: {
          id: branchRes.branch.id,
          name: branchRes.branch.name,
        },
      });
      return res.json(statusPayload);
    } catch (err: unknown) {
      return res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal memeriksa status NALA AI Price Assistant.',
      });
    }
  });

  app.post('/api/sales/price-assistant/customer-intel', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, {
        allowSuspended: false,
        requireAdminOrOwner: true,
      });
      if (!ctx) return;

      const body = (
        req.body && typeof req.body === 'object' ? req.body : {}
      ) as PriceAssistantCustomerIntelRequest;
      const requestedBranchId =
        typeof body.branchId === 'string' ? body.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (branchRes.ok === false) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const result = await getPriceAssistantCustomerIntel({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        branch: {
          id: branchRes.branch.id,
          name: branchRes.branch.name,
        },
        customerName: typeof body.customerName === 'string' ? body.customerName : '',
      });

      if (result.ok === false) {
        return res.status(result.status).json({
          ok: false,
          code: result.code,
          error: result.error,
        });
      }

      return res.json(result);
    } catch (err: unknown) {
      return res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal memuat ringkasan riwayat pelanggan.',
      });
    }
  });

  app.post('/api/sales/price-assistant/analyze', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, {
        allowSuspended: false,
        requireAdminOrOwner: true,
      });
      if (!ctx) return;

      const body = (
        req.body && typeof req.body === 'object' ? req.body : {}
      ) as PriceAssistantAnalyzeRequest;
      const requestedBranchId =
        typeof body.branchId === 'string' ? body.branchId.trim() : '';

      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (branchRes.ok === false) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const result = await runPriceAssistantAnalysis({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        tenantPlan: ctx.tenant.plan || 'starter',
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        menuOverrides: ctx.tenant.menuOverrides,
        branch: {
          id: branchRes.branch.id,
          name: branchRes.branch.name,
        },
        requestBody: body,
      });

      if (result.ok === false) {
        return res.status(result.status).json({
          ok: false,
          code: result.code,
          error: result.error,
          ...(result.quota ? { quota: result.quota } : {}),
        });
      }

      return res.json(result);
    } catch (err: unknown) {
      return res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal memproses analisa NALA AI Price Assistant.',
      });
    }
  });

  // ============================================================================
  // ASISTEN AI CHAT TIM & PENGINGAT OTOMATIS PER CABANG (TENANT ENDPOINTS)
  // ============================================================================
  app.get('/api/branch-chat/ai-config', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const requestedBranchId =
        typeof req.query?.branchId === 'string' ? req.query.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (branchRes.ok === false) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const [platformConfig, entitlement, tenantAiSettings, aiAddonRecord] = await Promise.all([
        loadPlatformAiConfig(ctx.adminClient),
        loadTenantAiEntitlement(ctx.adminClient, ctx.tenant.id),
        loadTenantAiSettings(ctx.adminClient, ctx.tenant.id),
        loadTenantAiAddonRecord(ctx.adminClient, ctx.tenant.id),
      ]);

      const settingsRes = await loadBranchChatAiSettings(
        ctx.adminClient,
        ctx.tenant.id,
        branchRes.branch.id,
        tenantAiSettings
      );

      const access = evaluateEffectiveAiAccess({
        tenantPlan: ctx.tenant.plan,
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        platformConfig,
        entitlement,
        addonRecord: aiAddonRecord,
        menuOverrides: ctx.tenant.menuOverrides,
      });

      return res.json({
        ok: true,
        schemaNotReady: settingsRes.schemaNotReady,
        branch: branchRes.branch,
        settings: settingsRes.settings,
        tenantAiSettings,
        access,
        canEdit: ctx.isOwner || ctx.callerProfile.level === 'Admin',
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat pengaturan AI Chat Tim.',
      });
    }
  });

  app.put('/api/branch-chat/ai-config', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { requireAdminOrOwner: true });
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const requestedBranchId = typeof body.branchId === 'string' ? body.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (branchRes.ok === false) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const settingsInput =
        body.settings && typeof body.settings === 'object'
          ? (body.settings as Record<string, unknown>)
          : body;

      const saveRes = await saveBranchChatAiSettings({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        branchId: branchRes.branch.id,
        tenantPlan: ctx.tenant.plan,
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        menuOverrides: ctx.tenant.menuOverrides,
        input: settingsInput,
        actorUserId: ctx.callerUser.id,
        actorName: ctx.callerProfile.name || (ctx.isOwner ? 'Owner' : 'Admin'),
      });

      if (saveRes.ok === false) {
        return res.status(saveRes.status).json({ error: saveRes.error });
      }

      return res.json({
        ok: true,
        branch: branchRes.branch,
        settings: saveRes.settings,
        access: saveRes.access,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan AI Chat Tim.',
      });
    }
  });

  app.post('/api/branch-chat/ai-reply', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const requestedBranchId = typeof body.branchId === 'string' ? body.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (branchRes.ok === false) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const userMessage = typeof body.message === 'string' ? body.message : '';
      const rawRoomTag =
        body.roomTag === undefined || body.roomTag === null || body.roomTag === ''
          ? 'Semua'
          : body.roomTag;
      const resolvedRoomTag = matchValidChatRoomTag(rawRoomTag);
      if (!resolvedRoomTag) {
        return res.status(400).json({
          ok: false,
          code: 'INVALID_ROOM_TAG',
          error: 'Ruang chat tidak valid.',
        });
      }

      if (
        !canRoleAccessChatRoom({
          roomTag: resolvedRoomTag,
          isOwner: ctx.isOwner,
          level: ctx.callerProfile.level,
        })
      ) {
        return res.status(403).json({
          ok: false,
          code: 'ROOM_ACCESS_DENIED',
          error: `Anda tidak memiliki akses ke ruang chat ${resolvedRoomTag}.`,
        });
      }

      const replyRes = await handleBranchChatAiReply({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        tenantPlan: ctx.tenant.plan,
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        menuOverrides: ctx.tenant.menuOverrides,
        branchId: branchRes.branch.id,
        branchName: branchRes.branch.name,
        callerUserId: ctx.callerUser.id,
        callerName: ctx.callerProfile.name || (ctx.isOwner ? 'Owner' : 'Anggota Tim'),
        callerIsOwner: ctx.isOwner,
        callerLevel: ctx.callerProfile.level,
        roomTag: resolvedRoomTag,
        userMessage,
      });

      if (replyRes.ok === false) {
        return res.status(replyRes.status).json({
          ok: false,
          code: replyRes.code,
          error: replyRes.error,
        });
      }

      return res.json({
        ok: true,
        chatMessage: replyRes.chatMessage,
        fallbackUsed: Boolean(replyRes.fallbackUsed),
      });
    } catch (err: unknown) {
      console.error('[API /api/branch-chat/ai-reply] Unexpected error:', err);
      return res.status(500).json({
        ok: false,
        code: 'AI_REPLY_INTERNAL_ERROR',
        error: 'Maaf, layanan Asisten AI sedang terkendala.',
      });
    }
  });

  app.post('/api/branch-chat/ai-schedule-tick', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const requestedBranchId = typeof body.branchId === 'string' ? body.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (branchRes.ok === false) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const tickRes = await processBranchScheduledDispatches({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        tenantPlan: ctx.tenant.plan,
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        menuOverrides: ctx.tenant.menuOverrides,
        branchId: branchRes.branch.id,
        branchName: branchRes.branch.name,
        callerUserId: ctx.callerUser.id,
      });

      const filteredDispatched = Array.isArray(tickRes.dispatched)
        ? tickRes.dispatched.filter((msg) =>
            canRoleAccessChatRoom({
              roomTag:
                msg && typeof msg === 'object'
                  ? (msg as Record<string, unknown>).room_tag ??
                    (msg as Record<string, unknown>).roomTag
                  : null,
              isOwner: ctx.isOwner,
              level: ctx.callerProfile.level,
            })
          )
        : [];

      return res.json({
        ...tickRes,
        dispatched: filteredDispatched,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal memeriksa jadwal pengingat cabang.',
      });
    }
  });

  app.post('/api/branch-chat/ai-schedule-preview', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { requireAdminOrOwner: true });
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const requestedBranchId = typeof body.branchId === 'string' ? body.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (branchRes.ok === false) {
        return res.status(branchRes.status).json({ ok: false, error: branchRes.error });
      }

      const previewRes = await previewBranchScheduleSlot({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        tenantPlan: ctx.tenant.plan,
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        menuOverrides: ctx.tenant.menuOverrides,
        branchId: branchRes.branch.id,
        branchName: branchRes.branch.name,
        draftSlot: body.slot,
        cityRegionOverride: typeof body.cityRegion === 'string' ? body.cityRegion : undefined,
        timezoneOverride: typeof body.timezone === 'string' ? body.timezone : undefined,
        weatherEnabledOverride:
          typeof body.weatherEnabled === 'boolean' ? body.weatherEnabled : undefined,
        aiEnabledOverride: typeof body.aiEnabled === 'boolean' ? body.aiEnabled : undefined,
      });

      if (previewRes.ok === false) {
        return res.status(previewRes.status).json({ ok: false, error: previewRes.error });
      }

      return res.json(previewRes);
    } catch (err: unknown) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal membuat pratinjau jadwal sapaan.',
      });
    }
  });

  app.post('/api/branch-chat/ai-schedule-test-send', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { requireAdminOrOwner: true });
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const requestedBranchId = typeof body.branchId === 'string' ? body.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (branchRes.ok === false) {
        return res.status(branchRes.status).json({ ok: false, error: branchRes.error });
      }

      const testRes = await sendTestBranchScheduleSlot({
        adminClient: ctx.adminClient,
        tenantId: ctx.tenant.id,
        tenantPlan: ctx.tenant.plan,
        tenantStatus: ctx.tenant.status,
        tenantTrialEndsAt: ctx.tenant.trial_ends_at ?? null,
        tenantCurrentPeriodEnd: ctx.tenant.current_period_end ?? null,
        menuOverrides: ctx.tenant.menuOverrides,
        branchId: branchRes.branch.id,
        branchName: branchRes.branch.name,
        draftSlot: body.slot,
        cityRegionOverride: typeof body.cityRegion === 'string' ? body.cityRegion : undefined,
        timezoneOverride: typeof body.timezone === 'string' ? body.timezone : undefined,
        weatherEnabledOverride:
          typeof body.weatherEnabled === 'boolean' ? body.weatherEnabled : undefined,
        aiEnabledOverride: typeof body.aiEnabled === 'boolean' ? body.aiEnabled : undefined,
        botNameOverride: typeof body.botName === 'string' ? body.botName : undefined,
      });

      if (testRes.ok === false) {
        return res.status(testRes.status).json({ ok: false, error: testRes.error });
      }

      return res.json(testRes);
    } catch (err: unknown) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal mengirim pesan tes ke Chat Tim.',
      });
    }
  });

  // ============================================================================
  // KONTROL AI PENGEMBANG (KHUSUS SUPER ADMIN — SIAP PAKAI UNTUK /dev/admin)
  // ============================================================================
  const ACTIVE_PORTAL_DEFAULT_AI_MODEL = 'gemini-3.5-flash-lite';
  const LEGACY_PORTAL_AI_MODEL = 'gemini-3.1-flash-lite';

  const normalizePortalAiModelId = (raw?: string | null): string => {
    const trimmed = String(raw || '').trim();
    if (!trimmed || trimmed.toLowerCase() === LEGACY_PORTAL_AI_MODEL) {
      return ACTIVE_PORTAL_DEFAULT_AI_MODEL;
    }
    return trimmed;
  };

  const normalizePortalAiModelOverride = (raw?: string | null): string | null => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return null;
    if (trimmed.toLowerCase() === LEGACY_PORTAL_AI_MODEL) {
      return ACTIVE_PORTAL_DEFAULT_AI_MODEL;
    }
    return trimmed;
  };

  const normalizePortalAvailableModels = (
    models: Array<{ id: string; label: string; tier: 'free_default' | 'standard' | 'premium' | 'custom' }> | undefined
  ) => {
    const map = new Map<
      string,
      { id: string; label: string; tier: 'free_default' | 'standard' | 'premium' | 'custom' }
    >();
    map.set(ACTIVE_PORTAL_DEFAULT_AI_MODEL, {
      id: ACTIVE_PORTAL_DEFAULT_AI_MODEL,
      label: 'Gemini 3.5 Flash Lite (Default Hemat)',
      tier: 'free_default',
    });
    for (const item of models || []) {
      const normalizedId = normalizePortalAiModelId(item?.id);
      const rawLabel = String(item?.label || normalizedId).trim();
      const normalizedLabel =
        normalizedId === ACTIVE_PORTAL_DEFAULT_AI_MODEL
          ? 'Gemini 3.5 Flash Lite (Default Hemat)'
          : rawLabel.replace(/gemini\s*3\.1\s*flash\s*lite/gi, 'Gemini 3.5 Flash Lite');
      if (!map.has(normalizedId)) {
        map.set(normalizedId, {
          id: normalizedId,
          label: normalizedLabel,
          tier: item?.tier || 'custom',
        });
      }
    }
    return Array.from(map.values());
  };

  const handleGetSuperAdminAddonsOverview = async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;

      const overview = await getSuperAdminAiControlsOverview(ctx.adminClient);
      const normalizedPlatformConfig = {
        ...overview.platformConfig,
        defaultModel: normalizePortalAiModelId(overview.platformConfig?.defaultModel),
        availableModels: normalizePortalAvailableModels(overview.platformConfig?.availableModels),
      };
      const normalizedTenants = (overview.tenants || []).map((t) => ({
        ...t,
        effectiveModel: normalizePortalAiModelId(t.effectiveModel),
        entitlement: {
          ...t.entitlement,
          modelOverride: normalizePortalAiModelOverride(t.entitlement?.modelOverride),
        },
      }));

      return res.json({
        ...overview,
        envDefaultModel: normalizePortalAiModelId(overview.envDefaultModel),
        platformConfig: normalizedPlatformConfig,
        tenants: normalizedTenants,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat Add-on Management pengembang.',
      });
    }
  };

  const handlePatchSuperAdminAiPlatformConfig = async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;

      const rawPatch = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const patch: Record<string, unknown> = { ...rawPatch };
      if (typeof patch.defaultModel === 'string') {
        patch.defaultModel = normalizePortalAiModelId(patch.defaultModel);
      }

      const updateRes = await updateSuperAdminPlatformAiConfig({
        adminClient: ctx.adminClient,
        patch,
      });

      if (updateRes.ok === false) {
        return res.status(updateRes.status).json({ error: updateRes.error });
      }

      clearPlatformAiConfigCache();
      clearTenantAddonsStatusCache();

      const normalizedPlatformConfig = {
        ...updateRes.platformConfig,
        defaultModel: normalizePortalAiModelId(updateRes.platformConfig?.defaultModel),
        availableModels: normalizePortalAvailableModels(updateRes.platformConfig?.availableModels),
      };

      await writeAdminAuditLog(ctx.adminClient, {
        actorUserId: ctx.callerUser.id,
        actorEmail: ctx.callerEmail,
        actorRole: ctx.callerRole,
        action: 'ai_platform_config_updated',
        targetType: 'platform_settings',
        targetId: 'branch_chat_ai_platform_config',
        afterData: {
          globalKillSwitch: normalizedPlatformConfig.globalKillSwitch,
          globalKillSwitchReason: normalizedPlatformConfig.globalKillSwitchReason,
          defaultModel: normalizedPlatformConfig.defaultModel,
          defaultDailyLimitPerBranch: normalizedPlatformConfig.defaultDailyLimitPerBranch,
        },
        ipAddress: req.ip || null,
      });

      return res.json({
        ok: true,
        platformConfig: normalizedPlatformConfig,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui kontrol global AI.',
      });
    }
  };

  app.get('/api/super-admin/addons', handleGetSuperAdminAddonsOverview);
  app.get('/api/super-admin/ai-controls', handleGetSuperAdminAddonsOverview);

  app.patch('/api/super-admin/addons/ai-platform', handlePatchSuperAdminAiPlatformConfig);
  app.patch('/api/super-admin/ai-controls/platform', handlePatchSuperAdminAiPlatformConfig);

  app.patch(
    '/api/super-admin/addons/tenants/:tenantId/:addonCode',
    async (req: Request, res: Response) => {
      try {
        const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
        if (!ctx) return;

        const tenantId = String(req.params?.tenantId || '').trim();
        if (!UUID_REGEX.test(tenantId)) {
          return res.status(400).json({ error: 'ID tenant tidak valid.' });
        }

        const rawAddonCode = String(req.params?.addonCode || '').trim().toLowerCase();
        if (!isValidAddonCode(rawAddonCode)) {
          return res.status(400).json({
            error:
              'Kode add-on tidak valid. Gunakan ai_assistant, online_order, midtrans_gateway, atau online_store.',
          });
        }

        const rawPatch =
          req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
        const patch: Record<string, unknown> = { ...rawPatch };
        if (rawAddonCode === 'ai_assistant' && typeof patch.modelOverride === 'string') {
          patch.modelOverride = normalizePortalAiModelOverride(patch.modelOverride);
        }

        const upsertRes = await upsertSuperAdminTenantAddon({
          adminClient: ctx.adminClient,
          tenantId,
          addonCode: rawAddonCode,
          patch,
          actorEmail: ctx.callerEmail,
        });

        if (upsertRes.ok === false) {
          return res.status(upsertRes.status).json({ error: upsertRes.error });
        }

        clearTenantAddonsStatusCache(tenantId);
        if (rawAddonCode === 'online_store') {
          clearTenantOnlineStoreAccessCache(tenantId);
        }

        const normalizedEntitlement = upsertRes.entitlement
          ? {
              ...upsertRes.entitlement,
              modelOverride: normalizePortalAiModelOverride(upsertRes.entitlement.modelOverride),
            }
          : undefined;
        const normalizedEffectiveModel = upsertRes.effectiveModel
          ? normalizePortalAiModelId(upsertRes.effectiveModel)
          : undefined;

        await writeAdminAuditLog(ctx.adminClient, {
          actorUserId: ctx.callerUser.id,
          actorEmail: ctx.callerEmail,
          actorRole: ctx.callerRole,
          action: 'tenant_addon_updated',
          targetType: 'tenant',
          targetId: tenantId,
          afterData: {
            addonCode: rawAddonCode,
            isEnabled: upsertRes.record.isEnabled,
            revokedByDeveloper: upsertRes.record.revokedByDeveloper,
            startsAt: upsertRes.record.startsAt,
            expiresAt: upsertRes.record.expiresAt,
            activationReason: upsertRes.record.activationReason,
            deactivationReason: upsertRes.record.deactivationReason,
            agreementNote: upsertRes.record.agreementNote,
            canAccess: upsertRes.effective.canAccess,
            lockReason: upsertRes.effective.lockReason,
            ...(normalizedEntitlement
              ? {
                  modelOverride: normalizedEntitlement.modelOverride,
                  dailyAiLimitOverride: normalizedEntitlement.dailyAiLimitOverride,
                  effectiveModel: normalizedEffectiveModel,
                }
              : {}),
          },
          ipAddress: req.ip || null,
        });

        return res.json({
          ok: true,
          addonCode: rawAddonCode,
          record: upsertRes.record,
          effective: upsertRes.effective,
          ...(normalizedEntitlement ? { entitlement: normalizedEntitlement } : {}),
          ...(upsertRes.effectiveAccess ? { effectiveAccess: upsertRes.effectiveAccess } : {}),
          ...(normalizedEffectiveModel ? { effectiveModel: normalizedEffectiveModel } : {}),
          ...(upsertRes.onlineOrderControl
            ? { onlineOrderControl: upsertRes.onlineOrderControl }
            : {}),
          ...(upsertRes.onlineOrderAccess
            ? { onlineOrderAccess: upsertRes.onlineOrderAccess }
            : {}),
        });
      } catch (err: unknown) {
        return res.status(500).json({
          error:
            err instanceof Error
              ? err.message
              : 'Gagal memperbarui pengaturan Add-on tenant.',
        });
      }
    }
  );

  // ============================================================================
  // SUPER ADMIN: OFFICIAL ONLINE STORE TEMPLATES & PUBLISHED STORES MONITOR
  // ============================================================================
  app.get('/api/super-admin/online-store/templates', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;

      const [templatesRes, storesRes] = await Promise.all([
        listOnlineStoreTemplates(ctx.adminClient, { includeInactive: true, includeCounts: true }),
        listSuperAdminOnlineStoresOverview(ctx.adminClient),
      ]);

      return res.json({
        ok: true,
        schemaNotReady: templatesRes.schemaNotReady || storesRes.schemaNotReady,
        templates: templatesRes.templates,
        stores: storesRes.stores,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat katalog template Online Store.',
      });
    }
  });

  app.post('/api/super-admin/online-store/templates', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;

      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const code = String(body.code || '').trim().toLowerCase();

      const saveRes = await upsertSuperAdminOnlineStoreTemplate({
        adminClient: ctx.adminClient,
        code,
        patch: body,
      });

      if (saveRes.ok === false) {
        return res.status(saveRes.status).json({ error: saveRes.error });
      }

      await writeAdminAuditLog(ctx.adminClient, {
        actorUserId: ctx.callerUser.id,
        actorEmail: ctx.callerEmail,
        actorRole: ctx.callerRole,
        action: 'online_store_template_saved',
        targetType: 'platform',
        targetId: saveRes.template.code,
        afterData: saveRes.template as unknown as Record<string, unknown>,
        ipAddress: req.ip || null,
      });

      return res.status(201).json(saveRes);
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menambahkan template resmi.',
      });
    }
  });

  app.patch('/api/super-admin/online-store/templates/:code', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;

      const code = String(req.params?.code || '').trim().toLowerCase();
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

      const saveRes = await upsertSuperAdminOnlineStoreTemplate({
        adminClient: ctx.adminClient,
        code,
        patch: body,
      });

      if (saveRes.ok === false) {
        return res.status(saveRes.status).json({ error: saveRes.error });
      }

      await writeAdminAuditLog(ctx.adminClient, {
        actorUserId: ctx.callerUser.id,
        actorEmail: ctx.callerEmail,
        actorRole: ctx.callerRole,
        action: 'online_store_template_updated',
        targetType: 'platform',
        targetId: saveRes.template.code,
        afterData: saveRes.template as unknown as Record<string, unknown>,
        ipAddress: req.ip || null,
      });

      return res.json(saveRes);
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui template resmi.',
      });
    }
  });

  app.patch('/api/super-admin/ai-controls/tenants/:tenantId', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
      if (!ctx) return;

      const tenantId = String(req.params?.tenantId || '').trim();
      if (!UUID_REGEX.test(tenantId)) {
        return res.status(400).json({ error: 'ID tenant tidak valid.' });
      }

      const rawPatch = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const patch: Record<string, unknown> = { ...rawPatch };
      if (typeof patch.modelOverride === 'string') {
        patch.modelOverride = normalizePortalAiModelOverride(patch.modelOverride);
      }

      const upsertRes = await upsertSuperAdminTenantAiEntitlement({
        adminClient: ctx.adminClient,
        tenantId,
        patch,
        actorEmail: ctx.callerEmail,
      });

      if (upsertRes.ok === false) {
        return res.status(upsertRes.status).json({ error: upsertRes.error });
      }

      const normalizedEntitlement = {
        ...upsertRes.entitlement,
        modelOverride: normalizePortalAiModelOverride(upsertRes.entitlement?.modelOverride),
      };
      const normalizedEffectiveModel = normalizePortalAiModelId(upsertRes.effectiveModel);

      await writeAdminAuditLog(ctx.adminClient, {
        actorUserId: ctx.callerUser.id,
        actorEmail: ctx.callerEmail,
        actorRole: ctx.callerRole,
        action: 'tenant_ai_entitlement_updated',
        targetType: 'tenant',
        targetId: tenantId,
        afterData: {
          accessMode: normalizedEntitlement.accessMode,
          forceDisabled: normalizedEntitlement.forceDisabled,
          forceDisabledReason: normalizedEntitlement.forceDisabledReason,
          modelOverride: normalizedEntitlement.modelOverride,
          dailyAiLimitOverride: normalizedEntitlement.dailyAiLimitOverride,
          customAgreementNote: normalizedEntitlement.customAgreementNote,
          customExpiresAt: normalizedEntitlement.customExpiresAt,
          effectiveModel: normalizedEffectiveModel,
        },
        ipAddress: req.ip || null,
      });

      return res.json({
        ok: true,
        entitlement: normalizedEntitlement,
        effectiveAccess: upsertRes.effectiveAccess,
        effectiveModel: normalizedEffectiveModel,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui izin AI tenant.',
      });
    }
  });

  app.patch(
    '/api/super-admin/ai-controls/tenants/:tenantId/online-order',
    async (req: Request, res: Response) => {
      try {
        const ctx = await authenticateSuperAdmin(req, res, { requiredRole: 'super_admin' });
        if (!ctx) return;

        const tenantId = String(req.params?.tenantId || '').trim();
        if (!UUID_REGEX.test(tenantId)) {
          return res.status(400).json({ error: 'ID tenant tidak valid.' });
        }

        const rawPatch =
          req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

        const upsertRes = await upsertSuperAdminTenantOnlineOrderControl({
          adminClient: ctx.adminClient,
          tenantId,
          patch: rawPatch,
          actorEmail: ctx.callerEmail,
        });

        if (upsertRes.ok === false) {
          return res.status(upsertRes.status).json({ error: upsertRes.error });
        }

        await writeAdminAuditLog(ctx.adminClient, {
          actorUserId: ctx.callerUser.id,
          actorEmail: ctx.callerEmail,
          actorRole: ctx.callerRole,
          action: 'tenant_online_order_control_updated',
          targetType: 'tenant',
          targetId: tenantId,
          afterData: {
            enabled: upsertRes.onlineOrderControl.enabled,
            forceDisabled: upsertRes.onlineOrderControl.forceDisabled,
            forceDisabledReason: upsertRes.onlineOrderControl.forceDisabledReason,
            canUseOnlineOrder: upsertRes.onlineOrderAccess.canUseOnlineOrder,
          },
          ipAddress: req.ip || null,
        });

        return res.json({
          ok: true,
          onlineOrderControl: upsertRes.onlineOrderControl,
          onlineOrderAccess: upsertRes.onlineOrderAccess,
        });
      } catch (err: unknown) {
        return res.status(500).json({
          error:
            err instanceof Error
              ? err.message
              : 'Gagal memperbarui kontrol Online Order tenant.',
        });
      }
    }
  );

  // --- Web Push Subscriptions & Operational Push Dispatch (Fase D2-A) ---
  app.get('/api/push/config', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const pub = getWebPushPublicConfig();
      if (!pub.configured) {
        return res.json({
          configured: false,
          publicKey: null,
          schemaNotReady: false,
        });
      }

      const schema = await checkPushSchemaStatus(ctx.adminClient);
      return res.json({
        configured: true,
        publicKey: pub.publicKey,
        schemaNotReady: schema.schemaNotReady,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal membaca konfigurasi Web Push.',
      });
    }
  });

  app.post('/api/push/subscribe', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: false });
      if (!ctx) return;

      const pub = getWebPushPublicConfig();
      if (!pub.configured) {
        return res.status(503).json({
          ok: false,
          configured: false,
          error: 'Kunci VAPID Web Push belum dikonfigurasi di server.',
        });
      }

      const requestedBranchId = typeof req.body?.branchId === 'string' ? req.body.branchId : undefined;
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (!branchRes.ok) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const validated = validatePushSubscriptionPayload(req.body);
      if (!('value' in validated)) {
        return res.status(400).json({ error: validated.error });
      }

      const saveRes = await upsertPushSubscription(ctx.adminClient, {
        tenantId: ctx.tenant.id,
        branchId: branchRes.branch.id,
        userId: ctx.callerUser.id,
        userLevel: ctx.callerProfile.level,
        input: validated.value,
      });

      if (!saveRes.ok) {
        const status = saveRes.schemaNotReady ? 503 : 500;
        return res.status(status).json({
          ok: false,
          schemaNotReady: Boolean(saveRes.schemaNotReady),
          error: saveRes.error,
        });
      }

      return res.json({
        ok: true,
        branchId: branchRes.branch.id,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan langganan Web Push.',
      });
    }
  });

  app.post('/api/push/unsubscribe', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : undefined;
      const removeRes = await removePushSubscription(ctx.adminClient, {
        tenantId: ctx.tenant.id,
        userId: ctx.callerUser.id,
        endpoint,
      });

      if (!removeRes.ok) {
        return res.status(500).json({ error: removeRes.error });
      }

      return res.json({ ok: true, schemaNotReady: Boolean(removeRes.schemaNotReady) });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus langganan Web Push.',
      });
    }
  });

  app.post('/api/push/test', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: false });
      if (!ctx) return;

      const requestedBranchId = typeof req.body?.branchId === 'string' ? req.body.branchId : undefined;
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (!branchRes.ok) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : undefined;
      const testRes = await sendTestPushForUser(ctx.adminClient, {
        tenantId: ctx.tenant.id,
        branchId: branchRes.branch.id,
        branchName: branchRes.branch.name || ctx.tenant.name || 'Cabang',
        userId: ctx.callerUser.id,
        endpoint,
      });

      if (!testRes.configured || testRes.schemaNotReady) {
        return res.status(503).json(testRes);
      }
      return res.status(testRes.ok ? 200 : 400).json(testRes);
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal mengirim tes Web Push.',
      });
    }
  });

  app.post('/api/push/dispatch', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: false });
      if (!ctx) return;

      const rawEventType = typeof req.body?.eventType === 'string' ? req.body.eventType.trim() : '';
      const allowedEventTypes: OperationalPushEventType[] = [
        'new_order',
        'payment_received',
        'order_ready',
      ];
      if (!allowedEventTypes.includes(rawEventType as OperationalPushEventType)) {
        return res.status(400).json({ error: 'Jenis kejadian Web Push tidak valid.' });
      }
      const eventType = rawEventType as OperationalPushEventType;

      const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim().slice(0, 80) : '';
      const customerName =
        typeof req.body?.customerName === 'string' ? req.body.customerName.trim().slice(0, 120) : '';
      if (!orderId) {
        return res.status(400).json({ error: 'Nomor order wajib diisi.' });
      }

      const requestedBranchId = typeof req.body?.branchId === 'string' ? req.body.branchId : undefined;
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (!branchRes.ok) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const paymentAmount =
        eventType === 'payment_received' && typeof req.body?.paymentAmount === 'number'
          ? req.body.paymentAmount
          : undefined;
      const dedupeKey =
        typeof req.body?.dedupeKey === 'string' ? req.body.dedupeKey.trim().slice(0, 120) : undefined;

      const dispatchRes = await dispatchOperationalWebPush(ctx.adminClient, {
        tenantId: ctx.tenant.id,
        tenantOwnerUserId: ctx.tenant.owner_user_id,
        tenantPlan: ctx.tenant.plan,
        tenantMenuOverrides: ctx.tenant.menuOverrides,
        branchId: branchRes.branch.id,
        branchName: branchRes.branch.name || ctx.tenant.name || 'Cabang',
        callerUserId: ctx.callerUser.id,
        callerLevel: ctx.callerProfile.level,
        callerIsOwner: ctx.isOwner,
        eventType,
        orderId,
        customerName: customerName || 'Pelanggan',
        paymentAmount,
        dedupeKey,
        excludeCaller: true,
      });

      if (!dispatchRes.ok && dispatchRes.reason === 'caller_not_allowed') {
        return res.status(403).json({ error: 'Peran Anda tidak berwenang memicu notifikasi pembayaran.' });
      }

      return res.json(dispatchRes);
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal mengirim Web Push operasional.',
      });
    }
  });

  // Pemicu ringan auto-retention activity_logs per cabang aktif (berjalan di background/serverless)
  app.post('/api/activity-logs/retention-tick', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const requestedBranchId = typeof body.branchId === 'string' ? body.branchId.trim() : '';
      const branchRes = await resolveBranchForRequest(
        ctx.adminClient,
        ctx.tenant.id,
        ctx.callerProfile.branch_id,
        ctx.isOwner,
        requestedBranchId
      );
      if (branchRes.ok === false) {
        return res.status(branchRes.status).json({ error: branchRes.error });
      }

      const sweepRes = await runAutoRetentionSweepForBranch(ctx.adminClient, {
        tenantId: ctx.tenant.id,
        branchId: branchRes.branch.id,
      });

      return res.json(sweepRes);
    } catch (err: unknown) {
      return res.status(500).json({
        ok: false,
        deletedCount: 0,
        hasMore: false,
        error: err instanceof Error ? err.message : 'Gagal memproses retensi otomatis log aktivitas.',
      });
    }
  });

  // ============================================================================
  // MANAJEMEN PERANGKAT TERTAUT & SIMPAN LOGIN (LINKED DEVICES)
  // ============================================================================
  app.post('/api/devices/register', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const validated = validateRegisterDevicePayload(req.body);
      if ('error' in validated) {
        return res.status(400).json({ ok: false, error: validated.error });
      }

      let resolvedBranchId: string | null = ctx.callerProfile.branch_id || null;
      if (validated.value.branchId) {
        const branchRes = await resolveBranchForRequest(
          ctx.adminClient,
          ctx.tenant.id,
          ctx.callerProfile.branch_id,
          ctx.isOwner,
          validated.value.branchId
        );
        if (branchRes.ok) {
          resolvedBranchId = branchRes.branch.id;
        }
      }

      const regRes = await registerDeviceSession(ctx.adminClient, {
        tenantId: ctx.tenant.id,
        branchId: resolvedBranchId,
        userId: ctx.callerUser.id,
        userLevel: ctx.callerProfile.level,
        isOwner: ctx.isOwner,
        clientDeviceId: validated.value.clientDeviceId,
        platformType: validated.value.platformType,
        appPackage: validated.value.appPackage,
        browserName: validated.value.browserName,
        osName: validated.value.osName,
        userAgent: validated.value.userAgent || String(req.headers['user-agent'] || '').slice(0, 512) || null,
        ipAddress: req.ip || null,
        deviceLabel: validated.value.deviceLabel,
        rememberDevice: validated.value.rememberDevice,
      });

      if (regRes.ok === false) {
        if (regRes.schemaNotReady) {
          // Graceful fallback: jangan pernah memblokir login operasional jika migrasi 21 belum dijalankan
          return res.json({
            ok: false,
            schemaNotReady: true,
            message: regRes.error,
          });
        }
        return res.status(500).json({ ok: false, error: regRes.error });
      }

      return res.status(201).json({
        ok: true,
        schemaNotReady: false,
        session: regRes.session,
        deviceToken: regRes.deviceToken,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal mendaftarkan sesi perangkat.',
      });
    }
  });

  app.post('/api/devices/heartbeat', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const sessionId =
        typeof body.sessionId === 'string'
          ? body.sessionId.trim()
          : typeof req.headers['x-device-session-id'] === 'string'
            ? req.headers['x-device-session-id'].trim()
            : '';
      const deviceToken =
        typeof body.deviceToken === 'string'
          ? body.deviceToken.trim()
          : typeof req.headers['x-device-token'] === 'string'
            ? req.headers['x-device-token'].trim()
            : '';

      if (!sessionId || !deviceToken) {
        return res.status(400).json({
          ok: false,
          valid: false,
          code: 'DEVICE_TOKEN_MISSING',
          error: 'Identitas sesi perangkat tidak lengkap.',
        });
      }

      const rawBranchId = typeof body.branchId === 'string' ? body.branchId.trim() : '';
      let resolvedBranchId: string | null = null;
      if (rawBranchId && UUID_REGEX.test(rawBranchId)) {
        const branchRes = await resolveBranchForRequest(
          ctx.adminClient,
          ctx.tenant.id,
          ctx.callerProfile.branch_id,
          ctx.isOwner,
          rawBranchId
        );
        if (branchRes.ok) {
          resolvedBranchId = branchRes.branch.id;
        }
      }

      const hbRes = await heartbeatDeviceSession(ctx.adminClient, {
        tenantId: ctx.tenant.id,
        userId: ctx.callerUser.id,
        sessionId,
        deviceToken,
        branchId: resolvedBranchId,
        ipAddress: req.ip || null,
      });

      if (hbRes.valid === false) {
        const code =
          hbRes.status === 'expired'
            ? 'DEVICE_SESSION_EXPIRED'
            : hbRes.status === 'revoked'
              ? 'DEVICE_SESSION_REVOKED'
              : 'DEVICE_SESSION_INVALID';
        return res.status(401).json({
          ok: false,
          valid: false,
          code,
          revokeReason: hbRes.revokeReason || null,
          error: hbRes.message,
        });
      }

      if (hbRes.status === 'schema_not_ready') {
        return res.json({
          ok: true,
          valid: true,
          schemaNotReady: true,
        });
      }

      return res.json({
        ok: true,
        valid: true,
        schemaNotReady: false,
        expiresAt: hbRes.expiresAt,
        rememberDevice: hbRes.rememberDevice,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal memverifikasi status perangkat.',
      });
    }
  });

  app.get('/api/devices', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const currentSessionId =
        typeof req.headers['x-device-session-id'] === 'string'
          ? req.headers['x-device-session-id'].trim()
          : typeof req.query?.currentSessionId === 'string'
            ? req.query.currentSessionId.trim()
            : null;

      const listRes = await listUserDeviceSessions(ctx.adminClient, {
        tenantId: ctx.tenant.id,
        userId: ctx.callerUser.id,
        currentSessionId,
      });

      if (listRes.ok === false) {
        return res.status(500).json({ ok: false, error: listRes.error });
      }

      return res.json({
        ok: true,
        schemaNotReady: listRes.schemaNotReady,
        devices: listRes.devices,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal memuat daftar perangkat tertaut.',
      });
    }
  });

  app.patch('/api/devices/:sessionId/label', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const sessionId = String(req.params.sessionId || '').trim();
      const rawLabel =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>).deviceLabel : null;

      if (rawLabel !== null && rawLabel !== undefined && typeof rawLabel !== 'string') {
        return res.status(400).json({ ok: false, error: 'Label perangkat harus berupa teks.' });
      }

      const renameRes = await renameUserDeviceSession(ctx.adminClient, {
        tenantId: ctx.tenant.id,
        userId: ctx.callerUser.id,
        sessionId,
        deviceLabel: typeof rawLabel === 'string' ? rawLabel : null,
      });

      if (renameRes.ok === false) {
        return res.status(renameRes.status).json({
          ok: false,
          schemaNotReady: Boolean(renameRes.schemaNotReady),
          error: renameRes.error,
        });
      }

      return res.json({
        ok: true,
        deviceLabel: renameRes.deviceLabel,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal memperbarui nama perangkat.',
      });
    }
  });

  app.post('/api/devices/:sessionId/revoke', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const sessionId = String(req.params.sessionId || '').trim();
      const revokeRes = await revokeSingleUserDeviceSession(ctx.adminClient, {
        tenantId: ctx.tenant.id,
        userId: ctx.callerUser.id,
        sessionId,
      });

      if (revokeRes.ok === false) {
        return res.status(revokeRes.status).json({
          ok: false,
          schemaNotReady: Boolean(revokeRes.schemaNotReady),
          error: revokeRes.error,
        });
      }

      return res.json({ ok: true, revoked: true });
    } catch (err: unknown) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal memutuskan sesi perangkat.',
      });
    }
  });

  app.post('/api/devices/revoke-others', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const currentSessionId =
        typeof body.currentSessionId === 'string'
          ? body.currentSessionId.trim()
          : typeof req.headers['x-device-session-id'] === 'string'
            ? req.headers['x-device-session-id'].trim()
            : null;
      const authHeader = req.headers.authorization || '';
      const callerAccessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

      const revokeRes = await revokeOtherUserDeviceSessions(ctx.adminClient, {
        tenantId: ctx.tenant.id,
        userId: ctx.callerUser.id,
        currentSessionId,
        callerAccessToken,
      });

      if (revokeRes.ok === false) {
        return res.status(revokeRes.status).json({
          ok: false,
          schemaNotReady: Boolean(revokeRes.schemaNotReady),
          error: revokeRes.error,
        });
      }

      return res.json({
        ok: true,
        revokedCount: revokeRes.revokedCount,
        authOthersSignedOut: revokeRes.authOthersSignedOut,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal mengeluarkan semua perangkat lain.',
      });
    }
  });

  app.post('/api/devices/revoke-current', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantMember(req, res, { allowSuspended: true });
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const sessionId =
        typeof body.sessionId === 'string'
          ? body.sessionId.trim()
          : typeof req.headers['x-device-session-id'] === 'string'
            ? req.headers['x-device-session-id'].trim()
            : null;
      const deviceToken =
        typeof body.deviceToken === 'string'
          ? body.deviceToken.trim()
          : typeof req.headers['x-device-token'] === 'string'
            ? req.headers['x-device-token'].trim()
            : null;

      const revokeRes = await revokeCurrentUserDeviceSession(ctx.adminClient, {
        tenantId: ctx.tenant.id,
        userId: ctx.callerUser.id,
        sessionId,
        deviceToken,
      });

      return res.json({
        ok: true,
        schemaNotReady: Boolean(revokeRes.schemaNotReady),
      });
    } catch (err: unknown) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal menandai keluar sesi perangkat.',
      });
    }
  });

  return app;
}

async function startServer() {
  const app = createApiApp();
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = (await import(vitePkg)) as typeof import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
    const hasUrl = Boolean((process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim());
    const serviceKeyStatus = inspectServiceRoleKey(process.env.SUPABASE_SERVICE_ROLE_KEY || '');
    const envSource =
      [loadedEnvLocal ? '.env.local' : '', loadedEnvDefault ? '.env' : ''].filter(Boolean).join(', ') ||
      'process.env';
    if (!hasUrl || !serviceKeyStatus.configured || serviceKeyStatus.isWrongAnonKey) {
      console.warn(
        `[Env:${envSource}] Peringatan: Konfigurasi Supabase server belum siap (URL=${hasUrl ? 'OK' : 'KOSONG'}, SERVICE_ROLE_KEY=${
          !serviceKeyStatus.configured
            ? 'KOSONG'
            : serviceKeyStatus.isWrongAnonKey
            ? 'SALAH (terisi anon key)'
            : 'OK'
        }).`
      );
    } else {
      console.log(`[Env:${envSource}] Supabase Admin server siap.`);
      // Penjadwal ringan pembersihan otomatis log aktivitas (default 7 hari per cabang) pada runtime Node.js
      const runScheduledActivityRetentionSweep = () => {
        const { client: adminClient } = getSupabaseAdmin();
        if (!adminClient) return;
        void runAutoRetentionSweepAllBranches(adminClient).catch(() => {});
      };
      const initialTimer = setTimeout(runScheduledActivityRetentionSweep, 45_000);
      initialTimer.unref?.();
      const intervalTimer = setInterval(runScheduledActivityRetentionSweep, 30 * 60 * 1000);
      intervalTimer.unref?.();
    }
  });
}

const isServerlessRuntime = Boolean(
  process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NOW_REGION
);

if (!isServerlessRuntime) {
  void startServer();
}
