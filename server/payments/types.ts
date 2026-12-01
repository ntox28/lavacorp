import type { BillingCycle, BillingProviderType } from '../../types.js';

export type NormalizedPaymentStatus =
  | 'initiated'
  | 'pending'
  | 'settled'
  | 'failed'
  | 'expired'
  | 'cancelled'
  | 'refunded';

export interface CreateChargeInput {
  invoiceId: string;
  invoiceNumber: string;
  tenantId: string;
  tenantName: string;
  customerEmail: string;
  customerName: string;
  planCode: string;
  planName: string;
  billingCycle: BillingCycle;
  amount: number;
  currency: string;
  idempotencyKey: string;
}

export interface CreateChargeResult {
  provider: BillingProviderType;
  externalOrderId: string;
  externalTransactionId?: string | null;
  status: NormalizedPaymentStatus;
  paymentType?: string | null;
  snapToken?: string | null;
  redirectUrl?: string | null;
  simulationToken?: string | null;
  rawResponse: Record<string, unknown>;
}

export interface VerifiedWebhookResult {
  valid: boolean;
  reason?: string;
  provider: BillingProviderType;
  eventType: string;
  externalOrderId: string;
  externalTransactionId?: string | null;
  status: NormalizedPaymentStatus;
  paymentType?: string | null;
  grossAmount?: number | null;
  rawPayload: Record<string, unknown>;
}

export interface CheckStatusResult {
  provider: BillingProviderType;
  externalOrderId: string;
  externalTransactionId?: string | null;
  status: NormalizedPaymentStatus;
  paymentType?: string | null;
  grossAmount?: number | null;
  rawResponse: Record<string, unknown>;
}

export interface PaymentProvider {
  readonly providerName: BillingProviderType;
  createCharge(input: CreateChargeInput): Promise<CreateChargeResult>;
  verifyWebhook(
    headers: Record<string, string | string[] | undefined>,
    body: unknown
  ): Promise<VerifiedWebhookResult>;
  checkStatus(
    externalOrderId: string,
    existingTx?: {
      externalTransactionId?: string | null;
      status?: NormalizedPaymentStatus;
      amount?: number;
      paymentType?: string | null;
    }
  ): Promise<CheckStatusResult>;
}
