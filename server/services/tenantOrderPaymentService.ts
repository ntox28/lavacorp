import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  calculateCustomerMidtransSurcharge,
  calculateTenantMidtransGatewayFee,
  DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS,
  sanitizeTenantMidtransFeeConfig,
  TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS,
  type PublicCekOrderOnlinePaymentInfo,
  type PublicCekOrderOrderPaymentSummary,
  type PublicCekOrderPaymentCheckoutResponse,
  type PublicCekOrderPaymentSyncResponse,
  type PublicCekOrderPaymentTransaction,
  type TenantMidtransEnvironment,
  type TenantMidtransFeeBorneBy,
  type TenantMidtransFeeConfig,
  type TenantMidtransFeeRuleSnapshot,
  type TenantMidtransPaymentMethodCode,
  type TenantOrderMidtransAvailabilityResponse,
  type TenantOrderPaymentChannel,
  type TenantOrderPaymentCheckoutResponse,
  type TenantOrderPaymentListResponse,
  type TenantOrderPaymentStage,
  type TenantOrderPaymentStatus,
  type TenantOrderPaymentSyncResponse,
  type TenantOrderPaymentTransactionPublic,
} from '../../shared/tenantAiTypes.js';
import {
  decryptAddonSecret,
  isMasterKeyConfigured,
  SecretCryptoConfigError,
  SecretCryptoDecryptError,
} from '../utils/secretCrypto.js';
import {
  evaluateAddonAccess,
  loadTenantAddonsRows,
  type TenantSubscriptionSnapshot,
} from './addonEntitlementService.js';
import {
  buildMidtransServerKeyAad,
  isMissingTenantPaymentGatewaysSchemaError,
  sanitizeAllowedPaymentMethods,
} from './tenantMidtransService.js';
import {
  checkTenantMidtransTransactionStatus,
  createTenantMidtransSnapTransaction,
  generateGlobalMidtransExternalOrderId,
  normalizeMidtransEnvironment,
  TenantMidtransApiError,
  verifyTenantMidtransWebhookSignature,
} from '../payments/tenantMidtransClient.js';

const VALID_STAGES = new Set<TenantOrderPaymentStage>(['dp', 'installment', 'settlement', 'full']);
const VALID_CHANNELS = new Set<TenantOrderPaymentChannel>(['receivables', 'pos', 'public_cek_order']);
const VALID_TX_STATUSES = new Set<TenantOrderPaymentStatus>([
  'initiated',
  'pending',
  'settled',
  'failed',
  'expired',
  'cancelled',
  'refunded',
]);

const VALID_PAYMENT_METHOD_CODES = new Set<TenantMidtransPaymentMethodCode>(
  TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS.map((item) => item.code)
);

function normalizeSelectedPaymentChannel(raw: unknown): TenantMidtransPaymentMethodCode | null {
  const s = String(raw || '').trim().toLowerCase() as TenantMidtransPaymentMethodCode;
  return VALID_PAYMENT_METHOD_CODES.has(s) ? s : null;
}

export function isMissingTenantOrderPaymentsSchemaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string; details?: string };
  const code = String(errObj.code || '').toUpperCase();
  const text = `${errObj.message || ''} ${errObj.details || ''}`.toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42883' ||
    ((text.includes('tenant_order_payment_transactions') ||
      text.includes('tenant_order_payment_event_logs') ||
      text.includes('apply_verified_tenant_order_payment')) &&
      (text.includes('does not exist') ||
        text.includes('could not find') ||
        text.includes('schema cache') ||
        text.includes('relation') ||
        text.includes('function')))
  );
}

export function isMissingSurchargeSchemaColumnsError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string; details?: string };
  const code = String(errObj.code || '').toUpperCase();
  const text = `${errObj.message || ''} ${errObj.details || ''}`.toLowerCase();
  return (
    (code === '42703' || code === 'PGRST204' || text.includes('column') || text.includes('schema cache')) &&
    (text.includes('principal_amount') ||
      text.includes('customer_fee_amount') ||
      text.includes('fee_borne_by') ||
      text.includes('selected_channel'))
  );
}

function normalizePaymentStage(raw: unknown): TenantOrderPaymentStage | null {
  const s = String(raw || '').trim().toLowerCase() as TenantOrderPaymentStage;
  return VALID_STAGES.has(s) ? s : null;
}

function normalizeChannel(raw: unknown): TenantOrderPaymentChannel {
  const s = String(raw || '').trim().toLowerCase() as TenantOrderPaymentChannel;
  return VALID_CHANNELS.has(s) ? s : 'receivables';
}

function normalizeTxStatus(raw: unknown): TenantOrderPaymentStatus {
  const s = String(raw || '').trim().toLowerCase() as TenantOrderPaymentStatus;
  return VALID_TX_STATUSES.has(s) ? s : 'pending';
}

function formatWibYmd(isoOrRaw?: string | null): string {
  const parsed = isoOrRaw ? new Date(isoOrRaw.replace(' ', 'T') + (isoOrRaw.includes('T') || isoOrRaw.includes('Z') ? '' : '+07:00')) : new Date();
  const dateObj = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const wibMs = dateObj.getTime() + 7 * 60 * 60 * 1000;
  const wibDate = new Date(wibMs);
  const y = wibDate.getUTCFullYear();
  const m = String(wibDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wibDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function mapOrderPaymentTxRowToPublic(
  row: Record<string, unknown>
): TenantOrderPaymentTransactionPublic {
  const amount = Math.max(0, Math.round(Number(row.amount || 0)));
  const feeBorneBy: TenantMidtransFeeBorneBy =
    String(row.fee_borne_by || '').trim().toLowerCase() === 'customer' ? 'customer' : 'merchant';
  const rawFee = Number(row.fee_amount);
  const feeAmount = Number.isFinite(rawFee)
    ? Math.min(amount, Math.max(0, Math.round(rawFee)))
    : 0;
  const rawCustomerFee = Number(row.customer_fee_amount);
  const customerFeeAmount =
    feeBorneBy === 'customer'
      ? Number.isFinite(rawCustomerFee) && rawCustomerFee >= 0
        ? Math.min(amount, Math.round(rawCustomerFee))
        : feeAmount
      : 0;
  const rawPrincipal = Number(row.principal_amount);
  const principalAmount =
    feeBorneBy === 'customer'
      ? Number.isFinite(rawPrincipal) && rawPrincipal > 0
        ? Math.min(amount, Math.round(rawPrincipal))
        : Math.max(0, amount - customerFeeAmount)
      : Number.isFinite(rawPrincipal) && rawPrincipal > 0
        ? Math.round(rawPrincipal)
        : amount;
  const rawNet = Number(row.net_amount);
  const netAmount =
    feeBorneBy === 'customer'
      ? principalAmount
      : row.net_amount !== undefined && row.net_amount !== null && Number.isFinite(rawNet) && rawNet > 0
        ? Math.min(amount, Math.max(0, Math.round(rawNet)))
        : Math.max(0, amount - feeAmount);
  const feeRuleSnapshot =
    row.fee_rule_snapshot &&
    typeof row.fee_rule_snapshot === 'object' &&
    !Array.isArray(row.fee_rule_snapshot) &&
    Object.keys(row.fee_rule_snapshot as Record<string, unknown>).length > 0
      ? (row.fee_rule_snapshot as TenantMidtransFeeRuleSnapshot)
      : null;

  return {
    id: String(row.id || ''),
    tenantId: String(row.tenant_id || ''),
    branchId: typeof row.branch_id === 'string' ? row.branch_id : null,
    orderId: String(row.order_id || ''),
    provider: 'midtrans',
    environment: normalizeMidtransEnvironment(row.environment),
    paymentStage: normalizePaymentStage(row.payment_stage) || 'full',
    channelSource: normalizeChannel(row.channel_source),
    externalOrderId: String(row.external_order_id || ''),
    externalTransactionId:
      typeof row.external_transaction_id === 'string' ? row.external_transaction_id : null,
    amount,
    principalAmount,
    customerFeeAmount,
    feeBorneBy,
    selectedChannel: normalizeSelectedPaymentChannel(row.selected_channel),
    feeAmount,
    netAmount,
    feeRuleSnapshot,
    currency: typeof row.currency === 'string' && row.currency ? row.currency : 'IDR',
    paymentType: typeof row.payment_type === 'string' ? row.payment_type : null,
    status: normalizeTxStatus(row.status),
    snapToken: typeof row.snap_token === 'string' ? row.snap_token : null,
    redirectUrl: typeof row.redirect_url === 'string' ? row.redirect_url : null,
    clientKey: typeof row.client_key_snapshot === 'string' ? row.client_key_snapshot : '',
    customerName: typeof row.customer_name === 'string' ? row.customer_name : '',
    createdByLabel: typeof row.created_by_label === 'string' ? row.created_by_label : '',
    verifiedAt: typeof row.verified_at === 'string' ? row.verified_at : null,
    appliedToReceivableAt:
      typeof row.applied_to_receivable_at === 'string' ? row.applied_to_receivable_at : null,
    expiresAt: typeof row.expires_at === 'string' ? row.expires_at : null,
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
  };
}

interface ResolvedTenantGatewayRuntime {
  ok: true;
  environment: TenantMidtransEnvironment;
  merchantId: string;
  clientKey: string;
  serverKey: string;
  allowedPaymentMethods: ReturnType<typeof sanitizeAllowedPaymentMethods>;
  feeConfig: TenantMidtransFeeConfig;
}

interface ResolvedTenantGatewayFailure {
  ok: false;
  status: number;
  schemaNotReady?: boolean;
  error: string;
}

async function loadRawTenantMidtransGatewayRow(
  adminClient: SupabaseClient,
  tenantId: string
): Promise<{ schemaNotReady: boolean; row: Record<string, unknown> | null }> {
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
    console.error('[tenantOrderPaymentService] loadRawTenantMidtransGatewayRow error:', error.message);
    throw new Error('Gagal memuat konfigurasi pembayaran online saat ini.');
  }

  return {
    schemaNotReady: false,
    row: (data as Record<string, unknown> | null) || null,
  };
}

export async function resolveActiveTenantMidtransRuntime(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  requireAddonActive?: boolean;
  requireOwnerEnabled?: boolean;
  expectedEnvironment?: TenantMidtransEnvironment;
}): Promise<ResolvedTenantGatewayRuntime | ResolvedTenantGatewayFailure> {
  const requireAddon = params.requireAddonActive !== false;
  const requireEnabled = params.requireOwnerEnabled !== false;

  if (requireAddon) {
    const addonsRes = await loadTenantAddonsRows(params.adminClient, params.tenant.id);
    const addonAccess = evaluateAddonAccess({
      tenant: params.tenant,
      addonCode: 'midtrans_gateway',
      record: addonsRes.records.midtrans_gateway,
    });
    if (!addonAccess.canAccess) {
      return {
        ok: false,
        status: 403,
        error:
          addonAccess.lockMessage ||
          'Add-on Midtrans Payment Gateway belum aktif atau sedang dijeda.',
      };
    }
  }

  const gatewayRes = await loadRawTenantMidtransGatewayRow(params.adminClient, params.tenant.id);
  if (gatewayRes.schemaNotReady) {
    console.error('[tenantOrderPaymentService] tenant_payment_gateways schema not ready.');
    return {
      ok: false,
      status: 503,
      schemaNotReady: true,
      error:
        'Layanan pembayaran online sedang dalam penyiapan sistem. Silakan gunakan pembayaran manual terlebih dahulu.',
    };
  }

  const row = gatewayRes.row;
  if (!row) {
    return {
      ok: false,
      status: 400,
      error: 'Pembayaran online Midtrans belum diatur oleh Owner toko.',
    };
  }

  if (requireEnabled && !Boolean(row.is_enabled_by_owner)) {
    return {
      ok: false,
      status: 403,
      error: 'Pembayaran online Midtrans toko sedang dinonaktifkan sementara oleh Owner.',
    };
  }

  const environment = normalizeMidtransEnvironment(row.environment);
  if (params.expectedEnvironment && environment !== params.expectedEnvironment) {
    const currentLabel = environment === 'production' ? 'Production' : 'Sandbox';
    const expectedLabel = params.expectedEnvironment === 'production' ? 'Production' : 'Sandbox';
    return {
      ok: false,
      status: 409,
      error: `Mode Midtrans toko saat ini (${currentLabel}) berbeda dengan mode saat transaksi ini dibuat (${expectedLabel}).`,
    };
  }

  const clientKey = typeof row.client_key === 'string' ? row.client_key.trim() : '';
  const encryptedServerKey =
    typeof row.server_key_encrypted === 'string' ? row.server_key_encrypted.trim() : '';

  if (!clientKey || !encryptedServerKey) {
    return {
      ok: false,
      status: 400,
      error: 'Pengaturan kunci Midtrans toko belum lengkap. Silakan hubungi Owner toko.',
    };
  }

  if (!isMasterKeyConfigured()) {
    console.error('[tenantOrderPaymentService] ADDON_CREDENTIALS_MASTER_KEY is not configured.');
    return {
      ok: false,
      status: 503,
      error:
        'Layanan pembayaran online sedang dalam penyiapan sistem. Silakan hubungi pengembang atau gunakan pembayaran manual terlebih dahulu.',
    };
  }

  try {
    const serverKey = decryptAddonSecret({
      encryptedPayload: encryptedServerKey,
      aadContext: buildMidtransServerKeyAad(params.tenant.id),
    });
    return {
      ok: true,
      environment,
      merchantId: typeof row.merchant_id === 'string' ? row.merchant_id.trim() : '',
      clientKey,
      serverKey,
      allowedPaymentMethods: sanitizeAllowedPaymentMethods(row.allowed_payment_methods),
      feeConfig: sanitizeTenantMidtransFeeConfig(row.fee_config),
    };
  } catch (err: unknown) {
    console.error(
      '[tenantOrderPaymentService] Decrypt tenant Midtrans key failed:',
      err instanceof Error ? err.message : err
    );
    if (err instanceof SecretCryptoConfigError) {
      return {
        ok: false,
        status: 503,
        error:
          'Layanan pembayaran online sedang dalam penyiapan sistem. Silakan hubungi pengembang.',
      };
    }
    if (err instanceof SecretCryptoDecryptError) {
      return {
        ok: false,
        status: 500,
        error:
          'Kredensial Midtrans toko perlu disimpan ulang oleh Owner di menu Pengaturan agar dapat digunakan kembali.',
      };
    }
    throw err;
  }
}

