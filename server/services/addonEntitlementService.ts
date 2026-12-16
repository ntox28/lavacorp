import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ADDON_METADATA,
  ALL_ADDON_CODES,
  type AddonCode,
  type AddonLockReason,
  type EffectiveAddonAccess,
  type TenantAddonRecord,
  type TenantAddonsAccessMap,
} from '../../shared/tenantAiTypes.js';

export interface TenantSubscriptionSnapshot {
  id: string;
  plan?: string | null;
  status?: string | null;
  trialEndsAt?: string | null;
  currentPeriodEnd?: string | null;
  // Support snake_case DB rows seamlessly
  trial_ends_at?: string | null;
  current_period_end?: string | null;
}

export interface ResolvedTenantSubscriptionWindow {
  statusNormalized: string;
  tenantActive: boolean;
  tenantExpiry: string | null;
  tenantExpiryMs: number | null;
  isTenantExpired: boolean;
  remainingDays: number | null;
  inactiveLockReason: 'TENANT_SUSPENDED' | 'TENANT_PAST_DUE' | 'TENANT_INACTIVE' | 'TENANT_EXPIRED' | null;
  inactiveLockMessage: string;
}

export function isValidAddonCode(raw: unknown): raw is AddonCode {
  return (
    raw === 'ai_assistant' ||
    raw === 'online_order' ||
    raw === 'midtrans_gateway' ||
    raw === 'online_store'
  );
}

export function isMissingTenantAddonsSchemaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string; details?: string };
  const code = String(errObj.code || '').toUpperCase();
  const text = `${errObj.message || ''} ${errObj.details || ''}`.toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (text.includes('tenant_addons') &&
      (text.includes('does not exist') ||
        text.includes('could not find') ||
        text.includes('schema cache') ||
        text.includes('relation')))
  );
}

function parseTimestampMs(raw: string | null | undefined): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ms = new Date(trimmed).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Evaluates tenant subscription status & expiry strictly per Phase A rules:
 * - TenantActive = status IN ('trial', 'active')
 * - past_due, suspended, or any other status locks ALL add-ons immediately.
 * - TenantExpiry = trial_ends_at (for trial) or current_period_end (for active).
 * - When TenantExpiry is present, Now < TenantExpiry is strictly required.
 */
export function resolveTenantSubscriptionWindow(
  tenant: TenantSubscriptionSnapshot,
  now: Date = new Date()
): ResolvedTenantSubscriptionWindow {
  const statusNormalized = String(tenant.status || 'trial').trim().toLowerCase();
  const rawTrialEnd = tenant.trialEndsAt ?? tenant.trial_ends_at ?? null;
  const rawPeriodEnd = tenant.currentPeriodEnd ?? tenant.current_period_end ?? null;

  let tenantExpiry: string | null = null;
  if (statusNormalized === 'trial') {
    tenantExpiry = (rawTrialEnd || rawPeriodEnd || null);
  } else if (statusNormalized === 'active') {
    tenantExpiry = rawPeriodEnd || null;
  } else {
    tenantExpiry = rawPeriodEnd || rawTrialEnd || null;
  }

  const tenantExpiryMs = parseTimestampMs(tenantExpiry);
  const nowMs = now.getTime();
  const isTenantExpired = tenantExpiryMs !== null && nowMs >= tenantExpiryMs;
  const remainingDays =
    tenantExpiryMs !== null
      ? Math.max(0, Math.ceil((tenantExpiryMs - nowMs) / (24 * 60 * 60 * 1000)))
      : null;

  if (statusNormalized === 'suspended') {
    return {
      statusNormalized,
      tenantActive: false,
      tenantExpiry,
      tenantExpiryMs,
      isTenantExpired,
      remainingDays,
      inactiveLockReason: 'TENANT_SUSPENDED',
      inactiveLockMessage: 'Workspace toko sedang disuspend. Seluruh Add-on terkunci hingga langganan diaktifkan kembali.',
    };
  }

  if (statusNormalized === 'past_due') {
    return {
      statusNormalized,
      tenantActive: false,
      tenantExpiry,
      tenantExpiryMs,
      isTenantExpired: true,
      remainingDays: 0,
      inactiveLockReason: 'TENANT_PAST_DUE',
      inactiveLockMessage: 'Langganan toko sedang lewat jatuh tempo (Past Due). Seluruh Add-on terkunci hingga langganan diperpanjang.',
    };
  }

  if (statusNormalized !== 'trial' && statusNormalized !== 'active') {
    return {
      statusNormalized,
      tenantActive: false,
      tenantExpiry,
      tenantExpiryMs,
      isTenantExpired,
      remainingDays,
      inactiveLockReason: 'TENANT_INACTIVE',
      inactiveLockMessage: 'Status workspace toko tidak aktif. Seluruh Add-on terkunci.',
    };
  }

  if (isTenantExpired) {
    return {
      statusNormalized,
      tenantActive: false,
      tenantExpiry,
      tenantExpiryMs,
      isTenantExpired: true,
      remainingDays: 0,
      inactiveLockReason: 'TENANT_EXPIRED',
      inactiveLockMessage:
        statusNormalized === 'trial'
          ? 'Masa uji coba toko telah berakhir. Seluruh Add-on terkunci hingga paket diaktifkan.'
          : 'Masa aktif langganan toko telah berakhir. Seluruh Add-on terkunci hingga paket diperpanjang.',
    };
  }

  return {
    statusNormalized,
    tenantActive: true,
    tenantExpiry,
    tenantExpiryMs,
    isTenantExpired: false,
    remainingDays,
    inactiveLockReason: null,
    inactiveLockMessage: '',
  };
}

