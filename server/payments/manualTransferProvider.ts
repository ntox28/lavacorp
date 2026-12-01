import type {
  CheckStatusResult,
  CreateChargeInput,
  CreateChargeResult,
  PaymentProvider,
  VerifiedWebhookResult,
} from './types.js';

export class ManualTransferProvider implements PaymentProvider {
  readonly providerName = 'manual_transfer' as const;

  async createCharge(input: CreateChargeInput): Promise<CreateChargeResult> {
    return {
      provider: 'manual_transfer',
      externalOrderId: input.invoiceNumber,
      externalTransactionId: null,
      status: 'pending',
      paymentType: 'bank_transfer',
      snapToken: null,
      redirectUrl: null,
      rawResponse: {
        mode: 'manual_transfer',
        invoiceNumber: input.invoiceNumber,
        amount: input.amount,
        currency: input.currency,
      },
    };
  }

  async verifyWebhook(
    _headers: Record<string, string | string[] | undefined>,
    body: unknown
  ): Promise<VerifiedWebhookResult> {
    const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    return {
      valid: false,
      reason: 'Transfer manual hanya dapat diverifikasi oleh Super Admin terautentikasi melalui panel admin.',
      provider: 'manual_transfer',
      eventType: 'webhook_rejected',
      externalOrderId: typeof payload.order_id === 'string' ? payload.order_id : '',
      status: 'pending',
      rawPayload: payload,
    };
  }

  async checkStatus(
    externalOrderId: string,
    existingTx?: {
      externalTransactionId?: string | null;
      status?: CheckStatusResult['status'];
      amount?: number;
      paymentType?: string | null;
    }
  ): Promise<CheckStatusResult> {
    return {
      provider: 'manual_transfer',
      externalOrderId,
      externalTransactionId: existingTx?.externalTransactionId || null,
      status: existingTx?.status || 'pending',
      paymentType: existingTx?.paymentType || 'bank_transfer',
      grossAmount: existingTx?.amount ?? null,
      rawResponse: { mode: 'manual_transfer', status: existingTx?.status || 'pending' },
    };
  }
}
