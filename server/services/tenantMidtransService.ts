import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_TENANT_MIDTRANS_FEE_CONFIG,
  DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS,
  sanitizeTenantMidtransFeeConfig,
  TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS,
  type EffectiveAddonAccess,
  type TenantMidtransConfigPublic,
  type TenantMidtransConfigResponse,
  type TenantMidtransConnectionStatus,
  type TenantMidtransEnvironment,
  type TenantMidtransPaymentMethodCode,
  type TenantMidtransTestResult,
} from '../../shared/tenantAiTypes.js';
import {
  decryptAddonSecret,
  encryptAddonSecret,
  isMasterKeyConfigured,
  maskGatewaySecretKey,
  SecretCryptoConfigError,
  SecretCryptoDecryptError,
} from '../utils/secretCrypto.js';
import {
  evaluateAddonAccess,
  loadTenantAddonsRows,
  type TenantSubscriptionSnapshot,
} from './addonEntitlementService.js';
import {
  normalizeMidtransEnvironment,
  testTenantMidtransConnection,
  validateMidtransCredentialsFormat,
} from '../payments/tenantMidtransClient.js';

const VALID_PAYMENT_METHOD_SET = new Set<string>(
  TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS.map((item) => item.code)
);

export function buildMidtransServerKeyAad(tenantId: string): string {
  return `${tenantId}:midtrans:server_key`;
}

export function isMissingTenantPaymentGatewaysSchemaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string; details?: string };
  const code = String(errObj.code || '').toUpperCase();
  const text = `${errObj.message || ''} ${errObj.details || ''}`.toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (text.includes('tenant_payment_gateways') &&
      (text.includes('does not exist') ||
        text.includes('could not find') ||
        text.includes('schema cache') ||
        text.includes('relation')))
  );
}

export function sanitizeAllowedPaymentMethods(raw: unknown): TenantMidtransPaymentMethodCode[] {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS];
  }
  const seen = new Set<TenantMidtransPaymentMethodCode>();
  for (const item of raw) {
    const code = String(item || '').trim().toLowerCase();
    if (VALID_PAYMENT_METHOD_SET.has(code)) {
      seen.add(code as TenantMidtransPaymentMethodCode);
    }
  }
  return seen.size > 0 ? Array.from(seen) : [...DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS];
}

function normalizeConnectionStatus(raw: unknown): TenantMidtransConnectionStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'connected' || s === 'failed') return s;
  return 'untested';
}

export function isMissingFeeConfigColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string; details?: string };
  const code = String(errObj.code || '').toUpperCase();
  const text = `${errObj.message || ''} ${errObj.details || ''}`.toLowerCase();
  return (
    (code === '42703' || code === 'PGRST204' || text.includes('column') || text.includes('schema cache')) &&
    text.includes('fee_config')
  );
}

export function mapGatewayRowToPublicConfig(
  tenantId: string,
  row: Record<string, unknown> | null | undefined
): TenantMidtransConfigPublic {
  if (!row) {
    return {
      tenantId,
      provider: 'midtrans',
      environment: 'sandbox',
      merchantId: '',
      clientKey: '',
      hasServerKey: false,
      serverKeyMasked: '',
      isEnabledByOwner: false,
      allowedPaymentMethods: [...DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS],
      feeConfig: sanitizeTenantMidtransFeeConfig(DEFAULT_TENANT_MIDTRANS_FEE_CONFIG),
      connectionStatus: 'untested',
      connectionMessage: '',
      lastTestedAt: null,
      updatedByEmail: null,
      updatedAt: null,
    };
  }

  const encrypted = typeof row.server_key_encrypted === 'string' ? row.server_key_encrypted.trim() : '';
  const hasServerKey = encrypted.length > 0;
  const masked =
    typeof row.server_key_masked === 'string' && row.server_key_masked.trim()
      ? row.server_key_masked.trim()
      : hasServerKey
        ? '••••••••'
        : '';

  return {
    tenantId,
    provider: 'midtrans',
    environment: normalizeMidtransEnvironment(row.environment),
    merchantId: typeof row.merchant_id === 'string' ? row.merchant_id : '',
    clientKey: typeof row.client_key === 'string' ? row.client_key : '',
    hasServerKey,
    serverKeyMasked: masked,
    isEnabledByOwner: Boolean(row.is_enabled_by_owner),
    allowedPaymentMethods: sanitizeAllowedPaymentMethods(row.allowed_payment_methods),
    feeConfig: sanitizeTenantMidtransFeeConfig(row.fee_config),
    connectionStatus: normalizeConnectionStatus(row.connection_status),
    connectionMessage: typeof row.connection_message === 'string' ? row.connection_message : '',
    lastTestedAt: typeof row.last_tested_at === 'string' ? row.last_tested_at : null,
    updatedByEmail: typeof row.updated_by_email === 'string' ? row.updated_by_email : null,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  };
}

