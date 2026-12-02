import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  BillingAccountsConfig,
  BillingCycle,
  BillingEnforcementConfig,
  BillingProviderType,
  SubscriptionPlanItem,
} from '../../types.js';
import { getPaymentProvider } from '../payments/providerFactory.js';

export const DEFAULT_BILLING_ENFORCEMENT: BillingEnforcementConfig = {
  mode: 'shadow',
  trialDays: 1,
  gracePeriodDays: 1,
  activeProvider: 'manual_transfer',
};

export const DEFAULT_BILLING_ACCOUNTS: BillingAccountsConfig = {
  accounts: [],
  qrisImageUrl: '',
  instructions:
    'Lakukan pembayaran sesuai nominal tagihan menggunakan Transfer Manual atau QRIS, lalu kirimkan bukti pembayaran melalui WhatsApp tim kami dengan mencantumkan nomor invoice.',
};

export function mapPlanRow(row: Record<string, any>): SubscriptionPlanItem {
  return {
    code: String(row.code),
    name: String(row.name || row.code),
    description: String(row.description || ''),
    priceMonthly: Number(row.price_monthly || 0),
    priceYearly: Number(row.price_yearly || 0),
    yearlyEnabled: Boolean(row.yearly_enabled),
    currency: String(row.currency || 'IDR'),
    maxBranches: Number(row.max_branches || 1),
    maxUsersPerBranch: Number(row.max_users_per_branch || 4),
    enforceOnePerRole: Boolean(row.enforce_one_per_role),
    features: (row.features && typeof row.features === 'object' ? row.features : {}) as Record<string, boolean>,
    isPurchasable: row.is_purchasable !== false,
    isActive: row.is_active !== false,
    sortOrder: Number(row.sort_order || 0),
  };
}

export async function writeAdminAuditLog(
  adminClient: SupabaseClient,
  params: {
    actorUserId?: string | null;
    actorEmail: string;
    actorRole?: string | null;
    action: string;
    targetType: string;
    targetId: string;
    beforeData?: Record<string, unknown> | null;
    afterData?: Record<string, unknown> | null;
    reason?: string | null;
    ipAddress?: string | null;
  }
) {
  await adminClient.from('admin_audit_logs').insert({
    actor_user_id: params.actorUserId || null,
    actor_email: params.actorEmail,
    actor_role: params.actorRole || null,
    action: params.action,
    target_type: params.targetType,
    target_id: params.targetId,
    before_data: params.beforeData || null,
    after_data: params.afterData || null,
    reason: params.reason || null,
    ip_address: params.ipAddress || null,
  });
}

export async function getBillingPlatformConfigs(adminClient: SupabaseClient): Promise<{
  enforcement: BillingEnforcementConfig;
  accounts: BillingAccountsConfig;
}> {
  const { data } = await adminClient
    .from('platform_settings')
    .select('key, value')
    .in('key', ['billing_enforcement', 'billing_accounts']);

  const envMode = (process.env.BILLING_ENFORCEMENT_MODE || 'shadow').trim().toLowerCase();
  const envProvider = (process.env.PAYMENT_PROVIDER || '').trim().toLowerCase();

  let enforcement = { ...DEFAULT_BILLING_ENFORCEMENT };
  let accounts = { ...DEFAULT_BILLING_ACCOUNTS };

  for (const row of data || []) {
    if (row.key === 'billing_enforcement' && row.value && typeof row.value === 'object') {
      const val = row.value as Record<string, unknown>;
      const dbMode = val.mode === 'enforce' ? 'enforce' : 'shadow';
      enforcement = {
        // Double-lock: tetap shadow kecuali env DAN DB keduanya set ke 'enforce'
        mode: envMode === 'enforce' && dbMode === 'enforce' ? 'enforce' : 'shadow',
        trialDays: Number(val.trialDays || 1),
        gracePeriodDays: Number(val.gracePeriodDays || 1),
        activeProvider:
          val.activeProvider === 'simulation' || val.activeProvider === 'midtrans'
            ? val.activeProvider
            : 'manual_transfer',
      };
    }
    if (row.key === 'billing_accounts' && row.value && typeof row.value === 'object') {
      const val = row.value as Record<string, unknown>;
      accounts = {
        accounts: Array.isArray(val.accounts) ? (val.accounts as BillingAccountsConfig['accounts']) : [],
        qrisImageUrl: typeof val.qrisImageUrl === 'string' ? val.qrisImageUrl : '',
        instructions:
          typeof val.instructions === 'string' && val.instructions.trim()
            ? val.instructions
            : DEFAULT_BILLING_ACCOUNTS.instructions,
      };
    }
  }

  if (envProvider === 'simulation' || envProvider === 'midtrans' || envProvider === 'manual_transfer') {
    enforcement.activeProvider = envProvider;
  }

  return { enforcement, accounts };
}