export function normalizeTenantAddonRecord(
  tenantId: string,
  addonCode: AddonCode,
  raw?: Record<string, unknown> | null
): TenantAddonRecord {
  const str = (key: string, alt?: string): string => {
    const val = raw?.[key] ?? (alt ? raw?.[alt] : undefined);
    return typeof val === 'string' ? val.trim() : '';
  };
  const nullableStr = (key: string, alt?: string): string | null => {
    const s = str(key, alt);
    return s || null;
  };
  const bool = (key: string, alt?: string): boolean => {
    const val = raw?.[key] ?? (alt ? raw?.[alt] : undefined);
    return Boolean(val);
  };

  return {
    tenantId,
    addonCode,
    isEnabled: bool('is_enabled', 'isEnabled'),
    revokedByDeveloper: bool('revoked_by_developer', 'revokedByDeveloper'),
    disabledByOwner: bool('disabled_by_owner', 'disabledByOwner'),
    startsAt: nullableStr('starts_at', 'startsAt'),
    expiresAt: nullableStr('expires_at', 'expiresAt'),
    activationReason: str('activation_reason', 'activationReason'),
    deactivationReason: str('deactivation_reason', 'deactivationReason'),
    agreementNote: str('agreement_note', 'agreementNote'),
    activatedByEmail: nullableStr('activated_by_email', 'activatedByEmail'),
    updatedByEmail: nullableStr('updated_by_email', 'updatedByEmail'),
    createdAt: nullableStr('created_at', 'createdAt'),
    updatedAt: nullableStr('updated_at', 'updatedAt'),
  };
}

/**
 * Single Source of Truth evaluator for AddonAccess:
 *   AddonAccess = TenantActive AND AddonEnabled AND Now < AddonExpiry AND Now < TenantExpiry
 */