/**
 * Owner can configure/toggle/test Midtrans whenever Developer enabled it & Tenant is active/unexpired,
 * INCLUDING when Owner temporarily paused it (`DISABLED_BY_OWNER`) so Owner can re-enable it.
 */
export function canOwnerConfigureMidtransAddon(effective: EffectiveAddonAccess): boolean {
  return effective.canAccess || effective.lockReason === 'DISABLED_BY_OWNER';
}

async function loadMidtransAddonAccess(
  adminClient: SupabaseClient,
  tenant: TenantSubscriptionSnapshot
): Promise<{ addonsSchemaNotReady: boolean; addonAccess: EffectiveAddonAccess }> {
  const addonsRes = await loadTenantAddonsRows(adminClient, tenant.id);
  const addonAccess = evaluateAddonAccess({
    tenant,
    addonCode: 'midtrans_gateway',
    record: addonsRes.records.midtrans_gateway,
  });
  return {
    addonsSchemaNotReady: addonsRes.schemaNotReady,
    addonAccess,
  };
}

async function loadRawGatewayRow(
  adminClient: SupabaseClient,
  tenantId: string
): Promise<{
  schemaNotReady: boolean;
  row: Record<string, unknown> | null;
}> {
  const { data, error } = await adminClient
    .from('tenant_payment_gateways')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('provider', 'midtrans')
    .maybeSingle();

  if (error) {
    if (isMissingTenantPaymentGatewaysSchemaError(error)) {
      return { schemaNotReady: true, row: null };
    }
    console.error('[tenantMidtransService] loadRawGatewayRow error:', error.message);
    throw new Error('Gagal memuat konfigurasi Midtrans toko saat ini. Silakan coba beberapa saat lagi.');
  }

  return {
    schemaNotReady: false,
    row: (data as Record<string, unknown> | null) || null,
  };
}

async function syncOwnerPauseFlagToTenantAddons(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  isEnabledByOwner: boolean;
  actorEmail: string;
}): Promise<void> {
  const { error } = await params.adminClient
    .from('tenant_addons')
    .update({
      disabled_by_owner: !params.isEnabledByOwner,
      updated_by_email: params.actorEmail,
      updated_at: new Date().toISOString(),
    })
    .eq('tenant_id', params.tenantId)
    .eq('addon_code', 'midtrans_gateway');

  // Non-fatal if tenant_addons row doesn't exist yet or migration not applied
  if (error) {
    console.warn('[tenantMidtransService] Gagal sinkronisasi disabled_by_owner:', error.message);
  }
}

export async function getOwnerMidtransGatewayConfig(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
}): Promise<TenantMidtransConfigResponse> {
  const [{ addonAccess }, gatewayRes] = await Promise.all([
    loadMidtransAddonAccess(params.adminClient, params.tenant),
    loadRawGatewayRow(params.adminClient, params.tenant.id),
  ]);

  return {
    ok: true,
    schemaNotReady: gatewayRes.schemaNotReady,
    masterKeyConfigured: isMasterKeyConfigured(),
    addonAccess,
    canConfigure: canOwnerConfigureMidtransAddon(addonAccess),
    config: mapGatewayRowToPublicConfig(params.tenant.id, gatewayRes.row),
  };
}

