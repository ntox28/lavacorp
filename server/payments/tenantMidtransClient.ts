import crypto from 'node:crypto';
import type {
  TenantMidtransEnvironment,
  TenantMidtransPaymentMethodCode,
  TenantMidtransTestResult,
  TenantOrderPaymentStage,
  TenantOrderPaymentStatus,
} from '../../shared/tenantAiTypes.js';

/**
 * Hardcoded allowlisted official Midtrans API endpoints.
 * Strictly isolated from platform SaaS billing (`MidtransProvider` / `process.env.MIDTRANS_*`)
 * and never accepts caller-supplied URLs.
 */
const MIDTRANS_API_BASE_BY_ENV: Record<TenantMidtransEnvironment, string> = {
  sandbox: 'https://api.sandbox.midtrans.com/v2',
  production: 'https://api.midtrans.com/v2',
};

const MIDTRANS_SNAP_BASE_BY_ENV: Record<TenantMidtransEnvironment, string> = {
  sandbox: 'https://app.sandbox.midtrans.com/snap/v1/transactions',
  production: 'https://app.midtrans.com/snap/v1/transactions',
};

const MIDTRANS_TEST_TIMEOUT_MS = 10_000;
const MIDTRANS_TX_TIMEOUT_MS = 15_000;
const MIDTRANS_USER_AGENT = 'NalaMedia-OrderPayments/1.0 (+https://app.nalamedia.com)';

export class TenantMidtransApiError extends Error {
  readonly httpStatus: number;
  readonly midtransStatusCode: string;
  readonly environment: TenantMidtransEnvironment;
  readonly isTimeout: boolean;
  readonly upstreamDetail: string;
  readonly suggestedStatus: number;
  readonly userMessage: string;

  constructor(params: {
    message: string;
    userMessage?: string;
    httpStatus: number;
    midtransStatusCode?: string;
    environment: TenantMidtransEnvironment;
    isTimeout?: boolean;
    upstreamDetail?: string;
    suggestedStatus?: number;
  }) {
    super(params.message);
    this.name = 'TenantMidtransApiError';
    this.httpStatus = params.httpStatus;
    this.midtransStatusCode = params.midtransStatusCode || '';
    this.environment = params.environment;
    this.isTimeout = Boolean(params.isTimeout);
    this.upstreamDetail = params.upstreamDetail || '';
    this.userMessage =
      params.userMessage ||
      'Koneksi ke layanan pembayaran sedang bermasalah. Silakan coba beberapa saat lagi.';
    this.suggestedStatus =
      params.suggestedStatus ??
      (this.isTimeout
        ? 504
        : params.httpStatus === 429
          ? 429
          : params.httpStatus >= 400 &&
              params.httpStatus < 500 &&
              params.httpStatus !== 401 &&
              params.httpStatus !== 403
            ? 422
            : 502);
  }
}

function sanitizeUpstreamTextSnippet(rawText: string): string {
  const withoutScripts = rawText
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!withoutScripts) return '';

  // Defensive redaction: never echo secret keys or Basic auth tokens if an upstream error reflected them
  const redacted = withoutScripts
    .replace(/(?:SB-)?Mid-server-[A-Za-z0-9_-]+/gi, '[REDACTED_KEY]')
    .replace(/Basic\s+[A-Za-z0-9+/=]{8,}/gi, 'Basic [REDACTED]');

  return redacted.length > 180 ? `${redacted.slice(0, 177)}...` : redacted;
}

interface ParsedMidtransResponse {
  json: Record<string, unknown>;
  midtransStatusCode: string;
  detailMessage: string;
  isHtmlOrWaf: boolean;
}

async function parseMidtransResponseBody(res: Response): Promise<ParsedMidtransResponse> {
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trim();
  const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();

  let json: Record<string, unknown> = {};
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        json = parsed as Record<string, unknown>;
      }
    } catch {
      // Fall back to sanitized text snippet below
    }
  }

  const midtransStatusCode =
    typeof json.status_code === 'string'
      ? json.status_code.trim()
      : typeof json.status_code === 'number'
        ? String(json.status_code)
        : '';

  const statusMessage =
    typeof json.status_message === 'string' ? json.status_message.trim() : '';
  const errorMessages = Array.isArray(json.error_messages)
    ? json.error_messages
        .map((m) => String(m || '').trim())
        .filter(Boolean)
        .join(', ')
    : '';
  const errorField = typeof json.error === 'string' ? json.error.trim() : '';
  const messageField = typeof json.message === 'string' ? json.message.trim() : '';
  const textSnippet = sanitizeUpstreamTextSnippet(trimmed);

  const lowerRaw = trimmed.toLowerCase();
  const isHtmlOrWaf =
    contentType.includes('text/html') ||
    lowerRaw.startsWith('<!doctype html') ||
    lowerRaw.startsWith('<html') ||
    lowerRaw.includes('cloudflare') ||
    lowerRaw.includes('attention required') ||
    lowerRaw.includes('rbac: access denied');

  const detailMessage =
    statusMessage ||
    errorMessages ||
    errorField ||
    messageField ||
    textSnippet ||
    '';

  return {
    json,
    midtransStatusCode,
    detailMessage,
    isHtmlOrWaf,
  };
}