export function evaluateAddonAccess(params: {
  addonCode: AddonCode;
  tenant: TenantSubscriptionSnapshot;
  record: TenantAddonRecord;
  globalKillSwitch?: boolean;
  globalKillSwitchReason?: string;
  now?: Date;
}): EffectiveAddonAccess {
  const now = params.now || new Date();
  const nowMs = now.getTime();
  const meta = ADDON_METADATA[params.addonCode];
  const subWin = resolveTenantSubscriptionWindow(params.tenant, now);
  const rec = params.record;

  const startsAtMs = parseTimestampMs(rec.startsAt);
  const addonExpiryMs = parseTimestampMs(rec.expiresAt);

  // Effective expiry is always min(AddonExpiry, TenantExpiry)
  let effectiveExpiry: string | null = rec.expiresAt || subWin.tenantExpiry || null;
  if (addonExpiryMs !== null && subWin.tenantExpiryMs !== null) {
    effectiveExpiry = addonExpiryMs <= subWin.tenantExpiryMs ? rec.expiresAt : subWin.tenantExpiry;
  }

  const build = (
    canAccess: boolean,
    lockReason: AddonLockReason,
    lockMessage: string
  ): EffectiveAddonAccess => ({
    addonCode: params.addonCode,
    canAccess,
    isEnabled: rec.isEnabled,
    revokedByDeveloper: rec.revokedByDeveloper,
    disabledByOwner: rec.disabledByOwner,
    tenantActive: subWin.tenantActive,
    tenantStatus: subWin.statusNormalized,
    tenantExpiry: subWin.tenantExpiry,
    startsAt: rec.startsAt,
    expiresAt: rec.expiresAt,
    effectiveExpiry,
    lockReason,
    lockMessage,
    deactivationReason: rec.deactivationReason,
    agreementNote: rec.agreementNote,
  });

  // 1. Global kill-switch (specifically applies to ai_assistant)
  if (params.addonCode === 'ai_assistant' && params.globalKillSwitch) {
    return build(
      false,
      'GLOBAL_KILL_SWITCH',
      params.globalKillSwitchReason ||
        'Layanan AI Assistant sedang dinonaktifkan sementara secara global oleh pengembang.'
    );
  }

  // 2. Strict TenantActive AND Now < TenantExpiry check
  if (!subWin.tenantActive || subWin.inactiveLockReason) {
    return build(
      false,
      subWin.inactiveLockReason || 'TENANT_INACTIVE',
      subWin.inactiveLockMessage ||
        `Akses ${meta.label} terkunci karena langganan toko tidak aktif.`
    );
  }

  // 3. Developer revocation check (distinct from regular disable or expiry)
  if (rec.revokedByDeveloper) {
    return build(
      false,
      'REVOKED_BY_DEVELOPER',
      rec.deactivationReason ||
        `Akses ${meta.label} untuk toko ini sedang dicabut oleh pengembang.`
    );
  }

  // 4. AddonEnabled check (manual activation by Developer)
  if (!rec.isEnabled) {
    return build(
      false,
      'ADDON_DISABLED',
      rec.deactivationReason ||
        `Add-on ${meta.label} belum diaktifkan oleh pengembang untuk toko ini.`
    );
  }

  // 5. Owner self-disable check (preserves Developer grant & config)
  if (rec.disabledByOwner) {
    return build(
      false,
      'DISABLED_BY_OWNER',
      `Add-on ${meta.label} sedang dinonaktifkan sementara oleh Owner toko.`
    );
  }

  // 6. Start date check
  if (startsAtMs !== null && nowMs < startsAtMs) {
    return build(
      false,
      'ADDON_NOT_STARTED',
      `Masa berlaku Add-on ${meta.label} belum dimulai.`
    );
  }

  // 7. Strict Now < AddonExpiry check (tenant renewal never auto-extends AddonExpiry)
  if (addonExpiryMs !== null && nowMs >= addonExpiryMs) {
    return build(
      false,
      'ADDON_EXPIRED',
      `Masa berlaku Add-on ${meta.label} telah berakhir. Hubungi pengembang untuk memperpanjang add-on.`
    );
  }

  return build(true, null, '');
}

/**
 * Parses a date or ISO timestamp string into UTC ISO string.
 * Date-only values (`YYYY-MM-DD`) normalize to end-of-day UTC for expiresAt or start-of-day UTC for startsAt.
 */
