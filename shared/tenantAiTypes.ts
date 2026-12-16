export const TENANT_AI_SETTINGS_APP_KEY = 'tenantAiSettings';
export const TENANT_AI_DEFAULT_BASE_NAME = 'Nala';
export const TENANT_AI_MAX_BASE_NAME_LENGTH = 10;

export interface TenantAiModuleToggles {
  chatAndReminder: boolean;
  ownerAnalyst: boolean;
  priceAssistant: boolean;
}

export interface TenantAiSettings {
  baseName: string;
  modules: TenantAiModuleToggles;
  updatedAt: string | null;
  updatedByName: string | null;
}

export interface TenantAiDerivedLabels {
  baseName: string;
  assistantDisplayName: string;
  mentionHandle: string;
  mentionTag: string;
  ownerAnalystTitle: string;
  priceAssistantTitle: string;
}

export const DEFAULT_TENANT_AI_SETTINGS: TenantAiSettings = {
  baseName: TENANT_AI_DEFAULT_BASE_NAME,
  modules: {
    chatAndReminder: true,
    ownerAnalyst: true,
    priceAssistant: true,
  },
  updatedAt: null,
  updatedByName: null,
};

/**
 * Normalizes tenant AI base name:
 * - Removes control characters & HTML brackets
 * - Collapses internal whitespace and trims edges
 * - Enforces max 10 characters
 * - Falls back to "Nala" when empty
 */
export function normalizeTenantAiBaseName(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, TENANT_AI_MAX_BASE_NAME_LENGTH)
    .trim();
  return cleaned || TENANT_AI_DEFAULT_BASE_NAME;
}

/**
 * Sanitizes raw input during typing without forcing fallback to "Nala"
 * so users can clear the field before typing a new name.
 */
