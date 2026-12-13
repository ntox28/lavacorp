import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DevicePlatformType, DeviceRevokeReason, LinkedDeviceSession } from '../../types.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_HEX_REGEX = /^[0-9a-f]{64}$/i;
const CLIENT_DEVICE_ID_REGEX = /^[A-Za-z0-9._:-]{16,128}$/;
const ALLOWED_PLATFORMS = new Set<DevicePlatformType>([
  'android_twa',
  'pwa_standalone',
  'web_browser',
]);

// Batas masa berlaku sesi server-side (sesuai kebijakan keamanan disepakati)
export const TEMP_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 jam (sesi sementara)
export const ADMIN_REMEMBER_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari (Admin / Owner)
export const STAFF_REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 hari (Staf operasional)
const HEARTBEAT_WRITE_THROTTLE_MS = 60 * 1000; // Hindari update DB berlebihan
const REVOKED_HISTORY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari riwayat nonaktif

const SAFE_DEVICE_SELECT =
  'id, tenant_id, branch_id, user_id, user_level, client_device_id, device_label, platform_type, app_package, browser_name, os_name, remember_device, is_active, last_active_at, expires_at, revoked_at, revoke_reason, created_at, updated_at';

interface RawDeviceSessionRow {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  user_id: string;
  user_level: string;
  client_device_id: string;
  session_token_hash?: string;
  device_label: string | null;
  platform_type: DevicePlatformType;
  app_package: string | null;
  browser_name: string | null;
  os_name: string | null;
  remember_device: boolean;
  is_active: boolean;
  last_active_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoke_reason: DeviceRevokeReason | null;
  created_at: string;
  updated_at: string;
}

export function isMissingDeviceSessionsTableError(
  err: { code?: string; message?: string; details?: string } | null | undefined
): boolean {
  if (!err) return false;
  const code = String(err.code || '').trim();
  const msg = `${err.message || ''} ${err.details || ''}`.toLowerCase();
  if (code === '42P01' || code === 'PGRST205') return true;
  return (
    msg.includes('user_device_sessions') &&
    (msg.includes('does not exist') ||
      msg.includes('could not find') ||
      msg.includes('schema cache'))
  );
}

export function generateDeviceToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashDeviceToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  try {
    const aBuf = Buffer.from(aHex, 'hex');
    const bBuf = Buffer.from(bHex, 'hex');
    if (aBuf.length !== bBuf.length || aBuf.length === 0) return false;
    return crypto.timingSafeEqual(aBuf, bBuf);
  } catch {
    return false;
  }
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : null;
}

export function sanitizeDeviceLabel(raw: unknown): string | null {
  return sanitizeOptionalText(raw, 60);
}

export function computeDeviceExpiryIso(params: {
  rememberDevice: boolean;
  userLevel: string;
  isOwner: boolean;
  nowMs?: number;
}): { expiresAt: string; ttlMs: number } {
  const nowMs = params.nowMs ?? Date.now();
  if (!params.rememberDevice) {
    return {
      expiresAt: new Date(nowMs + TEMP_SESSION_TTL_MS).toISOString(),
      ttlMs: TEMP_SESSION_TTL_MS,
    };
  }
  const isPrivileged = params.isOwner || params.userLevel === 'Admin';
  const ttlMs = isPrivileged ? ADMIN_REMEMBER_TTL_MS : STAFF_REMEMBER_TTL_MS;
  return {
    expiresAt: new Date(nowMs + ttlMs).toISOString(),
    ttlMs,
  };
}

function mapRowToPublicSession(
  row: RawDeviceSessionRow,
  currentSessionId: string | null,
  branchNameMap?: Map<string, string>
): LinkedDeviceSession {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    branchId: row.branch_id || null,
    branchName: row.branch_id && branchNameMap ? branchNameMap.get(row.branch_id) || null : null,
    userId: row.user_id,
    userLevel: row.user_level,
    clientDeviceId: row.client_device_id,
    deviceLabel: row.device_label || null,
    platformType: row.platform_type,
    appPackage: row.app_package || null,
    browserName: row.browser_name || null,
    osName: row.os_name || null,
    rememberDevice: Boolean(row.remember_device),
    isActive: Boolean(row.is_active),
    isCurrent: Boolean(currentSessionId && row.id === currentSessionId),
    lastActiveAt: row.last_active_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at || null,
    revokeReason: row.revoke_reason || null,
    createdAt: row.created_at,
  };
}