interface AuthoritativeOrderState {
  orderId: string;
  tenantId: string;
  branchId: string | null;
  customerName: string;
  customerPhone: string;
  orderDate: string;
  totalAmount: number;
  discount: number;
  totalPaid: number;
  remainingAmount: number;
  paymentStatus: 'Belum Lunas' | 'Lunas';
  hasReceivable: boolean;
}

async function loadAuthoritativeOrderState(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  orderId: string;
  callerBranchId?: string | null;
  isOwner?: boolean;
}): Promise<
  | { ok: true; state: AuthoritativeOrderState }
  | { ok: false; status: number; error: string }
> {
  const cleanOrderId = String(params.orderId || '').trim();
  if (!cleanOrderId) {
    return { ok: false, status: 400, error: 'Nomor nota order wajib diisi.' };
  }

  const { data: orderRow, error: orderErr } = await params.adminClient
    .from('orders')
    .select('id, tenant_id, branch_id, customer, orderDate, totalPrice')
    .eq('tenant_id', params.tenantId)
    .eq('id', cleanOrderId)
    .maybeSingle();

  if (orderErr) {
    console.error('[tenantOrderPaymentService] loadAuthoritativeOrderState orderErr:', orderErr.message);
    throw new Error('Gagal membaca data nota pesanan saat ini.');
  }
  if (!orderRow) {
    return {
      ok: false,
      status: 404,
      error: `Nota order ${cleanOrderId} tidak ditemukan pada toko ini.`,
    };
  }

  const orderBranchId = typeof orderRow.branch_id === 'string' ? orderRow.branch_id : null;
  if (!params.isOwner && params.callerBranchId && orderBranchId && orderBranchId !== params.callerBranchId) {
    return {
      ok: false,
      status: 403,
      error: 'Anda tidak memiliki akses ke nota milik cabang lain.',
    };
  }

  const { data: recRow, error: recErr } = await params.adminClient
    .from('receivables')
    .select('id, branch_id, customer, amount, discount, paymentStatus, payments')
    .eq('tenant_id', params.tenantId)
    .eq('id', cleanOrderId)
    .maybeSingle();

  if (recErr) {
    console.error('[tenantOrderPaymentService] loadAuthoritativeOrderState recErr:', recErr.message);
    throw new Error('Gagal membaca data piutang nota saat ini.');
  }

  const hasReceivable = Boolean(recRow);
  const grossRaw = hasReceivable && recRow?.amount !== undefined && recRow?.amount !== null
    ? Number(recRow.amount)
    : Number(orderRow.totalPrice || 0);
  const totalAmount = Math.max(0, Math.round(Number.isFinite(grossRaw) ? grossRaw : 0));
  const discountRaw = hasReceivable ? Number(recRow?.discount || 0) : 0;
  const discount = Math.max(0, Math.round(Number.isFinite(discountRaw) ? discountRaw : 0));

  const paymentsArr =
    hasReceivable && Array.isArray(recRow?.payments)
      ? (recRow.payments as Array<Record<string, unknown>>)
      : [];
  let totalPaid = 0;
  for (const p of paymentsArr) {
    const amt = Number(p?.amount || 0);
    if (Number.isFinite(amt) && amt > 0) {
      totalPaid += amt;
    }
  }
  totalPaid = Math.max(0, Math.round(totalPaid));

  const netAmount = Math.max(0, totalAmount - discount);
  const isMarkedPaid =
    hasReceivable &&
    String(recRow?.paymentStatus || '').trim().toLowerCase() === 'lunas';

  if (isMarkedPaid && totalPaid === 0 && netAmount > 0) {
    totalPaid = netAmount;
  }

  const remainingAmount = isMarkedPaid ? 0 : Math.max(0, netAmount - totalPaid);
  const paymentStatus: 'Belum Lunas' | 'Lunas' =
    isMarkedPaid || (remainingAmount <= 0 && (netAmount > 0 || totalPaid > 0))
      ? 'Lunas'
      : 'Belum Lunas';

  const customerName = String(recRow?.customer || orderRow.customer || '').trim();
  let customerPhone = '';
  if (customerName) {
    const { data: custRow } = await params.adminClient
      .from('customers')
      .select('contact')
      .eq('tenant_id', params.tenantId)
      .ilike('name', customerName)
      .limit(1)
      .maybeSingle();
    if (custRow && typeof custRow.contact === 'string') {
      customerPhone = custRow.contact.trim();
    }
  }

  return {
    ok: true,
    state: {
      orderId: String(orderRow.id),
      tenantId: params.tenantId,
      branchId: (typeof recRow?.branch_id === 'string' ? recRow.branch_id : null) || orderBranchId,
      customerName,
      customerPhone,
      orderDate: String(orderRow.orderDate || ''),
      totalAmount,
      discount,
      totalPaid,
      remainingAmount,
      paymentStatus,
      hasReceivable,
    },
  };
}

