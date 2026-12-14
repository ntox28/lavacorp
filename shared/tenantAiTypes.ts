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