export interface RegisterDeviceSessionInput {
  tenantId: string;
  branchId: string | null;
  userId: string;
  userLevel: string;
  isOwner: boolean;
  clientDeviceId: string;
  platformType: DevicePlatformType;
  appPackage: string | null;
  browserName: string | null;
  osName: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  deviceLabel: string | null;
  rememberDevice: boolean;
}

export function validateRegisterDevicePayload(raw: unknown):
  | {
      ok: true;
      value: {
        clientDeviceId: string;
        platformType: DevicePlatformType;
        appPackage: string | null;
        browserName: string | null;
        osName: string | null;
        userAgent: string | null;
        deviceLabel: string | null;
        rememberDevice: boolean;
        branchId: string | null;
      };
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Payload registrasi perangkat tidak valid.' };
  }
  const body = raw as Record<string, unknown>;
  const clientDeviceId = typeof body.clientDeviceId === 'string' ? body.clientDeviceId.trim() : '';
  if (!CLIENT_DEVICE_ID_REGEX.test(clientDeviceId)) {
    return { ok: false, error: 'Identitas perangkat lokal tidak valid.' };
  }

  const rawPlatform = typeof body.platformType === 'string' ? body.platformType.trim() : 'web_browser';
  const platformType: DevicePlatformType = ALLOWED_PLATFORMS.has(rawPlatform as DevicePlatformType)
    ? (rawPlatform as DevicePlatformType)
    : 'web_browser';

  const rawBranch = typeof body.branchId === 'string' ? body.branchId.trim() : '';
  const branchId = rawBranch && UUID_REGEX.test(rawBranch) ? rawBranch : null;

  return {
    ok: true,
    value: {
      clientDeviceId,
      platformType,
      appPackage: sanitizeOptionalText(body.appPackage, 160),
      browserName: sanitizeOptionalText(body.browserName, 80),
      osName: sanitizeOptionalText(body.osName, 80),
      userAgent: sanitizeOptionalText(body.userAgent, 512),
      deviceLabel: sanitizeDeviceLabel(body.deviceLabel),
      rememberDevice: body.rememberDevice === true,
      branchId,
    },
  };
}

export async function registerDeviceSession(
  adminClient: SupabaseClient,
  input: RegisterDeviceSessionInput
): Promise<
  | {
      ok: true;
      schemaNotReady?: false;
      session: LinkedDeviceSession;
      deviceToken: string;
    }
  | { ok: false; schemaNotReady: boolean; error: string }
