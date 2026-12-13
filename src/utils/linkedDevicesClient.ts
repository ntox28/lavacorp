import type { LinkedDeviceSession } from '../../types';
import {
  getOrCreateClientDeviceId,
  getStoredDeviceSession,
  isDeveloperPortalContext,
  saveStoredDeviceSession,
  type StoredDeviceSession,
} from './authStorageAdapter';
import { detectCurrentDeviceProfile } from './deviceDetection';

const DEFAULT_TIMEOUT_MS = 8000;
const LOGOUT_TIMEOUT_MS = 1800;

export interface RegisterDeviceResult {
  ok: boolean;
  schemaNotReady?: boolean;
  storedSession?: StoredDeviceSession | null;
  error?: string;
}

export type HeartbeatOutcome =
  | { status: 'valid'; schemaNotReady?: boolean; expiresAt?: string; rememberDevice?: boolean }
  | { status: 'revoked'; message: string; revokeReason?: string | null }
  | { status: 'expired'; message: string; revokeReason?: string | null }
  | { status: 'missing_local' }
  | { status: 'transient_error'; message: string };

export interface FetchLinkedDevicesResult {
  ok: boolean;
  schemaNotReady?: boolean;
  devices: LinkedDeviceSession[];
  error?: string;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export function getCurrentDeviceSessionHeader(): Record<string, string> {
  const stored = getStoredDeviceSession();
  if (!stored?.sessionId) return {};
  return { 'X-Device-Session-Id': stored.sessionId };
}

export async function registerCurrentDeviceSession(params: {
  accessToken: string;
  userId: string;
  rememberDevice: boolean;
  branchId?: string | null;
  deviceLabel?: string | null;
}): Promise<RegisterDeviceResult> {
  if (isDeveloperPortalContext()) {
    return { ok: true, schemaNotReady: false, storedSession: null };
  }
  if (!params.accessToken) {
    return { ok: false, error: 'Token sesi belum tersedia.' };
  }

  const profile = detectCurrentDeviceProfile();
  const clientDeviceId = getOrCreateClientDeviceId();

  try {
    const res = await fetchWithTimeout('/api/devices/register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({
        clientDeviceId,
        platformType: profile.platformType,
        appPackage: profile.appPackage,
        browserName: profile.browserName,
        osName: profile.osName,
        userAgent: profile.userAgent,
        deviceLabel: params.deviceLabel || null,
        rememberDevice: Boolean(params.rememberDevice),
        branchId: params.branchId || null,
      }),
    });

    const data = await res.json().catch(() => null);
    if (data?.schemaNotReady) {
      return { ok: true, schemaNotReady: true, storedSession: null };
    }

    if (!res.ok || !data?.ok || !data?.session?.id || !data?.deviceToken) {
      return {
        ok: false,
        error: data?.error || 'Gagal mencatat sesi perangkat.',
      };
    }

    const stored: StoredDeviceSession = {
      sessionId: String(data.session.id),
      token: String(data.deviceToken),
      expiresAt: String(data.session.expiresAt || ''),
      userId: params.userId,
      rememberDevice: Boolean(data.session.rememberDevice),
    };
    saveStoredDeviceSession(stored);

    return {
      ok: true,
      schemaNotReady: false,
      storedSession: stored,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Koneksi gagal saat mendaftarkan perangkat.',
    };
  }
}