export function parseAddonDateInput(
  raw: unknown,
  boundary: 'start' | 'end'
): { ok: true; iso: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, iso: null };
  }
  const str = String(raw).trim();
  if (!str) return { ok: true, iso: null };
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(str)
    ? boundary === 'start'
      ? `${str}T00:00:00.000Z`
      : `${str}T23:59:59.000Z`
    : str;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: `Format tanggal (${boundary === 'start' ? 'mulai' : 'kedaluwarsa'}) tidak valid.` };
  }
  return { ok: true, iso: parsed.toISOString() };
}

/**
 * Validates Addon activation & expiry rules enforced on Developer mutations:
 * 1. Cannot activate add-on if tenant is inactive/past_due/suspended/expired.
 * 2. startsAt <= expiresAt when both provided.
 * 3. AddonExpiry MUST be <= TenantExpiry (never allowed to exceed remaining tenant validity).
 * 4. When enabling with an explicit expiresAt, expiresAt must be in the future.
 */
export function validateAddonMutationRules(params: {
  tenant: TenantSubscriptionSnapshot;
  isEnabling: boolean;
  revokedByDeveloper: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  now?: Date;
}): { ok: true; effectiveExpiresAt: string | null } | { ok: false; status: number; error: string } {
  const now = params.now || new Date();
  const nowMs = now.getTime();
  const subWin = resolveTenantSubscriptionWindow(params.tenant, now);

  const startsAtMs = parseTimestampMs(params.startsAt);
  let nextExpiresAt = params.expiresAt;
  let expiresAtMs = parseTimestampMs(nextExpiresAt);

  if (startsAtMs !== null && expiresAtMs !== null && startsAtMs > expiresAtMs) {
    return {
      ok: false,
      status: 400,
      error: 'Tanggal mulai Add-on tidak boleh melebihi tanggal kedaluwarsa Add-on.',
    };
  }

  // Disabling or revoking is always permitted even on inactive/expired tenants (and preserves data)
  if (!params.isEnabling || params.revokedByDeveloper) {
    // Still prevent setting an invalid expiry exceeding tenant expiry if Developer supplied a new expiresAt
    if (expiresAtMs !== null && subWin.tenantExpiryMs !== null && expiresAtMs > subWin.tenantExpiryMs) {
      const maxDateLabel = new Date(subWin.tenantExpiryMs).toISOString().slice(0, 10);
      return {
        ok: false,
        status: 400,
        error: `Tanggal kedaluwarsa Add-on tidak boleh melebihi masa aktif tenant (${maxDateLabel}).`,
      };
    }
    return { ok: true, effectiveExpiresAt: nextExpiresAt };
  }

  // Activation requires active, non-expired tenant
  if (!subWin.tenantActive) {
    return {
      ok: false,
      status: 400,
      error:
        subWin.inactiveLockMessage ||
        'Add-on tidak dapat diaktifkan karena tenant sedang tidak aktif atau masa berlakunya sudah habis.',
    };
  }

  // Default expiresAt to TenantExpiry when enabling without explicit date and TenantExpiry exists
  if (expiresAtMs === null && subWin.tenantExpiryMs !== null) {
    nextExpiresAt = subWin.tenantExpiry;
    expiresAtMs = subWin.tenantExpiryMs;
  }

  // Hard cap: AddonExpiry <= TenantExpiry
  if (expiresAtMs !== null && subWin.tenantExpiryMs !== null && expiresAtMs > subWin.tenantExpiryMs) {
    // Allow same-calendar-day UTC end-of-day date picker inputs to clamp cleanly ONLY if same YYYY-MM-DD as tenantExpiry?
    // Strict rule: if user picks date > tenantExpiry date or timestamp > tenantExpiry, clamp ONLY if same calendar date; otherwise reject 400!
    const expDay = new Date(expiresAtMs).toISOString().slice(0, 10);
    const tenantDay = new Date(subWin.tenantExpiryMs).toISOString().slice(0, 10);
    if (expDay === tenantDay) {
      nextExpiresAt = subWin.tenantExpiry;
      expiresAtMs = subWin.tenantExpiryMs;
    } else {
      const remLabel =
        subWin.remainingDays !== null ? ` (sisa ${subWin.remainingDays} hari, maks. ${tenantDay})` : ` (maks. ${tenantDay})`;
      return {
        ok: false,
        status: 400,
        error: `Masa berlaku Add-on tidak boleh melebihi masa aktif tenant${remLabel}.`,
      };
    }
  }

  if (expiresAtMs !== null && expiresAtMs <= nowMs) {
    return {
      ok: false,
      status: 400,
      error: 'Tanggal kedaluwarsa Add-on harus lebih besar dari waktu saat ini untuk mengaktifkan Add-on.',
    };
  }

  return { ok: true, effectiveExpiresAt: nextExpiresAt };
}