> {
  const nowIso = new Date().toISOString();
  const { expiresAt } = computeDeviceExpiryIso({
    rememberDevice: input.rememberDevice,
    userLevel: input.userLevel,
    isOwner: input.isOwner,
  });

  // Pertahankan label custom terakhir pada perangkat yang sama bila user tidak mengisi label baru
  let effectiveLabel = input.deviceLabel;
  if (!effectiveLabel) {
    const { data: prevDevice, error: prevErr } = await adminClient
      .from('user_device_sessions')
      .select('device_label')
      .eq('tenant_id', input.tenantId)
      .eq('user_id', input.userId)
      .eq('client_device_id', input.clientDeviceId)
      .not('device_label', 'is', null)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (prevErr && isMissingDeviceSessionsTableError(prevErr)) {
      return {
        ok: false,
        schemaNotReady: true,
        error: 'Tabel user_device_sessions belum dimigrasi di database.',
      };
    }

    if (prevDevice && typeof prevDevice.device_label === 'string' && prevDevice.device_label.trim()) {
      effectiveLabel = sanitizeDeviceLabel(prevDevice.device_label);
    }
  }

  // Nonaktifkan sesi aktif lama pada perangkat fisik/browser yang sama (hindari pelanggaran unique partial index)
  const { error: replaceErr } = await adminClient
    .from('user_device_sessions')
    .update({
      is_active: false,
      revoked_at: nowIso,
      revoked_by: input.userId,
      revoke_reason: 'replaced_by_relogin',
      updated_at: nowIso,
    })
    .eq('user_id', input.userId)
    .eq('client_device_id', input.clientDeviceId)
    .eq('is_active', true);

  if (replaceErr) {
    if (isMissingDeviceSessionsTableError(replaceErr)) {
      return {
        ok: false,
        schemaNotReady: true,
        error: 'Tabel user_device_sessions belum dimigrasi di database.',
      };
    }
    return { ok: false, schemaNotReady: false, error: replaceErr.message };
  }

  const deviceToken = generateDeviceToken();
  const tokenHash = hashDeviceToken(deviceToken);

  const { data: inserted, error: insertErr } = await adminClient
    .from('user_device_sessions')
    .insert({
      tenant_id: input.tenantId,
      branch_id: input.branchId,
      user_id: input.userId,
      user_level: input.userLevel,
      client_device_id: input.clientDeviceId,
      session_token_hash: tokenHash,
      device_label: effectiveLabel,
      platform_type: input.platformType,
      app_package: input.appPackage,
      browser_name: input.browserName,
      os_name: input.osName,
      user_agent: input.userAgent,
      ip_address: sanitizeOptionalText(input.ipAddress, 64),
      remember_device: input.rememberDevice,
      is_active: true,
      last_active_at: nowIso,
      expires_at: expiresAt,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select(SAFE_DEVICE_SELECT)
    .single();

  if (insertErr || !inserted) {
    if (isMissingDeviceSessionsTableError(insertErr)) {
      return {
        ok: false,
        schemaNotReady: true,
        error: 'Tabel user_device_sessions belum dimigrasi di database.',
      };
    }
    return {
      ok: false,
      schemaNotReady: false,
      error: insertErr?.message || 'Gagal mencatat sesi perangkat.',
    };
  }

  return {
    ok: true,
    session: mapRowToPublicSession(inserted as unknown as RawDeviceSessionRow, inserted.id),
    deviceToken,
  };
}

export async function heartbeatDeviceSession(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    userId: string;
    sessionId: string;
    deviceToken: string;
    branchId: string | null;
    ipAddress: string | null;
  }
): Promise<
  | {
      ok: true;
      valid: true;
      status: 'active';
      expiresAt: string;
      rememberDevice: boolean;
      schemaNotReady?: false;
    }
  | {
      ok: true;
      valid: true;
      status: 'schema_not_ready';
      schemaNotReady: true;
    }
  | {
      ok: false;
      valid: false;
      status: 'revoked' | 'expired' | 'invalid_token' | 'not_found';
      revokeReason?: DeviceRevokeReason | null;
      message: string;
    }
> {
  if (!UUID_REGEX.test(params.sessionId) || !TOKEN_HEX_REGEX.test(params.deviceToken)) {
    return {
      ok: false,
      valid: false,
      status: 'invalid_token',
      message: 'Token sesi perangkat tidak valid.',
    };
  }

  const { data: row, error } = await adminClient
    .from('user_device_sessions')
    .select(
      'id, tenant_id, branch_id, user_id, session_token_hash, remember_device, is_active, last_active_at, expires_at, revoked_at, revoke_reason'
    )
    .eq('id', params.sessionId)
    .eq('tenant_id', params.tenantId)
    .eq('user_id', params.userId)
    .maybeSingle();

  if (error) {
    if (isMissingDeviceSessionsTableError(error)) {
      return {
        ok: true,
        valid: true,
        status: 'schema_not_ready',
        schemaNotReady: true,
      };
    }
    throw new Error(error.message);
  }

  if (!row) {
    return {
      ok: false,
      valid: false,
      status: 'not_found',
      message: 'Sesi perangkat tidak ditemukan. Silakan masuk kembali.',
    };
  }

  const expectedHash = hashDeviceToken(params.deviceToken);
  if (!timingSafeHexEqual(expectedHash, String(row.session_token_hash || ''))) {
    return {
      ok: false,
      valid: false,
      status: 'invalid_token',
      message: 'Kredensial perangkat tidak cocok. Silakan masuk kembali.',
    };
  }

  if (!row.is_active || row.revoked_at) {
    const reason = (row.revoke_reason || 'remote_revoke') as DeviceRevokeReason;
    let message = 'Sesi pada perangkat ini telah diputuskan dari jarak jauh. Silakan masuk kembali.';
    if (reason === 'password_changed') {
      message = 'Password akun Anda telah diperbarui. Silakan masuk kembali dengan password baru.';
    } else if (reason === 'expired') {
      message = 'Masa berlaku sesi pada perangkat ini telah berakhir. Silakan masuk kembali.';
    } else if (reason === 'replaced_by_relogin') {
      message = 'Sesi perangkat ini telah digantikan oleh sesi login baru.';
    }
    return {
      ok: false,
      valid: false,
      status: reason === 'expired' ? 'expired' : 'revoked',
      revokeReason: reason,
      message,
    };
  }

  const nowMs = Date.now();
  const expiresMs = new Date(row.expires_at).getTime();
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    const nowIso = new Date(nowMs).toISOString();
    await adminClient
      .from('user_device_sessions')
      .update({
        is_active: false,
        revoked_at: nowIso,
        revoke_reason: 'expired',
        updated_at: nowIso,
      })
      .eq('id', row.id)
      .eq('is_active', true);

    return {
      ok: false,
      valid: false,
      status: 'expired',
      revokeReason: 'expired',
      message: 'Masa berlaku sesi pada perangkat ini telah berakhir. Silakan masuk kembali.',
    };
  }

  const lastActiveMs = new Date(row.last_active_at).getTime();
  const shouldTouchTime = !Number.isFinite(lastActiveMs) || nowMs - lastActiveMs >= HEARTBEAT_WRITE_THROTTLE_MS;
  const branchChanged = Boolean(params.branchId && params.branchId !== row.branch_id);

  if (shouldTouchTime || branchChanged) {
    const nowIso = new Date(nowMs).toISOString();
    const patch: Record<string, unknown> = {
      last_active_at: nowIso,
      updated_at: nowIso,
    };
    if (branchChanged && params.branchId) {
      patch.branch_id = params.branchId;
    }
    const cleanIp = sanitizeOptionalText(params.ipAddress, 64);
    if (cleanIp) {
      patch.ip_address = cleanIp;
    }
    await adminClient
      .from('user_device_sessions')
      .update(patch)
      .eq('id', row.id)
      .eq('user_id', params.userId);
  }

  return {
    ok: true,
    valid: true,
    status: 'active',
    expiresAt: row.expires_at,
    rememberDevice: Boolean(row.remember_device),
  };
}

