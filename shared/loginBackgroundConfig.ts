export type LoginBackgroundMode = 'single' | 'random';
export type LoginBackgroundSource = 'upload' | 'url';

export interface LoginBackgroundItem {
  id: string;
  url: string;
  label?: string;
  source: LoginBackgroundSource;
  storagePath?: string;
  mimeType?: string;
  sizeBytes?: number;
  isActive: boolean;
  createdAt?: string;
}

export interface LoginBackgroundConfig {
  mode: LoginBackgroundMode;
  selectedItemId?: string | null;
  items: LoginBackgroundItem[];
}

export const LOGIN_BACKGROUND_MAX_ITEMS = 6;
export const LOGIN_BACKGROUND_MAX_STATIC_RAW_BYTES = 8 * 1024 * 1024; // 8 MB
export const LOGIN_BACKGROUND_MAX_STATIC_FINAL_BYTES = 450 * 1024; // 450 KB
export const LOGIN_BACKGROUND_MAX_GIF_FINAL_BYTES = Math.round(1.5 * 1024 * 1024); // 1.5 MB
export const LOGIN_BACKGROUND_MAX_WIDTH_PX = 1600;
export const LOGIN_BACKGROUND_STORAGE_BUCKET = 'landing-assets';
export const LOGIN_BACKGROUND_STORAGE_PREFIX = 'login-backgrounds/';

export const DEFAULT_LOGIN_BACKGROUND_CONFIG: LoginBackgroundConfig = {
  mode: 'single',
  selectedItemId: null,
  items: [],
};

const SAFE_STORAGE_PATH_REGEX = /^login-backgrounds\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,140}$/;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export function isSafeLoginBackgroundStoragePath(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('..')) return false;
  return SAFE_STORAGE_PATH_REGEX.test(trimmed);
}

/**
 * Hanya mengizinkan URL HTTPS penuh atau path lokal statis yang diawali `/`.
 * Menolak protokol berbahaya (`javascript:`, `data:`, `blob:`, `http://`, `//`).
 */
export function isSafeLoginBackgroundUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) return false;

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('..') || trimmed.includes('\\')) {
      return false;
    }
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (!parsed.hostname) return false;
    return true;
  } catch {
    return false;
  }
}

function sanitizeLabel(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().slice(0, 80);
  return cleaned || undefined;
}

function sanitizeItemId(raw: unknown, fallbackIndex: number): string {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (cleaned) return cleaned;
  }
  return `bg_${fallbackIndex + 1}`;
}

/**
 * Sanitasi toleran untuk pembacaan konfigurasi dari database atau state klien.
 */
export function sanitizeLoginBackgroundConfig(raw: unknown): LoginBackgroundConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_LOGIN_BACKGROUND_CONFIG, items: [] };
  }

  const src = raw as Record<string, unknown>;
  const mode: LoginBackgroundMode = src.mode === 'random' ? 'random' : 'single';
  const rawItems = Array.isArray(src.items) ? src.items : [];

  const seenIds = new Set<string>();
  const items: LoginBackgroundItem[] = [];

  for (let i = 0; i < rawItems.length && items.length < LOGIN_BACKGROUND_MAX_ITEMS; i += 1) {
    const entry = rawItems[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const url = typeof obj.url === 'string' ? obj.url.trim() : '';
    if (!isSafeLoginBackgroundUrl(url)) continue;

    let id = sanitizeItemId(obj.id, i);
    if (seenIds.has(id)) {
      id = `${id}_${i + 1}`;
    }
    seenIds.add(id);

    const storagePath = isSafeLoginBackgroundStoragePath(obj.storagePath)
      ? obj.storagePath.trim()
      : undefined;
    const source: LoginBackgroundSource =
      obj.source === 'upload' || Boolean(storagePath) ? 'upload' : 'url';
    const mimeType =
      typeof obj.mimeType === 'string' && ALLOWED_MIME_TYPES.has(obj.mimeType.trim().toLowerCase())
        ? obj.mimeType.trim().toLowerCase()
        : undefined;
    const sizeBytes =
      typeof obj.sizeBytes === 'number' && Number.isFinite(obj.sizeBytes) && obj.sizeBytes >= 0
        ? Math.round(obj.sizeBytes)
        : undefined;
    const createdAt =
      typeof obj.createdAt === 'string' && obj.createdAt.trim()
        ? obj.createdAt.trim().slice(0, 40)
        : undefined;

    items.push({
      id,
      url,
      label: sanitizeLabel(obj.label),
      source,
      storagePath,
      mimeType,
      sizeBytes,
      isActive: obj.isActive !== false,
      createdAt,
    });
  }

  const rawSelectedId = typeof src.selectedItemId === 'string' ? src.selectedItemId.trim() : '';
  const selectedItemId =
    rawSelectedId && items.some((item) => item.id === rawSelectedId)
      ? rawSelectedId
      : items.find((item) => item.isActive)?.id || items[0]?.id || null;

  return {
    mode,
    selectedItemId,
    items,
  };
}