export async function loadTenantAddonsRows(
  adminClient: SupabaseClient,
  tenantId: string
): Promise<{
  schemaNotReady: boolean;
  records: Record<AddonCode, TenantAddonRecord>;
  presentCodes: Set<AddonCode>;
}> {
  const records: Record<AddonCode, TenantAddonRecord> = {
    ai_assistant: normalizeTenantAddonRecord(tenantId, 'ai_assistant', null),
    online_order: normalizeTenantAddonRecord(tenantId, 'online_order', null),
    midtrans_gateway: normalizeTenantAddonRecord(tenantId, 'midtrans_gateway', null),
    online_store: normalizeTenantAddonRecord(tenantId, 'online_store', null),
  };
  const presentCodes = new Set<AddonCode>();

  const { data, error } = await adminClient
    .from('tenant_addons')
    .select('*')
    .eq('tenant_id', tenantId);

  if (error) {
    if (isMissingTenantAddonsSchemaError(error)) {
      return { schemaNotReady: true, records, presentCodes };
    }
    throw error;
  }

  for (const row of data || []) {
    const raw = row as Record<string, unknown>;
    const code = raw.addon_code;
    if (isValidAddonCode(code)) {
      records[code] = normalizeTenantAddonRecord(tenantId, code, raw);
      presentCodes.add(code);
    }
  }

  return { schemaNotReady: false, records, presentCodes };
}

export async function loadAllTenantsAddonsMap(
  adminClient: SupabaseClient
): Promise<{
  schemaNotReady: boolean;
  byTenant: Map<string, Partial<Record<AddonCode, TenantAddonRecord>>>;
}> {
  const byTenant = new Map<string, Partial<Record<AddonCode, TenantAddonRecord>>>();

  const { data, error } = await adminClient.from('tenant_addons').select('*');
  if (error) {
    if (isMissingTenantAddonsSchemaError(error)) {
      return { schemaNotReady: true, byTenant };
    }
    throw error;
  }

  for (const row of data || []) {
    const raw = row as Record<string, unknown>;
    const tId = String(raw.tenant_id || '').trim();
    const code = raw.addon_code;
    if (!tId || !isValidAddonCode(code)) continue;
    const prev = byTenant.get(tId) || {};
    prev[code] = normalizeTenantAddonRecord(tId, code, raw);
    byTenant.set(tId, prev);
  }

  return { schemaNotReady: false, byTenant };
}

/**
 * Helper to synthesize a fallback TenantAddonRecord when `tenant_addons` table
 * is not migrated yet (or before backfill has created a row for legacy AI/Online Order data).
 */
