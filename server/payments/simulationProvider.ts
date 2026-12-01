import crypto from 'crypto';
import type {
  CheckStatusResult,
  CreateChargeInput,
  CreateChargeResult,
  NormalizedPaymentStatus,
  PaymentProvider,
  VerifiedWebhookResult,
} from './types.js';

// Ephemeral per-process fallback only when env SIMULATION_WEBHOOK_SECRET is not set
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

function getSimulationSecret(): string {
  const configured = (process.env.SIMULATION_WEBHOOK_SECRET || '').trim();
  return configured || EPHEMERAL_DEV_SECRET;
}

export function signSimulationPayload(
  externalOrderId: string,
  amount: number,
  outcome: string
): string {
  const canonical = `${externalOrderId}|${amount}|${outcome}`;
  return crypto.createHmac('sha256', getSimulationSecret()).update(canonical).digest('hex');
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

export class SimulationProvider implements PaymentProvider {
  readonly providerName = 'simulation' as const;

  async createCharge(input: CreateChargeInput): Promise<CreateChargeResult> {
    const externalOrderId = input.invoiceNumber;
    const simulationToken = signSimulationPayload(externalOrderId, input.amount, 'create');
    return {
      provider: 'simulation',
      externalOrderId,
      externalTransactionId: `SIM-TX-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      status: 'pending',
      paymentType: 'simulation_gateway',
      simulationToken,
      rawResponse: {
        mode: 'simulation',
        externalOrderId,
        amount: input.amount,
        createdAt: new Date().toISOString(),
      },
    };
  }

  async verifyWebhook(
    headers: Record<string, string | string[] | undefined>,
    body: unknown
  ): Promise<VerifiedWebhookResult> {
    const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const externalOrderId = typeof payload.order_id === 'string' ? payload.order_id.trim() : '';
    const amount = Number(payload.gross_amount);
    const outcomeRaw = typeof payload.outcome === 'string' ? payload.outcome.trim().toLowerCase() : '';
    const headerSig = headers['x-simulation-signature'];
    const signature =
      (typeof payload.signature === 'string' ? payload.signature : '') ||
      (Array.isArray(headerSig) ? headerSig[0] : headerSig || '');

    if (!externalOrderId || !Number.isFinite(amount) || amount < 0 || !outcomeRaw || !signature) {
      return {
        valid: false,
        reason: 'Payload atau signature Simulation Provider tidak lengkap.',
        provider: 'simulation',
        eventType: 'simulation_webhook_invalid',
        externalOrderId,
        status: 'failed',
        rawPayload: payload,
      };
    }

    const expected = signSimulationPayload(externalOrderId, amount, outcomeRaw);
    if (!safeCompareHex(signature, expected)) {
      return {
        valid: false,
        reason: 'Signature HMAC Simulation Provider tidak cocok.',
        provider: 'simulation',
        eventType: 'simulation_signature_mismatch',
        externalOrderId,
        status: 'failed',
        rawPayload: payload,
      };
    }

    const statusMap: Record<string, NormalizedPaymentStatus> = {
      settled: 'settled',
      paid: 'settled',
      pending: 'pending',
      failed: 'failed',
      expired: 'expired',
      cancelled: 'cancelled',
    };

    const normalizedStatus = statusMap[outcomeRaw];
    if (!normalizedStatus) {
      return {
        valid: false,
        reason: `Outcome simulasi "${outcomeRaw}" tidak dikenali.`,
        provider: 'simulation',
        eventType: 'simulation_unknown_outcome',
        externalOrderId,
        status: 'failed',
        rawPayload: payload,
      };
    }

    const externalTransactionId =
      typeof payload.transaction_id === 'string' && payload.transaction_id.trim()
        ? payload.transaction_id.trim()
        : `SIM-SET-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    return {
      valid: true,
      provider: 'simulation',
      eventType: `simulation.${normalizedStatus}`,
      externalOrderId,
      externalTransactionId,
      status: normalizedStatus,
      paymentType: 'simulation_gateway',
      grossAmount: amount,
      rawPayload: payload,
    };
  }

  async checkStatus(
    externalOrderId: string,
    existingTx?: {
      externalTransactionId?: string | null;
      status?: NormalizedPaymentStatus;
      amount?: number;
      paymentType?: string | null;
    }
  ): Promise<CheckStatusResult> {
    return {
      provider: 'simulation',
      externalOrderId,
      externalTransactionId: existingTx?.externalTransactionId || null,
      status: existingTx?.status || 'pending',
      paymentType: existingTx?.paymentType || 'simulation_gateway',
      grossAmount: existingTx?.amount ?? null,
      rawResponse: {
        mode: 'simulation',
        externalOrderId,
        status: existingTx?.status || 'pending',
      },
    };
  }
}
