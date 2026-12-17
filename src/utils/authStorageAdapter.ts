import type { SupportedStorage } from '@supabase/supabase-js';
import { isAdminHostname, isAppHostname } from '../../shared/platformDomainConfig';

export const REMEMBER_DEVICE_KEY = 'nalamedia_remember_device';
export const CLIENT_DEVICE_ID_KEY = 'nalamedia_device_id';
export const DEVICE_SESSION_KEY = 'nalamedia_device_session';
export const TWA_PACKAGE_CACHE_KEY = 'nalamedia_twa_package';
export const DEV_PORTAL_AUTH_STORAGE_KEY = 'nalamedia_dev_portal_auth';

export interface StoredDeviceSession {
  sessionId: string;
  token: string;
  expiresAt: string;
  userId: string;
  rememberDevice: boolean;
}

const memoryFallback = new Map<string, string>();
const devMemoryFallback = new Map<string, string>();
let memoryDeviceId: string | null = null;

function safeGetStorage(kind: 'local' | 'session'): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function safeRead(storage: Storage | null, key: string): string | null {
  if (!storage) return memoryFallback.get(key) ?? null;
  try {
    return storage.getItem(key);
  } catch {
    return memoryFallback.get(key) ?? null;
  }
}

function safeWrite(storage: Storage | null, key: string, value: string): void {
  if (!storage) {
    memoryFallback.set(key, value);
    return;
  }
  try {
    storage.setItem(key, value);
  } catch {
    memoryFallback.set(key, value);
  }
}

function safeRemove(storage: Storage | null, key: string): void {
  memoryFallback.delete(key);
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage quota/security errors
  }
}

function isDeveloperPortalAuthKey(key: string): boolean {
  return (
    key === DEV_PORTAL_AUTH_STORAGE_KEY ||
    key.startsWith(`${DEV_PORTAL_AUTH_STORAGE_KEY}-`)
  );
}

/**
 * Adapter storage khusus Developer Portal (`devSupabase`):
 * - Terisolasi penuh di `sessionStorage` saja (tidak pernah membaca/menulis `localStorage`).
 * - Menggunakan key namespace terpisah (`nalamedia_dev_portal_auth`) sehingga tidak pernah
 *   bertabrakan dengan token POS (`sb-*`), `nalamedia_device_session`, atau `nalamedia_device_id`.
 */
export const devAuthStorageAdapter: SupportedStorage = {
  getItem(key: string): string | null {
    const session = safeGetStorage('session');
    if (!session) return devMemoryFallback.get(key) ?? null;
    try {
      return session.getItem(key);
    } catch {
      return devMemoryFallback.get(key) ?? null;
    }
  },
  setItem(key: string, value: string): void {
    const session = safeGetStorage('session');
    if (!session) {
      devMemoryFallback.set(key, value);
      return;
    }
    try {
      session.setItem(key, value);
    } catch {
      devMemoryFallback.set(key, value);
    }
  },
  removeItem(key: string): void {
    devMemoryFallback.delete(key);
    const session = safeGetStorage('session');
    if (!session) return;
    try {
      session.removeItem(key);
    } catch {
      // Ignore storage access errors
    }
  },
};