export async function saveOwnerMidtransGatewayConfig(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  actorUserId: string;
  actorEmail: string;
  input: {
    environment?: unknown;
    merchantId?: unknown;
    clientKey?: unknown;
    serverKey?: unknown;
    isEnabledByOwner?: unknown;
    allowedPaymentMethods?: unknown;
    feeConfig?: unknown;
  };
}): Promise<
  | (Omit<TenantMidtransConfigResponse, 'ok'> & { ok: true; serverKeyUpdated: boolean })
  | { ok: false; status: number; error: string }
> {
  const { addonAccess } = await loadMidtransAddonAccess(params.adminClient, params.tenant);
  if (!canOwnerConfigureMidtransAddon(addonAccess)) {
    return {
      ok: false,
      status: 403,
      error:
        addonAccess.lockMessage ||
        'Add-on Midtrans Payment Gateway belum aktif atau sedang terkunci untuk toko ini.',
    };
  }

  const existingRes = await loadRawGatewayRow(params.adminClient, params.tenant.id);
  if (existingRes.schemaNotReady) {
    console.error('[tenantMidtransService] Schema tenant_payment_gateways not ready (run stage 3.22 migration).');
    return {
      ok: false,
      status: 503,
      error:
        'Pengaturan pembayaran Midtrans sedang dalam penyiapan sistem. Silakan hubungi pengembang untuk menyelesaikan aktivasi.',
    };
  }

  const existing = existingRes.row;
  const existingPublic = mapGatewayRowToPublicConfig(params.tenant.id, existing);

  const nextEnvironment: TenantMidtransEnvironment =
    params.input.environment !== undefined
      ? normalizeMidtransEnvironment(params.input.environment)
      : existingPublic.environment;

  const nextMerchantId =
    params.input.merchantId !== undefined
      ? String(params.input.merchantId || '').trim().slice(0, 64)
      : existingPublic.merchantId;

  const nextClientKey =
    params.input.clientKey !== undefined
      ? String(params.input.clientKey || '').trim().slice(0, 160)
      : existingPublic.clientKey;

  const submittedServerKey =
    typeof params.input.serverKey === 'string' ? params.input.serverKey.trim() : '';

  const nextAllowedMethods =
    params.input.allowedPaymentMethods !== undefined
      ? sanitizeAllowedPaymentMethods(params.input.allowedPaymentMethods)
      : existingPublic.allowedPaymentMethods;

  const hasExplicitFeeConfig = params.input.feeConfig !== undefined;
  const nextFeeConfig = hasExplicitFeeConfig
    ? sanitizeTenantMidtransFeeConfig(params.input.feeConfig)
    : existingPublic.feeConfig;

  const nextIsEnabledByOwner =
    typeof params.input.isEnabledByOwner === 'boolean'
      ? params.input.isEnabledByOwner
      : existingPublic.isEnabledByOwner;

  const formatCheck = validateMidtransCredentialsFormat({
    environment: nextEnvironment,
    merchantId: nextMerchantId,
    clientKey: nextClientKey,
    serverKey: submittedServerKey || undefined,
  });
  if (!formatCheck.valid) {
    return {
      ok: false,
      status: 400,
      error: formatCheck.error || 'Format kredensial Midtrans tidak valid.',
    };
  }

  let nextServerKeyEncrypted: string | null =
    typeof existing?.server_key_encrypted === 'string' && existing.server_key_encrypted.trim()
      ? existing.server_key_encrypted.trim()
      : null;
  let nextServerKeyMasked = existingPublic.serverKeyMasked;
  let serverKeyUpdated = false;

  if (submittedServerKey) {
    try {
      nextServerKeyEncrypted = encryptAddonSecret({
        plaintext: submittedServerKey,
        aadContext: buildMidtransServerKeyAad(params.tenant.id),
      });
      nextServerKeyMasked = maskGatewaySecretKey(submittedServerKey);
      serverKeyUpdated = true;
    } catch (err: unknown) {
      console.error('[tenantMidtransService] Encrypt Server Key failed:', err instanceof Error ? err.message : err);
      if (err instanceof SecretCryptoConfigError) {
        return {
          ok: false,
          status: 503,
          error:
            'Layanan keamanan penyimpanan kunci sedang dalam penyiapan sistem. Silakan hubungi pengembang.',
        };
      }
      return {
        ok: false,
        status: 500,
        error: 'Gagal mengamankan Server Key Midtrans saat ini. Silakan coba beberapa saat lagi.',
      };
    }
  }

  if (nextIsEnabledByOwner && (!nextClientKey || !nextServerKeyEncrypted)) {
    return {
      ok: false,
      status: 400,
      error:
        'Client Key dan Server Key Midtrans wajib diisi sebelum mengaktifkan Midtrans untuk toko.',
    };
  }

  const envChanged = nextEnvironment !== existingPublic.environment;
  const credentialsChanged =
    envChanged ||
    serverKeyUpdated ||
    nextClientKey !== existingPublic.clientKey ||
    nextMerchantId !== existingPublic.merchantId;

  const nextConnectionStatus: TenantMidtransConnectionStatus = credentialsChanged
    ? 'untested'
    : existingPublic.connectionStatus;
  const nextConnectionMessage = credentialsChanged ? '' : existingPublic.connectionMessage;
  const nextLastTestedAt = credentialsChanged ? null : existingPublic.lastTestedAt;

  const basePayload = {
    tenant_id: params.tenant.id,
    provider: 'midtrans',
    environment: nextEnvironment,
    merchant_id: nextMerchantId,
    client_key: nextClientKey,
    server_key_encrypted: nextServerKeyEncrypted,
    server_key_masked: nextServerKeyMasked,
    is_enabled_by_owner: nextIsEnabledByOwner,
    allowed_payment_methods: nextAllowedMethods,
    connection_status: nextConnectionStatus,
    connection_message: nextConnectionMessage,
    last_tested_at: nextLastTestedAt,
    updated_by_user_id: params.actorUserId,
    updated_by_email: params.actorEmail,
    updated_at: new Date().toISOString(),
  };

  let { data: savedRow, error: upsertErr } = await params.adminClient
    .from('tenant_payment_gateways')
    .upsert({ ...basePayload, fee_config: nextFeeConfig }, { onConflict: 'tenant_id,provider' })
    .select('*')
    .single();

  if (upsertErr && isMissingFeeConfigColumnError(upsertErr)) {
    if (hasExplicitFeeConfig) {
      console.error('[tenantMidtransService] Column fee_config missing (run stage 3.24 migration).');
      return {
        ok: false,
        status: 503,
        error:
          'Pengaturan tarif biaya layanan Midtrans sedang dalam pembaruan sistem. Silakan hubungi pengembang.',
      };
    }
    const retryRes = await params.adminClient
      .from('tenant_payment_gateways')
      .upsert(basePayload, { onConflict: 'tenant_id,provider' })
      .select('*')
      .single();
    savedRow = retryRes.data;
    upsertErr = retryRes.error;
  }

  if (upsertErr || !savedRow) {
    console.error('[tenantMidtransService] Upsert config error:', upsertErr?.message || 'no row');
    return {
      ok: false,
      status: 500,
      error: 'Gagal menyimpan konfigurasi Midtrans saat ini. Silakan coba beberapa saat lagi.',
    };
  }

  await syncOwnerPauseFlagToTenantAddons({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    isEnabledByOwner: nextIsEnabledByOwner,
    actorEmail: params.actorEmail,
  });

  const refreshedAddon = await loadMidtransAddonAccess(params.adminClient, params.tenant);

  return {
    ok: true,
    schemaNotReady: false,
    masterKeyConfigured: isMasterKeyConfigured(),
    addonAccess: refreshedAddon.addonAccess,
    canConfigure: canOwnerConfigureMidtransAddon(refreshedAddon.addonAccess),
    config: mapGatewayRowToPublicConfig(params.tenant.id, savedRow as Record<string, unknown>),
    serverKeyUpdated,
  };
}