export async function getTenantOrderMidtransAvailability(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
}): Promise<TenantOrderMidtransAvailabilityResponse> {
  const [addonsRes, gatewayRes] = await Promise.all([
    loadTenantAddonsRows(params.adminClient, params.tenant.id),
    loadRawTenantMidtransGatewayRow(params.adminClient, params.tenant.id),
  ]);

  const addonAccess = evaluateAddonAccess({
    tenant: params.tenant,
    addonCode: 'midtrans_gateway',
    record: addonsRes.records.midtrans_gateway,
  });

  if (gatewayRes.schemaNotReady) {
    return {
      ok: true,
      available: false,
      schemaNotReady: true,
      reason: 'Layanan pembayaran online sedang dalam penyiapan sistem.',
      environment: 'sandbox',
      clientKey: '',
      allowedPaymentMethods: [...DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS],
      feeConfig: sanitizeTenantMidtransFeeConfig(null),
      addonAccess,
    };
  }

  const row = gatewayRes.row;
  const environment = normalizeMidtransEnvironment(row?.environment);
  const clientKey = typeof row?.client_key === 'string' ? row.client_key.trim() : '';
  const hasServerKey =
    typeof row?.server_key_encrypted === 'string' && row.server_key_encrypted.trim().length > 0;
  const isEnabledByOwner = Boolean(row?.is_enabled_by_owner);
  const allowedPaymentMethods = sanitizeAllowedPaymentMethods(row?.allowed_payment_methods);
  const feeConfig = sanitizeTenantMidtransFeeConfig(row?.fee_config);

  if (!addonAccess.canAccess) {
    return {
      ok: true,
      available: false,
      reason: addonAccess.lockMessage || 'Add-on Midtrans tidak aktif.',
      environment,
      clientKey: '',
      allowedPaymentMethods,
      feeConfig,
      addonAccess,
    };
  }

  if (!row || !isEnabledByOwner || !clientKey || !hasServerKey) {
    return {
      ok: true,
      available: false,
      reason: !row || !clientKey || !hasServerKey
        ? 'Pengaturan pembayaran online Midtrans toko belum dilengkapi oleh Owner.'
        : 'Pembayaran online Midtrans toko sedang dinonaktifkan sementara oleh Owner.',
      environment,
      clientKey: '',
      allowedPaymentMethods,
      feeConfig,
      addonAccess,
    };
  }

  if (!isMasterKeyConfigured()) {
    return {
      ok: true,
      available: false,
      reason: 'Layanan pembayaran online sedang dalam penyiapan sistem.',
      environment,
      clientKey: '',
      allowedPaymentMethods,
      feeConfig,
      addonAccess,
    };
  }

  return {
    ok: true,
    available: true,
    environment,
    clientKey,
    allowedPaymentMethods,
    feeConfig,
    addonAccess,
  };
}

export async function listTenantOrderPaymentTransactions(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  callerBranchId?: string | null;
  isOwner?: boolean;
  orderId: string;
}): Promise<
  | (Omit<TenantOrderPaymentListResponse, 'ok'> & { ok: true })
  | { ok: false; status: number; schemaNotReady?: boolean; error: string }
> {
  const orderRes = await loadAuthoritativeOrderState({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    orderId: params.orderId,
    callerBranchId: params.callerBranchId,
    isOwner: params.isOwner,
  });
  if (orderRes.ok === false) {
    return orderRes;
  }

  const { data: rows, error } = await params.adminClient
    .from('tenant_order_payment_transactions')
    .select('*')
    .eq('tenant_id', params.tenant.id)
    .eq('order_id', orderRes.state.orderId)
    .order('created_at', { ascending: false })
    .limit(30);

  if (error) {
    if (isMissingTenantOrderPaymentsSchemaError(error)) {
      return {
        ok: true,
        schemaNotReady: true,
        orderId: orderRes.state.orderId,
        totalAmount: orderRes.state.totalAmount,
        discount: orderRes.state.discount,
        totalPaid: orderRes.state.totalPaid,
        remainingAmount: orderRes.state.remainingAmount,
        paymentStatus: orderRes.state.paymentStatus,
        transactions: [],
      };
    }
    console.error('[tenantOrderPaymentService] listTenantOrderPaymentTransactions error:', error.message);
    throw new Error('Gagal memuat riwayat transaksi pembayaran online saat ini.');
  }

  return {
    ok: true,
    orderId: orderRes.state.orderId,
    totalAmount: orderRes.state.totalAmount,
    discount: orderRes.state.discount,
    totalPaid: orderRes.state.totalPaid,
    remainingAmount: orderRes.state.remainingAmount,
    paymentStatus: orderRes.state.paymentStatus,
    transactions: (rows || []).map((r) => mapOrderPaymentTxRowToPublic(r as Record<string, unknown>)),
  };
}

export async function createTenantOrderMidtransCheckout(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  callerUserId: string | null;
  callerLabel: string;
  callerBranchId?: string | null;
  isOwner?: boolean;
  input: {
    orderId?: unknown;
    amount?: unknown;
    selectedChannel?: unknown;
    paymentStage?: unknown;
    channelSource?: unknown;
    idempotencyKey?: unknown;
  };
  fetchImpl?: typeof fetch;
}): Promise<
  | (Omit<TenantOrderPaymentCheckoutResponse, 'ok'> & { ok: true })
  | { ok: false; status: number; schemaNotReady?: boolean; error: string }
> {
  const runtime = await resolveActiveTenantMidtransRuntime({
    adminClient: params.adminClient,
    tenant: params.tenant,
    requireAddonActive: true,
    requireOwnerEnabled: true,
  });
  if (runtime.ok === false) {
    return runtime;
  }

  const orderId = String(params.input.orderId || '').trim();
  const orderRes = await loadAuthoritativeOrderState({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    orderId,
    callerBranchId: params.callerBranchId,
    isOwner: params.isOwner,
  });
  if (orderRes.ok === false) {
    return orderRes;
  }

  const order = orderRes.state;
  if (order.paymentStatus === 'Lunas' || order.remainingAmount <= 0) {
    return {
      ok: false,
      status: 400,
      error: `Nota ${order.orderId} sudah lunas dan tidak memerlukan tagihan pembayaran baru.`,
    };
  }

  const requestedPrincipalRaw =
    params.input.amount !== undefined && params.input.amount !== null && params.input.amount !== ''
      ? Math.round(Number(params.input.amount))
      : order.remainingAmount;

  if (!Number.isFinite(requestedPrincipalRaw) || requestedPrincipalRaw <= 0) {
    return {
      ok: false,
      status: 400,
      error: 'Nominal tagihan pembayaran harus lebih besar dari Rp 0.',
    };
  }

  const minAllowed = Math.min(1000, order.remainingAmount);
  if (requestedPrincipalRaw < minAllowed) {
    return {
      ok: false,
      status: 400,
      error: `Nominal pembayaran minimal adalah Rp ${minAllowed.toLocaleString('id-ID')}.`,
    };
  }

  if (requestedPrincipalRaw > order.remainingAmount) {
    return {
      ok: false,
      status: 400,
      error: `Nominal tagihan (Rp ${requestedPrincipalRaw.toLocaleString('id-ID')}) melebihi sisa tagihan (Rp ${order.remainingAmount.toLocaleString('id-ID')}).`,
    };
  }

  const requestedChannel = normalizeSelectedPaymentChannel(params.input.selectedChannel);
  const selectedChannel: TenantMidtransPaymentMethodCode | null =
    requestedChannel && runtime.allowedPaymentMethods.includes(requestedChannel)
      ? requestedChannel
      : !requestedChannel && runtime.allowedPaymentMethods.length === 1
        ? runtime.allowedPaymentMethods[0]
        : null;

  if (!selectedChannel) {
    return {
      ok: false,
      status: 400,
      error: 'Silakan pilih kanal pembayaran online yang aktif terlebih dahulu.',
    };
  }

  const surcharge = calculateCustomerMidtransSurcharge({
    principalAmount: requestedPrincipalRaw,
    selectedChannel,
    feeConfig: runtime.feeConfig,
  });

  const requestedStage = normalizePaymentStage(params.input.paymentStage);
  let resolvedStage: TenantOrderPaymentStage;
  if (requestedPrincipalRaw >= order.remainingAmount) {
    resolvedStage = order.totalPaid > 0 ? 'settlement' : 'full';
  } else if (requestedStage === 'dp' || requestedStage === 'installment') {
    resolvedStage = requestedStage;
  } else {
    resolvedStage = order.totalPaid > 0 ? 'installment' : 'dp';
  }

  const channelSource = normalizeChannel(params.input.channelSource);

  const rawIdempotency =
    typeof params.input.idempotencyKey === 'string' ? params.input.idempotencyKey.trim() : '';
  const idempotencyKey =
    rawIdempotency && rawIdempotency.length >= 8 && rawIdempotency.length <= 120
      ? rawIdempotency
      : `ord-${params.tenant.id.slice(0, 8)}-${order.orderId}-${resolvedStage}-${selectedChannel}-${surcharge.principalAmount}-${crypto.randomUUID()}`;

  // Check idempotency match first so rapid double-clicks return the same Snap token cleanly
  const existingByIdem = await params.adminClient
    .from('tenant_order_payment_transactions')
    .select('*')
    .eq('tenant_id', params.tenant.id)
    .eq('idempotency_key', idempotencyKey)
    .maybeSingle();

  if (existingByIdem.error) {
    if (isMissingTenantOrderPaymentsSchemaError(existingByIdem.error)) {
      console.error('[tenantOrderPaymentService] tenant_order_payment_transactions schema not ready (run stage 3.23/3.25).');
      return {
        ok: false,
        status: 503,
        schemaNotReady: true,
        error:
          'Layanan pembayaran online sedang dalam penyiapan sistem. Silakan gunakan pembayaran manual terlebih dahulu.',
      };
    }
    console.error('[tenantOrderPaymentService] idempotency lookup error:', existingByIdem.error.message);
    throw new Error('Gagal memproses transaksi pembayaran online saat ini.');
  }

  if (existingByIdem.data) {
    const existingPublic = mapOrderPaymentTxRowToPublic(
      existingByIdem.data as Record<string, unknown>
    );
    return {
      ok: true,
      reused: true,
      transaction: existingPublic,
      environment: existingPublic.environment,
      clientKey: existingPublic.clientKey || runtime.clientKey,
      orderSummary: {
        orderId: order.orderId,
        totalAmount: order.totalAmount,
        discount: order.discount,
        totalPaid: order.totalPaid,
        remainingAmount: order.remainingAmount,
        paymentStatus: order.paymentStatus,
      },
    };
  }

  const externalOrderId = generateGlobalMidtransExternalOrderId({
    tenantId: params.tenant.id,
    orderId: order.orderId,
    paymentStage: resolvedStage,
  });

  let snapResult;
  try {
    snapResult = await createTenantMidtransSnapTransaction({
      environment: runtime.environment,
      serverKey: runtime.serverKey,
      externalOrderId,
      idempotencyKey,
      amount: surcharge.totalChargedAmount,
      principalAmount: surcharge.principalAmount,
      customerFeeAmount: surcharge.customerFeeAmount,
      orderId: order.orderId,
      paymentStage: resolvedStage,
      customerName: order.customerName || 'Pelanggan',
      customerPhone: order.customerPhone,
      selectedChannel,
      allowedPaymentMethods: [selectedChannel],
      expiryMinutes: 1440,
      fetchImpl: params.fetchImpl,
    });
  } catch (err: unknown) {
    if (err instanceof TenantMidtransApiError) {
      console.error('[tenantOrderPaymentService] Snap checkout rejected:', err.message);
      return {
        ok: false,
        status: err.suggestedStatus,
        error: err.userMessage,
      };
    }
    console.error('[tenantOrderPaymentService] Snap checkout unexpected error:', err);
    return {
      ok: false,
      status: 502,
      error: 'Koneksi ke layanan pembayaran sedang bermasalah. Silakan coba beberapa saat lagi.',
    };
  }

  const expiresAtIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const { data: insertedRow, error: insertErr } = await params.adminClient
    .from('tenant_order_payment_transactions')
    .insert({
      tenant_id: params.tenant.id,
      branch_id: order.branchId,
      order_id: order.orderId,
      provider: 'midtrans',
      environment: runtime.environment,
      payment_stage: resolvedStage,
      channel_source: channelSource,
      external_order_id: externalOrderId,
      idempotency_key: idempotencyKey,
      amount: surcharge.totalChargedAmount,
      principal_amount: surcharge.principalAmount,
      customer_fee_amount: surcharge.customerFeeAmount,
      fee_borne_by: 'customer',
      selected_channel: selectedChannel,
      fee_amount: surcharge.customerFeeAmount,
      net_amount: surcharge.principalAmount,
      fee_rule_snapshot: surcharge.snapshot,
      currency: 'IDR',
      payment_type: selectedChannel,
      status: 'pending',
      snap_token: snapResult.snapToken,
      redirect_url: snapResult.redirectUrl,
      client_key_snapshot: runtime.clientKey,
      customer_name: order.customerName,
      created_by_user_id: params.callerUserId,
      created_by_label: String(params.callerLabel || '').slice(0, 120),
      raw_response: snapResult.rawResponse,
      expires_at: expiresAtIso,
    })
    .select('*')
    .single();

  if (insertErr) {
    if (
      isMissingTenantOrderPaymentsSchemaError(insertErr) ||
      isMissingSurchargeSchemaColumnsError(insertErr)
    ) {
      console.error(
        '[tenantOrderPaymentService] Surcharge/order payments schema not ready (run stage 3.25 migration):',
        insertErr.message
      );
      return {
        ok: false,
        status: 503,
        schemaNotReady: true,
        error:
          'Layanan pembayaran online sedang dalam pembaruan sistem. Silakan hubungi pengembang atau gunakan pembayaran manual terlebih dahulu.',
      };
    }
    console.error('[tenantOrderPaymentService] Insert order payment tx error:', insertErr.message);
    throw new Error('Gagal menyimpan transaksi pembayaran online saat ini.');
  }

  return {
    ok: true,
    reused: false,
    transaction: mapOrderPaymentTxRowToPublic(insertedRow as Record<string, unknown>),
    environment: runtime.environment,
    clientKey: runtime.clientKey,
    orderSummary: {
      orderId: order.orderId,
      totalAmount: order.totalAmount,
      discount: order.discount,
      totalPaid: order.totalPaid,
      remainingAmount: order.remainingAmount,
      paymentStatus: order.paymentStatus,
    },
  };
}