function clearSupabaseAuthKeysFrom(storage: Storage | null): void {
  if (!storage) return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith('sb-') && !isDeveloperPortalAuthKey(key)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

function clearBranchKeysFrom(storage: Storage | null): void {
  if (!storage) return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith('active_branch_')) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Portal Developer (`admin.nalamedia.com` atau path `/dev`, `/dev/admin`, `/dev/...`)
 * selalu diisolasi ke `sessionStorage` tanpa pernah memakai persistent `localStorage`.
 */
export function isDeveloperPortalContext(): boolean {
  if (typeof window === 'undefined') return false;
  const hostname = (window.location.hostname || '').toLowerCase();
  const pathname = (window.location.pathname || '/').replace(/\/+$/, '') || '/';

  if (isAdminHostname(hostname)) {
    return true;
  }
  if (!isAppHostname(hostname)) {
    if (pathname === '/dev' || pathname === '/dev/admin' || pathname.startsWith('/dev/')) {
      return true;
    }
  }
  return false;
}

/**
 * Default OFF (`false`) demi keamanan perangkat bersama.
 * Di konteks Developer Portal selalu mengembalikan `false`.
 */
export function getRememberDevicePreference(): boolean {
  if (isDeveloperPortalContext()) return false;
  const local = safeGetStorage('local');
  const raw = safeRead(local, REMEMBER_DEVICE_KEY);
  return raw === '1';
}

/**
 * Mengatur preferensi "Ingat perangkat ini" sebelum proses login.
 * Membersihkan sisa token `sb-*` dan `nalamedia_device_session` di storage berlawanan
 * agar tidak ada sesi ganda atau kebocoran sesi setelah force close.
 */
export function setRememberDevicePreference(remember: boolean): void {
  const effectiveRemember = isDeveloperPortalContext() ? false : Boolean(remember);
  const local = safeGetStorage('local');
  const session = safeGetStorage('session');

  if (!isDeveloperPortalContext()) {
    safeWrite(local, REMEMBER_DEVICE_KEY, effectiveRemember ? '1' : '0');
  }

  if (effectiveRemember) {
    // Pindah ke localStorage → bersihkan jejak auth di sessionStorage
    clearSupabaseAuthKeysFrom(session);
    safeRemove(session, DEVICE_SESSION_KEY);
  } else {
    // Mode sementara (OFF) → pastikan localStorage bebas dari token auth persisten
    clearSupabaseAuthKeysFrom(local);
    safeRemove(local, DEVICE_SESSION_KEY);
    clearBranchKeysFrom(local);
  }
}

function getActiveAuthStorage(): Storage | null {
  if (isDeveloperPortalContext()) {
    return safeGetStorage('session');
  }
  return getRememberDevicePreference()
    ? safeGetStorage('local')
    : safeGetStorage('session');
}

/**
 * Adapter storage Supabase Auth yang dinamis:
 * - Developer Portal (`/dev/admin`, `admin.nalamedia.com`) -> selalu `sessionStorage`.
 * - Remember OFF -> hanya baca/tulis `sessionStorage` (force close langsung kembali ke Pintu 1).
 * - Remember ON -> baca/tulis `localStorage` agar sesi bertahan saat force close di Browser/PWA/Android TWA.
 */
export const authStorageAdapter: SupportedStorage = {
  getItem(key: string): string | null {
    const target = getActiveAuthStorage();
    return safeRead(target, key);
  },
  setItem(key: string, value: string): void {
    const target = getActiveAuthStorage();
    safeWrite(target, key, value);
  },
  removeItem(key: string): void {
    safeRemove(safeGetStorage('session'), key);
    safeRemove(safeGetStorage('local'), key);
  },
};

function generateFallbackUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Identifier stabil per perangkat/browser (non-sensitif) agar login ulang di perangkat yang sama
 * mewarisi label perangkat sebelumnya dan tidak menumpuk baris duplikat.
 */
export function getOrCreateClientDeviceId(): string {
  const local = safeGetStorage('local');
  const existing = safeRead(local, CLIENT_DEVICE_ID_KEY);
  if (existing && /^[a-zA-Z0-9._:-]{8,128}$/.test(existing)) {
    return existing;
  }
  if (memoryDeviceId) return memoryDeviceId;
  const created = generateFallbackUuid();
  memoryDeviceId = created;
  safeWrite(local, CLIENT_DEVICE_ID_KEY, created);
  return created;
}

export function getStoredDeviceSession(): StoredDeviceSession | null {
  const target = getActiveAuthStorage();
  const raw = safeRead(target, DEVICE_SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredDeviceSession>;
    if (
      typeof parsed.sessionId === 'string' &&
      typeof parsed.token === 'string' &&
      typeof parsed.expiresAt === 'string' &&
      typeof parsed.userId === 'string'
    ) {
      return {
        sessionId: parsed.sessionId,
        token: parsed.token,
        expiresAt: parsed.expiresAt,
        userId: parsed.userId,
        rememberDevice: Boolean(parsed.rememberDevice),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveStoredDeviceSession(session: StoredDeviceSession): void {
  const local = safeGetStorage('local');
  const sessionStore = safeGetStorage('session');
  const useLocal = !isDeveloperPortalContext() && session.rememberDevice;
  const serialized = JSON.stringify(session);

  if (useLocal) {
    safeWrite(local, DEVICE_SESSION_KEY, serialized);
    safeRemove(sessionStore, DEVICE_SESSION_KEY);
  } else {
    safeWrite(sessionStore, DEVICE_SESSION_KEY, serialized);
    safeRemove(local, DEVICE_SESSION_KEY);
  }
}

/**
 * Menghapus sesi autentikasi & sesi perangkat dari kedua storage (`sessionStorage` & `localStorage`),
 * TANPA menyentuh `nalamedia_device_id`, `pos_demo_v1_*`, atau data operasional lokal lainnya.
 */
export function clearDeviceAuthSession(): void {
  const local = safeGetStorage('local');
  const session = safeGetStorage('session');

  clearSupabaseAuthKeysFrom(session);
  clearSupabaseAuthKeysFrom(local);
  safeRemove(session, DEVICE_SESSION_KEY);
  safeRemove(local, DEVICE_SESSION_KEY);
  clearBranchKeysFrom(session);
  clearBranchKeysFrom(local);
  if (!isDeveloperPortalContext()) {
    safeWrite(local, REMEMBER_DEVICE_KEY, '0');
  }
}

/**
 * Membaca pilihan cabang aktif sesuai mode penyimpanan sesi saat ini.
 */
export function readSavedActiveBranch(tenantId: string): string | null {
  if (!tenantId) return null;
  const key = `active_branch_${tenantId}`;
  const target = getActiveAuthStorage();
  const primary = safeRead(target, key);
  if (primary !== null) return primary;
  // Fallback baca sessionStorage bila sebelumnya sempat tersimpan di sesi berjalan
  return safeRead(safeGetStorage('session'), key);
}

/**
 * Menyimpan pilihan cabang aktif ke storage sesi yang sesuai (localStorage bila remember ON, sessionStorage bila OFF).
 */
export function writeSavedActiveBranch(tenantId: string, branchId: string | null): void {
  if (!tenantId) return;
  const key = `active_branch_${tenantId}`;
  const local = safeGetStorage('local');
  const session = safeGetStorage('session');
  const useLocal = !isDeveloperPortalContext() && getRememberDevicePreference();

  if (!branchId) {
    safeRemove(session, key);
    safeRemove(local, key);
    return;
  }

  if (useLocal) {
    safeWrite(local, key, branchId);
    safeRemove(session, key);
  } else {
    safeWrite(session, key, branchId);
    safeRemove(local, key);
  }
}