export interface TenantMidtransKeyValidationResult {
  valid: boolean;
  error?: string;
}

export function normalizeMidtransEnvironment(raw: unknown): TenantMidtransEnvironment {
  return String(raw || '').trim().toLowerCase() === 'production' ? 'production' : 'sandbox';
}

export function validateMidtransCredentialsFormat(params: {
  environment: TenantMidtransEnvironment;
  merchantId?: string;
  clientKey?: string;
  serverKey?: string;
}): TenantMidtransKeyValidationResult {
  const merchantId = String(params.merchantId || '').trim();
  const clientKey = String(params.clientKey || '').trim();
  const serverKey = String(params.serverKey || '').trim();

  if (merchantId && !/^[A-Za-z0-9_-]{3,64}$/.test(merchantId)) {
    return {
      valid: false,
      error: 'Format Merchant ID tidak valid (hanya huruf, angka, tanda hubung, atau garis bawah, 3–64 karakter).',
    };
  }

  if (clientKey) {
    if (clientKey.length < 10 || clientKey.length > 160 || /\s/.test(clientKey)) {
      return {
        valid: false,
        error: 'Format Client Key Midtrans tidak valid (tidak boleh mengandung spasi).',
      };
    }
    const isServerKeyInClientField =
      clientKey.startsWith('Mid-server-') || clientKey.startsWith('SB-Mid-server-');
    if (isServerKeyInClientField) {
      return {
        valid: false,
        error: 'Kunci yang dimasukkan ke kolom Client Key adalah Server Key (Mid-server-...). Tukar ke kolom yang benar.',
      };
    }
    const isSandboxClientKey = clientKey.startsWith('SB-Mid-client-');
    if (params.environment === 'production' && isSandboxClientKey) {
      return {
        valid: false,
        error: 'Client Key bertipe Sandbox (SB-Mid-client-...) tidak cocok dengan mode Production (Mid-client-...).',
      };
    }
  }

  if (serverKey) {
    if (serverKey.length < 10 || serverKey.length > 180 || /\s/.test(serverKey)) {
      return {
        valid: false,
        error: 'Format Server Key Midtrans tidak valid (tidak boleh mengandung spasi).',
      };
    }
    const isClientKeyInServerField =
      serverKey.startsWith('Mid-client-') || serverKey.startsWith('SB-Mid-client-');
    if (isClientKeyInServerField) {
      return {
        valid: false,
        error: 'Kunci yang dimasukkan ke kolom Server Key adalah Client Key (Mid-client-...). Gunakan Server Key dari Midtrans.',
      };
    }
    const isSandboxServerKey = serverKey.startsWith('SB-Mid-server-');
    if (params.environment === 'production' && isSandboxServerKey) {
      return {
        valid: false,
        error: 'Server Key bertipe Sandbox (SB-Mid-server-...) tidak cocok dengan mode Production (Mid-server-...).',
      };
    }
  }

  return { valid: true };
}

function buildBasicAuthHeader(serverKey: string): string {
  return `Basic ${Buffer.from(`${serverKey}:`, 'utf8').toString('base64')}`;
}

/**
 * Verifies a tenant's Midtrans Server Key against the official Midtrans API without
 * creating any real charge, invoice, or transaction.
 *
 * Midtrans `/v2/<non-existent-probe-id>/status` behavior:
 * - HTTP 401 (or status_code '401'): Server Key is rejected (invalid or wrong environment).
 * - HTTP 404 (or status_code '404' "Transaction doesn't exist"): Authentication succeeded!
 * - HTTP 200: Authentication succeeded!
 */