async function invokeApplyVerifiedTenantOrderPaymentRpc(params: {
  adminClient: SupabaseClient;
  externalOrderId: string;
  externalTransactionId: string | null;
  paymentType: string;
  grossAmount: number;
  paymentDate: string;
  rawPayload: Record<string, unknown>;
  feeConfig: TenantMidtransFeeConfig;
  txContext?: {
    feeBorneBy: TenantMidtransFeeBorneBy;
    principalAmount: number;
    customerFeeAmount: number;
    selectedChannel?: TenantMidtransPaymentMethodCode | null;
    feeRuleSnapshot?: TenantMidtransFeeRuleSnapshot | null;
  };
}): Promise<{
  data: unknown;
  error: { code?: string; message?: string; details?: string } | null;
  feeAmount: number;
  netAmount: number;
}> {
  const isCustomerBorne = params.txContext?.feeBorneBy === 'customer';
  const calculated = isCustomerBorne
    ? {
        feeAmount: Math.max(0, Math.round(params.txContext?.customerFeeAmount || 0)),
        netAmount: Math.max(0, Math.round(params.txContext?.principalAmount || 0)),
        snapshot: params.txContext?.feeRuleSnapshot || {
          channel: params.txContext?.selectedChannel || null,
          mode: 'fixed' as const,
          fixedAmount: Math.max(0, Math.round(params.txContext?.customerFeeAmount || 0)),
          percentRate: 0,
          feeAmount: Math.max(0, Math.round(params.txContext?.customerFeeAmount || 0)),
          netAmount: Math.max(0, Math.round(params.txContext?.principalAmount || 0)),
          feeBorneBy: 'customer' as const,
          principalAmount: Math.max(0, Math.round(params.txContext?.principalAmount || 0)),
          customerFeeAmount: Math.max(0, Math.round(params.txContext?.customerFeeAmount || 0)),
          totalChargedAmount: Math.max(0, Math.round(params.grossAmount)),
        },
      }
    : calculateTenantMidtransGatewayFee({
        grossAmount: params.grossAmount,
        paymentType: params.paymentType,
        feeConfig: params.feeConfig,
      });

  const baseArgs = {
    p_external_order_id: params.externalOrderId,
    p_external_transaction_id: params.externalTransactionId,
    p_payment_type: params.paymentType,
    p_gross_amount: params.grossAmount,
    p_payment_date: params.paymentDate,
    p_raw_payload: params.rawPayload,
  };

  let res = await params.adminClient.rpc('apply_verified_tenant_order_payment', {
    ...baseArgs,
    p_fee_amount: calculated.feeAmount,
    p_fee_rule_snapshot: calculated.snapshot,
  });

  // Zero-downtime fallback if SQL 3.24+ (8-arg RPC) hasn't been applied yet
  if (res.error) {
    const code = String((res.error as { code?: string }).code || '').toUpperCase();
    const msg = String(res.error.message || '').toLowerCase();
    const isSignatureMismatch =
      code === 'PGRST202' ||
      (code === '42883' && msg.includes('p_fee_amount')) ||
      (msg.includes('apply_verified_tenant_order_payment') &&
        (msg.includes('p_fee_amount') || msg.includes('could not find the function')));
    if (isSignatureMismatch) {
      res = await params.adminClient.rpc('apply_verified_tenant_order_payment', baseArgs);
    }
  }

  return {
    data: res.data,
    error: (res.error as { code?: string; message?: string; details?: string } | null) || null,
    feeAmount: calculated.feeAmount,
    netAmount: calculated.netAmount,
  };
}

async function recordOrderPaymentEventLog(params: {
  adminClient: SupabaseClient;
  tenantId: string | null;
  transactionId: string | null;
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
      transaction_id: params.transactionId,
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
    console.warn('[tenantOrderPaymentService] Gagal mencatat log event webhook:', err);
  }
}