export async function toggleOwnerMidtransGateway(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  actorUserId: string;
  actorEmail: string;
  isEnabledByOwner: boolean;
}): Promise<
  | (Omit<TenantMidtransConfigResponse, 'ok'> & { ok: true })
  | { ok: false; status: number; error: string }
> {
  const { addonAccess } = await loadMidtransAddonAccess(params.adminClient, params.tenant);
  if (!canOwnerConfigureMidtransAddon(addonAccess)) {
    return {
      ok: false,
      status: 403,
      error:
        addonAccess.lockMessage ||
        'Add-on Midtrans Payment Gateway belum aktif atau sedang terkunci untuk toko ini.',
    };
  }

  const existingRes = await loadRawGatewayRow(params.adminClient, params.tenant.id);
  if (existingRes.schemaNotReady) {
    console.error('[tenantMidtransService] Schema tenant_payment_gateways not ready on toggle.');
    return {
      ok: false,
      status: 503,
      error:
        'Pengaturan pembayaran Midtrans sedang dalam penyiapan sistem. Silakan hubungi pengembang.',
    };
  }

  const existingPublic = mapGatewayRowToPublicConfig(params.tenant.id, existingRes.row);
  if (params.isEnabledByOwner && (!existingPublic.clientKey || !existingPublic.hasServerKey)) {
    return {
      ok: false,
      status: 400,
      error:
        'Lengkapi dan simpan Client Key serta Server Key Midtrans terlebih dahulu sebelum mengaktifkan gateway.',
    };
  }

  const togglePayload: Record<string, unknown> = {
    tenant_id: params.tenant.id,
    provider: 'midtrans',
    environment: existingPublic.environment,
    merchant_id: existingPublic.merchantId,
    client_key: existingPublic.clientKey,
    server_key_encrypted:
      typeof existingRes.row?.server_key_encrypted === 'string'
        ? existingRes.row.server_key_encrypted
        : null,
    server_key_masked: existingPublic.serverKeyMasked,
    is_enabled_by_owner: params.isEnabledByOwner,
    allowed_payment_methods: existingPublic.allowedPaymentMethods,
    connection_status: existingPublic.connectionStatus,
    connection_message: existingPublic.connectionMessage,
    last_tested_at: existingPublic.lastTestedAt,
    updated_by_user_id: params.actorUserId,
    updated_by_email: params.actorEmail,
    updated_at: new Date().toISOString(),
  };
  if (existingRes.row && Object.prototype.hasOwnProperty.call(existingRes.row, 'fee_config')) {
    togglePayload.fee_config = existingPublic.feeConfig;
  }

  const { data: savedRow, error: upsertErr } = await params.adminClient
    .from('tenant_payment_gateways')
    .upsert(togglePayload, { onConflict: 'tenant_id,provider' })
    .select('*')
    .single();

  if (upsertErr || !savedRow) {
    console.error('[tenantMidtransService] Toggle upsert error:', upsertErr?.message || 'no row');
    return {
      ok: false,
      status: 500,
      error: 'Gagal memperbarui status aktif Midtrans saat ini. Silakan coba beberapa saat lagi.',
    };
  }

  await syncOwnerPauseFlagToTenantAddons({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    isEnabledByOwner: params.isEnabledByOwner,
    actorEmail: params.actorEmail,
  });

  const refreshedAddon = await loadMidtransAddonAccess(params.adminClient, params.tenant);

  return {
    ok: true,
    schemaNotReady: false,
    masterKeyConfigured: isMasterKeyConfigured(),
    addonAccess: refreshedAddon.addonAccess,
    canConfigure: canOwnerConfigureMidtransAddon(refreshedAddon.addonAccess),
    config: mapGatewayRowToPublicConfig(params.tenant.id, savedRow as Record<string, unknown>),
  };
}