export async function testTenantMidtransConnection(params: {
  environment: TenantMidtransEnvironment;
  serverKey: string;
  merchantId?: string;
  clientKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<TenantMidtransTestResult> {
  const testedAt = new Date().toISOString();
  const environment = normalizeMidtransEnvironment(params.environment);
  const serverKey = String(params.serverKey || '').trim();

  if (!serverKey) {
    return {
      ok: false,
      connected: false,
      environment,
      status: 'failed',
      message: 'Server Key Midtrans belum diisi. Simpan atau masukkan Server Key terlebih dahulu.',
      testedAt,
    };
  }

  const fmt = validateMidtransCredentialsFormat({
    environment,
    merchantId: params.merchantId,
    clientKey: params.clientKey,
    serverKey,
  });
  if (!fmt.valid) {
    return {
      ok: false,
      connected: false,
      environment,
      status: 'failed',
      message: fmt.error || 'Format kredensial Midtrans tidak sesuai environment.',
      testedAt,
    };
  }

  const apiBase = MIDTRANS_API_BASE_BY_ENV[environment];
  const probeOrderId = `NALA-CONN-TEST-${Date.now()}`;
  const probeUrl = `${apiBase}/${encodeURIComponent(probeOrderId)}/status`;
  const doFetch = params.fetchImpl || fetch;

  try {
    const res = await doFetch(probeUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': MIDTRANS_USER_AGENT,
        Authorization: buildBasicAuthHeader(serverKey),
      },
      signal: AbortSignal.timeout(MIDTRANS_TEST_TIMEOUT_MS),
    });

    const parsed = await parseMidtransResponseBody(res);
    const midtransStatusCode = parsed.midtransStatusCode || null;
    const midtransMessage = parsed.detailMessage;

    // Midtrans returns HTTP 401 or status_code '401' when Server Key is invalid / wrong env
    if (res.status === 401 || midtransStatusCode === '401') {
      return {
        ok: false,
        connected: false,
        environment,
        status: 'failed',
        message:
          environment === 'production'
            ? 'Kredensial Midtrans Production belum sesuai. Periksa kembali Server Key Production Anda.'
            : 'Kredensial Midtrans Sandbox belum sesuai. Periksa kembali Server Key Sandbox Anda.',
        testedAt,
        httpStatus: res.status,
        midtransStatusCode,
      };
    }

    // HTTP 404 / status_code '404' ("Transaction doesn't exist") proves Basic Auth succeeded
    if (res.status === 404 || midtransStatusCode === '404' || res.status === 200 || midtransStatusCode === '200') {
      return {
        ok: true,
        connected: true,
        environment,
        status: 'connected',
        message:
          environment === 'production'
            ? 'Koneksi ke Midtrans Production berhasil diverifikasi.'
            : 'Koneksi ke Midtrans Sandbox berhasil diverifikasi.',
        testedAt,
        httpStatus: res.status,
        midtransStatusCode,
      };
    }

    if (res.status === 403 || midtransStatusCode === '403') {
      console.warn('[tenantMidtransClient] Test connection rejected (403):', midtransMessage || 'no detail');
      return {
        ok: false,
        connected: false,
        environment,
        status: 'failed',
        message:
          'Akses ke layanan Midtrans ditolak untuk kredensial ini. Pastikan Server Key sesuai dengan akun dan mode Midtrans yang aktif.',
        testedAt,
        httpStatus: res.status,
        midtransStatusCode,
      };
    }

    console.warn(
      `[tenantMidtransClient] Unexpected test connection response (status=${res.status}):`,
      midtransMessage || 'no detail'
    );
    return {
      ok: false,
      connected: false,
      environment,
      status: 'failed',
      message:
        'Layanan Midtrans sedang tidak dapat merespons pengujian koneksi. Periksa kembali kredensial Anda lalu coba beberapa saat lagi.',
      testedAt,
      httpStatus: res.status,
      midtransStatusCode,
    };
  } catch (err: unknown) {
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    console.warn('[tenantMidtransClient] Test connection network error:', err instanceof Error ? err.message : err);
    return {
      ok: false,
      connected: false,
      environment,
      status: 'failed',
      message: isTimeout
        ? 'Koneksi ke layanan Midtrans sedang lambat. Silakan coba beberapa saat lagi.'
        : 'Tidak dapat terhubung ke layanan Midtrans saat ini. Silakan coba beberapa saat lagi.',
      testedAt,
    };
  }
}

// ============================================================================
// FASE C — CUSTOMER ORDER SNAP CHECKOUT, STATUS CHECK & WEBHOOK VERIFICATION
// ============================================================================