export async function listUserDeviceSessions(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    userId: string;
    currentSessionId: string | null;
  }
): Promise<
  | { ok: true; schemaNotReady: false; devices: LinkedDeviceSession[] }
  | { ok: true; schemaNotReady: true; devices: LinkedDeviceSession[] }
  | { ok: false; schemaNotReady: false; error: string }
> {
  const nowIso = new Date().toISOString();

  // Auto-tandai sesi milik user ini yang sudah lewat expires_at
  const { error: expireErr } = await adminClient
    .from('user_device_sessions')
    .update({
      is_active: false,
      revoked_at: nowIso,
      revoke_reason: 'expired',
      updated_at: nowIso,
    })
    .eq('tenant_id', params.tenantId)
    .eq('user_id', params.userId)
    .eq('is_active', true)
    .lte('expires_at', nowIso);

  if (expireErr) {
    if (isMissingDeviceSessionsTableError(expireErr)) {
      return { ok: true, schemaNotReady: true, devices: [] };
    }
    return { ok: false, schemaNotReady: false, error: expireErr.message };
  }

  const historyCutoffIso = new Date(Date.now() - REVOKED_HISTORY_WINDOW_MS).toISOString();

  const { data: rows, error: listErr } = await adminClient
    .from('user_device_sessions')
    .select(SAFE_DEVICE_SELECT)
    .eq('tenant_id', params.tenantId)
    .eq('user_id', params.userId)
    .or(`is_active.eq.true,revoked_at.gte.${historyCutoffIso}`)
    .order('is_active', { ascending: false })
    .order('last_active_at', { ascending: false })
    .limit(50);

  if (listErr) {
    if (isMissingDeviceSessionsTableError(listErr)) {
      return { ok: true, schemaNotReady: true, devices: [] };
    }
    return { ok: false, schemaNotReady: false, error: listErr.message };
  }

  const typedRows = (Array.isArray(rows) ? rows : []) as unknown as RawDeviceSessionRow[];

  // Muat nama cabang untuk memperkaya tampilan perangkat (non-fatal bila kosong)
  const branchIds = Array.from(
    new Set(typedRows.map((r) => r.branch_id).filter((id): id is string => Boolean(id)))
  );
  const branchNameMap = new Map<string, string>();
  if (branchIds.length > 0) {
    const { data: branchRows } = await adminClient
      .from('branches')
      .select('id, name')
      .eq('tenant_id', params.tenantId)
      .in('id', branchIds);
    if (Array.isArray(branchRows)) {
      for (const b of branchRows) {
        if (b && typeof b.id === 'string' && typeof b.name === 'string') {
          branchNameMap.set(b.id, b.name);
        }
      }
    }
  }

  const safeCurrentId =
    params.currentSessionId && UUID_REGEX.test(params.currentSessionId)
      ? params.currentSessionId
      : null;

  const devices = typedRows.map((r) => mapRowToPublicSession(r, safeCurrentId, branchNameMap));
  return { ok: true, schemaNotReady: false, devices };
}