export async function runOwnerMidtransConnectionTest(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  actorUserId: string;
  actorEmail: string;
  input?: {
    environment?: unknown;
    merchantId?: unknown;
    clientKey?: unknown;
    serverKey?: unknown;
  };
}): Promise<
  | {
      ok: true;
      testResult: TenantMidtransTestResult;
      config: TenantMidtransConfigPublic;
    }
  | { ok: false; status: number; error: string }
> {
  const { addonAccess } = await loadMidtransAddonAccess(params.adminClient, params.tenant);
  if (!canOwnerConfigureMidtransAddon(addonAccess)) {
    return {
      ok: false,
      status: 403,
      error:
        addonAccess.lockMessage ||
        'Add-on Midtrans Payment Gateway belum aktif atau sedang terkunci untuk toko ini.',
    };
  }

  const existingRes = await loadRawGatewayRow(params.adminClient, params.tenant.id);
  if (existingRes.schemaNotReady) {
    console.error('[tenantMidtransService] Schema tenant_payment_gateways not ready on connection test.');
    return {
      ok: false,
      status: 503,
      error:
        'Pengaturan pembayaran Midtrans sedang dalam penyiapan sistem. Silakan hubungi pengembang.',
    };
  }

  const existingPublic = mapGatewayRowToPublicConfig(params.tenant.id, existingRes.row);
  const environment: TenantMidtransEnvironment =
    params.input?.environment !== undefined
      ? normalizeMidtransEnvironment(params.input.environment)
      : existingPublic.environment;

  const merchantId =
    params.input?.merchantId !== undefined
      ? String(params.input.merchantId || '').trim()
      : existingPublic.merchantId;

  const clientKey =
    params.input?.clientKey !== undefined
      ? String(params.input.clientKey || '').trim()
      : existingPublic.clientKey;

  const submittedServerKey =
    typeof params.input?.serverKey === 'string' ? params.input.serverKey.trim() : '';

  let serverKeyToTest = submittedServerKey;
  const testingSavedSecret = !submittedServerKey;

  if (!serverKeyToTest) {
    const encrypted =
      typeof existingRes.row?.server_key_encrypted === 'string'
        ? existingRes.row.server_key_encrypted.trim()
        : '';
    if (!encrypted) {
      return {
        ok: false,
        status: 400,
        error: 'Server Key Midtrans belum tersimpan. Masukkan Server Key lalu simpan atau uji koneksi.',
      };
    }
    try {
      serverKeyToTest = decryptAddonSecret({
        encryptedPayload: encrypted,
        aadContext: buildMidtransServerKeyAad(params.tenant.id),
      });
    } catch (err: unknown) {
      console.error('[tenantMidtransService] Decrypt Server Key failed:', err instanceof Error ? err.message : err);
      if (err instanceof SecretCryptoConfigError) {
        return {
          ok: false,
          status: 503,
          error:
            'Layanan keamanan penyimpanan kunci sedang dalam penyiapan sistem. Silakan hubungi pengembang.',
        };
      }
      if (err instanceof SecretCryptoDecryptError) {
        return {
          ok: false,
          status: 500,
          error:
            'Server Key tersimpan perlu diperbarui. Silakan masukkan ulang Server Key Midtrans Anda lalu simpan kembali.',
        };
      }
      return {
        ok: false,
        status: 500,
        error: 'Gagal membaca Server Key Midtrans tersimpan. Silakan coba lagi atau simpan ulang kunci Anda.',
      };
    }
  }

  const testResult = await testTenantMidtransConnection({
    environment,
    serverKey: serverKeyToTest,
    merchantId,
    clientKey,
  });

  // Persist connection test status only when testing the stored configuration for the matching environment
  let latestPublicConfig = existingPublic;
  if (existingRes.row && testingSavedSecret && environment === existingPublic.environment) {
    const { data: updatedRow } = await params.adminClient
      .from('tenant_payment_gateways')
      .update({
        connection_status: testResult.status,
        connection_message: testResult.message.slice(0, 240),
        last_tested_at: testResult.testedAt,
        updated_by_user_id: params.actorUserId,
        updated_by_email: params.actorEmail,
        updated_at: new Date().toISOString(),
      })
      .eq('tenant_id', params.tenant.id)
      .eq('provider', 'midtrans')
      .select('*')
      .maybeSingle();

    if (updatedRow) {
      latestPublicConfig = mapGatewayRowToPublicConfig(
        params.tenant.id,
        updatedRow as Record<string, unknown>
      );
    }
  }

  return {
    ok: true,
    testResult,
    config: latestPublicConfig,
  };
}