export function mapMidtransPaymentStatus(
  transactionStatus?: string | null,
  fraudStatus?: string | null
): TenantOrderPaymentStatus {
  const ts = String(transactionStatus || '').trim().toLowerCase();
  const fs = String(fraudStatus || '').trim().toLowerCase();

  if (ts === 'capture') {
    if (fs === 'challenge') return 'pending';
    if (fs === 'deny') return 'failed';
    return 'settled';
  }
  if (ts === 'settlement') return 'settled';
  if (ts === 'pending') return 'pending';
  if (ts === 'expire') return 'expired';
  if (ts === 'cancel') return 'cancelled';
  if (ts === 'deny' || ts === 'failure') return 'failed';
  if (ts === 'refund' || ts === 'partial_refund') return 'refunded';
  return 'pending';
}

export function mapTenantMethodsToSnapEnabledPayments(
  methods?: readonly TenantMidtransPaymentMethodCode[] | null
): string[] {
  if (!Array.isArray(methods) || methods.length === 0) return [];
  const out = new Set<string>();
  for (const method of methods) {
    switch (method) {
      case 'qris':
        out.add('other_qris');
        break;
      case 'bank_transfer':
        out.add('bca_va');
        out.add('bni_va');
        out.add('bri_va');
        out.add('echannel');
        out.add('permata_va');
        out.add('cimb_va');
        out.add('other_va');
        break;
      case 'gopay':
        out.add('gopay');
        break;
      case 'shopeepay':
        out.add('shopeepay');
        break;
      case 'credit_card':
        out.add('credit_card');
        break;
      case 'cstore':
        out.add('alfamart');
        out.add('indomaret');
        break;
      default:
        break;
    }
  }
  return Array.from(out);
}

/**
 * Generates a globally unique Midtrans `order_id` across all tenants and across
 * multiple staged payments (DP, installment, settlement, full) on the same nota.
 * Strictly obeys Midtrans 50-character maximum length & safe charset `[A-Za-z0-9_-]`.
 */
export function generateGlobalMidtransExternalOrderId(params: {
  tenantId: string;
  orderId: string;
  paymentStage: TenantOrderPaymentStage;
}): string {
  const tenantHash = crypto
    .createHash('sha256')
    .update(String(params.tenantId || '').trim().toLowerCase())
    .digest('hex')
    .slice(0, 8);

  const sanitizedOrder = String(params.orderId || 'ORD')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '')
    .slice(0, 14) || 'ORD';

  const stageCode: Record<TenantOrderPaymentStage, string> = {
    dp: 'DP',
    installment: 'CC',
    settlement: 'PL',
    full: 'FL',
  };

  const timePart = Date.now().toString(36).toUpperCase().slice(-8);
  const randPart = crypto.randomBytes(2).toString('hex').toUpperCase();

  // Max length: 3 + 1 + 8 + 1 + 14 + 1 + 2 + 1 + 8 + 4 = 43 chars (<= 50)
  return `NLA-${tenantHash}-${sanitizedOrder}-${stageCode[params.paymentStage]}-${timePart}${randPart}`.slice(0, 50);
}

function safeCompareHex(a: string, b: string): boolean {
  const cleanA = String(a || '').trim().toLowerCase();
  const cleanB = String(b || '').trim().toLowerCase();
  if (!cleanA || cleanA.length !== cleanB.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(cleanA, 'utf8'), Buffer.from(cleanB, 'utf8'));
  } catch {
    return false;
  }
}

export type TenantMidtransWebhookFailureCode =
  | 'missing_server_key'
  | 'invalid_payload'
  | 'signature_mismatch';

export interface TenantMidtransWebhookVerificationResult {
  valid: boolean;
  failureCode?: TenantMidtransWebhookFailureCode;
  reason?: string;
  externalOrderId: string;
  externalTransactionId: string | null;
  merchantId: string | null;
  statusCode: string;
  grossAmountRaw: string;
  grossAmount: number | null;
  status: TenantOrderPaymentStatus;
  eventType: string;
  paymentType: string;
  settlementTime: string | null;
}

/**
 * Verifies Midtrans webhook SHA-512 signature strictly using the tenant's own
 * decrypted Server Key (`SHA512(order_id + status_code + gross_amount + serverKey)`).
 */
