import type { MenuKey, MenuPermissions } from '../../types';

export const DEMO_STORAGE_PREFIX = 'pos_demo_v1_';
export const DEMO_SESSION_STORAGE_KEY = `${DEMO_STORAGE_PREFIX}session`;
export const DEMO_DB_STORAGE_KEY = `${DEMO_STORAGE_PREFIX}db`;
export const DEMO_FILES_STORAGE_KEY = `${DEMO_STORAGE_PREFIX}storage`;

export const DEMO_SESSION_DURATION_MS = 60 * 60 * 1000; // Tepat 60 menit (1 jam)
export const DEMO_TENANT_ID = 'demo-tenant-ujicepat-v1';
export const DEMO_USER_UUID = 'demo-user-ujicepat-0001';
export const DEMO_DEFAULT_STORE_NAME = 'Cetak Cepat Demo Studio';
export const DEMO_DEFAULT_OWNER_NAME = 'Pengguna Demo';

/**
 * Menu utama yang AKTIF dan boleh diakses pada mode Uji Cepat Demo 1 Jam.
 */
export const DEMO_ALLOWED_MENUS: readonly MenuKey[] = [
  'dashboard',
  'sales',
  'production',
  'receivables',
  'expenses',
  'masterData',
  'settings',
] as const;

/**
 * Menu utama yang tetap ditampilkan namun TERKUNCI (disabled/teaser) di mode demo.
 */
export const DEMO_LOCKED_MENUS: readonly MenuKey[] = [
  'cashFlow',
  'ownerFinance',
  'printLayout',
  'purchases',
  'inventory',
  'payroll',
  'reports',
  'managementData',
] as const;

/**
 * Daftar lengkap permission (menu + sub-tab) yang AKTIF di mode demo.
 */
export const DEMO_ALLOWED_TABS: readonly string[] = [
  'dashboard/penjualan',
  'dashboard/produksi',
  'expenses/operational',
  'masterData/products',
  'masterData/categories',
  'masterData/finishings',
  'masterData/customers',
  'masterData/suppliers',
  'masterData/karyawan',
  'settings/storeInfo',
  'settings/paymentMethods',
  'settings/activityLogs',
] as const;

/**
 * Sub-tab di dalam menu aktif yang tetap ditampilkan tetapi DIKUNCI di mode demo.
 */
export const DEMO_LOCKED_TABS: readonly string[] = [
  'expenses/installments',
  'expenses/private',
  'settings/userManagement',
  'settings/notifications',
  'settings/linkedDevices',
] as const;

const ALLOWED_MENU_SET = new Set<string>(DEMO_ALLOWED_MENUS);
const ALLOWED_TAB_SET = new Set<string>(DEMO_ALLOWED_TABS);
const LOCKED_TAB_SET = new Set<string>(DEMO_LOCKED_TABS);

export const DEMO_ALLOWED_PERMISSIONS: readonly string[] = [
  ...DEMO_ALLOWED_MENUS,
  ...DEMO_ALLOWED_TABS,
];

export const DEMO_MENU_PERMISSIONS: MenuPermissions = {
  Admin: [...DEMO_ALLOWED_PERMISSIONS],
  Office: [...DEMO_ALLOWED_PERMISSIONS],
  Kasir: [...DEMO_ALLOWED_PERMISSIONS],
  Produksi: [...DEMO_ALLOWED_PERMISSIONS],
};

export interface DemoSessionRecord {
  email: string;
  password: string;
  userId: string;
  tenantId: string;
  ownerName: string;
  storeName: string;
  createdAt: number;
  expiresAt: number;
  isActive: boolean;
}

export interface DemoLoginValidationResult {
  ok: boolean;
  session?: DemoSessionRecord;
  expired?: boolean;
  error?: string;
}

const canUseBrowserStorage = (): boolean =>
  typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

const getRandomInt = (maxExclusive: number): number => {
  if (maxExclusive <= 0) return 0;
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] % maxExclusive;
  }
  return Math.floor(Math.random() * maxExclusive);
};