export async function sendDeviceHeartbeat(params: {
  accessToken: string;
  userId: string;
  branchId?: string | null;
}): Promise<HeartbeatOutcome> {
  if (isDeveloperPortalContext()) {
    return { status: 'valid' };
  }
  const stored = getStoredDeviceSession();
  if (!stored || stored.userId !== params.userId) {
    return { status: 'missing_local' };
  }
  if (!params.accessToken) {
    return { status: 'transient_error', message: 'Token belum tersedia.' };
  }

  try {
    const res = await fetchWithTimeout('/api/devices/heartbeat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.accessToken}`,
        'X-Device-Session-Id': stored.sessionId,
        'X-Device-Token': stored.token,
      },
      body: JSON.stringify({
        sessionId: stored.sessionId,
        deviceToken: stored.token,
        branchId: params.branchId || null,
      }),
    });

    const data = await res.json().catch(() => null);

    if (res.status === 401 && data?.code) {
      if (data.code === 'DEVICE_SESSION_EXPIRED') {
        return {
          status: 'expired',
          revokeReason: data.revokeReason || 'expired',
          message:
            data.error ||
            'Masa berlaku sesi login di perangkat ini telah berakhir. Silakan masuk kembali.',
        };
      }
      if (data.code === 'DEVICE_SESSION_REVOKED' || data.code === 'DEVICE_SESSION_INVALID') {
        return {
          status: 'revoked',
          revokeReason: data.revokeReason || null,
          message:
            data.error ||
            'Sesi perangkat ini telah diputuskan dari perangkat lain atau karena perubahan password. Silakan masuk kembali.',
        };
      }
    }

    if (!res.ok) {
      return {
        status: 'transient_error',
        message: data?.error || `HTTP ${res.status}`,
      };
    }

    if (data?.schemaNotReady) {
      return { status: 'valid', schemaNotReady: true };
    }

    if (typeof data?.expiresAt === 'string' && data.expiresAt && data.expiresAt !== stored.expiresAt) {
      saveStoredDeviceSession({
        ...stored,
        expiresAt: data.expiresAt,
        rememberDevice:
          typeof data.rememberDevice === 'boolean' ? data.rememberDevice : stored.rememberDevice,
      });
    }

    return {
      status: 'valid',
      schemaNotReady: false,
      expiresAt: data?.expiresAt,
      rememberDevice: data?.rememberDevice,
    };
  } catch (err: unknown) {
    return {
      status: 'transient_error',
      message: err instanceof Error ? err.message : 'Gangguan jaringan sementara.',
    };
  }
}

export async function fetchLinkedDevices(accessToken: string): Promise<FetchLinkedDevicesResult> {
  if (!accessToken) {
    return { ok: false, devices: [], error: 'Sesi login belum tersedia.' };
  }
  const stored = getStoredDeviceSession();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
  };
  if (stored?.sessionId) {
    headers['X-Device-Session-Id'] = stored.sessionId;
  }

  try {
    const res = await fetchWithTimeout('/api/devices', {
      method: 'GET',
      headers,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        devices: [],
        error: data?.error || 'Gagal memuat daftar perangkat tertaut.',
      };
    }
    return {
      ok: true,
      schemaNotReady: Boolean(data.schemaNotReady),
      devices: Array.isArray(data.devices) ? (data.devices as LinkedDeviceSession[]) : [],
    };
  } catch (err: unknown) {
    return {
      ok: false,
      devices: [],
      error: err instanceof Error ? err.message : 'Tidak dapat terhubung ke server.',
    };
  }
}

export async function renameLinkedDevice(
  accessToken: string,
  sessionId: string,
  deviceLabel: string
): Promise<{ ok: boolean; deviceLabel?: string | null; error?: string }> {
  try {
    const res = await fetchWithTimeout(`/api/devices/${encodeURIComponent(sessionId)}/label`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ deviceLabel }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'Gagal menyimpan nama perangkat.' };
    }
    return { ok: true, deviceLabel: data.deviceLabel ?? null };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Koneksi gagal.' };
  }
}

export async function revokeLinkedDevice(
  accessToken: string,
  sessionId: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetchWithTimeout(`/api/devices/${encodeURIComponent(sessionId)}/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'Gagal memutuskan perangkat.' };
    }
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Koneksi gagal.' };
  }
}

export async function revokeOtherLinkedDevices(
  accessToken: string
): Promise<{ ok: boolean; revokedCount?: number; error?: string }> {
  const stored = getStoredDeviceSession();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessToken}`,
  };
  if (stored?.sessionId) {
    headers['X-Device-Session-Id'] = stored.sessionId;
  }

  try {
    const res = await fetchWithTimeout('/api/devices/revoke-others', {
      method: 'POST',
      headers,
      body: JSON.stringify({ currentSessionId: stored?.sessionId || null }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'Gagal mengeluarkan semua perangkat lain.' };
    }
    return { ok: true, revokedCount: Number(data.revokedCount || 0) };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Koneksi gagal.' };
  }
}

export async function revokeCurrentDeviceSession(accessToken: string | null): Promise<void> {
  if (isDeveloperPortalContext() || !accessToken) return;
  const stored = getStoredDeviceSession();
  if (!stored) return;

  try {
    await fetchWithTimeout(
      '/api/devices/revoke-current',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          'X-Device-Session-Id': stored.sessionId,
          'X-Device-Token': stored.token,
        },
        body: JSON.stringify({
          sessionId: stored.sessionId,
          deviceToken: stored.token,
        }),
      },
      LOGOUT_TIMEOUT_MS
    );
  } catch {
    // Best-effort saat logout agar tombol Keluar tetap responsif
  }
}