export async function getActivePlans(adminClient: SupabaseClient): Promise<SubscriptionPlanItem[]> {
  const { data, error } = await adminClient
    .from('subscription_plans')
    .select('*')
    .eq('is_active', true)
    .order('sort_order', { ascending: true });

  if (error) {
    throw new Error(`Gagal memuat katalog paket: ${error.message}`);
  }
  return (data || []).map(mapPlanRow);
}

export async function createInvoiceAndCharge(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    tenantName: string;
    callerUserId: string;
    callerEmail: string;
    callerName: string;
    planCode: string;
    billingCycle: BillingCycle;
    provider: BillingProviderType;
    paymentChannel?: 'bank_transfer' | 'qris';
    requesterName?: string;
    requesterCity?: string;
    businessName?: string;
    idempotencyKey?: string;
  }
) {
  const cleanPlanCode = params.planCode.trim().toLowerCase();
  const paymentChannel: 'bank_transfer' | 'qris' = params.paymentChannel === 'qris' ? 'qris' : 'bank_transfer';
  const { data: planRow, error: planErr } = await adminClient
    .from('subscription_plans')
    .select('*')
    .eq('code', cleanPlanCode)
    .eq('is_active', true)
    .maybeSingle();

  if (planErr || !planRow) {
    throw new Error('Paket langganan tidak ditemukan atau tidak aktif.');
  }
  if (!planRow.is_purchasable) {
    throw new Error('Paket ini tidak dapat dibeli secara langsung.');
  }
  if (params.billingCycle === 'yearly' && !planRow.yearly_enabled) {
    throw new Error('Pembayaran tahunan akan hadir pada pembaruan berikutnya. Silakan pilih siklus bulanan.');
  }

  const amount =
    params.billingCycle === 'yearly' ? Number(planRow.price_yearly) : Number(planRow.price_monthly);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Harga paket belum dikonfigurasi dengan benar.');
  }

  const cleanIdempotency =
    (params.idempotencyKey || '').trim().slice(0, 80) ||
    `${params.tenantId}-${cleanPlanCode}-${crypto.randomUUID()}`;

  // Cek idempotensi jika client mengirim key yang sama
  const { data: existingTx } = await adminClient
    .from('payment_transactions')
    .select('*')
    .eq('provider', params.provider)
    .eq('idempotency_key', cleanIdempotency)
    .eq('tenant_id', params.tenantId)
    .maybeSingle();

  if (existingTx) {
    const { data: existingInvoice } = await adminClient
      .from('subscription_invoices')
      .select('*')
      .eq('id', existingTx.invoice_id)
      .maybeSingle();
    return {
      invoice: existingInvoice,
      transaction: existingTx,
      simulationToken: null,
      idempotent: true,
    };
  }

  const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const invoiceNumber = `SAAS-${dateStamp}-${randomSuffix}`;
  const dueAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

  const { data: invoiceRow, error: invErr } = await adminClient
    .from('subscription_invoices')
    .insert({
      invoice_number: invoiceNumber,
      tenant_id: params.tenantId,
      plan_code: cleanPlanCode,
      billing_cycle: params.billingCycle,
      amount,
      currency: String(planRow.currency || 'IDR'),
      status: 'pending',
      provider: params.provider,
      due_at: dueAt,
      created_by: params.callerUserId,
      metadata: {
        planName: planRow.name,
        requestedByEmail: params.callerEmail,
        paymentChannel,
        requesterName: (params.requesterName || params.callerName || '').trim().slice(0, 80),
        requesterCity: (params.requesterCity || '').trim().slice(0, 80),
        businessName: (params.businessName || params.tenantName || '').trim().slice(0, 100),
      },
    })
    .select('*')
    .single();

  if (invErr || !invoiceRow) {
    throw new Error(`Gagal membuat tagihan langganan: ${invErr?.message || 'unknown error'}`);
  }

  const providerInstance = getPaymentProvider(params.provider);
  let chargeResult;
  try {
    chargeResult = await providerInstance.createCharge({
      invoiceId: invoiceRow.id,
      invoiceNumber,
      tenantId: params.tenantId,
      tenantName: params.tenantName,
      customerEmail: params.callerEmail,
      customerName: params.callerName,
      planCode: cleanPlanCode,
      planName: String(planRow.name),
      billingCycle: params.billingCycle,
      amount,
      currency: String(planRow.currency || 'IDR'),
      idempotencyKey: cleanIdempotency,
    });
    if (params.provider === 'manual_transfer') {
      chargeResult.paymentType = paymentChannel;
    }
  } catch (err) {
    await adminClient
      .from('subscription_invoices')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('id', invoiceRow.id);
    throw err;
  }

  const { data: txRow, error: txErr } = await adminClient
    .from('payment_transactions')
    .insert({
      invoice_id: invoiceRow.id,
      tenant_id: params.tenantId,
      provider: params.provider,
      external_order_id: chargeResult.externalOrderId,
      external_transaction_id: chargeResult.externalTransactionId || null,
      idempotency_key: cleanIdempotency,
      amount,
      currency: String(planRow.currency || 'IDR'),
      payment_type: chargeResult.paymentType || null,
      status: chargeResult.status,
      snap_token: chargeResult.snapToken || null,
      redirect_url: chargeResult.redirectUrl || null,
      raw_response: chargeResult.rawResponse || {},
    })
    .select('*')
    .single();

  if (txErr || !txRow) {
    await adminClient
      .from('subscription_invoices')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('id', invoiceRow.id);
    throw new Error(`Gagal menyimpan transaksi pembayaran: ${txErr?.message || 'unknown error'}`);
  }

  return {
    invoice: invoiceRow,
    transaction: txRow,
    simulationToken: chargeResult.simulationToken || null,
    idempotent: false,
  };
}