const randomFromAlphabet = (alphabet: string, length: number): string => {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[getRandomInt(alphabet.length)];
  }
  return out;
};

/**
 * Cek apakah menu utama diizinkan (aktif) di mode demo.
 */
export const isMenuAllowedInDemo = (menuKey: MenuKey | string): boolean => {
  return ALLOWED_MENU_SET.has(String(menuKey));
};

/**
 * Cek apakah menu utama termasuk daftar terkunci (teaser) di mode demo.
 */
export const isMenuLockedInDemo = (menuKey: MenuKey | string): boolean => {
  return !isMenuAllowedInDemo(menuKey);
};

/**
 * Cek apakah tab tertentu diizinkan di mode demo.
 * Mendukung format full key ('expenses/operational') maupun pasangan (menuKey, subTabKey).
 */
export const isTabAllowedInDemo = (tabKeyOrMenu: string, subTabKey?: string): boolean => {
  const fullKey = subTabKey ? `${tabKeyOrMenu}/${subTabKey}` : tabKeyOrMenu;
  if (LOCKED_TAB_SET.has(fullKey)) return false;
  if (ALLOWED_TAB_SET.has(fullKey)) return true;

  const [menuPart] = fullKey.split('/');
  if (!isMenuAllowedInDemo(menuPart)) return false;

  // Untuk menu aktif yang tidak memiliki sub-tab khusus (mis. sales, production, receivables)
  if (!fullKey.includes('/')) {
    return true;
  }
  return false;
};

/**
 * Cek apakah sub-tab dikunci di mode demo.
 */
export const isTabLockedInDemo = (tabKeyOrMenu: string, subTabKey?: string): boolean => {
  return !isTabAllowedInDemo(tabKeyOrMenu, subTabKey);
};

/**
 * Menghapus seluruh key localStorage & sessionStorage ber-prefix pos_demo_v1_*.
 */
export const clearAllDemoStorage = (): void => {
  if (typeof window === 'undefined') return;

  const purgeStorage = (storage: Storage | undefined) => {
    if (!storage) return;
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith(DEMO_STORAGE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => {
      try {
        storage.removeItem(key);
      } catch {
        // abaikan error storage
      }
    });
  };

  try {
    purgeStorage(window.localStorage);
  } catch {
    // abaikan error localStorage
  }

  try {
    purgeStorage(window.sessionStorage);
  } catch {
    // abaikan error sessionStorage
  }
};