export async function syncTenantOrderPaymentStatus(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  callerBranchId?: string | null;
  isOwner?: boolean;
  externalOrderId: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | (Omit<TenantOrderPaymentSyncResponse, 'ok'> & { ok: true })
  | { ok: false; status: number; schemaNotReady?: boolean; error: string }
> {
  const cleanExtId = String(params.externalOrderId || '').trim();
  if (!cleanExtId) {
    return {
      ok: false,
      status: 400,
      error: 'Data transaksi pembayaran tidak ditemukan. Silakan muat ulang daftar transaksi.',
    };
  }

  const { data: txRow, error: txErr } = await params.adminClient
    .from('tenant_order_payment_transactions')
    .select('*')
    .eq('tenant_id', params.tenant.id)
    .eq('external_order_id', cleanExtId)
    .maybeSingle();

  if (txErr) {
    if (isMissingTenantOrderPaymentsSchemaError(txErr)) {
      console.error('[tenantOrderPaymentService] tenant_order_payment_transactions schema not ready on sync.');
      return {
        ok: false,
        status: 503,
        schemaNotReady: true,
        error:
          'Layanan pembayaran online sedang dalam penyiapan sistem. Silakan gunakan pembayaran manual terlebih dahulu.',
      };
    }
    console.error('[tenantOrderPaymentService] sync tx lookup error:', txErr.message);
    throw new Error('Status pembayaran belum dapat diperiksa saat ini.');
  }

  if (!txRow) {
    return { ok: false, status: 404, error: 'Transaksi pembayaran online tidak ditemukan.' };
  }

  const txPublicInitial = mapOrderPaymentTxRowToPublic(txRow as Record<string, unknown>);
  if (
    !params.isOwner &&
    params.callerBranchId &&
    txPublicInitial.branchId &&
    txPublicInitial.branchId !== params.callerBranchId
  ) {
    return {
      ok: false,
      status: 403,
      error: 'Anda tidak memiliki akses ke transaksi cabang lain.',
    };
  }

  // Already settled and applied -> idempotent fast return
  if (txPublicInitial.status === 'settled' && txPublicInitial.appliedToReceivableAt) {
    const orderRes = await loadAuthoritativeOrderState({
      adminClient: params.adminClient,
      tenantId: params.tenant.id,
      orderId: txPublicInitial.orderId,
      callerBranchId: params.callerBranchId,
      isOwner: params.isOwner,
    });
    return {
      ok: true,
      settled: true,
      idempotent: true,
      transaction: txPublicInitial,
      ...(orderRes.ok
        ? {
            orderSummary: {
              orderId: orderRes.state.orderId,
              totalPaid: orderRes.state.totalPaid,
              remainingAmount: orderRes.state.remainingAmount,
              paymentStatus: orderRes.state.paymentStatus,
            },
          }
        : {}),
      message: 'Pembayaran online ini sudah terverifikasi dan tercatat di piutang nota.',
    };
  }

  // Allow checking status of an already-created transaction even if Owner paused new links,
  // as long as credentials and matching environment still exist.
  const runtime = await resolveActiveTenantMidtransRuntime({
    adminClient: params.adminClient,
    tenant: params.tenant,
    requireAddonActive: false,
    requireOwnerEnabled: false,
    expectedEnvironment: txPublicInitial.environment,
  });
  if (runtime.ok === false) {
    return runtime;
  }

  let midtransStatus;
  try {
    midtransStatus = await checkTenantMidtransTransactionStatus({
      environment: txPublicInitial.environment,
      serverKey: runtime.serverKey,
      externalOrderId: cleanExtId,
      fetchImpl: params.fetchImpl,
    });
  } catch (err: unknown) {
    const credentialAccountChanged = Boolean(
      txPublicInitial.clientKey &&
        runtime.clientKey &&
        txPublicInitial.clientKey !== runtime.clientKey
    );
    if (err instanceof TenantMidtransApiError) {
      console.error('[tenantOrderPaymentService] Status sync Midtrans error:', err.message);
      const rotatedHint =
        credentialAccountChanged && (err.httpStatus === 401 || err.httpStatus === 403)
          ? ' Pengaturan akun Midtrans toko telah berubah sejak tautan ini dibuat, sehingga transaksi lama tidak dapat diperiksa lagi.'
          : '';
      return {
        ok: false,
        status: err.suggestedStatus,
        error: `${err.userMessage}${rotatedHint}`,
      };
    }
    console.error('[tenantOrderPaymentService] Status sync unexpected error:', err);
    return {
      ok: false,
      status: 502,
      error: 'Koneksi ke layanan pembayaran sedang bermasalah. Silakan coba beberapa saat lagi.',
    };
  }

  if (midtransStatus.status === 'settled') {
    if (
      midtransStatus.grossAmount !== null &&
      midtransStatus.grossAmount !== txPublicInitial.amount
    ) {
      console.warn(
        `[tenantOrderPaymentService] Amount mismatch on sync ext=${cleanExtId}: received=${midtransStatus.grossAmount} expected=${txPublicInitial.amount}`
      );
      return {
        ok: false,
        status: 409,
        error:
          'Nominal pembayaran yang diterima tidak sesuai dengan tagihan yang tercatat. Silakan periksa kembali mutasi di dashboard Midtrans.',
      };
    }

    const { data: rpcResult, error: rpcErr } = await invokeApplyVerifiedTenantOrderPaymentRpc({
      adminClient: params.adminClient,
      externalOrderId: cleanExtId,
      externalTransactionId: midtransStatus.externalTransactionId,
      paymentType: midtransStatus.paymentType || 'midtrans',
      grossAmount: midtransStatus.grossAmount ?? txPublicInitial.amount,
      paymentDate: formatWibYmd(midtransStatus.settlementTime),
      rawPayload: midtransStatus.rawResponse,
      feeConfig: runtime.feeConfig,
      txContext: {
        feeBorneBy: txPublicInitial.feeBorneBy,
        principalAmount: txPublicInitial.principalAmount,
        customerFeeAmount: txPublicInitial.customerFeeAmount,
        selectedChannel: txPublicInitial.selectedChannel,
        feeRuleSnapshot: txPublicInitial.feeRuleSnapshot,
      },
    });

    if (rpcErr) {
      if (isMissingTenantOrderPaymentsSchemaError(rpcErr)) {
        console.error('[tenantOrderPaymentService] apply_verified_tenant_order_payment RPC missing.');
        return {
          ok: false,
          status: 503,
          schemaNotReady: true,
          error:
            'Layanan pencatatan pembayaran online sedang dalam pembaruan sistem. Silakan hubungi pengembang.',
        };
      }
      console.error('[tenantOrderPaymentService] apply_verified_tenant_order_payment RPC error:', rpcErr.message);
      throw new Error('Pembayaran sudah diterima namun gagal diperbarui ke piutang nota. Silakan klik Cek Status kembali.');
    }

    const rpcObj = (rpcResult && typeof rpcResult === 'object' ? rpcResult : {}) as Record<
      string,
      unknown
    >;

    const { data: refreshedTx } = await params.adminClient
      .from('tenant_order_payment_transactions')
      .select('*')
      .eq('tenant_id', params.tenant.id)
      .eq('external_order_id', cleanExtId)
      .maybeSingle();

    const orderRes = await loadAuthoritativeOrderState({
      adminClient: params.adminClient,
      tenantId: params.tenant.id,
      orderId: txPublicInitial.orderId,
      callerBranchId: params.callerBranchId,
      isOwner: params.isOwner,
    });

    return {
      ok: true,
      settled: true,
      idempotent: Boolean(rpcObj.idempotent),
      transaction: refreshedTx
        ? mapOrderPaymentTxRowToPublic(refreshedTx as Record<string, unknown>)
        : { ...txPublicInitial, status: 'settled' },
      ...(orderRes.ok
        ? {
            orderSummary: {
              orderId: orderRes.state.orderId,
              totalPaid: orderRes.state.totalPaid,
              remainingAmount: orderRes.state.remainingAmount,
              paymentStatus: orderRes.state.paymentStatus,
            },
          }
        : {}),
      message: rpcObj.idempotent
        ? 'Pembayaran online ini sudah tercatat sebelumnya di piutang nota.'
        : 'Pembayaran online terverifikasi lunas dan otomatis tercatat sebagai Non-Tunai di piutang nota.',
    };
  }

  // Non-settled update (pending / expired / cancelled / failed / refunded)
  const shouldUpdateDb =
    midtransStatus.found &&
    (midtransStatus.status !== txPublicInitial.status ||
      Boolean(midtransStatus.externalTransactionId && !txPublicInitial.externalTransactionId) ||
      Boolean(midtransStatus.paymentType && midtransStatus.paymentType !== txPublicInitial.paymentType));

  let latestTx = txPublicInitial;
  if (shouldUpdateDb) {
    const { data: updatedRow } = await params.adminClient
      .from('tenant_order_payment_transactions')
      .update({
        status: midtransStatus.status,
        external_transaction_id:
          midtransStatus.externalTransactionId || txPublicInitial.externalTransactionId,
        payment_type: midtransStatus.paymentType || txPublicInitial.paymentType,
        raw_response: midtransStatus.rawResponse,
      })
      .eq('id', txPublicInitial.id)
      .select('*')
      .maybeSingle();
    if (updatedRow) {
      latestTx = mapOrderPaymentTxRowToPublic(updatedRow as Record<string, unknown>);
    }
  }

  const statusMessages: Record<TenantOrderPaymentStatus, string> = {
    initiated: 'Transaksi baru dibuat. Menunggu pelanggan menyelesaikan pembayaran.',
    pending: midtransStatus.found
      ? 'Menunggu pelanggan menyelesaikan pembayaran di Midtrans.'
      : 'Link pembayaran aktif. Pelanggan belum memilih metode pembayaran di Midtrans.',
    settled: 'Pembayaran berhasil diverifikasi.',
    expired: 'Link pembayaran Midtrans telah kedaluwarsa. Silakan buat link bayar baru.',
    cancelled: 'Transaksi Midtrans dibatalkan.',
    failed: 'Transaksi Midtrans ditolak/gagal.',
    refunded: 'Transaksi Midtrans telah di-refund.',
  };

  return {
    ok: true,
    settled: false,
    transaction: latestTx,
    message: statusMessages[latestTx.status],
  };
}

/**
 * Processes Midtrans payment notifications exclusively for per-tenant customer orders
 * via `POST /api/tenant-payments/webhook/midtrans`.
 * Strictly isolated from SaaS billing (`subscription_invoices` / `MidtransProvider`).
 */
export async function processTenantMidtransOrderWebhook(params: {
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

  const externalOrderId =
    typeof payload.order_id === 'string' ? payload.order_id.trim() : '';
  const externalTransactionId =
    typeof payload.transaction_id === 'string' ? payload.transaction_id.trim() : null;

  if (!externalOrderId) {
    await recordOrderPaymentEventLog({
      adminClient: params.adminClient,
      tenantId: null,
      transactionId: null,
      environment: null,
      eventType: 'midtrans_missing_order_id',
      externalOrderId: null,
      externalTransactionId,
      signatureValid: false,
      processingStatus: 'rejected_invalid_payload',
      errorMessage: 'Payload webhook tidak menyertakan order_id.',
      payload,
    });
    return {
      ok: false,
      statusCode: 400,
      error: 'Payload webhook Midtrans tidak menyertakan order_id.',
    };
  }

  // 1. Lookup transaction row to identify tenant & environment (never falls back to SaaS billing)
  const { data: txRow, error: txErr } = await params.adminClient
    .from('tenant_order_payment_transactions')
    .select('*')
    .eq('external_order_id', externalOrderId)
    .maybeSingle();

  if (txErr) {
    if (isMissingTenantOrderPaymentsSchemaError(txErr)) {
      console.error('[tenantOrderPaymentService] webhook schema not ready.');
      return {
        ok: false,
        statusCode: 503,
        error: 'Layanan penerima notifikasi pembayaran belum siap.',
      };
    }
    console.error('[tenantOrderPaymentService] webhook tx lookup error:', txErr.message);
    throw new Error('Gagal memproses notifikasi pembayaran.');
  }

  if (!txRow) {
    // Official Midtrans Dashboard "Test Notification URL" probe uses `payment_notif_test_<merchant>_<uuid>`.
    // Acknowledge with HTTP 200 OK so Midtrans verifies URL reachability, without touching any order/receivable.
    if (/^payment_notif_test_[A-Za-z0-9_-]{4,120}$/i.test(externalOrderId)) {
      await recordOrderPaymentEventLog({
        adminClient: params.adminClient,
        tenantId: null,
        transactionId: null,
        environment: null,
        eventType: 'midtrans_webhook_test_ping',
        externalOrderId,
        externalTransactionId,
        signatureValid: false,
        processingStatus: 'acknowledged_test_ping',
        errorMessage: null,
        payload,
      });
      return {
        ok: true,
        result: {
          testPing: true,
          acknowledged: true,
          externalOrderId,
          message: 'Test notification Midtrans diterima dengan baik.',
        },
      };
    }

    await recordOrderPaymentEventLog({
      adminClient: params.adminClient,
      tenantId: null,
      transactionId: null,
      environment: null,
      eventType: 'midtrans_unknown_order_id',
      externalOrderId,
      externalTransactionId,
      signatureValid: false,
      processingStatus: 'ignored_not_found',
      errorMessage: 'external_order_id tidak ditemukan di tenant_order_payment_transactions.',
      payload,
    });
    return {
      ok: false,
      statusCode: 404,
      error: 'Transaksi pembayaran order tidak ditemukan.',
    };
  }

  const tx = mapOrderPaymentTxRowToPublic(txRow as Record<string, unknown>);

  // 2. Load tenant gateway credentials & verify environment matches the transaction
  const gatewayRes = await loadRawTenantMidtransGatewayRow(params.adminClient, tx.tenantId);
  if (gatewayRes.schemaNotReady || !gatewayRes.row) {
    await recordOrderPaymentEventLog({
      adminClient: params.adminClient,
      tenantId: tx.tenantId,
      transactionId: tx.id,
      environment: tx.environment,
      eventType: 'midtrans_gateway_not_found',
      externalOrderId,
      externalTransactionId,
      signatureValid: false,
      processingStatus: 'rejected_gateway_missing',
      errorMessage: 'Konfigurasi Midtrans tenant tidak ditemukan.',
      payload,
    });
    return {
      ok: false,
      statusCode: 400,
      error: 'Konfigurasi Midtrans tenant tidak tersedia.',
    };
  }

  const gatewayEnv = normalizeMidtransEnvironment(gatewayRes.row.environment);
  if (gatewayEnv !== tx.environment) {
    await recordOrderPaymentEventLog({
      adminClient: params.adminClient,
      tenantId: tx.tenantId,
      transactionId: tx.id,
      environment: tx.environment,
      eventType: 'midtrans_environment_mismatch',
      externalOrderId,
      externalTransactionId,
      signatureValid: false,
      processingStatus: 'rejected_env_mismatch',
      errorMessage: `Environment gateway (${gatewayEnv}) tidak cocok dengan transaksi (${tx.environment}).`,
      payload,
    });
    return {
      ok: false,
      statusCode: 409,
      error: 'Environment konfigurasi Midtrans tenant tidak sesuai dengan transaksi.',
    };
  }

  const encryptedServerKey =
    typeof gatewayRes.row.server_key_encrypted === 'string'
      ? gatewayRes.row.server_key_encrypted.trim()
      : '';
  if (!encryptedServerKey || !isMasterKeyConfigured()) {
    await recordOrderPaymentEventLog({
      adminClient: params.adminClient,
      tenantId: tx.tenantId,
      transactionId: tx.id,
      environment: tx.environment,
      eventType: 'midtrans_decrypt_unavailable',
      externalOrderId,
      externalTransactionId,
      signatureValid: false,
      processingStatus: 'error_crypto_unavailable',
      errorMessage: 'Server key terenkripsi atau master key enkripsi tidak tersedia.',
      payload,
    });
    return {
      ok: false,
      statusCode: 503,
      error: 'Kunci dekripsi kredensial Midtrans belum siap di server.',
    };
  }

  let decryptedServerKey: string;
  try {
    decryptedServerKey = decryptAddonSecret({
      encryptedPayload: encryptedServerKey,
      aadContext: buildMidtransServerKeyAad(tx.tenantId),
    });
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : 'Gagal mendekripsi Server Key tenant.';
    await recordOrderPaymentEventLog({
      adminClient: params.adminClient,
      tenantId: tx.tenantId,
      transactionId: tx.id,
      environment: tx.environment,
      eventType: 'midtrans_decrypt_failed',
      externalOrderId,
      externalTransactionId,
      signatureValid: false,
      processingStatus: 'error_decrypt_failed',
      errorMessage: errMsg,
      payload,
    });
    return {
      ok: false,
      statusCode: 500,
      error: 'Gagal mendekripsi kredensial Midtrans tenant.',
    };
  }

  const gatewayMerchantId =
    typeof gatewayRes.row.merchant_id === 'string' ? gatewayRes.row.merchant_id.trim() : '';
  const gatewayClientKey =
    typeof gatewayRes.row.client_key === 'string' ? gatewayRes.row.client_key.trim() : '';

  // 3. Verify SHA-512 signature strictly with this tenant's own decrypted Server Key
  const verified = verifyTenantMidtransWebhookSignature({
    payload,
    serverKey: decryptedServerKey,
  });

  let verificationMethod: 'signature' | 'api_status_fallback' = 'signature';
  let effectiveStatus: TenantOrderPaymentStatus = verified.status;
  let effectiveEventType: string = verified.eventType;
  let effectiveExternalTransactionId: string | null = verified.externalTransactionId;
  let effectivePaymentType: string = verified.paymentType;
  let effectiveGrossAmount: number | null = verified.grossAmount;
  let effectiveGrossAmountRaw: string = verified.grossAmountRaw;
  let effectiveSettlementTime: string | null = verified.settlementTime;
  let effectiveRawPayload: Record<string, unknown> = payload;

  if (!verified.valid) {
    // 3a. Incomplete payload -> HTTP 400 (never 401 and never bypassed)
    if (
      verified.failureCode === 'invalid_payload' ||
      verified.eventType === 'midtrans_invalid_payload'
    ) {
      await recordOrderPaymentEventLog({
        adminClient: params.adminClient,
        tenantId: tx.tenantId,
        transactionId: tx.id,
        environment: tx.environment,
        eventType: verified.eventType,
        externalOrderId,
        externalTransactionId: verified.externalTransactionId,
        signatureValid: false,
        processingStatus: 'rejected_invalid_payload',
        errorMessage: verified.reason || 'Payload webhook Midtrans tidak lengkap.',
        payload,
      });
      return {
        ok: false,
        statusCode: 400,
        error: verified.reason || 'Payload webhook Midtrans tidak lengkap.',
      };
    }

    // 3b. Missing decrypted server key -> HTTP 503
    if (
      verified.failureCode === 'missing_server_key' ||
      verified.eventType === 'midtrans_missing_server_key'
    ) {
      await recordOrderPaymentEventLog({
        adminClient: params.adminClient,
        tenantId: tx.tenantId,
        transactionId: tx.id,
        environment: tx.environment,
        eventType: verified.eventType,
        externalOrderId,
        externalTransactionId: verified.externalTransactionId,
        signatureValid: false,
        processingStatus: 'error_crypto_unavailable',
        errorMessage: 'Server Key Midtrans tenant belum tersedia.',
        payload,
      });
      return {
        ok: false,
        statusCode: 503,
        error: 'Kredensial Midtrans tenant belum siap di server.',
      };
    }

    // 3c. Signature mismatch -> check rotation signals & run authoritative server-to-server fallback
    const payloadMerchantId = verified.merchantId || '';
    const merchantIdMismatch = Boolean(
      gatewayMerchantId &&
        payloadMerchantId &&
        gatewayMerchantId.toLowerCase() !== payloadMerchantId.toLowerCase()
    );
    const clientKeyRotated = Boolean(
      tx.clientKey && gatewayClientKey && tx.clientKey !== gatewayClientKey
    );
    const isAlreadySettled =
      tx.status === 'settled' && Boolean(tx.appliedToReceivableAt);

    let fallbackVerified = false;
    let apiIndicatesRotatedKey = false;
    let fallbackDiagnostic = '';

    // Skip outbound status probe only when merchant_id already conflicts or an already-settled tx clearly belongs to rotated clientKey
    if (!merchantIdMismatch && !(isAlreadySettled && clientKeyRotated)) {
      try {
        const apiStatus = await checkTenantMidtransTransactionStatus({
          environment: tx.environment,
          serverKey: decryptedServerKey,
          externalOrderId,
          fetchImpl: params.fetchImpl,
        });

        if (!apiStatus.found) {
          apiIndicatesRotatedKey = true;
          fallbackDiagnostic = 'status_api_not_found';
        } else {
          const apiOrderMatches =
            !apiStatus.externalOrderId || apiStatus.externalOrderId === externalOrderId;
          const apiAmountMatchesTx =
            apiStatus.grossAmount !== null && apiStatus.grossAmount === tx.amount;
          const apiAmountMatchesPayload =
            verified.grossAmount === null || apiStatus.grossAmount === verified.grossAmount;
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
            apiAmountMatchesTx &&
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
            effectiveSettlementTime = apiStatus.settlementTime;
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
            '[tenantOrderPaymentService] Midtrans webhook status-API fallback error:',
            fallbackErr instanceof Error ? fallbackErr.message : 'unexpected_error'
          );
          fallbackDiagnostic = 'status_api_unavailable';
        }
      }
    } else {
      fallbackDiagnostic = merchantIdMismatch
        ? 'merchant_id_mismatch'
        : 'client_key_rotated_already_settled';
    }

    if (!fallbackVerified) {
      const isRotatedKeyEvidence =
        clientKeyRotated || merchantIdMismatch || apiIndicatesRotatedKey;

      // Safe idempotent stop for already-settled transactions whose credentials were rotated:
      // Zero DB mutations on transactions/receivables; returns HTTP 200 to stop Midtrans retry emails.
      if (isAlreadySettled && isRotatedKeyEvidence) {
        await recordOrderPaymentEventLog({
          adminClient: params.adminClient,
          tenantId: tx.tenantId,
          transactionId: tx.id,
          environment: tx.environment,
          eventType: verified.eventType,
          externalOrderId,
          externalTransactionId: verified.externalTransactionId,
          signatureValid: false,
          processingStatus: 'ignored_already_settled_rotated_key',
          errorMessage: `Notifikasi ulang untuk transaksi yang sudah settled pada kredensial terotasi diabaikan secara idempoten (${fallbackDiagnostic || 'key_rotated'}).`,
          payload,
        });
        return {
          ok: true,
          result: {
            status: 'settled',
            idempotent: true,
            ignored: true,
            externalOrderId,
          },
        };
      }

      const diagnosticNote = fallbackDiagnostic
        ? ` (verifikasi silang: ${fallbackDiagnostic})`
        : '';
      await recordOrderPaymentEventLog({
        adminClient: params.adminClient,
        tenantId: tx.tenantId,
        transactionId: tx.id,
        environment: tx.environment,
        eventType: verified.eventType,
        externalOrderId,
        externalTransactionId: verified.externalTransactionId,
        signatureValid: false,
        processingStatus: 'rejected_signature',
        errorMessage: `${verified.reason || 'Signature webhook tidak valid.'}${diagnosticNote}`,
        payload,
      });
      return {
        ok: false,
        statusCode: 401,
        error: verified.reason || 'Signature SHA-512 webhook Midtrans tidak valid.',
      };
    }
  }

  const isFallbackVerified = verificationMethod === 'api_status_fallback';
  const fallbackAuditNote = isFallbackVerified
    ? 'Signature awal mismatch; terverifikasi otoritatif melalui Midtrans Status API.'
    : null;

  // 4. Verify gross_amount matches transaction amount
  if (effectiveGrossAmount === null || effectiveGrossAmount !== tx.amount) {
    const msg = `Nominal webhook (${effectiveGrossAmountRaw}) tidak cocok dengan transaksi (${tx.amount}).`;
    await recordOrderPaymentEventLog({
      adminClient: params.adminClient,
      tenantId: tx.tenantId,
      transactionId: tx.id,
      environment: tx.environment,
      eventType: effectiveEventType,
      externalOrderId,
      externalTransactionId: effectiveExternalTransactionId,
      signatureValid: !isFallbackVerified,
      processingStatus: 'rejected_amount_mismatch',
      errorMessage: msg,
      payload,
    });
    return {
      ok: false,
      statusCode: 400,
      error: msg,
    };
  }

  // 5. Settlement path -> atomic & idempotent DB RPC with FOR UPDATE locks
  if (effectiveStatus === 'settled') {
    const gatewayFeeConfig = sanitizeTenantMidtransFeeConfig(gatewayRes.row.fee_config);
    const {
      data: rpcData,
      error: rpcErr,
      feeAmount: computedFeeAmount,
      netAmount: computedNetAmount,
    } = await invokeApplyVerifiedTenantOrderPaymentRpc({
      adminClient: params.adminClient,
      externalOrderId,
      externalTransactionId: effectiveExternalTransactionId,
      paymentType: effectivePaymentType,
      grossAmount: effectiveGrossAmount,
      paymentDate: formatWibYmd(effectiveSettlementTime),
      rawPayload: effectiveRawPayload,
      feeConfig: gatewayFeeConfig,
      txContext: {
        feeBorneBy: tx.feeBorneBy,
        principalAmount: tx.principalAmount,
        customerFeeAmount: tx.customerFeeAmount,
        selectedChannel: tx.selectedChannel,
        feeRuleSnapshot: tx.feeRuleSnapshot,
      },
    });

    if (rpcErr) {
      await recordOrderPaymentEventLog({
        adminClient: params.adminClient,
        tenantId: tx.tenantId,
        transactionId: tx.id,
        environment: tx.environment,
        eventType: effectiveEventType,
        externalOrderId,
        externalTransactionId: effectiveExternalTransactionId,
        signatureValid: !isFallbackVerified,
        processingStatus: 'error_apply_rpc',
        errorMessage: rpcErr.message || 'Gagal menerapkan settlement ke receivables.',
        payload,
      });
      return {
        ok: false,
        statusCode: 500,
        error: 'Gagal menerapkan pelunasan pembayaran order.',
      };
    }

    const rpcObj = (rpcData && typeof rpcData === 'object' ? rpcData : {}) as Record<
      string,
      unknown
    >;

    const settledProcessingStatus = isFallbackVerified
      ? rpcObj.idempotent
        ? 'idempotent_duplicate_api_fallback'
        : 'settled_via_api_fallback'
      : rpcObj.idempotent
        ? 'idempotent_duplicate'
        : 'settled';

    await recordOrderPaymentEventLog({
      adminClient: params.adminClient,
      tenantId: tx.tenantId,
      transactionId: tx.id,
      environment: tx.environment,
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
        status: 'settled',
        idempotent: Boolean(rpcObj.idempotent),
        verificationMethod,
        externalOrderId,
        orderId: tx.orderId,
        grossAmount: effectiveGrossAmount,
        principalAmount: Number(rpcObj.principal_amount ?? tx.principalAmount),
        customerFeeAmount: Number(rpcObj.customer_fee_amount ?? tx.customerFeeAmount),
        feeBorneBy: String(rpcObj.fee_borne_by ?? tx.feeBorneBy),
        feeAmount: Number(rpcObj.fee_amount ?? computedFeeAmount),
        netAmount: Number(rpcObj.net_amount ?? computedNetAmount),
        paymentStatus: rpcObj.payment_status ?? null,
      },
    };
  }

  // 6. Non-settled status transition (never downgrade an already settled transaction unless refunded)
  const canUpdateStatus =
    tx.status !== 'settled' || effectiveStatus === 'refunded';

  if (canUpdateStatus) {
    await params.adminClient
      .from('tenant_order_payment_transactions')
      .update({
        status: effectiveStatus,
        external_transaction_id: effectiveExternalTransactionId || tx.externalTransactionId,
        payment_type: effectivePaymentType || tx.paymentType,
        raw_response: effectiveRawPayload,
      })
      .eq('id', tx.id);
  }

  const nonSettledProcessingStatus = isFallbackVerified
    ? canUpdateStatus
      ? 'status_updated_via_api_fallback'
      : 'ignored_already_settled_api_fallback'
    : canUpdateStatus
      ? 'status_updated'
      : 'ignored_already_settled';

  await recordOrderPaymentEventLog({
    adminClient: params.adminClient,
    tenantId: tx.tenantId,
    transactionId: tx.id,
    environment: tx.environment,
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
      status: canUpdateStatus ? effectiveStatus : tx.status,
      verificationMethod,
      externalOrderId,
      orderId: tx.orderId,
    },
  };
}

// ============================================================================
// PUBLIC /cek-order MIDTRANS HELPERS (JALUR 1 — PELANGGAN JARAK JAUH)
// - Hanya bayar penuh sesuai sisa tagihan nota (principal_amount = remainingAmount)
// - Skema surcharge identik dengan Piutang & Arus Kas
// - Isolasi ketat antar-toko, antar-nota, dan Sandbox vs Production
// - Sanitasi pesan error penuh untuk pelanggan publik
// ============================================================================

const PUBLIC_FORBIDDEN_ERROR_PATTERNS = [
  /developer/i,
  /pengembang/i,
  /database/i,
  /\bsql\b/i,
  /supabase/i,
  /postgrest/i,
  /\bpgrst\d*/i,
  /\bschema\b/i,
  /\btable\b/i,
  /\brelation\b/i,
  /\brpc\b/i,
  /server\s*key/i,
  /client\s*key/i,
  /master\s*key/i,
  /addon_credentials/i,
  /dashboard\s+midtrans/i,
  /add-?on/i,
  /\bowner\b/i,
  /kredensial/i,
  /piutang/i,
  /\b(401|403|404|409|422|500|502|503|504)\b/,
  /failed\s+to\s+fetch/i,
  /network\s*error/i,
  /typeerror|syntaxerror|referenceerror/i,
  /tenant_order_payment/i,
  /tenant_payment_gateways/i,
  /apply_verified_tenant/i,
];

export function sanitizePublicCustomerErrorMessage(
  rawMessage: unknown,
  fallback = 'Layanan pembayaran online sedang tidak tersedia sementara. Silakan coba beberapa saat lagi atau hubungi toko.'
): string {
  const clean = typeof rawMessage === 'string' ? rawMessage.trim() : '';
  if (!clean || clean.length > 260) {
    return fallback;
  }
  if (PUBLIC_FORBIDDEN_ERROR_PATTERNS.some((pattern) => pattern.test(clean))) {
    return fallback;
  }
  return clean;
}

function mapOrderPaymentTxPublicToCekOrder(
  tx: TenantOrderPaymentTransactionPublic
): PublicCekOrderPaymentTransaction {
  return {
    externalOrderId: tx.externalOrderId,
    environment: tx.environment,
    paymentStage: tx.paymentStage,
    selectedChannel: tx.selectedChannel,
    amount: tx.amount,
    principalAmount: tx.principalAmount,
    customerFeeAmount: tx.customerFeeAmount,
    feeBorneBy: tx.feeBorneBy,
    paymentType: tx.paymentType,
    status: tx.status,
    snapToken: tx.snapToken,
    redirectUrl: tx.redirectUrl,
    expiresAt: tx.expiresAt,
    createdAt: tx.createdAt,
  };
}

function buildPublicCekOrderSummary(params: {
  orderId: string;
  totalAmount: number;
  discount: number;
  totalPaid: number;
  remainingAmount: number;
  paymentStatus: 'Belum Lunas' | 'Lunas';
}): PublicCekOrderOrderPaymentSummary {
  const netTotal = Math.max(0, Math.round(params.totalAmount - params.discount));
  const paid = Math.max(0, Math.round(params.totalPaid));
  const remaining = Math.max(0, Math.round(params.remainingAmount));
  const isPaid = params.paymentStatus === 'Lunas' || (remaining <= 0 && (netTotal > 0 || paid > 0));
  const paymentStatus: 'paid' | 'partial' | 'unpaid' = isPaid
    ? 'paid'
    : paid > 0
      ? 'partial'
      : 'unpaid';
  const paymentStatusLabel = isPaid ? 'Lunas' : paid > 0 ? 'DP' : 'Belum Lunas';

  return {
    invoiceNumber: params.orderId,
    totalAmount: netTotal,
    paidAmount: paid,
    remainingAmount: isPaid ? 0 : remaining,
    paymentStatus,
    paymentStatusLabel,
  };
}

export async function getPublicCekOrderOnlinePaymentInfo(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  orderId: string;
  remainingAmount: number;
  isLegacyOrder?: boolean;
}): Promise<PublicCekOrderOnlinePaymentInfo> {
  const emptyInfo: PublicCekOrderOnlinePaymentInfo = {
    available: false,
    environment: 'production',
    clientKey: '',
    allowedPaymentMethods: [],
    feeConfig: sanitizeTenantMidtransFeeConfig(null),
    activeTransaction: null,
  };

  if (params.isLegacyOrder || !Number.isFinite(params.remainingAmount) || Math.round(params.remainingAmount) <= 0) {
    return emptyInfo;
  }

  const availability = await getTenantOrderMidtransAvailability({
    adminClient: params.adminClient,
    tenant: params.tenant,
  });

  if (!availability.available || !availability.clientKey) {
    return emptyInfo;
  }

  const expectedPrincipal = Math.round(params.remainingAmount);
  let activeTransaction: PublicCekOrderPaymentTransaction | null = null;

  try {
    const { data: rows, error } = await params.adminClient
      .from('tenant_order_payment_transactions')
      .select('*')
      .eq('tenant_id', params.tenant.id)
      .eq('order_id', params.orderId)
      .eq('environment', availability.environment)
      .in('status', ['pending', 'initiated'])
      .order('created_at', { ascending: false })
      .limit(10);

    if (!error && Array.isArray(rows)) {
      const nowMs = Date.now();
      for (const rawRow of rows) {
        const mapped = mapOrderPaymentTxRowToPublic(rawRow as Record<string, unknown>);
        const expiresMs = mapped.expiresAt ? new Date(mapped.expiresAt).getTime() : NaN;
        const isNotExpired = !Number.isFinite(expiresMs) || expiresMs > nowMs + 60_000;
        const matchesPrincipal =
          mapped.feeBorneBy === 'customer' && mapped.principalAmount === expectedPrincipal;
        const hasCheckoutAction = Boolean(mapped.snapToken || mapped.redirectUrl);
        if (isNotExpired && matchesPrincipal && hasCheckoutAction) {
          activeTransaction = mapOrderPaymentTxPublicToCekOrder(mapped);
          break;
        }
      }
    }
  } catch (err) {
    console.warn('[getPublicCekOrderOnlinePaymentInfo] Failed loading active tx:', err);
  }

  return {
    available: true,
    environment: availability.environment,
    clientKey: availability.clientKey,
    allowedPaymentMethods: availability.allowedPaymentMethods,
    feeConfig: sanitizeTenantMidtransFeeConfig(availability.feeConfig),
    activeTransaction,
  };
}

