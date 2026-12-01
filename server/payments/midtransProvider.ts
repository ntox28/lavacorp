import crypto from 'crypto';
import type {
  CheckStatusResult,
  CreateChargeInput,
  CreateChargeResult,
  NormalizedPaymentStatus,
  PaymentProvider,
  VerifiedWebhookResult,
} from './types.js';

function getMidtransConfig() {
  const serverKey = (process.env.MIDTRANS_SERVER_KEY || '').trim();
  const isProduction = (process.env.MIDTRANS_IS_PRODUCTION || '').trim().toLowerCase() === 'true';
  return {
    serverKey,
    isProduction,
    snapBaseUrl: isProduction
      ? 'https://app.midtrans.com/snap/v1/transactions'
      : 'https://app.sandbox.midtrans.com/snap/v1/transactions',
    apiBaseUrl: isProduction
      ? 'https://api.midtrans.com/v2'
      : 'https://api.sandbox.midtrans.com/v2',
  };
}

function buildBasicAuthHeader(serverKey: string): string {
  return `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`;
}

function mapMidtransStatus(
  transactionStatus?: string,
  fraudStatus?: string
): NormalizedPaymentStatus {
  const ts = (transactionStatus || '').toLowerCase();
  const fs = (fraudStatus || '').toLowerCase();

  if (ts === 'capture') {
    return fs === 'challenge' ? 'pending' : fs === 'deny' ? 'failed' : 'settled';
  }
  if (ts === 'settlement') return 'settled';
  if (ts === 'pending') return 'pending';
  if (ts === 'expire') return 'expired';
  if (ts === 'cancel') return 'cancelled';
  if (ts === 'deny' || ts === 'failure') return 'failed';
  if (ts === 'refund' || ts === 'partial_refund') return 'refunded';
  return 'pending';
}

function safeCompareHex(a: string, b: string): boolean {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (!cleanA || cleanA.length !== cleanB.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(cleanA, 'utf8'), Buffer.from(cleanB, 'utf8'));
  } catch {
    return false;
  }
}

export class MidtransProvider implements PaymentProvider {
  readonly providerName = 'midtrans' as const;