export async function renameUserDeviceSession(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    userId: string;
    sessionId: string;
    deviceLabel: string | null;
  }
): Promise<
  | { ok: true; deviceLabel: string | null }
  | { ok: false; status: number; schemaNotReady?: boolean; error: string }
> {
  if (!UUID_REGEX.test(params.sessionId)) {
    return { ok: false, status: 400, error: 'ID sesi perangkat tidak valid.' };
  }

  const cleanLabel = sanitizeDeviceLabel(params.deviceLabel);
  const nowIso = new Date().toISOString();

  const { data: updated, error } = await adminClient
    .from('user_device_sessions')
    .update({
      device_label: cleanLabel,
      updated_at: nowIso,
    })
    .eq('id', params.sessionId)
    .eq('tenant_id', params.tenantId)
    .eq('user_id', params.userId)
    .eq('is_active', true)
    .select('id, device_label')
    .maybeSingle();

  if (error) {
    if (isMissingDeviceSessionsTableError(error)) {
      return {
        ok: false,
        status: 503,
        schemaNotReady: true,
        error: 'Tabel user_device_sessions belum dimigrasi di database.',
      };
    }
    return { ok: false, status: 500, error: error.message };
  }

  if (!updated) {
    return { ok: false, status: 404, error: 'Perangkat aktif tidak ditemukan pada akun Anda.' };
  }

  return { ok: true, deviceLabel: updated.device_label || null };
}

export async function revokeSingleUserDeviceSession(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    userId: string;
    sessionId: string;
  }
): Promise<
  | { ok: true; revoked: boolean }
  | { ok: false; status: number; schemaNotReady?: boolean; error: string }
> {
  if (!UUID_REGEX.test(params.sessionId)) {
    return { ok: false, status: 400, error: 'ID sesi perangkat tidak valid.' };
  }

  const nowIso = new Date().toISOString();
  const { data: updated, error } = await adminClient
    .from('user_device_sessions')
    .update({
      is_active: false,
      revoked_at: nowIso,
      revoked_by: params.userId,
      revoke_reason: 'remote_revoke',
      updated_at: nowIso,
    })
    .eq('id', params.sessionId)
    .eq('tenant_id', params.tenantId)
    .eq('user_id', params.userId)
    .eq('is_active', true)
    .select('id')
    .maybeSingle();

  if (error) {
    if (isMissingDeviceSessionsTableError(error)) {
      return {
        ok: false,
        status: 503,
        schemaNotReady: true,
        error: 'Tabel user_device_sessions belum dimigrasi di database.',
      };
    }
    return { ok: false, status: 500, error: error.message };
  }

  if (!updated) {
    return { ok: false, status: 404, error: 'Sesi perangkat aktif tidak ditemukan atau sudah dicabut.' };
  }

  return { ok: true, revoked: true };
}