export async function createPublicCekOrderMidtransCheckout(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  orderId: string;
  selectedChannel: unknown;
  idempotencyKey?: unknown;
  isLegacyOrder?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<
  | (Omit<PublicCekOrderPaymentCheckoutResponse, 'ok'> & { ok: true })
  | { ok: false; status: number; error: string }
> {
  if (params.isLegacyOrder) {
    return {
      ok: false,
      status: 400,
      error: 'Pesanan ini tidak mendukung pembayaran online otomatis. Silakan hubungi toko.',
    };
  }

  const runtime = await resolveActiveTenantMidtransRuntime({
    adminClient: params.adminClient,
    tenant: params.tenant,
    requireAddonActive: true,
    requireOwnerEnabled: true,
  });

  if (runtime.ok === false) {
    return {
      ok: false,
      status: runtime.status === 503 ? 503 : 400,
      error:
        'Pembayaran online otomatis untuk toko ini sedang tidak tersedia. Silakan hubungi toko untuk bantuan pembayaran.',
    };
  }

  const orderRes = await loadAuthoritativeOrderState({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    orderId: params.orderId,
    isOwner: true,
  });

  if (orderRes.ok === false) {
    return {
      ok: false,
      status: 404,
      error: 'Data pesanan tidak ditemukan. Silakan periksa kembali tautan pesanan Anda.',
    };
  }

  const order = orderRes.state;
  if (order.paymentStatus === 'Lunas' || order.remainingAmount <= 0) {
    return {
      ok: false,
      status: 400,
      error: 'Tagihan pesanan ini sudah lunas dan tidak memerlukan pembayaran baru.',
    };
  }

  const requestedChannel = normalizeSelectedPaymentChannel(params.selectedChannel);
  const selectedChannel: TenantMidtransPaymentMethodCode | null =
    requestedChannel && runtime.allowedPaymentMethods.includes(requestedChannel)
      ? requestedChannel
      : !requestedChannel && runtime.allowedPaymentMethods.length === 1
        ? runtime.allowedPaymentMethods[0]
        : null;

  if (!selectedChannel) {
    return {
      ok: false,
      status: 400,
      error: 'Silakan pilih metode pembayaran yang tersedia terlebih dahulu.',
    };
  }

  // Reuse unexpired pending transaction for the exact same order, environment, channel, and full remaining principal
  try {
    const { data: pendingRows } = await params.adminClient
      .from('tenant_order_payment_transactions')
      .select('*')
      .eq('tenant_id', params.tenant.id)
      .eq('order_id', order.orderId)
      .eq('environment', runtime.environment)
      .eq('selected_channel', selectedChannel)
      .eq('fee_borne_by', 'customer')
      .eq('principal_amount', order.remainingAmount)
      .in('status', ['pending', 'initiated'])
      .order('created_at', { ascending: false })
      .limit(5);

    if (Array.isArray(pendingRows) && pendingRows.length > 0) {
      const nowMs = Date.now();
      for (const rawRow of pendingRows) {
        const mapped = mapOrderPaymentTxRowToPublic(rawRow as Record<string, unknown>);
        const expiresMs = mapped.expiresAt ? new Date(mapped.expiresAt).getTime() : NaN;
        const isFresh = !Number.isFinite(expiresMs) || expiresMs > nowMs + 5 * 60_000;
        if (isFresh && mapped.snapToken) {
          return {
            ok: true,
            reused: true,
            environment: mapped.environment,
            clientKey: mapped.clientKey || runtime.clientKey,
            transaction: mapOrderPaymentTxPublicToCekOrder(mapped),
            orderSummary: buildPublicCekOrderSummary({
              orderId: order.orderId,
              totalAmount: order.totalAmount,
              discount: order.discount,
              totalPaid: order.totalPaid,
              remainingAmount: order.remainingAmount,
              paymentStatus: order.paymentStatus,
            }),
          };
        }
      }
    }
  } catch (err) {
    console.warn('[createPublicCekOrderMidtransCheckout] Pending tx lookup skipped:', err);
  }

  // Strictly enforce FULL remaining balance on /cek-order (no arbitrary partial input from public client)
  const result = await createTenantOrderMidtransCheckout({
    adminClient: params.adminClient,
    tenant: params.tenant,
    callerUserId: null,
    callerLabel: 'Pelanggan (Cek Order)',
    isOwner: true,
    input: {
      orderId: order.orderId,
      amount: order.remainingAmount,
      selectedChannel,
      paymentStage: order.totalPaid > 0 ? 'settlement' : 'full',
      channelSource: 'public_cek_order',
      idempotencyKey: params.idempotencyKey,
    },
    fetchImpl: params.fetchImpl,
  });

  if (result.ok === false) {
    return {
      ok: false,
      status: result.status >= 500 ? 503 : result.status,
      error: sanitizePublicCustomerErrorMessage(
        result.error,
        'Pembayaran online belum dapat diproses saat ini. Silakan coba beberapa saat lagi atau hubungi toko.'
      ),
    };
  }

  return {
    ok: true,
    reused: Boolean(result.reused),
    environment: result.environment,
    clientKey: result.clientKey,
    transaction: mapOrderPaymentTxPublicToCekOrder(result.transaction),
    orderSummary: buildPublicCekOrderSummary({
      orderId: result.orderSummary.orderId,
      totalAmount: result.orderSummary.totalAmount,
      discount: result.orderSummary.discount,
      totalPaid: result.orderSummary.totalPaid,
      remainingAmount: result.orderSummary.remainingAmount,
      paymentStatus: result.orderSummary.paymentStatus,
    }),
  };
}

export async function syncPublicCekOrderPaymentStatus(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  orderId: string;
  externalOrderId: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | (Omit<PublicCekOrderPaymentSyncResponse, 'ok'> & { ok: true })
  | { ok: false; status: number; error: string }
> {
  const cleanExtId = String(params.externalOrderId || '').trim();
  const cleanOrderId = String(params.orderId || '').trim();
  if (!cleanExtId || !cleanOrderId) {
    return {
      ok: false,
      status: 400,
      error: 'Data transaksi pembayaran tidak ditemukan. Silakan muat ulang halaman.',
    };
  }

  // Strict ownership verification: externalOrderId MUST belong to this exact tenant AND verified orderId
  const { data: txOwnershipRow, error: ownerErr } = await params.adminClient
    .from('tenant_order_payment_transactions')
    .select('id, order_id, tenant_id')
    .eq('tenant_id', params.tenant.id)
    .eq('order_id', cleanOrderId)
    .eq('external_order_id', cleanExtId)
    .maybeSingle();

  if (ownerErr) {
    console.error('[syncPublicCekOrderPaymentStatus] ownership lookup error:', ownerErr.message);
    return {
      ok: false,
      status: 503,
      error: 'Status pembayaran belum dapat diperiksa saat ini. Silakan coba beberapa saat lagi.',
    };
  }

  if (!txOwnershipRow) {
    return {
      ok: false,
      status: 404,
      error: 'Transaksi pembayaran tidak ditemukan untuk pesanan ini.',
    };
  }

  const syncRes = await syncTenantOrderPaymentStatus({
    adminClient: params.adminClient,
    tenant: params.tenant,
    isOwner: true,
    externalOrderId: cleanExtId,
    fetchImpl: params.fetchImpl,
  });

  if (syncRes.ok === false) {
    return {
      ok: false,
      status: syncRes.status >= 500 ? 503 : syncRes.status,
      error: sanitizePublicCustomerErrorMessage(
        syncRes.error,
        'Status pembayaran belum dapat diperiksa saat ini. Silakan coba beberapa saat lagi.'
      ),
    };
  }

  // Reload authoritative order summary (including discount) so client total_amount matches public_track_order
  const orderRes = await loadAuthoritativeOrderState({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    orderId: cleanOrderId,
    isOwner: true,
  });

  const customerStatusMessages: Record<TenantOrderPaymentStatus, string> = {
    initiated: 'Instruksi pembayaran telah dibuat. Silakan selesaikan pembayaran Anda.',
    pending: 'Pembayaran Anda masih menunggu penyelesaian. Klik Cek Status setelah membayar.',
    settled: 'Pembayaran Anda telah terverifikasi lunas secara otomatis.',
    expired: 'Tautan pembayaran sebelumnya telah kedaluwarsa. Silakan buat pembayaran baru.',
    cancelled: 'Transaksi pembayaran dibatalkan. Anda dapat memulai pembayaran baru.',
    failed: 'Transaksi pembayaran tidak berhasil. Silakan coba lagi atau pilih metode lain.',
    refunded: 'Transaksi pembayaran ini telah dikembalikan (refund).',
  };

  return {
    ok: true,
    settled: syncRes.settled,
    idempotent: syncRes.idempotent,
    transaction: mapOrderPaymentTxPublicToCekOrder(syncRes.transaction),
    ...(orderRes.ok
      ? {
          orderSummary: buildPublicCekOrderSummary({
            orderId: orderRes.state.orderId,
            totalAmount: orderRes.state.totalAmount,
            discount: orderRes.state.discount,
            totalPaid: orderRes.state.totalPaid,
            remainingAmount: orderRes.state.remainingAmount,
            paymentStatus: orderRes.state.paymentStatus,
          }),
        }
      : {}),
    message: syncRes.settled
      ? 'Pembayaran Anda telah terverifikasi lunas secara otomatis.'
      : customerStatusMessages[syncRes.transaction.status] ||
        'Status pembayaran berhasil diperbarui.',
  };
}