  async createCharge(input: CreateChargeInput): Promise<CreateChargeResult> {
    const cfg = getMidtransConfig();
    if (!cfg.serverKey) {
      throw new Error('MIDTRANS_SERVER_KEY belum dikonfigurasi di environment server.');
    }

    const requestBody = {
      transaction_details: {
        order_id: input.invoiceNumber,
        gross_amount: Math.round(input.amount),
      },
      item_details: [
        {
          id: input.planCode,
          price: Math.round(input.amount),
          quantity: 1,
          name: `Langganan ${input.planName} (${input.billingCycle})`.slice(0, 50),
        },
      ],
      customer_details: {
        first_name: input.customerName.slice(0, 50) || input.tenantName.slice(0, 50),
        email: input.customerEmail,
      },
    };

    const res = await fetch(cfg.snapBaseUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: buildBasicAuthHeader(cfg.serverKey),
        'X-Idempotency-Key': input.idempotencyKey,
      },
      body: JSON.stringify(requestBody),
    });

    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const errorMessages = Array.isArray(json.error_messages)
        ? json.error_messages.join(', ')
        : typeof json.status_message === 'string'
          ? json.status_message
          : `Midtrans error HTTP ${res.status}`;
      throw new Error(`Gagal membuat transaksi Midtrans: ${errorMessages}`);
    }

    return {
      provider: 'midtrans',
      externalOrderId: input.invoiceNumber,
      externalTransactionId: null,
      status: 'pending',
      paymentType: 'midtrans_snap',
      snapToken: typeof json.token === 'string' ? json.token : null,
      redirectUrl: typeof json.redirect_url === 'string' ? json.redirect_url : null,
      rawResponse: json,
    };
  }

  async verifyWebhook(
    _headers: Record<string, string | string[] | undefined>,
    body: unknown
  ): Promise<VerifiedWebhookResult> {
    const cfg = getMidtransConfig();
    const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;

    const orderId = typeof payload.order_id === 'string' ? payload.order_id.trim() : '';
    const statusCode = typeof payload.status_code === 'string' ? payload.status_code.trim() : '';
    const grossAmountRaw = typeof payload.gross_amount === 'string'
      ? payload.gross_amount.trim()
      : payload.gross_amount !== undefined
        ? String(payload.gross_amount)
        : '';
    const signatureKey = typeof payload.signature_key === 'string' ? payload.signature_key.trim() : '';

    if (!cfg.serverKey) {
      return {
        valid: false,
        reason: 'MIDTRANS_SERVER_KEY belum dikonfigurasi di server.',
        provider: 'midtrans',
        eventType: 'midtrans_not_configured',
        externalOrderId: orderId,
        status: 'failed',
        rawPayload: payload,
      };
    }

    if (!orderId || !statusCode || !grossAmountRaw || !signatureKey) {
      return {
        valid: false,
        reason: 'Payload webhook Midtrans tidak lengkap.',
        provider: 'midtrans',
        eventType: 'midtrans_invalid_payload',
        externalOrderId: orderId,
        status: 'failed',
        rawPayload: payload,
      };
    }

    // Midtrans signature: SHA512(order_id + status_code + gross_amount + ServerKey)
    const expectedSignature = crypto
      .createHash('sha512')
      .update(`${orderId}${statusCode}${grossAmountRaw}${cfg.serverKey}`)
      .digest('hex');

    if (!safeCompareHex(signatureKey, expectedSignature)) {
      return {
        valid: false,
        reason: 'Signature SHA-512 Midtrans tidak valid.',
        provider: 'midtrans',
        eventType: 'midtrans_signature_mismatch',
        externalOrderId: orderId,
        status: 'failed',
        rawPayload: payload,
      };
    }

    const txStatus = typeof payload.transaction_status === 'string' ? payload.transaction_status : '';
    const fraudStatus = typeof payload.fraud_status === 'string' ? payload.fraud_status : '';
    const normalized = mapMidtransStatus(txStatus, fraudStatus);
    const parsedGrossAmount = Number(grossAmountRaw);

    return {
      valid: true,
      provider: 'midtrans',
      eventType: `midtrans.${txStatus || normalized}`,
      externalOrderId: orderId,
      externalTransactionId:
        typeof payload.transaction_id === 'string' ? payload.transaction_id : null,
      status: normalized,
      paymentType: typeof payload.payment_type === 'string' ? payload.payment_type : 'midtrans',
      grossAmount: Number.isFinite(parsedGrossAmount) ? Math.round(parsedGrossAmount) : null,
      rawPayload: payload,
    };
  }

  async checkStatus(externalOrderId: string): Promise<CheckStatusResult> {
    const cfg = getMidtransConfig();
    if (!cfg.serverKey) {
      throw new Error('MIDTRANS_SERVER_KEY belum dikonfigurasi di environment server.');
    }

    const res = await fetch(`${cfg.apiBaseUrl}/${encodeURIComponent(externalOrderId)}/status`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: buildBasicAuthHeader(cfg.serverKey),
      },
    });

    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg = typeof json.status_message === 'string' ? json.status_message : `HTTP ${res.status}`;
      throw new Error(`Gagal memeriksa status transaksi Midtrans: ${msg}`);
    }

    const txStatus = typeof json.transaction_status === 'string' ? json.transaction_status : '';
    const fraudStatus = typeof json.fraud_status === 'string' ? json.fraud_status : '';
    const grossAmount = Number(json.gross_amount);

    return {
      provider: 'midtrans',
      externalOrderId,
      externalTransactionId:
        typeof json.transaction_id === 'string' ? json.transaction_id : null,
      status: mapMidtransStatus(txStatus, fraudStatus),
      paymentType: typeof json.payment_type === 'string' ? json.payment_type : 'midtrans',
      grossAmount: Number.isFinite(grossAmount) ? Math.round(grossAmount) : null,
      rawResponse: json,
    };
  }
}