export async function revokeOtherUserDeviceSessions(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    userId: string;
    currentSessionId: string | null;
    callerAccessToken: string;
  }
): Promise<
  | { ok: true; revokedCount: number; authOthersSignedOut: boolean }
  | { ok: false; status: number; schemaNotReady?: boolean; error: string }
> {
  const nowIso = new Date().toISOString();
  let query = adminClient
    .from('user_device_sessions')
    .update({
      is_active: false,
      revoked_at: nowIso,
      revoked_by: params.userId,
      revoke_reason: 'revoke_others',
      updated_at: nowIso,
    })
    .eq('tenant_id', params.tenantId)
    .eq('user_id', params.userId)
    .eq('is_active', true);

  if (params.currentSessionId && UUID_REGEX.test(params.currentSessionId)) {
    query = query.neq('id', params.currentSessionId);
  }

  const { data: revokedRows, error } = await query.select('id');

  if (error) {
    if (isMissingDeviceSessionsTableError(error)) {
      return {
        ok: false,
        status: 503,
        schemaNotReady: true,
        error: 'Tabel user_device_sessions belum dimigrasi di database.',
      };
    }
    return { ok: false, status: 500, error: error.message };
  }

  let authOthersSignedOut = false;
  if (params.callerAccessToken) {
    try {
      const { error: signOutErr } = await adminClient.auth.admin.signOut(
        params.callerAccessToken,
        'others'
      );
      authOthersSignedOut = !signOutErr;
    } catch {
      authOthersSignedOut = false;
    }
  }

  return {
    ok: true,
    revokedCount: Array.isArray(revokedRows) ? revokedRows.length : 0,
    authOthersSignedOut,
  };
}

export async function revokeCurrentUserDeviceSession(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    userId: string;
    sessionId: string | null;
    deviceToken: string | null;
  }
): Promise<{ ok: true; schemaNotReady?: boolean }> {
  const nowIso = new Date().toISOString();
  const hasValidId = Boolean(params.sessionId && UUID_REGEX.test(params.sessionId));
  const hasValidToken = Boolean(params.deviceToken && TOKEN_HEX_REGEX.test(params.deviceToken));

  if (!hasValidId && !hasValidToken) {
    return { ok: true };
  }

  let query = adminClient
    .from('user_device_sessions')
    .update({
      is_active: false,
      revoked_at: nowIso,
      revoked_by: params.userId,
      revoke_reason: 'user_logout',
      updated_at: nowIso,
    })
    .eq('tenant_id', params.tenantId)
    .eq('user_id', params.userId)
    .eq('is_active', true);

  if (hasValidId && params.sessionId) {
    query = query.eq('id', params.sessionId);
  } else if (hasValidToken && params.deviceToken) {
    query = query.eq('session_token_hash', hashDeviceToken(params.deviceToken));
  }

  const { error } = await query;
  if (error && isMissingDeviceSessionsTableError(error)) {
    return { ok: true, schemaNotReady: true };
  }
  return { ok: true };
}

export async function revokeAllDeviceSessionsForUser(
  adminClient: SupabaseClient,
  params: {
    targetUserId: string;
    actorUserId: string | null;
    reason: DeviceRevokeReason;
    exceptSessionId?: string | null;
  }
): Promise<void> {
  if (!UUID_REGEX.test(params.targetUserId)) return;
  try {
    const nowIso = new Date().toISOString();
    let query = adminClient
      .from('user_device_sessions')
      .update({
        is_active: false,
        revoked_at: nowIso,
        revoked_by: params.actorUserId && UUID_REGEX.test(params.actorUserId) ? params.actorUserId : null,
        revoke_reason: params.reason,
        updated_at: nowIso,
      })
      .eq('user_id', params.targetUserId)
      .eq('is_active', true);

    if (params.exceptSessionId && UUID_REGEX.test(params.exceptSessionId)) {
      query = query.neq('id', params.exceptSessionId);
    }

    const { error } = await query;
    if (error && !isMissingDeviceSessionsTableError(error)) {
      console.warn('[LinkedDevices] Gagal mencabut sesi perangkat saat update keamanan:', error.message);
    }
  } catch (err) {
    console.warn('[LinkedDevices] Exception saat mencabut sesi perangkat:', err);
  }
}