export function buildLegacyFallbackAddonRecord(params: {
  tenant: TenantSubscriptionSnapshot;
  addonCode: AddonCode;
  legacyAiEntitlement?: {
    accessMode: 'plan_default' | 'custom_granted' | 'revoked';
    forceDisabled: boolean;
    forceDisabledReason: string;
    customAgreementNote: string;
    customExpiresAt: string | null;
    updatedByEmail: string | null;
    updatedAt: string | null;
  } | null;
  legacyOnlineOrderControl?: {
    enabled: boolean;
    forceDisabled: boolean;
    forceDisabledReason: string;
    updatedByEmail: string | null;
    updatedAt: string | null;
  } | null;
}): TenantAddonRecord {
  const base = normalizeTenantAddonRecord(params.tenant.id, params.addonCode, null);

  if (params.addonCode === 'ai_assistant' && params.legacyAiEntitlement) {
    const ent = params.legacyAiEntitlement;
    const isEnterprise = String(params.tenant.plan || 'trial').trim().toLowerCase() === 'enterprise';
    const isRevoked = ent.forceDisabled || ent.accessMode === 'revoked';
    const isEnabled = !isRevoked && (ent.accessMode === 'custom_granted' || isEnterprise);
    return {
      ...base,
      isEnabled,
      revokedByDeveloper: isRevoked,
      expiresAt: ent.customExpiresAt,
      deactivationReason: ent.forceDisabledReason || '',
      agreementNote: ent.customAgreementNote || '',
      updatedByEmail: ent.updatedByEmail,
      updatedAt: ent.updatedAt,
    };
  }

  if (params.addonCode === 'online_order' && params.legacyOnlineOrderControl) {
    const ctrl = params.legacyOnlineOrderControl;
    return {
      ...base,
      isEnabled: Boolean(ctrl.enabled && !ctrl.forceDisabled),
      revokedByDeveloper: Boolean(ctrl.forceDisabled),
      deactivationReason: ctrl.forceDisabledReason || '',
      updatedByEmail: ctrl.updatedByEmail,
      updatedAt: ctrl.updatedAt,
    };
  }

  return base;
}

export function evaluateAllTenantAddons(params: {
  tenant: TenantSubscriptionSnapshot;
  records: Record<AddonCode, TenantAddonRecord>;
  globalAiKillSwitch?: boolean;
  globalAiKillSwitchReason?: string;
  now?: Date;
}): TenantAddonsAccessMap {
  const result = {} as TenantAddonsAccessMap;
  for (const code of ALL_ADDON_CODES) {
    result[code] = evaluateAddonAccess({
      addonCode: code,
      tenant: params.tenant,
      record: params.records[code],
      globalKillSwitch: code === 'ai_assistant' ? params.globalAiKillSwitch : false,
      globalKillSwitchReason: code === 'ai_assistant' ? params.globalAiKillSwitchReason : '',
      now: params.now,
    });
  }
  return result;
}

export async function upsertTenantAddonRow(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot;
  addonCode: AddonCode;
  patch: Record<string, unknown>;
  actorEmail: string;
  existingRecord?: TenantAddonRecord | null;
  globalAiKillSwitch?: boolean;
  globalAiKillSwitchReason?: string;
}): Promise<
  | {
      ok: true;
      record: TenantAddonRecord;
      effective: EffectiveAddonAccess;
      schemaNotReady?: boolean;
    }
  | { ok: false; status: number; error: string }