export function verifyTenantMidtransWebhookSignature(params: {
  payload: Record<string, unknown>;
  serverKey: string;
}): TenantMidtransWebhookVerificationResult {
  const payload = params.payload || {};
  const serverKey = String(params.serverKey || '').trim();

  const externalOrderId = typeof payload.order_id === 'string' ? payload.order_id.trim() : '';
  const statusCode =
    typeof payload.status_code === 'string'
      ? payload.status_code.trim()
      : typeof payload.status_code === 'number'
        ? String(payload.status_code)
        : '';
  const grossAmountRaw =
    typeof payload.gross_amount === 'string'
      ? payload.gross_amount.trim()
      : payload.gross_amount !== undefined && payload.gross_amount !== null
        ? String(payload.gross_amount).trim()
        : '';
  const signatureKey =
    typeof payload.signature_key === 'string' ? payload.signature_key.trim() : '';
  const externalTransactionId =
    typeof payload.transaction_id === 'string' && payload.transaction_id.trim()
      ? payload.transaction_id.trim()
      : null;
  const merchantId =
    typeof payload.merchant_id === 'string' && payload.merchant_id.trim()
      ? payload.merchant_id.trim()
      : null;
  const txStatus =
    typeof payload.transaction_status === 'string' ? payload.transaction_status.trim() : '';
  const fraudStatus =
    typeof payload.fraud_status === 'string' ? payload.fraud_status.trim() : '';
  const paymentType =
    typeof payload.payment_type === 'string' && payload.payment_type.trim()
      ? payload.payment_type.trim()
      : 'midtrans';
  const settlementTime =
    typeof payload.settlement_time === 'string' && payload.settlement_time.trim()
      ? payload.settlement_time.trim()
      : null;

  const parsedGross = Number(grossAmountRaw);
  const grossAmount = Number.isFinite(parsedGross) ? Math.round(parsedGross) : null;
  const normalized = mapMidtransPaymentStatus(txStatus, fraudStatus);

  if (!serverKey) {
    return {
      valid: false,
      failureCode: 'missing_server_key',
      reason: 'Server Key Midtrans tenant belum tersedia.',
      externalOrderId,
      externalTransactionId,
      merchantId,
      statusCode,
      grossAmountRaw,
      grossAmount,
      status: 'failed',
      eventType: 'midtrans_missing_server_key',
      paymentType,
      settlementTime,
    };
  }

  if (!externalOrderId || !statusCode || !grossAmountRaw || !signatureKey) {
    return {
      valid: false,
      failureCode: 'invalid_payload',
      reason: 'Payload webhook Midtrans tidak lengkap.',
      externalOrderId,
      externalTransactionId,
      merchantId,
      statusCode,
      grossAmountRaw,
      grossAmount,
      status: 'failed',
      eventType: 'midtrans_invalid_payload',
      paymentType,
      settlementTime,
    };
  }

  const expectedSignature = crypto
    .createHash('sha512')
    .update(`${externalOrderId}${statusCode}${grossAmountRaw}${serverKey}`)
    .digest('hex');

  if (!safeCompareHex(signatureKey, expectedSignature)) {
    return {
      valid: false,
      failureCode: 'signature_mismatch',
      reason: 'Signature SHA-512 Midtrans tidak valid.',
      externalOrderId,
      externalTransactionId,
      merchantId,
      statusCode,
      grossAmountRaw,
      grossAmount,
      status: 'failed',
      eventType: 'midtrans_signature_mismatch',
      paymentType,
      settlementTime,
    };
  }

  return {
    valid: true,
    externalOrderId,
    externalTransactionId,
    merchantId,
    statusCode,
    grossAmountRaw,
    grossAmount,
    status: normalized,
    eventType: `midtrans.${txStatus || normalized}`,
    paymentType,
    settlementTime,
  };
}

export interface CreateTenantMidtransSnapInput {
  environment: TenantMidtransEnvironment;
  serverKey: string;
  externalOrderId: string;
  idempotencyKey: string;
  amount: number;
  principalAmount?: number;
  customerFeeAmount?: number;
  orderId: string;
  paymentStage: TenantOrderPaymentStage;
  customerName: string;
  customerPhone?: string;
  selectedChannel?: TenantMidtransPaymentMethodCode | null;
  allowedPaymentMethods?: readonly TenantMidtransPaymentMethodCode[];
  expiryMinutes?: number;
  fetchImpl?: typeof fetch;
}

export interface CreateTenantMidtransSnapResult {
  snapToken: string;
  redirectUrl: string;
  rawResponse: Record<string, unknown>;
}

