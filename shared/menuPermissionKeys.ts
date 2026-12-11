export const ALL_MENU_PERMISSION_KEYS: readonly string[] = [
  'dashboard',
  'dashboard/penjualan',
  'dashboard/produksi',
  'ownerFinance',
  'ownerFinance/overview',
  'ownerFinance/analytics',
  'ownerFinance/summary',
  'ownerFinance/closing',
  'ownerFinance/assetsDebts',
  'ownerFinance/transactions',
  'sales',
  'production',
  'receivables',
  'expenses',
  'expenses/operational',
  'expenses/installments',
  'expenses/private',
  'purchases',
  'printLayout',
  'inventory',
  'payroll',
  'payroll/attendance',
  'payroll/summary',
  'masterData',
  'masterData/products',
  'masterData/categories',
  'masterData/finishings',
  'masterData/customers',
  'masterData/suppliers',
  'masterData/karyawan',
  'managementData',
  'managementData/penjualan',
  'managementData/produk',
  'managementData/stok',
  'managementData/kategori',
  'managementData/finishing',
  'managementData/pelanggan',
  'managementData/supplier',
  'managementData/pengeluaran',
  'managementData/karyawan',
  'managementData/gaji',
  'cashFlow',
  'reports',
  'reports/finalRecap',
  'reports/profitAndLoss',
  'reports/sales',
  'reports/categorySales',
  'reports/receivables',
  'reports/inventory',
  'reports/assetsDebts',
  'reports/dataPenjualanLama',
  'reports/dataPiutangLama',
  'settings',
  'settings/storeInfo',
  'settings/paymentMethods',
  'settings/userManagement',
  'settings/notifications',
  'settings/activityLogs',
] as const;

export type SeededMenuPermissions = {
  Kasir: string[];
  Office: string[];
  Produksi: string[];
  Admin: string[];
};

export const createNewTenantMenuPermissions = (): SeededMenuPermissions => ({
  Kasir: [...ALL_MENU_PERMISSION_KEYS],
  Office: [...ALL_MENU_PERMISSION_KEYS],
  Produksi: [...ALL_MENU_PERMISSION_KEYS],
  Admin: [...ALL_MENU_PERMISSION_KEYS],
});

// Daftar menu utama workspace (MenuKey) yang dapat dikontrol oleh Super Admin per tenant
export const TENANT_CONTROLLABLE_MENU_KEYS = [
  'dashboard',
  'ownerFinance',
  'sales',
  'production',
  'receivables',
  'expenses',
  'purchases',
  'printLayout',
  'inventory',
  'payroll',
  'masterData',
  'managementData',
  'cashFlow',
  'reports',
  'allBranchesReport',
  'settings',
] as const;

export type TenantControllableMenuKey = (typeof TENANT_CONTROLLABLE_MENU_KEYS)[number];

export const TENANT_CONTROLLABLE_MENU_KEY_SET: ReadonlySet<string> = new Set<string>(
  TENANT_CONTROLLABLE_MENU_KEYS
);

// Menu kritis yang tidak boleh dinonaktifkan penuh agar tenant selalu bisa mengakses profil & langganan
export const PROTECTED_TENANT_MENU_KEYS: readonly TenantControllableMenuKey[] = ['settings'] as const;

export const PROTECTED_TENANT_MENU_KEY_SET: ReadonlySet<string> = new Set<string>(
  PROTECTED_TENANT_MENU_KEYS
);

export type TenantMenuOverridesMap = Partial<Record<TenantControllableMenuKey, boolean>>;

/**
 * Sanitasi aman nilai JSONB `menu_permissions_override` dari database atau state klien.
 * Hanya meloloskan key menu yang sah dengan nilai boolean dan tidak pernah mengizinkan
 * menu terproteksi (seperti `settings`) diset ke `false`.
 */
export const sanitizeTenantMenuOverrides = (raw: unknown): TenantMenuOverridesMap => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const source = raw as Record<string, unknown>;
  const cleaned: TenantMenuOverridesMap = {};
  for (const key of TENANT_CONTROLLABLE_MENU_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    const val = source[key];
    if (typeof val !== 'boolean') continue;
    if (val === false && PROTECTED_TENANT_MENU_KEY_SET.has(key)) continue;
    cleaned[key] = val;
  }
  return cleaned;
};

/**
 * Validasi ketat payload `menuOverrides` yang dikirim dari Panel Developer ke backend Express.
 */
export const validateTenantMenuOverridesPayload = (
  raw: unknown
): { ok: true; value: TenantMenuOverridesMap } | { ok: false; error: string } => {
  if (raw === null) {
    return { ok: true, value: {} };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Format menuOverrides tidak valid (harus berupa objek JSON).' };
  }

  const source = raw as Record<string, unknown>;
  const cleaned: TenantMenuOverridesMap = {};

  for (const key of Object.keys(source)) {
    if (!TENANT_CONTROLLABLE_MENU_KEY_SET.has(key)) {
      return { ok: false, error: `Key menu "${key}" tidak dikenali.` };
    }
    const val = source[key];
    if (val === null || val === undefined) {
      continue;
    }
    if (typeof val !== 'boolean') {
      return { ok: false, error: `Nilai izin untuk menu "${key}" harus berupa boolean.` };
    }
    if (val === false && PROTECTED_TENANT_MENU_KEY_SET.has(key)) {
      return {
        ok: false,
        error: 'Menu Pengaturan (settings) dilindungi dan tidak dapat dinonaktifkan agar tenant tetap dapat mengelola profil & langganan.',
      };
    }
    cleaned[key as TenantControllableMenuKey] = val;
  }

  return { ok: true, value: cleaned };
};