const saveDemoSessionRecord = (record: DemoSessionRecord): void => {
  if (!canUseBrowserStorage()) return;
  try {
    window.localStorage.setItem(DEMO_SESSION_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // abaikan quota error
  }
};

const readRawDemoSession = (): DemoSessionRecord | null => {
  if (!canUseBrowserStorage()) return null;
  try {
    const raw = window.localStorage.getItem(DEMO_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DemoSessionRecord>;
    if (
      !parsed ||
      typeof parsed.email !== 'string' ||
      typeof parsed.password !== 'string' ||
      typeof parsed.expiresAt !== 'number' ||
      typeof parsed.createdAt !== 'number'
    ) {
      return null;
    }
    return {
      email: parsed.email,
      password: parsed.password,
      userId: parsed.userId || DEMO_USER_UUID,
      tenantId: parsed.tenantId || DEMO_TENANT_ID,
      ownerName: parsed.ownerName || DEMO_DEFAULT_OWNER_NAME,
      storeName: parsed.storeName || DEMO_DEFAULT_STORE_NAME,
      createdAt: parsed.createdAt,
      expiresAt: parsed.expiresAt,
      isActive: Boolean(parsed.isActive),
    };
  } catch {
    return null;
  }
};

export const isDemoSessionExpired = (
  session: DemoSessionRecord | null | undefined,
  nowMs: number = Date.now()
): boolean => {
  if (!session) return true;
  return nowMs >= session.expiresAt;
};

/**
 * Mengambil sesi demo saat ini. Jika sudah melewati batas 1 jam,
 * otomatis membersihkan seluruh data demo di browser dan mengembalikan null.
 */
export const getDemoSession = (): DemoSessionRecord | null => {
  const session = readRawDemoSession();
  if (!session) return null;
  if (isDemoSessionExpired(session)) {
    clearAllDemoStorage();
    return null;
  }
  return session;
};

export const isDemoSessionActive = (): boolean => {
  const session = getDemoSession();
  return Boolean(session && session.isActive);
};

export const getDemoRemainingMs = (
  session?: DemoSessionRecord | null,
  nowMs: number = Date.now()
): number => {
  const target = session === undefined ? getDemoSession() : session;
  if (!target) return 0;
  return Math.max(0, target.expiresAt - nowMs);
};

export const formatDemoRemainingTime = (remainingMs: number): string => {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

/**
 * Menghasilkan kredensial demo acak baru (email unik & password acak) berlaku tepat 1 jam.
 * Otomatis membersihkan sisa data demo lama agar sesi baru selalu bersih.
 */
export const generateDemoCredentials = (options?: {
  storeName?: string;
  ownerName?: string;
  activateImmediately?: boolean;
}): DemoSessionRecord => {
  clearAllDemoStorage();

  const emailLetters = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const passChars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const suffix = `${randomFromAlphabet(emailLetters, 3)}${randomFromAlphabet(digits, 4)}`;
  const email = `demo.${suffix}@ujicepat.demo`;
  const password = `DEMO-${randomFromAlphabet(passChars, 4)}-${randomFromAlphabet(passChars, 4)}`;

  const now = Date.now();
  const record: DemoSessionRecord = {
    email,
    password,
    userId: `${DEMO_USER_UUID}-${suffix}`,
    tenantId: DEMO_TENANT_ID,
    ownerName: options?.ownerName?.trim() || DEMO_DEFAULT_OWNER_NAME,
    storeName: options?.storeName?.trim() || DEMO_DEFAULT_STORE_NAME,
    createdAt: now,
    expiresAt: now + DEMO_SESSION_DURATION_MS,
    isActive: Boolean(options?.activateImmediately),
  };

  saveDemoSessionRecord(record);
  return record;
};

/**
 * Mengaktifkan sesi demo yang sudah dibuat (mis. saat user menekan "Masuk Demo Sekarang").
 */
export const activateDemoSession = (
  overrideSession?: DemoSessionRecord
): DemoSessionRecord | null => {
  const current = overrideSession ?? getDemoSession();
  if (!current || isDemoSessionExpired(current)) {
    clearAllDemoStorage();
    return null;
  }

  const activated: DemoSessionRecord = {
    ...current,
    isActive: true,
  };
  saveDemoSessionRecord(activated);
  return activated;
};

/**
 * Validasi login lokal menggunakan kredensial demo yang tersimpan di browser.
 */
export const validateDemoLogin = (
  email: string,
  password: string
): DemoLoginValidationResult => {
  const raw = readRawDemoSession();
  if (!raw) {
    return {
      ok: false,
      error: 'Belum ada kredensial demo aktif di browser ini. Buat akun uji cepat terlebih dahulu.',
    };
  }

  if (isDemoSessionExpired(raw)) {
    clearAllDemoStorage();
    return {
      ok: false,
      expired: true,
      error: 'Masa berlaku akun demo 1 jam telah habis. Silakan buat kredensial uji cepat baru.',
    };
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail !== raw.email.toLowerCase() || password !== raw.password) {
    return {
      ok: false,
      error: 'Email atau password akun demo tidak cocok.',
    };
  }

  const activeSession = activateDemoSession(raw);
  if (!activeSession) {
    return {
      ok: false,
      expired: true,
      error: 'Sesi demo telah kedaluwarsa.',
    };
  }

  return {
    ok: true,
    session: activeSession,
  };
};

/**
 * Mengakhiri sesi demo dan menghapus total seluruh data & kredensial lokal demo.
 */
export const endDemoSession = (): void => {
  clearAllDemoStorage();
};