> {
  const currentRes = await loadTenantAddonsRows(params.adminClient, params.tenant.id);
  if (currentRes.schemaNotReady) {
    return {
      ok: false,
      status: 503,
      error:
        'Tabel public.tenant_addons belum tersedia. Jalankan migrasi SQL supabase_stage3_16_addon_management_phase_a.sql di Supabase SQL Editor terlebih dahulu.',
    };
  }

  const current =
    currentRes.presentCodes.has(params.addonCode)
      ? currentRes.records[params.addonCode]
      : params.existingRecord || currentRes.records[params.addonCode];

  const nextIsEnabled =
    typeof params.patch.isEnabled === 'boolean'
      ? params.patch.isEnabled
      : typeof params.patch.enabled === 'boolean'
        ? params.patch.enabled
        : current.isEnabled;

  const nextRevoked =
    typeof params.patch.revokedByDeveloper === 'boolean'
      ? params.patch.revokedByDeveloper
      : typeof params.patch.forceDisabled === 'boolean'
        ? params.patch.forceDisabled
        : current.revokedByDeveloper;

  // Developer never wipes Owner preference accidentally; preserve existing disabledByOwner unless explicitly changed
  const nextDisabledByOwner =
    typeof params.patch.disabledByOwner === 'boolean'
      ? params.patch.disabledByOwner
      : current.disabledByOwner;

  let nextStartsAt = current.startsAt;
  if (params.patch.startsAt !== undefined) {
    const parsedStart = parseAddonDateInput(params.patch.startsAt, 'start');
    if (parsedStart.ok === false) {
      return { ok: false, status: 400, error: parsedStart.error };
    }
    nextStartsAt = parsedStart.iso;
  } else if (nextIsEnabled && !nextRevoked && !nextStartsAt) {
    nextStartsAt = new Date().toISOString();
  }

  let nextExpiresAt = current.expiresAt;
  if (params.patch.expiresAt !== undefined) {
    const parsedEnd = parseAddonDateInput(params.patch.expiresAt, 'end');
    if (parsedEnd.ok === false) {
      return { ok: false, status: 400, error: parsedEnd.error };
    }
    nextExpiresAt = parsedEnd.iso;
  }

  const validation = validateAddonMutationRules({
    tenant: params.tenant,
    isEnabling: nextIsEnabled && !nextRevoked,
    revokedByDeveloper: nextRevoked,
    startsAt: nextStartsAt,
    expiresAt: nextExpiresAt,
  });

  if (validation.ok === false) {
    return { ok: false, status: validation.status, error: validation.error };
  }

  const nextActivationReason =
    typeof params.patch.activationReason === 'string'
      ? params.patch.activationReason.trim().slice(0, 240)
      : current.activationReason;

  const nextDeactivationReason =
    typeof params.patch.deactivationReason === 'string'
      ? params.patch.deactivationReason.trim().slice(0, 240)
      : typeof params.patch.forceDisabledReason === 'string'
        ? params.patch.forceDisabledReason.trim().slice(0, 240)
        : current.deactivationReason;

  const nextAgreementNote =
    typeof params.patch.agreementNote === 'string'
      ? params.patch.agreementNote.trim().slice(0, 500)
      : current.agreementNote;

  const nowIso = new Date().toISOString();
  const payload = {
    tenant_id: params.tenant.id,
    addon_code: params.addonCode,
    is_enabled: nextRevoked ? false : nextIsEnabled,
    revoked_by_developer: nextRevoked,
    disabled_by_owner: nextDisabledByOwner,
    starts_at: nextStartsAt,
    expires_at: validation.effectiveExpiresAt,
    activation_reason: nextActivationReason || null,
    deactivation_reason: nextDeactivationReason || null,
    agreement_note: nextAgreementNote || null,
    activated_by_email:
      nextIsEnabled && !nextRevoked ? params.actorEmail : current.activatedByEmail,
    updated_by_email: params.actorEmail,
    updated_at: nowIso,
  };

  const { data: savedRow, error: upsertErr } = await params.adminClient
    .from('tenant_addons')
    .upsert(payload, { onConflict: 'tenant_id,addon_code' })
    .select('*')
    .single();

  if (upsertErr) {
    const errCode = String((upsertErr as { code?: string })?.code || '').toUpperCase();
    const errMsg = String(upsertErr.message || '');
    if (
      params.addonCode === 'online_store' &&
      (errCode === '23514' || errMsg.toLowerCase().includes('addon_code'))
    ) {
      return {
        ok: false,
        status: 503,
        error:
          'Skema Add-on Online Store belum diterapkan. Jalankan migrasi SQL supabase_stage3_26_online_store_addon.sql di Supabase SQL Editor terlebih dahulu.',
      };
    }
    return {
      ok: false,
      status: 500,
      error: upsertErr.message || `Gagal menyimpan status Add-on ${params.addonCode}.`,
    };
  }

  const record = normalizeTenantAddonRecord(
    params.tenant.id,
    params.addonCode,
    savedRow as Record<string, unknown>
  );
  const effective = evaluateAddonAccess({
    addonCode: params.addonCode,
    tenant: params.tenant,
    record,
    globalKillSwitch: params.addonCode === 'ai_assistant' ? params.globalAiKillSwitch : false,
    globalKillSwitchReason: params.addonCode === 'ai_assistant' ? params.globalAiKillSwitchReason : '',
  });

  return { ok: true, record, effective };
}