/**
 * Validasi ketat untuk payload yang dikirim ke backend Express sebelum disimpan.
 */
export function validateLoginBackgroundConfigPayload(
  raw: unknown
): { ok: true; value: LoginBackgroundConfig } | { ok: false; error: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: { ...DEFAULT_LOGIN_BACKGROUND_CONFIG, items: [] } };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Format pengaturan latar belakang login tidak valid.' };
  }

  const src = raw as Record<string, unknown>;
  if (src.mode !== 'single' && src.mode !== 'random') {
    return { ok: false, error: 'Mode tampilan latar belakang harus Tunggal atau Acak.' };
  }
  if (!Array.isArray(src.items)) {
    return { ok: false, error: 'Daftar latar belakang harus berupa array.' };
  }
  if (src.items.length > LOGIN_BACKGROUND_MAX_ITEMS) {
    return {
      ok: false,
      error: `Jumlah latar belakang maksimal ${LOGIN_BACKGROUND_MAX_ITEMS} item.`,
    };
  }

  const seenIds = new Set<string>();
  const cleanedItems: LoginBackgroundItem[] = [];

  for (let i = 0; i < src.items.length; i += 1) {
    const entry = src.items[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, error: `Data latar belakang urutan ke-${i + 1} tidak valid.` };
    }
    const obj = entry as Record<string, unknown>;
    const url = typeof obj.url === 'string' ? obj.url.trim() : '';
    if (!isSafeLoginBackgroundUrl(url)) {
      return {
        ok: false,
        error: `Tautan latar belakang urutan ke-${i + 1} tidak valid. Gunakan tautan https:// atau jalur aset lokal diawali /.`,
      };
    }

    if (
      obj.storagePath !== undefined &&
      obj.storagePath !== null &&
      obj.storagePath !== '' &&
      !isSafeLoginBackgroundStoragePath(obj.storagePath)
    ) {
      return {
        ok: false,
        error: `Jalur file unggahan pada urutan ke-${i + 1} tidak valid.`,
      };
    }

    const id = sanitizeItemId(obj.id, i);
    if (seenIds.has(id)) {
      return { ok: false, error: 'Terdapat ID latar belakang ganda dalam daftar.' };
    }
    seenIds.add(id);

    const storagePath = isSafeLoginBackgroundStoragePath(obj.storagePath)
      ? obj.storagePath.trim()
      : undefined;
    const source: LoginBackgroundSource =
      obj.source === 'upload' || Boolean(storagePath) ? 'upload' : 'url';
    const mimeType =
      typeof obj.mimeType === 'string' && ALLOWED_MIME_TYPES.has(obj.mimeType.trim().toLowerCase())
        ? obj.mimeType.trim().toLowerCase()
        : undefined;
    const sizeBytes =
      typeof obj.sizeBytes === 'number' && Number.isFinite(obj.sizeBytes) && obj.sizeBytes >= 0
        ? Math.round(obj.sizeBytes)
        : undefined;
    const createdAt =
      typeof obj.createdAt === 'string' && obj.createdAt.trim()
        ? obj.createdAt.trim().slice(0, 40)
        : new Date().toISOString();

    cleanedItems.push({
      id,
      url,
      label: sanitizeLabel(obj.label),
      source,
      storagePath,
      mimeType,
      sizeBytes,
      isActive: Boolean(obj.isActive),
      createdAt,
    });
  }

  const rawSelectedId =
    typeof src.selectedItemId === 'string' && src.selectedItemId.trim()
      ? src.selectedItemId.trim()
      : null;

  const selectedItemId =
    rawSelectedId && cleanedItems.some((item) => item.id === rawSelectedId)
      ? rawSelectedId
      : cleanedItems.find((item) => item.isActive)?.id || cleanedItems[0]?.id || null;

  return {
    ok: true,
    value: {
      mode: src.mode,
      selectedItemId,
      items: cleanedItems,
    },
  };
}