export async function submitManualTransferProof(
  adminClient: SupabaseClient,
  params: {
    invoiceId: string;
    tenantId: string;
    paymentProofPath: string;
    paymentNote?: string;
  }
) {
  const cleanPath = params.paymentProofPath.trim();
  if (!cleanPath.startsWith(`${params.tenantId}/`) || cleanPath.includes('..')) {
    throw new Error('Path bukti pembayaran tidak valid atau bukan milik workspace Anda.');
  }

  const { data: invoice, error: findErr } = await adminClient
    .from('subscription_invoices')
    .select('*')
    .eq('id', params.invoiceId)
    .eq('tenant_id', params.tenantId)
    .maybeSingle();

  if (findErr || !invoice) {
    throw new Error('Tagihan tidak ditemukan.');
  }
  if (!['pending', 'rejected'].includes(invoice.status)) {
    throw new Error(`Tagihan dengan status "${invoice.status}" tidak dapat menerima unggahan bukti.`);
  }

  const { data: updated, error: updErr } = await adminClient
    .from('subscription_invoices')
    .update({
      status: 'waiting_verification',
      payment_proof_path: cleanPath,
      payment_note: (params.paymentNote || '').trim().slice(0, 500) || null,
      rejection_reason: null,
      submitted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', invoice.id)
    .eq('tenant_id', params.tenantId)
    .select('*')
    .single();

  if (updErr || !updated) {
    throw new Error(`Gagal menyimpan bukti transfer: ${updErr?.message || 'unknown error'}`);
  }

  await adminClient
    .from('payment_transactions')
    .update({
      status: 'pending',
      updated_at: new Date().toISOString(),
    })
    .eq('invoice_id', invoice.id);

  return updated;
}

export async function confirmManualWhatsappProof(
  adminClient: SupabaseClient,
  params: {
    invoiceId: string;
    tenantId: string;
    paymentNote?: string;
  }
) {
  const { data: invoice, error: findErr } = await adminClient
    .from('subscription_invoices')
    .select('*')
    .eq('id', params.invoiceId)
    .eq('tenant_id', params.tenantId)
    .maybeSingle();

  if (findErr || !invoice) {
    throw new Error('Tagihan tidak ditemukan.');
  }
  if (!['pending', 'rejected', 'waiting_verification'].includes(invoice.status)) {
    throw new Error(`Tagihan dengan status "${invoice.status}" tidak dapat dikonfirmasi lagi.`);
  }

  const noteText =
    (params.paymentNote || '').trim().slice(0, 500) ||
    invoice.payment_note ||
    'Bukti pembayaran dikirimkan ke WhatsApp Developer.';

  const { data: updated, error: updErr } = await adminClient
    .from('subscription_invoices')
    .update({
      status: 'waiting_verification',
      payment_note: noteText,
      rejection_reason: null,
      submitted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', invoice.id)
    .eq('tenant_id', params.tenantId)
    .select('*')
    .single();

  if (updErr || !updated) {
    throw new Error(`Gagal memperbarui status konfirmasi pembayaran: ${updErr?.message || 'unknown error'}`);
  }

  await adminClient
    .from('payment_transactions')
    .update({
      status: 'pending',
      updated_at: new Date().toISOString(),
    })
    .eq('invoice_id', invoice.id);

  return updated;
}

export async function approveInvoicePayment(
  adminClient: SupabaseClient,
  params: {
    invoiceId: string;
    actorUserId?: string | null;
    actorEmail: string;
    actorRole?: string | null;
    paymentType?: string;
    externalTransactionId?: string | null;
    reason?: string | null;
    ipAddress?: string | null;
  }
) {
  const { data: beforeInv, error: invErr } = await adminClient
    .from('subscription_invoices')
    .select('*')
    .eq('id', params.invoiceId)
    .maybeSingle();

  if (invErr || !beforeInv) {
    throw new Error('Tagihan langganan tidak ditemukan.');
  }

  const { data: txRow } = await adminClient
    .from('payment_transactions')
    .select('*')
    .eq('invoice_id', beforeInv.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const externalOrderId = txRow?.external_order_id || beforeInv.invoice_number;

  const { data: rpcResult, error: rpcErr } = await adminClient.rpc(
    'apply_verified_subscription_payment',
    {
      p_invoice_id: beforeInv.id,
      p_provider: beforeInv.provider,
      p_external_order_id: externalOrderId,
      p_external_transaction_id:
        params.externalTransactionId || txRow?.external_transaction_id || `MANUAL-${beforeInv.invoice_number}`,
      p_payment_type: params.paymentType || txRow?.payment_type || beforeInv.provider,
      p_actor_email: params.actorEmail,
      p_raw_payload: {
        approvedBy: params.actorEmail,
        approvedByRole: params.actorRole || null,
        reason: params.reason || null,
        approvedAt: new Date().toISOString(),
      },
    }
  );

  if (rpcErr) {
    throw new Error(`Gagal menyetujui pembayaran: ${rpcErr.message}`);
  }

  await writeAdminAuditLog(adminClient, {
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole || null,
    action: rpcResult?.idempotent ? 'invoice_approve_idempotent' : 'invoice_approved',
    targetType: 'subscription_invoice',
    targetId: beforeInv.id,
    beforeData: {
      status: beforeInv.status,
      planCode: beforeInv.plan_code,
      amount: beforeInv.amount,
    },
    afterData: (rpcResult as Record<string, unknown>) || null,
    reason: params.reason || 'Verifikasi pembayaran manual disetujui',
    ipAddress: params.ipAddress || null,
  });

  return rpcResult;
}

export async function rejectManualInvoice(
  adminClient: SupabaseClient,
  params: {
    invoiceId: string;
    actorUserId: string;
    actorEmail: string;
    actorRole?: string | null;
    reason: string;
    ipAddress?: string | null;
  }
) {
  const cleanReason = params.reason.trim().slice(0, 500);
  if (!cleanReason) {
    throw new Error('Alasan penolakan wajib diisi.');
  }

  const { data: beforeInv, error: invErr } = await adminClient
    .from('subscription_invoices')
    .select('*')
    .eq('id', params.invoiceId)
    .maybeSingle();

  if (invErr || !beforeInv) {
    throw new Error('Tagihan tidak ditemukan.');
  }
  if (!['pending', 'waiting_verification'].includes(beforeInv.status)) {
    throw new Error(`Tagihan dengan status "${beforeInv.status}" tidak dapat ditolak.`);
  }

  const { data: updated, error: updErr } = await adminClient
    .from('subscription_invoices')
    .update({
      status: 'rejected',
      rejection_reason: cleanReason,
      verified_by_email: params.actorEmail,
      updated_at: new Date().toISOString(),
    })
    .eq('id', beforeInv.id)
    .select('*')
    .single();

  if (updErr || !updated) {
    throw new Error(`Gagal menolak tagihan: ${updErr?.message || 'unknown error'}`);
  }

  await adminClient
    .from('payment_transactions')
    .update({ status: 'failed', updated_at: new Date().toISOString() })
    .eq('invoice_id', beforeInv.id);

  await writeAdminAuditLog(adminClient, {
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole || null,
    action: 'invoice_rejected',
    targetType: 'subscription_invoice',
    targetId: beforeInv.id,
    beforeData: { status: beforeInv.status },
    afterData: { status: 'rejected', rejectionReason: cleanReason },
    reason: cleanReason,
    ipAddress: params.ipAddress || null,
  });

  return updated;
}

export async function processVerifiedWebhook(
  adminClient: SupabaseClient,
  params: {
    provider: BillingProviderType;
    headers: Record<string, string | string[] | undefined>;
    body: unknown;
  }
) {
  const providerInstance = getPaymentProvider(params.provider);
  const verified = await providerInstance.verifyWebhook(params.headers, params.body);

  const { data: logRow } = await adminClient
    .from('payment_event_logs')
    .insert({
      provider: params.provider,
      event_type: verified.eventType,
      external_order_id: verified.externalOrderId || null,
      external_transaction_id: verified.externalTransactionId || null,
      signature_valid: verified.valid,
      processing_status: verified.valid ? 'verified' : 'rejected',
      error_message: verified.reason || null,
      payload: verified.rawPayload,
    })
    .select('id')
    .maybeSingle();

  if (!verified.valid) {
    return { ok: false as const, statusCode: 401, error: verified.reason || 'Webhook signature tidak valid.' };
  }

  const { data: txRow, error: txErr } = await adminClient
    .from('payment_transactions')
    .select('*')
    .eq('provider', params.provider)
    .eq('external_order_id', verified.externalOrderId)
    .maybeSingle();

  if (txErr || !txRow) {
    if (logRow?.id) {
      await adminClient
        .from('payment_event_logs')
        .update({ processing_status: 'orphan_order', error_message: 'Transaksi tidak ditemukan.' })
        .eq('id', logRow.id);
    }
    return { ok: false as const, statusCode: 404, error: 'Transaksi pembayaran tidak ditemukan.' };
  }

  if (
    typeof verified.grossAmount === 'number' &&
    Math.round(verified.grossAmount) !== Math.round(Number(txRow.amount))
  ) {
    if (logRow?.id) {
      await adminClient
        .from('payment_event_logs')
        .update({
          processing_status: 'amount_mismatch',
          error_message: `Expected ${txRow.amount}, got ${verified.grossAmount}`,
        })
        .eq('id', logRow.id);
    }
    return { ok: false as const, statusCode: 400, error: 'Nominal pembayaran tidak sesuai tagihan.' };
  }

  if (verified.status === 'settled') {
    const { data: rpcResult, error: rpcErr } = await adminClient.rpc(
      'apply_verified_subscription_payment',
      {
        p_invoice_id: txRow.invoice_id,
        p_provider: params.provider,
        p_external_order_id: txRow.external_order_id,
        p_external_transaction_id: verified.externalTransactionId || txRow.external_transaction_id || '',
        p_payment_type: verified.paymentType || txRow.payment_type || params.provider,
        p_actor_email: `${params.provider}_webhook`,
        p_raw_payload: verified.rawPayload,
      }
    );

    if (rpcErr) {
      if (logRow?.id) {
        await adminClient
          .from('payment_event_logs')
          .update({ processing_status: 'rpc_error', error_message: rpcErr.message })
          .eq('id', logRow.id);
      }
      return { ok: false as const, statusCode: 500, error: rpcErr.message };
    }

    if (logRow?.id) {
      await adminClient
        .from('payment_event_logs')
        .update({ processing_status: rpcResult?.idempotent ? 'settled_idempotent' : 'settled' })
        .eq('id', logRow.id);
    }

    return { ok: true as const, result: rpcResult };
  }

  // Non-settled status updates
  await adminClient
    .from('payment_transactions')
    .update({
      status: verified.status,
      external_transaction_id: verified.externalTransactionId || txRow.external_transaction_id,
      payment_type: verified.paymentType || txRow.payment_type,
      raw_response: verified.rawPayload,
      updated_at: new Date().toISOString(),
    })
    .eq('id', txRow.id);

  if (verified.status === 'expired' || verified.status === 'cancelled' || verified.status === 'failed') {
    const invStatus = verified.status === 'failed' ? 'rejected' : verified.status;
    await adminClient
      .from('subscription_invoices')
      .update({
        status: invStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', txRow.invoice_id)
      .in('status', ['pending', 'waiting_verification']);
  }

  if (logRow?.id) {
    await adminClient
      .from('payment_event_logs')
      .update({ processing_status: `updated_${verified.status}` })
      .eq('id', logRow.id);
  }

  return { ok: true as const, result: { status: verified.status, externalOrderId: txRow.external_order_id } };
}