export function sanitizeTenantAiBaseNameDraft(raw: string): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>`]/g, '')
    .replace(/\s{2,}/g, ' ')
    .slice(0, TENANT_AI_MAX_BASE_NAME_LENGTH);
}

/**
 * Derives full assistant display name with fixed suffix "Assistant AI".
 * Examples:
 * - "Nala" -> "Nala Assistant AI"
 * - "Maju Jaya" -> "Maju Jaya Assistant AI"
 * - "New Coral" -> "New Coral Assistant AI"
 */
export function deriveAssistantDisplayName(baseName: unknown): string {
  const normalized = normalizeTenantAiBaseName(baseName);
  return `${normalized} Assistant AI`;
}

/**
 * Derives initial/default mention handle without leading "@":
 * lowercase, no spaces, alphanumeric only, suffixed with ".bot".
 * Examples:
 * - "Nala" -> "nala.bot"
 * - "Maju Jaya" -> "majujaya.bot"
 * - "New Coral" -> "newcoral.bot"
 */
export function deriveAssistantMentionHandle(baseName: unknown): string {
  const normalized = normalizeTenantAiBaseName(baseName);
  const slug = normalized
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, TENANT_AI_MAX_BASE_NAME_LENGTH);
  return `${slug || 'nala'}.bot`;
}

/**
 * Derives exact Owner Analyst module title: "<Nama> Analistic Inteligent".
 */
export function deriveOwnerAnalystTitle(baseName: unknown): string {
  const normalized = normalizeTenantAiBaseName(baseName);
  return `${normalized} Analistic Inteligent`;
}

/**
 * Derives exact Price Assistant module title: "<Nama> Price Inteligent".
 */
export function derivePriceAssistantTitle(baseName: unknown): string {
  const normalized = normalizeTenantAiBaseName(baseName);
  return `${normalized} Price Inteligent`;
}

export function deriveTenantAiLabels(baseName: unknown): TenantAiDerivedLabels {
  const normalized = normalizeTenantAiBaseName(baseName);
  const mentionHandle = deriveAssistantMentionHandle(normalized);
  return {
    baseName: normalized,
    assistantDisplayName: deriveAssistantDisplayName(normalized),
    mentionHandle,
    mentionTag: `@${mentionHandle}`,
    ownerAnalystTitle: deriveOwnerAnalystTitle(normalized),
    priceAssistantTitle: derivePriceAssistantTitle(normalized),
  };
}

export function normalizeTenantAiSettings(raw: unknown): TenantAiSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      baseName: TENANT_AI_DEFAULT_BASE_NAME,
      modules: { ...DEFAULT_TENANT_AI_SETTINGS.modules },
      updatedAt: null,
      updatedByName: null,
    };
  }
  const obj = raw as Record<string, unknown>;
  const rawModules =
    obj.modules && typeof obj.modules === 'object'
      ? (obj.modules as Record<string, unknown>)
      : {};

  return {
    baseName: normalizeTenantAiBaseName(obj.baseName ?? obj.base_name),
    modules: {
      chatAndReminder:
        typeof rawModules.chatAndReminder === 'boolean'
          ? rawModules.chatAndReminder
          : true,
      ownerAnalyst:
        typeof rawModules.ownerAnalyst === 'boolean'
          ? rawModules.ownerAnalyst
          : true,
      priceAssistant:
        typeof rawModules.priceAssistant === 'boolean'
          ? rawModules.priceAssistant
          : true,
    },
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : null,
    updatedByName:
      typeof obj.updatedByName === 'string' && obj.updatedByName.trim()
        ? obj.updatedByName.trim().slice(0, 80)
        : null,
  };
}

/**
 * Checks if a branch bot display name is still using legacy/default branding
 * so tenant base name can safely act as its default without overwriting custom branch names.
 */
export function isDefaultBranchBotName(rawName: unknown): boolean {
  const trimmed = String(rawName ?? '').trim().toLowerCase();
  return !trimmed || trimmed === 'nala bot' || trimmed === 'nala assistant ai';
}

/**
 * Checks if a branch mention handle is still using legacy/default handle
 * so tenant mention handle can safely act as its initial default without overwriting custom branch handles.
 */
export function isDefaultBranchBotHandle(rawHandle: unknown): boolean {
  const cleaned = String(rawHandle ?? '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
  return !cleaned || cleaned === 'nala.bot';
}

// ============================================================================
// ADD-ON MANAGEMENT SHARED TYPES (FASE A)
// ============================================================================

export type AddonCode = 'ai_assistant' | 'online_order' | 'midtrans_gateway' | 'online_store';

export const ALL_ADDON_CODES: readonly AddonCode[] = [
  'ai_assistant',
  'online_order',
  'midtrans_gateway',
  'online_store',
] as const;

export const ADDON_METADATA: Record<
  AddonCode,
  {
    code: AddonCode;
    label: string;
    shortLabel: string;
    roleTag: string;
    description: string;
  }
> = {
  ai_assistant: {
    code: 'ai_assistant',
    label: 'AI Assistant',
    shortLabel: 'AI Assistant',
    roleTag: 'Internal Tim & Owner',
    description: 'Asisten AI Chat Tim, jadwal pengingat otomatis, Analistic Inteligent, & Price Inteligent.',
  },
  online_order: {
    code: 'online_order',
    label: 'Online Order (Parser POS)',
    shortLabel: 'Online Order',
    roleTag: 'Internal Kasir — Menu Penjualan',
    description: 'Konversi pesan teks pesanan (WA/DM) menjadi draf order di menu Penjualan & Simulasi Harga.',
  },
  midtrans_gateway: {
    code: 'midtrans_gateway',
    label: 'Midtrans Payment Gateway',
    shortLabel: 'Midtrans',
    roleTag: 'Pembayaran Online Toko',
    description: 'Integrasi pembayaran online pelanggan (QRIS, VA, E-Wallet) langsung via akun Midtrans toko.',
  },
  online_store: {
    code: 'online_store',
    label: 'Online Store (Toko Publik)',
    shortLabel: 'Online Store',
    roleTag: 'Website Publik — order.nalamedia.com',
    description: 'Etalase katalog & pemesanan online mandiri untuk pembeli umum dengan template resmi ringan.',
  },
};

export type AddonLockReason =
  | 'TENANT_SUSPENDED'
  | 'TENANT_PAST_DUE'
  | 'TENANT_INACTIVE'
  | 'TENANT_EXPIRED'
  | 'GLOBAL_KILL_SWITCH'
  | 'REVOKED_BY_DEVELOPER'
  | 'DISABLED_BY_OWNER'
  | 'ADDON_DISABLED'
  | 'ADDON_NOT_STARTED'
  | 'ADDON_EXPIRED'
  | 'DEMO_MODE'
  | null;

export interface TenantAddonRecord {
  tenantId: string;
  addonCode: AddonCode;
  isEnabled: boolean;
  revokedByDeveloper: boolean;
  disabledByOwner: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  activationReason: string;
  deactivationReason: string;
  agreementNote: string;
  activatedByEmail: string | null;
  updatedByEmail: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface EffectiveAddonAccess {
  addonCode: AddonCode;
  canAccess: boolean;
  isEnabled: boolean;
  revokedByDeveloper: boolean;
  disabledByOwner: boolean;
  tenantActive: boolean;
  tenantStatus: string;
  tenantExpiry: string | null;
  startsAt: string | null;
  expiresAt: string | null;
  effectiveExpiry: string | null;
  lockReason: AddonLockReason;
  lockMessage: string;
  deactivationReason: string;
  agreementNote: string;
}

export type TenantAddonsAccessMap = Record<AddonCode, EffectiveAddonAccess>;

// ============================================================================
// TENANT MIDTRANS PAYMENT GATEWAY SHARED TYPES (FASE B — OWNER-ONLY CONFIG)
// ============================================================================

export type TenantMidtransEnvironment = 'sandbox' | 'production';

export type TenantMidtransConnectionStatus = 'untested' | 'connected' | 'failed';

export type TenantMidtransPaymentMethodCode =
  | 'qris'
  | 'bank_transfer'
  | 'gopay'
  | 'shopeepay'
  | 'credit_card'
  | 'cstore';

export const TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS: ReadonlyArray<{
  code: TenantMidtransPaymentMethodCode;
  label: string;
  description: string;
}> = [
  {
    code: 'qris',
    label: 'QRIS',
    description: 'Pembayaran instan semua e-wallet & m-banking melalui kode QRIS.',
  },
  {
    code: 'bank_transfer',
    label: 'Virtual Account (Transfer Bank)',
    description: 'BCA, BNI, BRI, Mandiri, Permata, dan bank virtual account lainnya.',
  },
  {
    code: 'gopay',
    label: 'GoPay',
    description: 'Pembayaran langsung via aplikasi GoPay / Gojek.',
  },
  {
    code: 'shopeepay',
    label: 'ShopeePay',
    description: 'Pembayaran langsung via aplikasi ShopeePay.',
  },
  {
    code: 'credit_card',
    label: 'Kartu Kredit / Debit Online',
    description: 'Visa, Mastercard, dan JCB (membutuhkan aktivasi di akun Midtrans toko).',
  },
  {
    code: 'cstore',
    label: 'Minimarket (Alfamart / Indomaret)',
    description: 'Pembayaran tunai di gerai minimarket terdekat.',
  },
] as const;

export const DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS: readonly TenantMidtransPaymentMethodCode[] = [
  'qris',
  'bank_transfer',
  'gopay',
  'shopeepay',
] as const;

export type TenantMidtransFeeMode = 'fixed' | 'percent' | 'percent_plus_fixed';

export interface TenantMidtransFeeRule {
  mode: TenantMidtransFeeMode;
  fixedAmount: number;
  percentRate: number;
}

export type TenantMidtransFeeConfig = Record<
  TenantMidtransPaymentMethodCode,
  TenantMidtransFeeRule
>;

export type TenantMidtransFeeBorneBy = 'merchant' | 'customer';

export interface TenantMidtransFeeRuleSnapshot extends TenantMidtransFeeRule {
  channel: TenantMidtransPaymentMethodCode | null;
  feeAmount: number;
  netAmount: number;
  feeBorneBy?: TenantMidtransFeeBorneBy;
  principalAmount?: number;
  customerFeeAmount?: number;
  totalChargedAmount?: number;
}

export function getTenantMidtransMethodLabel(
  code?: TenantMidtransPaymentMethodCode | string | null
): string {
  const norm = String(code || '').trim().toLowerCase();
  const found = TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS.find((item) => item.code === norm);
  if (found) return found.label;
  if (norm === 'bank_transfer' || norm === 'echannel' || norm === 'permata') {
    return 'Virtual Account (Transfer Bank)';
  }
  if (norm === 'qris' || norm === 'other_qris') return 'QRIS';
  if (norm === 'gopay') return 'GoPay';
  if (norm === 'shopeepay') return 'ShopeePay';
  if (norm === 'credit_card') return 'Kartu Kredit / Debit Online';
  if (norm === 'cstore' || norm === 'alfamart' || norm === 'indomaret') {
    return 'Minimarket (Alfamart / Indomaret)';
  }
  return 'Pembayaran Online Midtrans';
}

/**
 * Default tarif potongan final Midtrans (sudah termasuk PPN 11%) per kanal.
 * Owner dapat menyesuaikan nominal/persentase kapan saja; transaksi yang sudah
 * settled memakai snapshot saat settlement sehingga riwayat lama tidak berubah.
 */
export const DEFAULT_TENANT_MIDTRANS_FEE_CONFIG: TenantMidtransFeeConfig = {
  bank_transfer: { mode: 'fixed', fixedAmount: 4440, percentRate: 0 },
  qris: { mode: 'percent', fixedAmount: 0, percentRate: 0.7 },
  gopay: { mode: 'percent', fixedAmount: 0, percentRate: 2 },
  shopeepay: { mode: 'percent', fixedAmount: 0, percentRate: 2 },
  credit_card: { mode: 'percent_plus_fixed', fixedAmount: 2220, percentRate: 2.9 },
  cstore: { mode: 'fixed', fixedAmount: 5550, percentRate: 0 },
};

const VALID_FEE_MODES = new Set<TenantMidtransFeeMode>([
  'fixed',
  'percent',
  'percent_plus_fixed',
]);

export function sanitizeTenantMidtransFeeRule(
  raw: unknown,
  fallback: TenantMidtransFeeRule
): TenantMidtransFeeRule {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...fallback };
  }
  const obj = raw as Record<string, unknown>;
  const rawMode = String(obj.mode ?? fallback.mode).trim().toLowerCase() as TenantMidtransFeeMode;
  const mode: TenantMidtransFeeMode = VALID_FEE_MODES.has(rawMode) ? rawMode : fallback.mode;

  const parsedFixed = Number(obj.fixedAmount);
  const fixedAmount = Number.isFinite(parsedFixed)
    ? Math.min(10_000_000, Math.max(0, Math.round(parsedFixed)))
    : fallback.fixedAmount;

  const parsedPercent = Number(obj.percentRate);
  const percentRate = Number.isFinite(parsedPercent)
    ? Math.min(50, Math.max(0, Math.round(parsedPercent * 1000) / 1000))
    : fallback.percentRate;

  return {
    mode,
    fixedAmount: mode === 'percent' ? 0 : fixedAmount,
    percentRate: mode === 'fixed' ? 0 : percentRate,
  };
}

export function sanitizeTenantMidtransFeeConfig(raw: unknown): TenantMidtransFeeConfig {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    qris: sanitizeTenantMidtransFeeRule(source.qris, DEFAULT_TENANT_MIDTRANS_FEE_CONFIG.qris),
    bank_transfer: sanitizeTenantMidtransFeeRule(
      source.bank_transfer,
      DEFAULT_TENANT_MIDTRANS_FEE_CONFIG.bank_transfer
    ),
    gopay: sanitizeTenantMidtransFeeRule(source.gopay, DEFAULT_TENANT_MIDTRANS_FEE_CONFIG.gopay),
    shopeepay: sanitizeTenantMidtransFeeRule(
      source.shopeepay,
      DEFAULT_TENANT_MIDTRANS_FEE_CONFIG.shopeepay
    ),
    credit_card: sanitizeTenantMidtransFeeRule(
      source.credit_card,
      DEFAULT_TENANT_MIDTRANS_FEE_CONFIG.credit_card
    ),
    cstore: sanitizeTenantMidtransFeeRule(source.cstore, DEFAULT_TENANT_MIDTRANS_FEE_CONFIG.cstore),
  };
}

export function resolveMidtransFeeChannelKey(
  paymentType: unknown
): TenantMidtransPaymentMethodCode | null {
  const t = String(paymentType || '').trim().toLowerCase();
  if (!t) return null;
  if (t === 'qris' || t === 'gopay_qris' || t === 'other_qris') return 'qris';
  if (
    t === 'bank_transfer' ||
    t === 'echannel' ||
    t === 'permata' ||
    t === 'bca_va' ||
    t === 'bni_va' ||
    t === 'bri_va' ||
    t === 'cimb_va' ||
    t === 'other_va' ||
    t === 'mandiri_bill'
  ) {
    return 'bank_transfer';
  }
  if (t === 'gopay') return 'gopay';
  if (t === 'shopeepay') return 'shopeepay';
  if (t === 'credit_card') return 'credit_card';
  if (t === 'cstore' || t === 'alfamart' || t === 'indomaret') return 'cstore';
  return null;
}

export function calculateTenantMidtransGatewayFee(params: {
  grossAmount: number;
  paymentType?: string | null;
  feeConfig?: TenantMidtransFeeConfig | null;
}): {
  feeAmount: number;
  netAmount: number;
  snapshot: TenantMidtransFeeRuleSnapshot;
} {
  const gross = Math.max(0, Math.round(Number(params.grossAmount) || 0));
  const channel = resolveMidtransFeeChannelKey(params.paymentType);
  if (gross <= 0 || !channel) {
    return {
      feeAmount: 0,
      netAmount: gross,
      snapshot: {
        channel,
        mode: 'fixed',
        fixedAmount: 0,
        percentRate: 0,
        feeAmount: 0,
        netAmount: gross,
      },
    };
  }

  const safeConfig = sanitizeTenantMidtransFeeConfig(params.feeConfig);
  const rule = safeConfig[channel];
  let rawFee = 0;
  if (rule.mode === 'fixed') {
    rawFee = Math.round(rule.fixedAmount);
  } else if (rule.mode === 'percent') {
    rawFee = Math.round((gross * rule.percentRate) / 100);
  } else {
    rawFee = Math.round((gross * rule.percentRate) / 100 + rule.fixedAmount);
  }

  const feeAmount = Math.min(gross, Math.max(0, rawFee));
  const netAmount = Math.max(0, gross - feeAmount);

  return {
    feeAmount,
    netAmount,
    snapshot: {
      channel,
      mode: rule.mode,
      fixedAmount: rule.fixedAmount,
      percentRate: rule.percentRate,
      feeAmount,
      netAmount,
      feeBorneBy: 'merchant',
    },
  };
}

/**
 * Menghitung Biaya Layanan Pembayaran yang ditanggung pelanggan (Opsi A — Penambahan Langsung):
 * - fixed: fixedAmount
 * - percent: Math.round(principalAmount * percentRate / 100)
 * - percent_plus_fixed: Math.round(principalAmount * percentRate / 100 + fixedAmount)
 * Total yang dibayar pelanggan di Midtrans = principalAmount + customerFeeAmount.
 * Nilai yang masuk ke piutang & Arus Kas toko tetap = principalAmount.
 */
export function calculateCustomerMidtransSurcharge(params: {
  principalAmount: number;
  selectedChannel: TenantMidtransPaymentMethodCode;
  feeConfig?: TenantMidtransFeeConfig | null;
}): {
  principalAmount: number;
  customerFeeAmount: number;
  totalChargedAmount: number;
  snapshot: TenantMidtransFeeRuleSnapshot;
} {
  const principalAmount = Math.max(0, Math.round(Number(params.principalAmount) || 0));
  const safeConfig = sanitizeTenantMidtransFeeConfig(params.feeConfig);
  const channel = params.selectedChannel;
  const rule = safeConfig[channel] || DEFAULT_TENANT_MIDTRANS_FEE_CONFIG[channel];

  let rawFee = 0;
  if (principalAmount > 0 && rule) {
    if (rule.mode === 'fixed') {
      rawFee = Math.round(rule.fixedAmount);
    } else if (rule.mode === 'percent') {
      rawFee = Math.round((principalAmount * rule.percentRate) / 100);
    } else {
      rawFee = Math.round((principalAmount * rule.percentRate) / 100 + rule.fixedAmount);
    }
  }

  const customerFeeAmount = Math.max(0, rawFee);
  const totalChargedAmount = principalAmount + customerFeeAmount;

  return {
    principalAmount,
    customerFeeAmount,
    totalChargedAmount,
    snapshot: {
      channel,
      mode: rule?.mode || 'fixed',
      fixedAmount: rule?.fixedAmount || 0,
      percentRate: rule?.percentRate || 0,
      feeAmount: customerFeeAmount,
      netAmount: principalAmount,
      feeBorneBy: 'customer',
      principalAmount,
      customerFeeAmount,
      totalChargedAmount,
    },
  };
}

export interface TenantMidtransConfigPublic {
  tenantId: string;
  provider: 'midtrans';
  environment: TenantMidtransEnvironment;
  merchantId: string;
  clientKey: string;
  hasServerKey: boolean;
  serverKeyMasked: string;
  isEnabledByOwner: boolean;
  allowedPaymentMethods: TenantMidtransPaymentMethodCode[];
  feeConfig: TenantMidtransFeeConfig;
  connectionStatus: TenantMidtransConnectionStatus;
  connectionMessage: string;
  lastTestedAt: string | null;
  updatedByEmail: string | null;
  updatedAt: string | null;
}

export interface TenantMidtransConfigResponse {
  ok: boolean;
  schemaNotReady?: boolean;
  masterKeyConfigured: boolean;
  addonAccess: EffectiveAddonAccess;
  canConfigure: boolean;
  config: TenantMidtransConfigPublic;
  error?: string;
}

export interface TenantMidtransTestResult {
  ok: boolean;
  connected: boolean;
  environment: TenantMidtransEnvironment;
  status: TenantMidtransConnectionStatus;
  message: string;
  testedAt: string;
  httpStatus?: number | null;
  midtransStatusCode?: string | null;
}

// ============================================================================
// TENANT ORDER MIDTRANS PAYMENTS SHARED TYPES (FASE C — CUSTOMER ORDERS)
// ============================================================================

export type TenantOrderPaymentStage = 'dp' | 'installment' | 'settlement' | 'full';

export type TenantOrderPaymentChannel = 'receivables' | 'pos' | 'public_cek_order';

export type TenantOrderPaymentStatus =
  | 'initiated'
  | 'pending'
  | 'settled'
  | 'failed'
  | 'expired'
  | 'cancelled'
  | 'refunded';

export interface TenantOrderMidtransAvailabilityResponse {
  ok: boolean;
  available: boolean;
  schemaNotReady?: boolean;
  reason?: string;
  environment: TenantMidtransEnvironment;
  clientKey: string;
  allowedPaymentMethods: TenantMidtransPaymentMethodCode[];
  feeConfig?: TenantMidtransFeeConfig;
  addonAccess: EffectiveAddonAccess;
}

export interface TenantOrderPaymentTransactionPublic {
  id: string;
  tenantId: string;
  branchId: string | null;
  orderId: string;
  provider: 'midtrans';
  environment: TenantMidtransEnvironment;
  paymentStage: TenantOrderPaymentStage;
  channelSource: TenantOrderPaymentChannel;
  externalOrderId: string;
  externalTransactionId: string | null;
  amount: number;
  principalAmount: number;
  customerFeeAmount: number;
  feeBorneBy: TenantMidtransFeeBorneBy;
  selectedChannel: TenantMidtransPaymentMethodCode | null;
  feeAmount: number;
  netAmount: number;
  feeRuleSnapshot?: TenantMidtransFeeRuleSnapshot | null;
  currency: string;
  paymentType: string | null;
  status: TenantOrderPaymentStatus;
  snapToken: string | null;
  redirectUrl: string | null;
  clientKey: string;
  customerName: string;
  createdByLabel: string;
  verifiedAt: string | null;
  appliedToReceivableAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TenantOrderPaymentListResponse {
  ok: boolean;
  schemaNotReady?: boolean;
  orderId: string;
  totalAmount: number;
  discount: number;
  totalPaid: number;
  remainingAmount: number;
  paymentStatus: 'Belum Lunas' | 'Lunas';
  transactions: TenantOrderPaymentTransactionPublic[];
  error?: string;
}

export interface TenantOrderPaymentCheckoutResponse {
  ok: boolean;
  reused?: boolean;
  transaction: TenantOrderPaymentTransactionPublic;
  environment: TenantMidtransEnvironment;
  clientKey: string;
  orderSummary: {
    orderId: string;
    totalAmount: number;
    discount: number;
    totalPaid: number;
    remainingAmount: number;
    paymentStatus: 'Belum Lunas' | 'Lunas';
  };
  error?: string;
}

export interface TenantOrderPaymentSyncResponse {
  ok: boolean;
  settled: boolean;
  idempotent?: boolean;
  transaction: TenantOrderPaymentTransactionPublic;
  orderSummary?: {
    orderId: string;
    totalPaid: number;
    remainingAmount: number;
    paymentStatus: 'Belum Lunas' | 'Lunas';
  };
  message: string;
  error?: string;
}

// ============================================================================
// PUBLIC /cek-order MIDTRANS PAYMENT TYPES (JALUR 1 — PELANGGAN JARAK JAUH)
// ============================================================================

export interface PublicCekOrderPaymentTransaction {
  externalOrderId: string;
  environment: TenantMidtransEnvironment;
  paymentStage: TenantOrderPaymentStage;
  selectedChannel: TenantMidtransPaymentMethodCode | null;
  amount: number;
  principalAmount: number;
  customerFeeAmount: number;
  feeBorneBy: TenantMidtransFeeBorneBy;
  paymentType: string | null;
  status: TenantOrderPaymentStatus;
  snapToken: string | null;
  redirectUrl: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface PublicCekOrderOnlinePaymentInfo {
  available: boolean;
  environment: TenantMidtransEnvironment;
  clientKey: string;
  allowedPaymentMethods: TenantMidtransPaymentMethodCode[];
  feeConfig: TenantMidtransFeeConfig;
  activeTransaction: PublicCekOrderPaymentTransaction | null;
}

export interface PublicCekOrderOrderPaymentSummary {
  invoiceNumber: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  paymentStatus: 'paid' | 'partial' | 'unpaid';
  paymentStatusLabel: string;
}

export interface PublicCekOrderPaymentCheckoutResponse {
  ok: boolean;
  reused?: boolean;
  environment: TenantMidtransEnvironment;
  clientKey: string;
  transaction: PublicCekOrderPaymentTransaction;
  orderSummary: PublicCekOrderOrderPaymentSummary;
  error?: string;
}

export interface PublicCekOrderPaymentSyncResponse {
  ok: boolean;
  settled: boolean;
  idempotent?: boolean;
  transaction: PublicCekOrderPaymentTransaction;
  orderSummary?: PublicCekOrderOrderPaymentSummary;
  message: string;
  error?: string;
}