const STAGE_LABEL_ID: Record<TenantOrderPaymentStage, string> = {
  dp: 'DP Order',
  installment: 'Cicilan Order',
  settlement: 'Pelunasan Order',
  full: 'Pembayaran Order',
};

export async function createTenantMidtransSnapTransaction(
  input: CreateTenantMidtransSnapInput
): Promise<CreateTenantMidtransSnapResult> {
  const environment = normalizeMidtransEnvironment(input.environment);
  const serverKey = String(input.serverKey || '').trim();
  const grossAmount = Math.round(Number(input.amount || 0));

  if (!serverKey) {
    throw new TenantMidtransApiError({
      message: 'Server Key Midtrans toko belum dikonfigurasi.',
      userMessage: 'Pengaturan pembayaran Midtrans toko belum lengkap. Silakan hubungi Owner toko.',
      httpStatus: 400,
      environment,
      suggestedStatus: 400,
    });
  }
  if (!Number.isFinite(grossAmount) || grossAmount <= 0) {
    throw new TenantMidtransApiError({
      message: 'Nominal pembayaran Midtrans harus lebih dari 0.',
      userMessage: 'Nominal pembayaran harus lebih dari Rp 0.',
      httpStatus: 400,
      environment,
      suggestedStatus: 400,
    });
  }

  const snapUrl = MIDTRANS_SNAP_BASE_BY_ENV[environment];
  const targetMethods = input.selectedChannel
    ? [input.selectedChannel]
    : input.allowedPaymentMethods;
  const enabledPayments = mapTenantMethodsToSnapEnabledPayments(targetMethods);
  const cleanCustomerName = String(input.customerName || 'Pelanggan').trim().slice(0, 50) || 'Pelanggan';
  const cleanPhone = String(input.customerPhone || '').replace(/[^\d+]/g, '').slice(0, 20);
  const itemName = `${STAGE_LABEL_ID[input.paymentStage]} ${input.orderId}`.trim().slice(0, 50);

  const principalAmount = Math.round(Number(input.principalAmount || 0));
  const customerFeeAmount = Math.round(Number(input.customerFeeAmount || 0));
  const hasItemizedFee =
    principalAmount > 0 &&
    customerFeeAmount > 0 &&
    principalAmount + customerFeeAmount === grossAmount;

  const itemDetails = hasItemizedFee
    ? [
        {
          id: String(input.orderId || 'ORD').slice(0, 50),
          price: principalAmount,
          quantity: 1,
          name: itemName,
        },
        {
          id: 'PAYMENT-SERVICE-FEE',
          price: customerFeeAmount,
          quantity: 1,
          name: 'Biaya Layanan Pembayaran',
        },
      ]
    : [
        {
          id: String(input.orderId || 'ORD').slice(0, 50),
          price: grossAmount,
          quantity: 1,
          name: itemName,
        },
      ];

  const requestBody: Record<string, unknown> = {
    transaction_details: {
      order_id: input.externalOrderId,
      gross_amount: grossAmount,
    },
    item_details: itemDetails,
    customer_details: {
      first_name: cleanCustomerName,
      ...(cleanPhone ? { phone: cleanPhone } : {}),
    },
    expiry: {
      unit: 'minutes',
      duration: Math.max(15, Math.min(1440, Math.round(input.expiryMinutes || 1440))),
    },
  };

  if (enabledPayments.length > 0) {
    requestBody.enabled_payments = enabledPayments;
  }

  const doFetch = input.fetchImpl || fetch;
  let res: Response;
  try {
    res = await doFetch(snapUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': MIDTRANS_USER_AGENT,
        Authorization: buildBasicAuthHeader(serverKey),
        'X-Idempotency-Key': input.idempotencyKey,
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(MIDTRANS_TX_TIMEOUT_MS),
    });
  } catch (err: unknown) {
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new TenantMidtransApiError({
      message: isTimeout
        ? `Midtrans Snap (${environment}) timeout.`
        : `Midtrans Snap (${environment}) network error.`,
      userMessage: isTimeout
        ? 'Koneksi ke layanan pembayaran sedang lambat. Silakan coba beberapa saat lagi.'
        : 'Koneksi ke layanan pembayaran sedang bermasalah. Silakan coba beberapa saat lagi.',
      httpStatus: 0,
      environment,
      isTimeout,
      suggestedStatus: isTimeout ? 504 : 502,
    });
  }

  const parsed = await parseMidtransResponseBody(res);
  const json = parsed.json;
  if (!res.ok) {
    const detail = parsed.detailMessage || `HTTP ${res.status}`;
    const userMessage =
      res.status === 401
        ? 'Pengaturan kredensial pembayaran Midtrans toko belum sesuai. Silakan hubungi Owner toko untuk memeriksanya.'
        : res.status === 403
          ? 'Permintaan pembayaran online belum dapat diproses oleh layanan pembayaran. Silakan pastikan kanal pembayaran sudah aktif di akun Midtrans toko.'
          : res.status === 429
            ? 'Permintaan pembayaran terlalu cepat. Mohon tunggu beberapa detik lalu coba lagi.'
            : res.status >= 400 && res.status < 500
              ? 'Link pembayaran tidak dapat dibuat untuk pilihan metode atau nominal ini. Periksa kembali nominal dan kanal pembayaran yang dipilih.'
              : 'Layanan pembayaran sedang mengalami gangguan sementara. Silakan coba beberapa saat lagi.';
    throw new TenantMidtransApiError({
      message: `Midtrans Snap create rejected (${environment}, HTTP ${res.status}): ${detail}`,
      userMessage,
      httpStatus: res.status,
      midtransStatusCode: parsed.midtransStatusCode,
      environment,
      upstreamDetail: detail,
    });
  }

  const snapToken = typeof json.token === 'string' ? json.token.trim() : '';
  const redirectUrl = typeof json.redirect_url === 'string' ? json.redirect_url.trim() : '';

  if (!snapToken || !redirectUrl) {
    throw new TenantMidtransApiError({
      message: 'Respons Midtrans Snap tidak menyertakan token atau link pembayaran.',
      userMessage: 'Layanan pembayaran belum berhasil membuat tautan pembayaran. Silakan coba beberapa saat lagi.',
      httpStatus: res.status,
      midtransStatusCode: parsed.midtransStatusCode,
      environment,
      suggestedStatus: 502,
    });
  }

  return {
    snapToken,
    redirectUrl,
    rawResponse: json,
  };
}

