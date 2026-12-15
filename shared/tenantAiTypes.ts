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

export type AddonCode = 'ai_assistant' | 'online_order' | 'midtrans_gateway';

export const ALL_ADDON_CODES: readonly AddonCode[] = [
  'ai_assistant',
  'online_order',
  'midtrans_gateway',
] as const;

export const ADDON_METADATA: Record<
  AddonCode,
  {
    code: AddonCode;
    label: string;
    shortLabel: string;
    description: string;
  }
> = {
  ai_assistant: {
    code: 'ai_assistant',
    label: 'AI Assistant',
    shortLabel: 'AI Assistant',
    description: 'Asisten AI Chat Tim, jadwal mode AI natural, Analistic Inteligent, & Price Inteligent.',
  },
  online_order: {
    code: 'online_order',
    label: 'Online Order',
    shortLabel: 'Online Order',
    description: 'Konversi pesan teks pesanan online ke draf order di menu Simulasi Harga.',
  },
  midtrans_gateway: {
    code: 'midtrans_gateway',
    label: 'Midtrans Payment Gateway',
    shortLabel: 'Midtrans',
    description: 'Integrasi pembayaran pesanan pelanggan per tenant via akun Midtrans toko (konfigurasi kredensial di Fase B).',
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