export interface TenantMidtransStatusQueryResult {
  found: boolean;
  status: TenantOrderPaymentStatus;
  externalOrderId?: string | null;
  merchantId?: string | null;
  transactionStatus?: string | null;
  externalTransactionId: string | null;
  paymentType: string | null;
  grossAmount: number | null;
  settlementTime: string | null;
  statusMessage: string;
  rawResponse: Record<string, unknown>;
}

export async function checkTenantMidtransTransactionStatus(params: {
  environment: TenantMidtransEnvironment;
  serverKey: string;
  externalOrderId: string;
  fetchImpl?: typeof fetch;
}): Promise<TenantMidtransStatusQueryResult> {
  const environment = normalizeMidtransEnvironment(params.environment);
  const serverKey = String(params.serverKey || '').trim();
  const externalOrderId = String(params.externalOrderId || '').trim();

  if (!serverKey) {
    throw new TenantMidtransApiError({
      message: 'Server Key Midtrans toko belum dikonfigurasi.',
      userMessage: 'Pengaturan pembayaran Midtrans toko belum lengkap. Silakan hubungi Owner toko.',
      httpStatus: 400,
      environment,
      suggestedStatus: 400,
    });
  }
  if (!externalOrderId) {
    throw new TenantMidtransApiError({
      message: 'externalOrderId wajib diisi untuk memeriksa status Midtrans.',
      userMessage: 'Data transaksi pembayaran tidak ditemukan. Silakan muat ulang daftar transaksi.',
      httpStatus: 400,
      environment,
      suggestedStatus: 400,
    });
  }

  const apiUrl = `${MIDTRANS_API_BASE_BY_ENV[environment]}/${encodeURIComponent(externalOrderId)}/status`;
  const doFetch = params.fetchImpl || fetch;

  let res: Response;
  try {
    res = await doFetch(apiUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': MIDTRANS_USER_AGENT,
        Authorization: buildBasicAuthHeader(serverKey),
      },
      signal: AbortSignal.timeout(MIDTRANS_TX_TIMEOUT_MS),
    });
  } catch (err: unknown) {
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new TenantMidtransApiError({
      message: isTimeout
        ? `Midtrans status check (${environment}) timeout.`
        : `Midtrans status check (${environment}) network error.`,
      userMessage: isTimeout
        ? 'Koneksi ke layanan pembayaran sedang lambat. Silakan coba periksa status lagi beberapa saat.'
        : 'Koneksi ke layanan pembayaran sedang bermasalah. Silakan coba beberapa saat lagi.',
      httpStatus: 0,
      environment,
      isTimeout,
      suggestedStatus: isTimeout ? 504 : 502,
    });
  }

  const parsed = await parseMidtransResponseBody(res);
  const json = parsed.json;
  const midtransStatusCode = parsed.midtransStatusCode;
  const statusMessage = parsed.detailMessage;

  if (res.status === 401 || midtransStatusCode === '401') {
    const detailSuffix = statusMessage ? ` (${statusMessage})` : '';
    throw new TenantMidtransApiError({
      message: `Midtrans ${environment} status check unauthorized (401)${detailSuffix}.`,
      userMessage:
        'Kredensial Midtrans toko belum sesuai sehingga status pembayaran belum dapat diperiksa. Silakan hubungi Owner toko.',
      httpStatus: 401,
      midtransStatusCode: midtransStatusCode || '401',
      environment,
      upstreamDetail: statusMessage,
      suggestedStatus: 502,
    });
  }

  // Before customer selects a payment method inside Snap popup, Midtrans `/v2/<id>/status` returns 404
  if (res.status === 404 || midtransStatusCode === '404') {
    return {
      found: false,
      status: 'pending',
      externalOrderId: null,
      merchantId: null,
      transactionStatus: null,
      externalTransactionId: null,
      paymentType: null,
      grossAmount: null,
      settlementTime: null,
      statusMessage: statusMessage || 'Pelanggan belum memilih metode pembayaran di Midtrans.',
      rawResponse: json,
    };
  }

  if (res.status === 403 || midtransStatusCode === '403') {
    const detailLabel = statusMessage || 'Akses ditolak oleh gateway Midtrans';
    const userMessage = parsed.isHtmlOrWaf
      ? 'Status pembayaran belum dapat diperiksa saat ini karena layanan sedang sibuk. Silakan coba kembali beberapa saat lagi.'
      : 'Status pembayaran belum dapat diperiksa saat ini. Pastikan pengaturan Midtrans toko sudah sesuai dan berasal dari akun yang sama, lalu coba lagi beberapa saat.';
    throw new TenantMidtransApiError({
      message: `Midtrans status check forbidden (403): ${detailLabel}.`,
      userMessage,
      httpStatus: 403,
      midtransStatusCode: midtransStatusCode || '403',
      environment,
      upstreamDetail: detailLabel,
      suggestedStatus: 502,
    });
  }

  if (res.status === 429) {
    throw new TenantMidtransApiError({
      message: 'Midtrans status check rate limited (429).',
      userMessage: 'Pemeriksaan status terlalu sering dilakukan. Mohon tunggu beberapa detik lalu coba kembali.',
      httpStatus: 429,
      midtransStatusCode: midtransStatusCode || '429',
      environment,
      upstreamDetail: statusMessage,
      suggestedStatus: 429,
    });
  }

  if (!res.ok) {
    const detailLabel = statusMessage || `HTTP ${res.status}`;
    throw new TenantMidtransApiError({
      message: `Midtrans status check failed (${res.status}): ${detailLabel}`,
      userMessage:
        'Status pembayaran belum dapat diperiksa saat ini. Silakan coba kembali beberapa saat lagi.',
      httpStatus: res.status,
      midtransStatusCode,
      environment,
      upstreamDetail: detailLabel,
    });
  }

  const txStatus = typeof json.transaction_status === 'string' ? json.transaction_status.trim() : '';
  const fraudStatus = typeof json.fraud_status === 'string' ? json.fraud_status.trim() : '';
  const parsedGross = Number(json.gross_amount);

  return {
    found: true,
    status: mapMidtransPaymentStatus(txStatus, fraudStatus),
    externalOrderId:
      typeof json.order_id === 'string' && json.order_id.trim()
        ? json.order_id.trim()
        : null,
    merchantId:
      typeof json.merchant_id === 'string' && json.merchant_id.trim()
        ? json.merchant_id.trim()
        : null,
    transactionStatus: txStatus || null,
    externalTransactionId:
      typeof json.transaction_id === 'string' && json.transaction_id.trim()
        ? json.transaction_id.trim()
        : null,
    paymentType:
      typeof json.payment_type === 'string' && json.payment_type.trim()
        ? json.payment_type.trim()
        : null,
    grossAmount: Number.isFinite(parsedGross) ? Math.round(parsedGross) : null,
    settlementTime:
      typeof json.settlement_time === 'string' && json.settlement_time.trim()
        ? json.settlement_time.trim()
        : null,
    statusMessage,
    rawResponse: json,
  };
}

