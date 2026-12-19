

import React, { Suspense, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import Sidebar from './components/Sidebar';
import Dashboard from './components/Dashboard';
import Sales from './components/Sales';
import Receivables, { type CashDrawerInitialAdjustmentResolution } from './components/Receivables';
import Expenses from './components/Expenses';
import MasterData from './components/MasterData';
import Management from './components/Management';
import Inventory from './components/Inventory';
import Production from './components/Production';
import Reports from './components/Reports';
import CashFlow from './components/CashFlow';
import Settings from './components/Settings';
import {
  isAddonsSnapshotFresh,
  type TenantAddonsSnapshotState,
} from './components/TenantAddonsHubPanel';
import Header from './components/Header';
import MobileNav from './components/MobileNav';
import QRScannerModal from './components/QRScannerModal';
import MyAccountModal, { type MyAccountModalTab } from './components/MyAccountModal';
import { useWakeLock } from './src/hooks/useWakeLock';
import {
  dispatchOperationalWebPushClient,
  syncExistingWebPushSubscription,
  unsubscribeWebPush,
} from './src/utils/webPushClient';
import Payroll from './components/Payroll';
import Login from './components/Login';
import TenantSelector from './components/TenantSelector';
import RegisterPage from './components/RegisterPage';
import PrintLayout from './components/PrintLayout';
import AllBranchesReport from './components/AllBranchesReport';
import OnlineStoreWorkspace from './components/OnlineStoreWorkspace';
import type { OnlineStoreOrderRecord } from './shared/onlineStoreTypes';
import { PublicOrderTrackingView } from './components/PublicOrderTrackingView';
const PublicOnlineStoreApp = React.lazy(() => import('./components/storefront/PublicOnlineStoreApp'));
import {
  INITIAL_WORKSPACE_PROGRESS,
  ModuleLazyLoadingCard,
  WorkspaceInitOverlay,
  WorkspaceSyncCard,
  type WorkspaceLoadProgress,
} from './components/WorkspaceLoadingState';
import {
  clearSelectedTenant,
  getStoredSelectedTenant,
  saveSelectedTenant,
  type SelectedTenant,
} from './src/utils/tenantSelection';
import {
  clearDeviceAuthSession,
  getRememberDevicePreference,
  getStoredDeviceSession,
  readSavedActiveBranch,
  writeSavedActiveBranch,
} from './src/utils/authStorageAdapter';
import { captureInitialPlatformSignals } from './src/utils/deviceDetection';
import {
  getCurrentDeviceSessionHeader,
  registerCurrentDeviceSession,
  revokeCurrentDeviceSession,
  sendDeviceHeartbeat,
} from './src/utils/linkedDevicesClient';
import {
  DEFAULT_TENANT_AI_SETTINGS,
  TENANT_AI_SETTINGS_APP_KEY,
  normalizeTenantAiSettings,
  type AddonCode,
  type EffectiveAddonAccess,
  type TenantAiSettings,
} from './shared/tenantAiTypes';
import {
  TENANT_AI_SETTINGS_EVENT,
  dispatchTenantAiSettingsChanged,
  readDemoTenantAiSettings,
  setCachedTenantAiSettings,
} from './src/utils/branchChatAi';

if (typeof window !== 'undefined') {
  captureInitialPlatformSignals();
}

const DeveloperPortal = React.lazy(() => import('./components/DeveloperPortal'));
import Purchases from './components/Purchases';
import OwnerFinance from './components/OwnerFinance';
import SuspendedDataExportPanel from './components/SuspendedDataExportPanel';
import {
  OWNER_HOLD_ACCOUNT_ID,
  OWNER_HOLD_ACCOUNT_NAME,
  CAPEX_EXPENSE_CATEGORY,
  computeStoreCashSnapshot,
  mergeServerCashSnapshot,
  validateCashOutAvailability,
  validateAccountTransferOut,
  formatInsufficientCashMessage,
  getLocalDateStr,
  type CashOutValidationInput,
  type ServerCashBalancesPayload,
} from './components/cashFlowUtils';
import { computeBankInstallmentSchedule } from './components/bankInstallmentUtils';
import {
  resolveEffectivePreviousOutflow,
  validateReceivablePaymentsBalanceImpact,
  validateSetorLogEditBalanceImpact,
  validateCashTransferEditBalanceImpact,
} from './components/financialPeriodGuard';
import { DEFAULT_FINISHING_SPACE_RULES } from './components/printLayoutUtils';
import {
  type CustomerBulkImportProgress,
  type CustomerBulkImportResult,
  type CustomerBulkInsertInput,
  type CustomerBulkUpdateInput,
} from './components/customerImportExportUtils';
import { supabase as prodSupabase, isSupabaseConfigured } from './supabaseClient';
import { demoSupabase, resetDemoDatabase } from './src/demo/demoSupabaseAdapter';
import {
  DEMO_MENU_PERMISSIONS,
  activateDemoSession,
  clearAllDemoStorage,
  endDemoSession,
  formatDemoRemainingTime,
  generateDemoCredentials,
  getDemoRemainingMs,
  getDemoSession,
  isDemoSessionActive,
} from './src/demo/demoSessionManager';
import { isMenuAllowed, isMenuHiddenByDeveloper, isTabAllowed } from './src/utils/planAccess';
import { sanitizeTenantMenuOverrides } from './shared/menuPermissionKeys';
import { applyThemeToDocument, DEFAULT_THEME_SETTINGS } from './components/themeUtils';
import {
  DEFAULT_PLATFORM_ACCENT_COLOR,
  isValidLoginHexColor,
} from './shared/loginBackgroundConfig';
import {
  DEFAULT_LOGIN_TOPBAR_CONFIG,
  DEFAULT_PLATFORM_APP_NAME,
  DEFAULT_PLATFORM_SHORT_NAME,
  DEFAULT_PLATFORM_SLOGAN,
  resolvePlatformAssetMimeType,
  resolvePlatformAssetUrl,
  resolvePlatformPageTitle,
  resolvePlatformShortName,
  resolvePlatformTagline,
  sanitizeLoginTopbarConfig,
  sanitizePlatformBrandingAssets,
} from './shared/platformBrandingConfig';
import {
  isAdminHostname,
  isAppHostname,
  isOrderHostname,
  sanitizePlatformDomainConfig,
  setRuntimePlatformDomains,
} from './shared/platformDomainConfig';
import {
  buildWorkspaceCacheKey,
  clearWorkspaceSessionCache,
  getWorkspaceSessionCache,
  invalidateWorkspaceBranchCache,
  invalidateWorkspaceCacheByPrefix,
  setWorkspaceSessionCache,
} from './src/utils/workspaceSessionCache';
import {
  DEFAULT_STARTUP_WINDOW_DAYS,
  fetchRowsByIdsChunked,
  getMonthRangeYmd,
  isMissingRpcOrBranchColumnError,
  isValidYmd,
  mergeUniqueRecordsById,
  resolveEffectiveCutoffYmd,
  sanitizePostgrestSearchTerm,
  yieldToMainThread,
  type DateRangeWindow,
  type HistorySearchSummary,
  type PeriodLoadSummary,
} from './src/utils/supabaseRangeQuery';

let demoModeClientFlag = false;
let activeBranchIdGlobal: string | null = null;

const BRANCH_SCOPED_TABLES = new Set<string>([
  'orders',
  'receivables',
  'products',
  'categories',
  'finishings',
  'customers',
  'suppliers',
  'employees',
  'salaries',
  'attendance',
  'payroll_records',
  'inventory',
  'expenses',
  'legacy_data',
  'legacy_expense',
  'legacy_receivables',
  'assets',
  'debts',
  'purchases',
  'supplier_bills',
  'product_cost_metadata',
  'inventory_metadata',
  'expense_metadata',
  'owner_transactions',
  'cash_drawer_logs',
  'cash_transfers',
  'private_expenses',
  'activity_logs',
]);

const GLOBAL_APP_SETTINGS_KEYS = new Set<string>([
  'storeInfo',
  'themeSettings',
  'menuPermissions',
  'notificationSettings',
  TENANT_AI_SETTINGS_APP_KEY,
]);

const MAX_STOCK_OPNAME_LOGS = 500;

const attachActiveBranchToPayload = (values: any, branchId: string): any => {
  if (Array.isArray(values)) {
    return values.map((item) =>
      item && typeof item === 'object' && item.branch_id === undefined
        ? { ...item, branch_id: branchId }
        : item
    );
  }
  if (values && typeof values === 'object' && values.branch_id === undefined) {
    return { ...values, branch_id: branchId };
  }
  return values;
};

const supabase: typeof prodSupabase = new Proxy({} as typeof prodSupabase, {
  get(_target, prop) {
    const activeClient: any = demoModeClientFlag ? demoSupabase : prodSupabase;
    if (!activeClient) return undefined;
    if (prop === 'from') {
      return (tableName: string) => {
        const builder = activeClient.from(tableName);
        if (demoModeClientFlag || !activeBranchIdGlobal || !BRANCH_SCOPED_TABLES.has(tableName)) {
          return builder;
        }
        const branchIdSnapshot = activeBranchIdGlobal;
        return new Proxy(builder, {
          get(bTarget, bProp) {
            const bVal = bTarget[bProp];
            if (bProp === 'insert' && typeof bVal === 'function') {
              return (values: any, options?: any) =>
                bVal.call(bTarget, attachActiveBranchToPayload(values, branchIdSnapshot), options);
            }
            if (bProp === 'upsert' && typeof bVal === 'function') {
              return (values: any, options?: any) =>
                bVal.call(bTarget, attachActiveBranchToPayload(values, branchIdSnapshot), options);
            }
            return typeof bVal === 'function' ? bVal.bind(bTarget) : bVal;
          },
        });
      };
    }
    const value = activeClient[prop];
    return typeof value === 'function' ? value.bind(activeClient) : value;
  },
});

import {
  resolveStoreBranding,
  DEFAULT_STORE_FULL_NAME,
  DEFAULT_STORE_SHORT_TITLE,
  DEFAULT_STORE_SLOGAN,
} from './components/storeBrandingUtils';
// @FIX: The 'Session' type is not exported in older versions of '@supabase/supabase-js'. It's removed to prevent type errors.
import { type MenuKey, type KanbanData, type SavedOrder, type ReceivableItem, type BulkReceivableAllocation, type ProductionStatus, type ProductionStatusDisplay, type ProductData, type ProductCostMeta, type ProductCostGroup, type CategoryData, type FinishingData, type FinishingCostMeta, type WasteRecord, type WasteItemProfile, type Payment, type CustomerData, type ExpenseItem, type ExpenseMetadata, type ExpenseFundingSource, type PurchaseRecord, type PurchaseItem, type SupplierBill, type BillPayment, type InstallmentFundingSource, type BankInstallment, type BankInstallmentType, type PrivateExpenseItem, type CashDrawerState, type CashDrawerLog, type CashTransferRecord, type AccountBalanceMeta, type OwnerFinanceConfig, type OwnerTransaction, type OwnerMonthlyClosing, type OwnerAllocationBucket, type OwnerServerMonthlySummaryPayload, type InventoryItem, type InventoryCategory, type InventoryCondition, type InventoryItemMeta, type InventoryCheckStatus, type StockOpnameRecord, type StockOpnameSubmission, type ActivityLogItem, type ActivityLogQueryParams, type ActivityLogQueryResult, type RecordActivityLogInput, type SupplierData, type EmployeeData, type SalaryData, type AttendanceData, type PayrollRecord, type PayrollExpenseLink, type StockUsageRecord, type MenuPermissions, type LegacyMonthlyIncome, type LegacyMonthlyExpense, type LegacyReceivable, type AssetItem, type DebtItem, type NotificationSettings, type Profile, type UserLevel, type PaymentStatus, type Bonus, type Deduction, type StoreInfo, type PaymentMethod, type OrderItemData, type NotificationItem, type FinishingSpaceRule, type ThemeSettings, type PlatformBranding, type TenantInfo, type BranchItem, CardData } from './types';

const getLocalToday = () => {
    return new Date().toISOString().substring(0, 10);
};

const createDefaultCashDrawerState = (openingCash = 0): CashDrawerState => ({
    periodStartDate: getLocalToday(),
    periodStartAt: new Date().toISOString(),
    openingCash,
    settledCashInOnStartDate: 0,
    settledCashOutOnStartDate: 0,
    settledCashTransferInOnStartDate: 0,
    settledCashTransferOutOnStartDate: 0,
});
import { MENU_ITEMS, ALL_BRANCHES_REPORT_MENU_ITEM, ALL_PERMISSIONS_LIST } from './constants';
import { createNewTenantMenuPermissions } from './shared/menuPermissionKeys';
import { ShoppingCartIcon, ExclamationTriangleIcon, CreditCardIcon, KeyIcon, EyeIcon, EyeSlashIcon } from './components/Icons';
import {
  canRoleViewBillingNotifications,
  clearAppBadge,
  DEVICE_NOTIFICATION_PREFS_EVENT,
  dispatchDeviceNotification,
  getAllowedDeviceNotificationEvents,
  loadDeviceNotificationPrefs,
  setRuntimeDeviceNotificationBranding,
  syncAppBadge,
  type DeviceNotificationPrefs,
} from './src/utils/deviceNotifications';

const normalizePathname = (rawPath: string): string => {
  const trimmed = (rawPath || '/').replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed.toLowerCase();
};

console.log("Build: Script is being parsed and component is about to be created.");

const DEFAULT_MENU_PERMISSIONS: MenuPermissions = {
    Kasir: ["dashboard", "dashboard/penjualan", "sales", "receivables", "expenses", "expenses/operational", "reports", "reports/dataPiutangLama"],
    Office: ["dashboard", "dashboard/penjualan", "dashboard/produksi", "cashFlow", "sales", "printLayout", "receivables", "expenses", "expenses/operational", "expenses/installments", "expenses/private", "purchases", "payroll", "payroll/attendance", "payroll/summary", "masterData", "masterData/products", "masterData/categories", "masterData/finishings", "masterData/customers", "masterData/suppliers", "masterData/karyawan", "reports", "reports/sales", "reports/receivables", "reports/inventory", "reports/assetsDebts", "reports/dataPenjualanLama", "reports/finalRecap", "reports/profitAndLoss", "reports/dataPiutangLama", "reports/categorySales"],
    Produksi: ["dashboard", "dashboard/produksi", "production", "printLayout", "inventory"],
    Admin: ALL_PERMISSIONS_LIST
};

const normalizeMenuPermissions = (raw: MenuPermissions): MenuPermissions => {
    const normalized: MenuPermissions = { ...raw };
    (['Kasir', 'Office', 'Produksi'] as UserLevel[]).forEach(level => {
        const list = new Set(normalized[level] || []);
        const hasExpenseSub = Array.from(list).some(p => p.startsWith('expenses/'));
        if (list.has('expenses') && !hasExpenseSub) {
            list.add('expenses/operational');
            if (level === 'Office') {
                list.add('expenses/installments');
                list.add('expenses/private');
                list.add('purchases');
            }
        }
        // Migrasi otomatis izin Owner Dashboard lama (tanpa sub-tab) agar tetap bisa diakses penuh
        const hasOwnerSub = Array.from(list).some(p => p.startsWith('ownerFinance/'));
        if (list.has('ownerFinance') && !hasOwnerSub) {
            list.add('ownerFinance/overview');
            list.add('ownerFinance/analytics');
            list.add('ownerFinance/summary');
            list.add('ownerFinance/closing');
            list.add('ownerFinance/assetsDebts');
            list.add('ownerFinance/transactions');
        }
        // Migrasi otomatis izin Arus Kas dari sub-tab Laporan ke menu utama Arus Kas
        if (list.has('reports/cashFlow')) {
            list.delete('reports/cashFlow');
            list.add('cashFlow');
        }
        normalized[level] = Array.from(list);
    });
    normalized.Admin = ALL_PERMISSIONS_LIST;
    return normalized;
};

const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
    lowStockAlert: true,
    lowStockThreshold: 10,
    receivableDueSoonAlert: true,
    receivableDueSoonDays: 3,
    receivableOverdueAlert: true,
    newOrderInQueueAlert: false,
    defaultDueDateDays: 7,
};

const DEFAULT_STORE_INFO: StoreInfo = {
    name: DEFAULT_STORE_FULL_NAME,
    shortTitle: DEFAULT_STORE_SHORT_TITLE,
    slogan: DEFAULT_STORE_SLOGAN,
    logoUrl: "",
    address: "",
    phone: "",
    email: "",
    openHours: "",
};

const DEFAULT_PLATFORM_BRANDING: PlatformBranding = {
    platformName: DEFAULT_PLATFORM_APP_NAME,
    platformSlogan: DEFAULT_PLATFORM_SLOGAN,
    platformLogoUrl: "",
    loginTopbar: { ...DEFAULT_LOGIN_TOPBAR_CONFIG },
    pageTitle: "",
    appName: DEFAULT_PLATFORM_APP_NAME,
    shortName: DEFAULT_PLATFORM_SHORT_NAME,
    assets: {},
    supportContact: "",
    visibility: {
        showPlatformName: true,
        showSupportContact: true,
        showPlatformSlogan: true,
        showPlatformLogo: true,
    },
};

const formatPlatformDocumentTitle = (branding: PlatformBranding): string =>
    resolvePlatformPageTitle(branding);

const prepareLogoBlob = async (file: File): Promise<{ blob: Blob; ext: string; contentType: string; dataUriFallback?: string }> => {
    if (file.type === 'image/svg+xml') {
        if (file.size > 200 * 1024) {
            throw new Error('File SVG maksimal 200 KB.');
        }
        const text = await file.text();
        const blob = new Blob([text], { type: 'image/svg+xml' });
        const dataUriFallback = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
        return { blob, ext: 'svg', contentType: 'image/svg+xml', dataUriFallback };
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
        reader.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Format gambar tidak valid atau rusak.'));
        image.src = dataUrl;
    });
    const maxDim = 256;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
    ctx.drawImage(img, 0, 0, width, height);
    const pngDataUrl = canvas.toDataURL('image/png');
    const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Gagal mengompresi gambar.'))), 'image/png');
    });
    return { blob, ext: 'png', contentType: 'image/png', dataUriFallback: pngDataUrl };
};

const DEFAULT_PAYMENT_METHODS: PaymentMethod[] = [
    { id: 'cash-default', name: 'Tunai', type: 'Tunai', details: 'Pembayaran tunai di kasir' }
];

const DEFAULT_OWNER_FINANCE_CONFIG: OwnerFinanceConfig = {
    ownerName: 'Owner',
    monthlySalary: 0,
    salaryPayDay: 1,
    allocationPercents: {
        reserve: 40,
        equipment: 20,
        bonus: 20,
        buffer: 20,
    },
    lossCarryForwardMode: 'carry_forward',
};

// Helper function to fetch all data from a table with pagination, optional filters & branch isolation
const fetchAllWithPagination = async (
    tableName: string,
    options?: {
        branchId?: string | null;
        mode?: 'branch' | 'app_settings' | 'none';
        onBatchLoaded?: (batchCount: number) => void;
        reportEveryBatches?: number;
        applyFilters?: (query: any) => any;
    }
) => {
    const BATCH_SIZE = 1000;
    const branchId = !demoModeClientFlag ? (options?.branchId || null) : null;
    const mode = options?.mode || (BRANCH_SCOPED_TABLES.has(tableName) || tableName === 'profiles' ? 'branch' : 'none');
    const reportEveryBatches = Math.max(1, Math.floor(options?.reportEveryBatches ?? 1));

    const runPaginated = async (applyBranchFilter: boolean) => {
        const allData: any[] = [];
        let from = 0;
        let batchIndex = 0;
        let pendingReportedCount = 0;

        while (true) {
            let query: any = supabase.from(tableName).select('*');
            if (applyBranchFilter && branchId) {
                if (mode === 'app_settings') {
                    query = query.or(`branch_id.eq.${branchId},branch_id.is.null`);
                } else if (mode === 'branch') {
                    query = query.eq('branch_id', branchId);
                }
            }
            if (!demoModeClientFlag && options?.applyFilters) {
                query = options.applyFilters(query);
            }
            const { data, error } = await query.range(from, from + BATCH_SIZE - 1);
            if (error) {
                return { data: null, error };
            }
            if (data && data.length > 0) {
                for (let i = 0; i < data.length; i += 1) {
                    allData.push(data[i]);
                }
                batchIndex += 1;
                pendingReportedCount += data.length;
                if (options?.onBatchLoaded && batchIndex % reportEveryBatches === 0) {
                    options.onBatchLoaded(pendingReportedCount);
                    pendingReportedCount = 0;
                }
                // Beri napas singkat ke main thread pada muatan besar agar browser tidak freeze
                if (batchIndex % 4 === 0) {
                    await yieldToMainThread();
                }
            }
            if (!data || data.length < BATCH_SIZE) {
                break;
            }
            from += BATCH_SIZE;
        }

        if (pendingReportedCount > 0) {
            options?.onBatchLoaded?.(pendingReportedCount);
        }
        return { data: allData, error: null };
    };

    const primary = await runPaginated(Boolean(branchId && mode !== 'none'));
    if (primary.error) {
        const msg = (primary.error.message || '').toLowerCase();
        // Fallback sementara bila migrasi SQL 08 belum dijalankan di database
        if (branchId && msg.includes('branch_id')) {
            return await runPaginated(false);
        }
        console.error(`Error fetching paginated data for ${tableName}:`, primary.error);
    }
    return primary;
};

// Bounded branch-scoped search query helper for on-demand cross-history lookups (Fase 2)
const runBranchScopedLimitedQuery = async <T,>(
    tableName: string,
    branchId: string | null,
    buildQuery: (query: any) => any,
    limit = 200
): Promise<{ data: T[]; error: any; truncated: boolean }> => {
    const safeLimit = Math.max(10, Math.min(500, Math.floor(limit)));
    const execute = async (applyBranchFilter: boolean) => {
        let query: any = supabase.from(tableName).select('*');
        if (applyBranchFilter && branchId && BRANCH_SCOPED_TABLES.has(tableName)) {
            query = query.eq('branch_id', branchId);
        }
        query = buildQuery(query);
        const { data, error } = await query.limit(safeLimit + 1);
        if (error) return { data: [] as T[], error, truncated: false };
        const rows = Array.isArray(data) ? (data as T[]) : [];
        const truncated = rows.length > safeLimit;
        return {
            data: truncated ? rows.slice(0, safeLimit) : rows,
            error: null,
            truncated,
        };
    };

    const primary = await execute(Boolean(!demoModeClientFlag && branchId));
    if (primary.error && branchId && String(primary.error.message || '').toLowerCase().includes('branch_id')) {
        return await execute(false);
    }
    return primary;
};

const CORE_STARTUP_MODULE_COUNT = 10;

type LazyModuleGroup =
  | 'fullHistory'
  | 'hrPayroll'
  | 'procurement'
  | 'financeDetail'
  | 'inventoryMeta'
  | 'archiveAssets';

const ALL_LAZY_MODULE_GROUPS: LazyModuleGroup[] = [
  'fullHistory',
  'hrPayroll',
  'procurement',
  'financeDetail',
  'inventoryMeta',
  'archiveAssets',
];

const LAZY_GROUP_LABELS: Record<LazyModuleGroup, string> = {
  fullHistory: 'Riwayat Lengkap Order, Piutang & Pengeluaran',
  hrPayroll: 'SDM, Absensi & Penggajian',
  procurement: 'Pemasok, Pembelian & Tagihan Supplier',
  financeDetail: 'Kas Detail & Keuangan Owner',
  inventoryMeta: 'Stok Inventori & Metadata Biaya',
  archiveAssets: 'Arsip Lama, Aset & Utang',
};

const MENU_LAZY_MODULES: Partial<Record<MenuKey, LazyModuleGroup[]>> = {
  sales: ['inventoryMeta'],
  receivables: ['financeDetail', 'procurement', 'inventoryMeta', 'archiveAssets'],
  expenses: ['procurement', 'financeDetail', 'inventoryMeta', 'archiveAssets'],
  purchases: ['procurement', 'financeDetail', 'inventoryMeta'],
  inventory: ['inventoryMeta', 'procurement'],
  cashFlow: ['financeDetail', 'procurement', 'inventoryMeta', 'archiveAssets'],
  ownerFinance: ['hrPayroll', 'procurement', 'financeDetail', 'inventoryMeta', 'archiveAssets'],
  payroll: ['hrPayroll'],
  masterData: ['hrPayroll', 'procurement', 'inventoryMeta'],
  managementData: ['hrPayroll', 'procurement', 'inventoryMeta'],
  reports: ['procurement', 'financeDetail', 'inventoryMeta', 'archiveAssets'],
};

const GLOBAL_SEARCH_LAZY_MODULES: LazyModuleGroup[] = [
  'hrPayroll',
  'procurement',
  'inventoryMeta',
];


const App: React.FC = () => {
  console.log("Render: Component is rendering.");
  const [isInitializingWorkspace, setIsInitializingWorkspace] = useState(true);
  const [isLoadingInitialData, setIsLoadingInitialData] = useState(false);
  const [hasLoadedInitialData, setHasLoadedInitialData] = useState(false);
  const [isSyncingWorkspace, setIsSyncingWorkspace] = useState(false);
  const [workspaceLoadProgress, setWorkspaceLoadProgress] = useState<WorkspaceLoadProgress>(INITIAL_WORKSPACE_PROGRESS);
  const [workspaceLoadError, setWorkspaceLoadError] = useState<string | null>(null);
  const [loadedLazyModules, setLoadedLazyModules] = useState<LazyModuleGroup[]>([]);
  const [loadingLazyModules, setLoadingLazyModules] = useState<LazyModuleGroup[]>([]);
  const [lazyModuleError, setLazyModuleError] = useState<string | null>(null);
  const isLoading = isInitializingWorkspace || isLoadingInitialData;
  const sessionInitRunIdRef = React.useRef<number>(0);
  const fetchEpochRef = React.useRef<number>(0);
  const loadedLazyModulesRef = React.useRef<Set<LazyModuleGroup>>(new Set());
  const inFlightLazyModulesRef = React.useRef<Map<LazyModuleGroup, Promise<void>>>(new Map());
  const appSettingsFallbacksRef = React.useRef<Record<string, any>>({});
  const hasLoadedInitialDataRef = React.useRef<boolean>(false);
  useEffect(() => {
    hasLoadedInitialDataRef.current = hasLoadedInitialData;
  }, [hasLoadedInitialData]);
  // @FIX: Using `any` for session state because `Session` type is not exported in the assumed older Supabase library version.
  const [session, setSession] = useState<any | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [activeMenu, setActiveMenu] = useState<MenuKey>('dashboard');
  const activeMenuRef = React.useRef<MenuKey>('dashboard');
  useEffect(() => {
    activeMenuRef.current = activeMenu;
  }, [activeMenu]);
  const [isSidebarOpen, setSidebarOpen] = useState(true);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  
  // All data states
  const [allOrders, setAllOrders] = useState<SavedOrder[]>([]);
  const [unprocessedOrders, setUnprocessedOrders] = useState<SavedOrder[]>([]);
  const [boardData, setBoardData] = useState<KanbanData>({ queue: [], printing: [], warehouse: [], delivered: [] });
  const [receivables, setReceivables] = useState<ReceivableItem[]>([]);
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [products, setProducts] = useState<ProductData[]>([]);
  const [categories, setCategories] = useState<CategoryData[]>([]);
  const [finishings, setFinishings] = useState<FinishingData[]>([]);
  const [customers, setCustomers] = useState<CustomerData[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierData[]>([]);
  const [employees, setEmployees] = useState<EmployeeData[]>([]);
  const [salaries, setSalaries] = useState<SalaryData[]>([]);
  const [attendance, setAttendance] = useState<AttendanceData[]>([]);
  const [payrollRecords, setPayrollRecords] = useState<PayrollRecord[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [users, setUsers] = useState<Profile[]>([]);
  const [menuPermissions, setMenuPermissions] = useState<MenuPermissions>(DEFAULT_MENU_PERMISSIONS);
  const [legacyMonthlyIncomes, setLegacyMonthlyIncomes] = useState<LegacyMonthlyIncome[]>([]);
  const [legacyMonthlyExpenses, setLegacyMonthlyExpenses] = useState<LegacyMonthlyExpense[]>([]);
  const [legacyReceivables, setLegacyReceivables] = useState<LegacyReceivable[]>([]);
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [debts, setDebts] = useState<DebtItem[]>([]);
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>(DEFAULT_NOTIFICATION_SETTINGS);
  const [tenantAiSettings, setTenantAiSettings] = useState<TenantAiSettings>(() =>
    normalizeTenantAiSettings(DEFAULT_TENANT_AI_SETTINGS)
  );
  const [storeInfo, setStoreInfo] = useState<StoreInfo>(DEFAULT_STORE_INFO);
  const [resolvedLogoUrl, setResolvedLogoUrl] = useState<string>('');
  const [themeSettings, setThemeSettings] = useState<ThemeSettings>(DEFAULT_THEME_SETTINGS);
  const [devAccentPreviewHex, setDevAccentPreviewHex] = useState<string | null | undefined>(undefined);
  const [tenantInfo, setTenantInfo] = useState<TenantInfo | null>(null);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null);
  const [isQRScannerOpen, setQRScannerOpen] = useState<boolean>(false);
  const [qrScannerContext, setQrScannerContext] = useState<'global' | 'receivables'>('global');
  const [isOwnerFlag, setIsOwnerFlag] = useState<boolean>(false);
  const [isSwitchingBranch, setIsSwitchingBranch] = useState<boolean>(false);
  const isSwitchingBranchRef = React.useRef<boolean>(false);
  const activeBranchIdRef = React.useRef<string | null>(null);
  const [settingsInitialTab, setSettingsInitialTab] = useState<string | undefined>(undefined);
  const [tenantAddonsSnapshot, setTenantAddonsSnapshot] =
    useState<TenantAddonsSnapshotState | null>(null);
  const tenantAddonsSnapshotRef = React.useRef<TenantAddonsSnapshotState | null>(null);
  const addonsSnapshotInFlightRef = React.useRef<Promise<void> | null>(null);
  const [isOnlineStoreAddonActive, setIsOnlineStoreAddonActive] = useState<boolean>(false);
  const [onlineStoreAttentionCount, setOnlineStoreAttentionCount] = useState<number>(0);
  const [onlineStoreFocusPreset, setOnlineStoreFocusPreset] = useState<{
    query?: string;
    subFilter?: 'action_required' | 'paid_unconfirmed';
    nonce: number;
  } | null>(null);
  const [pendingOnlineStoreOrderForPos, setPendingOnlineStoreOrderForPos] =
    useState<OnlineStoreOrderRecord | null>(null);
  const [myAccountModalState, setMyAccountModalState] = useState<{
    isOpen: boolean;
    tab: MyAccountModalTab;
  }>({ isOpen: false, tab: 'profile' });
  const [receivablesSearchPreset, setReceivablesSearchPreset] = useState<{ query: string; nonce: number } | null>(null);
  const [productionSearchPreset, setProductionSearchPreset] = useState<{ query: string; tab?: ProductionStatus; nonce: number } | null>(null);
  const [showSuspendedExport, setShowSuspendedExport] = useState(false);
  const [platformBranding, setPlatformBranding] = useState<PlatformBranding>(DEFAULT_PLATFORM_BRANDING);
  const [currentPathname, setCurrentPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? normalizePathname(window.location.pathname) : '/'
  );
  const [selectedTenant, setSelectedTenant] = useState<SelectedTenant | null>(() =>
    getStoredSelectedTenant()
  );
  const isVerifyingTenantLoginRef = React.useRef<boolean>(false);
  const initializeSessionRef = React.useRef<(() => Promise<void>) | null>(null);
  const [unprovisionedNotice, setUnprovisionedNotice] = useState<string>('');
  const [authSessionNotice, setAuthSessionNotice] = useState<string | null>(null);
  const lastHeartbeatAtRef = React.useRef<number>(0);
  const isHeartbeatInFlightRef = React.useRef<boolean>(false);
  const isHandlingRemoteRevokeRef = React.useRef<boolean>(false);
  const isCleaningDeveloperPosSessionRef = React.useRef<boolean>(false);
  const [isExpiryBannerDismissed, setIsExpiryBannerDismissed] = useState<boolean>(false);
  const [forcedNewPassword, setForcedNewPassword] = useState('');
  const [forcedConfirmPassword, setForcedConfirmPassword] = useState('');
  const [showForcedNewPassword, setShowForcedNewPassword] = useState(false);
  const [showForcedConfirmPassword, setShowForcedConfirmPassword] = useState(false);
  const [forcedPasswordError, setForcedPasswordError] = useState('');
  const [isSubmittingForcedPassword, setIsSubmittingForcedPassword] = useState(false);

  const currentHostname =
    typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';
  const isAdminDomain = isAdminHostname(currentHostname);
  const isAppDomain = isAppHostname(currentHostname);
  const isOrderDomain = isOrderHostname(currentHostname);

  const isDevPath =
    currentPathname === '/dev' ||
    currentPathname === '/dev/admin' ||
    currentPathname.startsWith('/dev/');
  const isBlockedDevPathOnAppDomain = isAppDomain && isDevPath;
  const isDevRoute = isAdminDomain || (!isAppDomain && !isOrderDomain && isDevPath);
  const isRegisterRoute =
    !isAdminDomain &&
    !isOrderDomain &&
    (currentPathname === '/register' || currentPathname === '/registrasi');
  const isDemoRoute = !isAdminDomain && !isOrderDomain && currentPathname === '/demo';
  const isCekOrderRoute =
    !isOrderDomain && (currentPathname === '/cek-order' || currentPathname.startsWith('/cek-order/'));
  const isStorePreviewRoute = !isAdminDomain && currentPathname.startsWith('/store/');
  const isOnlineStoreRoute = isOrderDomain || isStorePreviewRoute;

  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => {
    if (isDevRoute || isRegisterRoute || isCekOrderRoute || isOnlineStoreRoute) {
      demoModeClientFlag = false;
      return false;
    }
    if (isDemoRoute) {
      let existing = getDemoSession();
      if (!existing) {
        existing = generateDemoCredentials({
          storeName: 'Cetak Cepat Studio Demo',
          ownerName: 'Pengguna Demo Cepat',
          activateImmediately: true,
        });
        resetDemoDatabase(existing);
      } else {
        existing = activateDemoSession(existing);
      }
      const active = Boolean(existing && existing.isActive);
      demoModeClientFlag = active;
      return active;
    }
    const active = isDemoSessionActive();
    demoModeClientFlag = active;
    return active;
  });
  demoModeClientFlag = isDemoMode;

  useEffect(() => {
    if (isDemoMode) {
      const demoSettings = readDemoTenantAiSettings();
      setTenantAiSettings(demoSettings);
      setCachedTenantAiSettings(demoSettings);
    }
    const handleTenantAiChanged = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (detail?.settings) {
        const normalized = normalizeTenantAiSettings(detail.settings);
        setTenantAiSettings(normalized);
        setCachedTenantAiSettings(normalized);
      }
    };
    window.addEventListener(TENANT_AI_SETTINGS_EVENT, handleTenantAiChanged);
    return () => {
      window.removeEventListener(TENANT_AI_SETTINGS_EVENT, handleTenantAiChanged);
    };
  }, [isDemoMode]);

  const screenWakeLock = useWakeLock({
    resetKey: `${isDemoMode ? 'demo' : profile?.id || 'anon'}:${isDemoMode ? 'demo' : activeBranchId || 'none'}`,
  });

  useEffect(() => {
    activeBranchIdRef.current = activeBranchId;
    activeBranchIdGlobal = isDemoMode ? null : activeBranchId;
  }, [activeBranchId, isDemoMode]);

  const [demoRemainingMs, setDemoRemainingMs] = useState<number>(() =>
    isDemoMode ? getDemoRemainingMs() : 0
  );
  const [isDemoExpiredModalOpen, setIsDemoExpiredModalOpen] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => setCurrentPathname(normalizePathname(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isAdminDomain && currentPathname !== '/') {
      window.history.replaceState({}, '', '/');
      setCurrentPathname('/');
    }
  }, [isAdminDomain, currentPathname]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isDemoRoute && !isDemoMode) {
      let existing = getDemoSession();
      if (!existing) {
        existing = generateDemoCredentials({
          storeName: 'Cetak Cepat Studio Demo',
          ownerName: 'Pengguna Demo Cepat',
          activateImmediately: true,
        });
        resetDemoDatabase(existing);
      } else {
        existing = activateDemoSession(existing);
      }
      if (existing) {
        demoModeClientFlag = true;
        setIsDemoExpiredModalOpen(false);
        setDemoRemainingMs(getDemoRemainingMs(existing));
        setIsDemoMode(true);
      }
      return;
    }
    if (
      isDemoMode &&
      (currentPathname === '/demo' ||
        currentPathname === '/login' ||
        currentPathname === '/register' ||
        currentPathname === '/registrasi')
    ) {
      window.history.replaceState({}, '', '/');
      setCurrentPathname('/');
      return;
    }
    if (isBlockedDevPathOnAppDomain && !isLoading) {
      window.history.replaceState({}, '', '/');
      setCurrentPathname('/');
      return;
    }
    if (!isAdminDomain && !isDevRoute && !isRegisterRoute && !isDemoRoute && !isCekOrderRoute && !isOnlineStoreRoute && !isDemoMode && !isLoading) {
      if (session) {
        if (currentPathname === '/login') {
          window.history.replaceState({}, '', '/');
          setCurrentPathname('/');
        }
        return;
      }

      const storedTenant = selectedTenant || getStoredSelectedTenant();
      if (currentPathname === '/login') {
        if (!storedTenant) {
          window.history.replaceState({}, '', '/');
          setCurrentPathname('/');
        } else if (!selectedTenant) {
          setSelectedTenant(storedTenant);
        }
      } else if (currentPathname !== '/') {
        window.history.replaceState({}, '', '/');
        setCurrentPathname('/');
      }
    }
  }, [isAdminDomain, isBlockedDevPathOnAppDomain, isDevRoute, isRegisterRoute, isDemoRoute, isCekOrderRoute, isOnlineStoreRoute, isDemoMode, isLoading, session, currentPathname, selectedTenant]);
  const [noteCounter, setNoteCounter] = useState(1);
  const [notePrefix, setNotePrefix] = useState('INV-');
  const [initialCash, setInitialCash] = useState<number>(0);
  const [cashDrawerState, setCashDrawerState] = useState<CashDrawerState>(() => createDefaultCashDrawerState(0));
  const [cashDrawerLogs, setCashDrawerLogs] = useState<CashDrawerLog[]>([]);
  const [cashTransfers, setCashTransfers] = useState<CashTransferRecord[]>([]);
  const [accountBalancesMeta, setAccountBalancesMeta] = useState<Record<string, AccountBalanceMeta>>({});
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>(DEFAULT_PAYMENT_METHODS);
  const [expenseMetadata, setExpenseMetadata] = useState<Record<number, ExpenseMetadata>>({});
  const [inventoryMetadata, setInventoryMetadata] = useState<Record<number, InventoryItemMeta>>({});
  const [inventoryCheckStatus, setInventoryCheckStatus] = useState<InventoryCheckStatus>({});
  const [productCostMetadata, setProductCostMetadata] = useState<Record<number, ProductCostMeta>>({});
  const productCostMetadataRef = React.useRef<Record<number, ProductCostMeta>>({});
  const tenantIdRef = React.useRef<string | null>(null);
  const activeUserIdRef = React.useRef<string | null>(null);
  useEffect(() => {
    productCostMetadataRef.current = productCostMetadata;
  }, [productCostMetadata]);
  useEffect(() => {
    tenantIdRef.current = profile?.tenantId || null;
  }, [profile?.tenantId]);

  const isPlatformThemeScope =
    !isOnlineStoreRoute &&
    (isDevRoute || isRegisterRoute || isCekOrderRoute || !session);

  useEffect(() => {
    if (isOnlineStoreRoute) return;
    if (isPlatformThemeScope) {
      const candidateAccent =
        isDevRoute && devAccentPreviewHex !== undefined
          ? devAccentPreviewHex
          : platformBranding?.loginBackground?.accentColor || null;
      const platformHex = isValidLoginHexColor(candidateAccent)
        ? candidateAccent.trim().toLowerCase()
        : DEFAULT_PLATFORM_ACCENT_COLOR;
      applyThemeToDocument({
        primaryHex: platformHex,
        presetId: 'platform',
      });
      return;
    }
    applyThemeToDocument(themeSettings);
  }, [
    isOnlineStoreRoute,
    isPlatformThemeScope,
    isDevRoute,
    devAccentPreviewHex,
    platformBranding?.loginBackground?.accentColor,
    themeSettings,
  ]);

  useEffect(() => {
    if (isDemoMode || !isSupabaseConfigured || !prodSupabase) return;
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await prodSupabase
          .from('platform_settings')
          .select('value')
          .eq('key', 'branding')
          .maybeSingle();
        if (cancelled || !data?.value) return;
        const rawVal = data.value as Partial<PlatformBranding>;
        const sanitizedAssets = sanitizePlatformBrandingAssets(rawVal?.assets);
        const sanitizedDomains = sanitizePlatformDomainConfig(rawVal?.domains);
        const sanitizedLoginTopbar = sanitizeLoginTopbarConfig(rawVal?.loginTopbar);
        const merged: PlatformBranding = {
          ...DEFAULT_PLATFORM_BRANDING,
          ...rawVal,
          assets: sanitizedAssets,
          domains: sanitizedDomains,
          loginTopbar: sanitizedLoginTopbar,
          platformLogoUrl: sanitizedAssets.logoFull?.url || rawVal?.platformLogoUrl || '',
          visibility: {
            ...DEFAULT_PLATFORM_BRANDING.visibility!,
            ...(rawVal?.visibility || {}),
          },
        };
        setRuntimePlatformDomains(sanitizedDomains);
        setPlatformBranding(merged);
      } catch {
        // Fallback silently to DEFAULT_PLATFORM_BRANDING if table not created yet
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isDemoMode]);

  useEffect(() => {
    setRuntimePlatformDomains(platformBranding?.domains);
    const icon192 = resolvePlatformAssetUrl(platformBranding, 'pwa192');
    const badge96 = resolvePlatformAssetUrl(platformBranding, 'pwaBadgeMonochrome96');
    setRuntimeDeviceNotificationBranding({ iconUrl: icon192, badgeUrl: badge96 });

    if (typeof document === 'undefined' || isOnlineStoreRoute) return;

    const resolvedTitle = formatPlatformDocumentTitle(platformBranding);
    const resolvedShortName = resolvePlatformShortName(platformBranding);
    const resolvedTagline = resolvePlatformTagline(platformBranding);
    const resolvedFavicon = resolvePlatformAssetUrl(platformBranding, 'favicon');
    const resolvedFaviconType = resolvePlatformAssetMimeType(platformBranding, 'favicon');
    const resolvedAppleTouch = resolvePlatformAssetUrl(platformBranding, 'appleTouchIcon');

    if (!isCekOrderRoute) {
      document.title = resolvedTitle;
    }

    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', resolvedTitle);

    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && platformBranding.platformSlogan?.trim()) {
      metaDesc.setAttribute('content', resolvedTagline);
    }

    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appleTitle) appleTitle.setAttribute('content', resolvedShortName);

    let faviconLink = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
    if (!faviconLink) {
      faviconLink = document.createElement('link');
      faviconLink.rel = 'icon';
      document.head.appendChild(faviconLink);
    }
    faviconLink.type = resolvedFaviconType;
    faviconLink.href = resolvedFavicon;

    let appleTouchLink = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
    if (!appleTouchLink) {
      appleTouchLink = document.createElement('link');
      appleTouchLink.rel = 'apple-touch-icon';
      appleTouchLink.setAttribute('sizes', '180x180');
      document.head.appendChild(appleTouchLink);
    }
    appleTouchLink.href = resolvedAppleTouch;
  }, [platformBranding, isCekOrderRoute, isOnlineStoreRoute]);

  useEffect(() => {
    let cancelled = false;
    const rawLogo = storeInfo?.logoUrl || '';
    if (!rawLogo) {
      setResolvedLogoUrl('');
      return;
    }
    if (!rawLogo.startsWith('storage:')) {
      setResolvedLogoUrl(rawLogo);
      return;
    }
    if (!isDemoMode && (!isSupabaseConfigured || !prodSupabase)) {
      setResolvedLogoUrl('');
      return;
    }
    const storagePath = rawLogo.slice('storage:'.length);
    supabase.storage
      .from('store-logos')
      .createSignedUrl(storagePath, 60 * 60 * 24)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data?.signedUrl) {
          setResolvedLogoUrl('');
          return;
        }
        setResolvedLogoUrl(data.signedUrl);
      })
      .catch(() => {
        if (!cancelled) setResolvedLogoUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [storeInfo?.logoUrl, isDemoMode]);

  const upsertAppSettingRow = useCallback(async (key: string, value: any) => {
    const tenantId = tenantIdRef.current;
    const isGlobalKey = GLOBAL_APP_SETTINGS_KEYS.has(key);
    const branchId = isDemoMode || isGlobalKey ? null : activeBranchIdRef.current;

    if (isDemoMode) {
      const payload: Record<string, any> = tenantId
        ? { tenant_id: tenantId, key, value }
        : { key, value };
      return await supabase.from('app_settings').upsert(payload, { onConflict: tenantId ? 'tenant_id,key' : 'key' });
    }

    // Gunakan select -> update/insert agar 100% kompatibel dengan partial unique index (global vs per-cabang)
    let findQuery: any = supabase.from('app_settings').select('id, key').eq('key', key);
    if (tenantId) findQuery = findQuery.eq('tenant_id', tenantId);
    if (isGlobalKey) {
      findQuery = findQuery.is('branch_id', null);
    } else if (branchId) {
      findQuery = findQuery.eq('branch_id', branchId);
    }

    let { data: existingRow, error: findErr } = await findQuery.maybeSingle();

    // Fallback bila kolom branch_id belum ada di DB (sebelum migrasi SQL 08 dijalankan)
    if (findErr && (findErr.message || '').toLowerCase().includes('branch_id')) {
      const legacyPayload: Record<string, any> = tenantId
        ? { tenant_id: tenantId, key, value }
        : { key, value };
      return await supabase.from('app_settings').upsert(legacyPayload, { onConflict: tenantId ? 'tenant_id,key' : 'key' });
    }

    if (existingRow) {
      let updateQuery: any = supabase.from('app_settings').update({ value });
      if (existingRow.id !== undefined && existingRow.id !== null) {
        updateQuery = updateQuery.eq('id', existingRow.id);
      } else {
        updateQuery = updateQuery.eq('key', key);
        if (tenantId) updateQuery = updateQuery.eq('tenant_id', tenantId);
        updateQuery = isGlobalKey
          ? updateQuery.is('branch_id', null)
          : branchId
          ? updateQuery.eq('branch_id', branchId)
          : updateQuery;
      }
      return await updateQuery;
    }

    const insertPayload: Record<string, any> = {
      key,
      value,
      ...(tenantId ? { tenant_id: tenantId } : {}),
      branch_id: isGlobalKey ? null : branchId,
    };
    return await supabase.from('app_settings').insert(insertPayload);
  }, [isDemoMode]);
  const [productCostGroups, setProductCostGroups] = useState<ProductCostGroup[]>([]);
  const productCostGroupsRef = React.useRef<ProductCostGroup[]>([]);
  useEffect(() => {
    productCostGroupsRef.current = productCostGroups;
  }, [productCostGroups]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [supplierBills, setSupplierBills] = useState<SupplierBill[]>([]);
  const [bankInstallments, setBankInstallments] = useState<BankInstallment[]>([]);
  const [privateExpenses, setPrivateExpenses] = useState<PrivateExpenseItem[]>([]);
  const [ownerFinanceConfig, setOwnerFinanceConfig] = useState<OwnerFinanceConfig>(DEFAULT_OWNER_FINANCE_CONFIG);
  const [ownerTransactions, setOwnerTransactions] = useState<OwnerTransaction[]>([]);
  const [ownerMonthlyClosings, setOwnerMonthlyClosings] = useState<OwnerMonthlyClosing[]>([]);
  const [payrollExpenseLinks, setPayrollExpenseLinks] = useState<Record<string, PayrollExpenseLink>>({});
  const [wasteRecords, setWasteRecords] = useState<WasteRecord[]>([]);
  const [stockOpnameLogs, setStockOpnameLogs] = useState<StockOpnameRecord[]>([]);
  const stockOpnameLogsRef = React.useRef<StockOpnameRecord[]>([]);
  const activityLogTableUnavailableRef = React.useRef<boolean>(false);
  const lastActivityRetentionTickMsRef = React.useRef<Record<string, number>>({});
  useEffect(() => {
    stockOpnameLogsRef.current = stockOpnameLogs;
  }, [stockOpnameLogs]);
  const [wasteItemProfiles, setWasteItemProfiles] = useState<Record<number, WasteItemProfile>>({});
  const wasteItemProfilesRef = React.useRef<Record<number, WasteItemProfile>>({});
  useEffect(() => {
    wasteItemProfilesRef.current = wasteItemProfiles;
  }, [wasteItemProfiles]);
  const [finishingCostMetadata, setFinishingCostMetadata] = useState<Record<number, FinishingCostMeta>>({});
  const finishingCostMetadataRef = React.useRef<Record<number, FinishingCostMeta>>({});
  useEffect(() => {
    finishingCostMetadataRef.current = finishingCostMetadata;
  }, [finishingCostMetadata]);
  const [finishingSpaceRules, setFinishingSpaceRules] = useState<FinishingSpaceRule[]>(DEFAULT_FINISHING_SPACE_RULES);
  const [serverCashBalances, setServerCashBalances] = useState<ServerCashBalancesPayload | null>(null);
  const [serverOwnerMonthlySummary, setServerOwnerMonthlySummary] = useState<OwnerServerMonthlySummaryPayload | null>(null);
  const [isLoadingServerOwnerMonthlySummary, setIsLoadingServerOwnerMonthlySummary] = useState<boolean>(false);
  const serverOwnerSummaryCacheRef = React.useRef<Map<string, { payload: OwnerServerMonthlySummaryPayload; fetchedAt: number }>>(new Map());

  const fetchServerCashBalances = useCallback(async (branchIdOverride?: string | null): Promise<ServerCashBalancesPayload | null> => {
    if (isDemoMode || !isSupabaseConfigured || !prodSupabase) {
      setServerCashBalances(null);
      return null;
    }
    const effectiveBranchId = branchIdOverride !== undefined ? branchIdOverride : (activeBranchIdRef.current ?? null);
    try {
      const { data, error } = await prodSupabase.rpc('get_branch_cash_balances', {
        p_branch_id: effectiveBranchId,
        p_as_of_date: getLocalDateStr(),
      });
      if (error || !data || typeof data !== 'object' || typeof (data as any).cashDrawerBalance !== 'number') {
        return null;
      }
      const payload = data as ServerCashBalancesPayload;
      setServerCashBalances(payload);
      return payload;
    } catch {
      return null;
    }
  }, [isDemoMode]);

  const fetchServerOwnerMonthlySummary = useCallback(async (
    force = false,
    branchIdOverride?: string | null
  ): Promise<OwnerServerMonthlySummaryPayload | null> => {
    if (isDemoMode || !isSupabaseConfigured || !prodSupabase) {
      setServerOwnerMonthlySummary(null);
      return null;
    }
    const effectiveBranchId = branchIdOverride !== undefined ? branchIdOverride : (activeBranchIdRef.current ?? null);
    const cacheKey = effectiveBranchId || '__default__';
    const cached = serverOwnerSummaryCacheRef.current.get(cacheKey);
    if (!force && cached && Date.now() - cached.fetchedAt < 60_000) {
      setServerOwnerMonthlySummary(cached.payload);
      return cached.payload;
    }
    setIsLoadingServerOwnerMonthlySummary(true);
    try {
      const { data, error } = await prodSupabase.rpc('get_owner_monthly_summary', {
        p_branch_id: effectiveBranchId,
        p_months_back: 36,
      });
      if (error || !data || typeof data !== 'object' || !(data as any).ok || !Array.isArray((data as any).months)) {
        return null;
      }
      const payload = data as OwnerServerMonthlySummaryPayload;
      serverOwnerSummaryCacheRef.current.set(cacheKey, { payload, fetchedAt: Date.now() });
      setServerOwnerMonthlySummary(payload);
      return payload;
    } catch {
      return null;
    } finally {
      setIsLoadingServerOwnerMonthlySummary(false);
    }
  }, [isDemoMode]);

  const clientStoreCashSnapshot = useMemo(
    () =>
      computeStoreCashSnapshot({
        paymentMethods,
        cashDrawerState,
        cashDrawerLogs,
        cashTransfers,
        accountBalancesMeta,
        receivables,
        expenses,
        expenseMetadata,
        supplierBills,
        bankInstallments,
        privateExpenses,
      }),
    [
      paymentMethods,
      cashDrawerState,
      cashDrawerLogs,
      cashTransfers,
      accountBalancesMeta,
      receivables,
      expenses,
      expenseMetadata,
      supplierBills,
      bankInstallments,
      privateExpenses,
    ]
  );

  const clientStoreCashSnapshotRef = React.useRef(clientStoreCashSnapshot);
  useEffect(() => {
    clientStoreCashSnapshotRef.current = clientStoreCashSnapshot;
  }, [clientStoreCashSnapshot]);

  const liveStoreCashSnapshot = useMemo(
    () => mergeServerCashSnapshot(clientStoreCashSnapshot, serverCashBalances),
    [clientStoreCashSnapshot, serverCashBalances]
  );

  useEffect(() => {
    if (!hasLoadedInitialData || isDemoMode) {
      if (isDemoMode) {
        setServerCashBalances(null);
        setServerOwnerMonthlySummary(null);
      }
      return;
    }
    if (
      activeMenu === 'cashFlow' ||
      activeMenu === 'expenses' ||
      activeMenu === 'purchases' ||
      activeMenu === 'ownerFinance' ||
      activeMenu === 'reports' ||
      activeMenu === 'receivables'
    ) {
      void fetchServerCashBalances();
    }
    if (activeMenu === 'ownerFinance') {
      void fetchServerOwnerMonthlySummary(false);
    }
  }, [hasLoadedInitialData, isDemoMode, activeBranchId, activeMenu, fetchServerCashBalances, fetchServerOwnerMonthlySummary]);

  const cashMethodIds = useMemo(
    () => new Set(paymentMethods.filter(m => m.type === 'Tunai').map(m => m.id)),
    [paymentMethods]
  );

  const ensureCashOutAllowed = useCallback(async (
    input: CashOutValidationInput & { txDate?: string; previousDate?: string }
  ): Promise<boolean> => {
    const freshServer = isDemoMode ? null : await fetchServerCashBalances();
    const snapshot = mergeServerCashSnapshot(clientStoreCashSnapshotRef.current, freshServer ?? serverCashBalances);
    const effectivePreviousOutflow = resolveEffectivePreviousOutflow({
      previousOutflow: input.previousOutflow
        ? { ...input.previousOutflow, date: input.previousDate }
        : undefined,
      nextDate: input.txDate,
      nextFundingSource: input.fundingSource,
      nextFundingAccountId: input.fundingAccountId,
      cashDrawerState,
      accountBalancesMeta,
      paymentMethods,
    });
    const check = validateCashOutAvailability(snapshot, {
      ...input,
      previousOutflow: effectivePreviousOutflow,
    });
    if (!check.ok) {
      alert(check.message);
      return false;
    }
    return true;
  }, [isDemoMode, fetchServerCashBalances, serverCashBalances, cashDrawerState, accountBalancesMeta, paymentMethods]);

  const ensureTransferOutAllowed = useCallback(async (fromAccountId: string, amount: number, fromAccountName?: string): Promise<boolean> => {
    const freshServer = isDemoMode ? null : await fetchServerCashBalances();
    const snapshot = mergeServerCashSnapshot(clientStoreCashSnapshotRef.current, freshServer ?? serverCashBalances);
    const check = validateAccountTransferOut(snapshot, {
      fromAccountId,
      fromAccountName,
      amount,
      cashMethodIds,
    });
    if (!check.ok) {
      alert(check.message);
      return false;
    }
    return true;
  }, [isDemoMode, fetchServerCashBalances, serverCashBalances, cashMethodIds]);

  const getFinishingRulesStorageKey = (tid?: string | null) =>
    tid ? `saas_finishing_space_rules_${tid}` : null;


  const [coreLoadedCutoffYmd, setCoreLoadedCutoffYmd] = useState<string>('');
  const [loadedHistoryRanges, setLoadedHistoryRanges] = useState<DateRangeWindow[]>([]);
  const [purchasesLoadedCutoffYmd, setPurchasesLoadedCutoffYmd] = useState<string>('');
  const [loadedPurchaseRanges, setLoadedPurchaseRanges] = useState<DateRangeWindow[]>([]);
  const [isFullPurchasesLoaded, setIsFullPurchasesLoaded] = useState<boolean>(false);
  const [payrollLoadedCutoffYmd, setPayrollLoadedCutoffYmd] = useState<string>('');
  const [loadedPayrollRanges, setLoadedPayrollRanges] = useState<DateRangeWindow[]>([]);
  const [isFullPayrollLoaded, setIsFullPayrollLoaded] = useState<boolean>(false);

  const resetLazyModulesState = useCallback(() => {
    fetchEpochRef.current += 1;
    loadedLazyModulesRef.current = new Set();
    inFlightLazyModulesRef.current = new Map();
    setLoadedLazyModules([]);
    setLoadingLazyModules([]);
    setLazyModuleError(null);
    setServerCashBalances(null);
    setServerOwnerMonthlySummary(null);
    serverOwnerSummaryCacheRef.current.clear();
    setCoreLoadedCutoffYmd('');
    setLoadedHistoryRanges([]);
    setPurchasesLoadedCutoffYmd('');
    setLoadedPurchaseRanges([]);
    setIsFullPurchasesLoaded(false);
    setPayrollLoadedCutoffYmd('');
    setLoadedPayrollRanges([]);
    setIsFullPayrollLoaded(false);
    // Reset seluruh state modul lazy ke fallback aman agar tidak ada undefined/NaN atau data cabang lama
    setEmployees([]);
    setSalaries([]);
    setAttendance([]);
    setPayrollRecords([]);
    setSuppliers([]);
    setPurchases([]);
    setSupplierBills([]);
    setOwnerTransactions([]);
    setCashDrawerLogs([]);
    setCashTransfers([]);
    setPrivateExpenses([]);
    setInventory([]);
    setInventoryMetadata({});
    productCostMetadataRef.current = {};
    setProductCostMetadata({});
    finishingCostMetadataRef.current = {};
    setFinishingCostMetadata({});
    setWasteRecords([]);
    stockOpnameLogsRef.current = [];
    setStockOpnameLogs([]);
    activityLogTableUnavailableRef.current = false;
    wasteItemProfilesRef.current = {};
    setWasteItemProfiles({});
    setExpenseMetadata({});
    setLegacyMonthlyIncomes([]);
    setLegacyMonthlyExpenses([]);
    setLegacyReceivables([]);
    setAssets([]);
    setDebts([]);
  }, []);

  const clearAllData = useCallback(() => {
    console.log("Clearing all application data.");
    clearWorkspaceSessionCache();
    appSettingsFallbacksRef.current = {};
    resetLazyModulesState();
    setProfile(null);
    setAllOrders([]);
    setUnprocessedOrders([]);
    setBoardData({ queue: [], printing: [], warehouse: [], delivered: [] });
    setReceivables([]);
    setExpenses([]);
    setProducts([]);
    setCategories([]);
    setFinishings([]);
    setCustomers([]);
    setUsers([]);
    setMenuPermissions(DEFAULT_MENU_PERMISSIONS);
    setNotificationSettings(DEFAULT_NOTIFICATION_SETTINGS);
    setStoreInfo(DEFAULT_STORE_INFO);
    setResolvedLogoUrl('');
    setThemeSettings(DEFAULT_THEME_SETTINGS);
    setTenantInfo(null);
    setBranches([]);
    setSettingsInitialTab(undefined);
    setReceivablesSearchPreset(null);
    setProductionSearchPreset(null);
    setShowSuspendedExport(false);
    setUnprovisionedNotice('');
    setIsExpiryBannerDismissed(false);
    setPaymentMethods(DEFAULT_PAYMENT_METHODS);
    setInventoryCheckStatus({});
    setProductCostGroups([]);
    setBankInstallments([]);
    setNoteCounter(1);
    setNotePrefix('INV-');
    setInitialCash(0);
    setCashDrawerState(createDefaultCashDrawerState(0));
    setAccountBalancesMeta({});
    setOwnerFinanceConfig(DEFAULT_OWNER_FINANCE_CONFIG);
    setOwnerMonthlyClosings([]);
    setFinishingSpaceRules(DEFAULT_FINISHING_SPACE_RULES);
    setNotifications([]);
    setActiveBranchId(null);
    activeBranchIdRef.current = null;
    activeBranchIdGlobal = null;
    setIsOwnerFlag(false);
  }, [resetLazyModulesState]);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (isDemoMode || !prodSupabase) return null;
    const { data } = await prodSupabase.auth.getSession();
    return data?.session?.access_token || null;
  }, [isDemoMode]);

  const fetchBranches = useCallback(async (tokenOverride?: string | null): Promise<{ branches: BranchItem[]; isOwner: boolean }> => {
    if (isDemoMode) {
      setBranches([]);
      return { branches: [], isOwner: true };
    }
    try {
      const token = tokenOverride || (await getAccessToken());
      if (!token) return { branches: [], isOwner: false };
      const res = await fetch('/api/branches', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return { branches: [], isOwner: false };
      const body = await res.json().catch(() => ({}));
      const list: BranchItem[] = Array.isArray(body?.branches) ? body.branches : [];
      const ownerFlag = Boolean(body?.isOwner);
      setBranches(list);
      setIsOwnerFlag(ownerFlag);
      return { branches: list, isOwner: ownerFlag };
    } catch {
      return { branches: [], isOwner: false };
    }
  }, [getAccessToken, isDemoMode]);

  const refreshTenantInfo = useCallback(async () => {
    if (isDemoMode) return;
    const activeTenantId = tenantIdRef.current;
    if (!activeTenantId || !prodSupabase) return;
    const baseSelect =
      'id, name, owner_user_id, plan, status, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, max_users, max_branches, auto_renew, cancelled_at, cancel_at_period_end, created_at';
    let tenantRes: { data: Record<string, any> | null; error: { message?: string } | null } = await prodSupabase
      .from('tenants')
      .select(`${baseSelect}, public_slug, menu_permissions_override`)
      .eq('id', activeTenantId)
      .single();
    if (tenantRes.error) {
      tenantRes = await prodSupabase
        .from('tenants')
        .select(`${baseSelect}, menu_permissions_override`)
        .eq('id', activeTenantId)
        .single();
      if (tenantRes.error) {
        tenantRes = await prodSupabase
          .from('tenants')
          .select(baseSelect)
          .eq('id', activeTenantId)
          .single();
      }
    }
    const tenantRow = tenantRes.data;
    if (tenantRow) {
      setTenantInfo({
        id: tenantRow.id,
        name: tenantRow.name,
        publicSlug: tenantRow.public_slug || null,
        ownerUserId: tenantRow.owner_user_id || null,
        plan: tenantRow.plan,
        status: tenantRow.status,
        trialEndsAt: tenantRow.trial_ends_at,
        currentPeriodEnd: tenantRow.current_period_end,
        pastDueSince: tenantRow.past_due_since,
        gracePeriodEndsAt: tenantRow.grace_period_ends_at,
        maxUsers: tenantRow.max_users,
        maxBranches: tenantRow.max_branches,
        autoRenew: tenantRow.auto_renew,
        cancelledAt: tenantRow.cancelled_at,
        cancelAtPeriodEnd: tenantRow.cancel_at_period_end,
        menuOverrides: sanitizeTenantMenuOverrides(tenantRow.menu_permissions_override),
        createdAt: tenantRow.created_at,
      });
    }
  }, [isDemoMode]);

  const fetchCoreData = useCallback(async (
    branchIdOverride?: string | null,
    progressOptions?: { title?: string; subtitle?: string; forceFresh?: boolean }
  ) => {
    const effectiveBranchId = isDemoMode ? null : (branchIdOverride ?? activeBranchIdRef.current ?? null);
    console.log("Fetching core workspace data from Supabase for branch:", effectiveBranchId || 'default');

    // Reset cache modul lazy setiap kali muat ulang data inti / pindah cabang / sinkronisasi
    resetLazyModulesState();
    const requestEpoch = fetchEpochRef.current;

    const baseTitle = progressOptions?.title || (
      isDemoMode
        ? 'Menyiapkan ruang simulasi demo...'
        : 'Memuat data inti 30 hari terakhir & piutang aktif...'
    );
    const totalModules = CORE_STARTUP_MODULE_COUNT;
    const PROGRESS_MIN_INTERVAL_MS = 450;
    const PROGRESS_RECORD_STEP = 3000;
    const PROGRESS_MODULE_STEP = 2;

    let completedModules = 0;
    let loadedRecords = 0;
    let lastReportAt = 0;
    let lastCommittedModules = -1;
    let lastCommittedRecords = -1;
    let lastCommittedSubtitle = '';
    let progressFlushTimer: ReturnType<typeof setTimeout> | null = null;

    const getDynamicSubtitle = (done: number) => {
      if (progressOptions?.subtitle && done < 2) return progressOptions.subtitle;
      const ratio = done / totalModules;
      if (ratio < 0.45) {
        return isDemoMode
          ? 'Mengambil order, piutang aktif penuh, pelanggan, dan katalog produk...'
          : 'Mengambil transaksi 30 hari terakhir, seluruh piutang aktif, pelanggan, dan katalog produk...';
      }
      if (ratio < 0.85) return 'Menyinkronkan pengeluaran operasional, profil tim, dan pengaturan toko...';
      return 'Menyelesaikan penyiapan dashboard & workspace utama...';
    };

    const clearPendingProgressFlush = () => {
      if (progressFlushTimer !== null) {
        clearTimeout(progressFlushTimer);
        progressFlushTimer = null;
      }
    };

    const commitProgress = (force = false) => {
      if (requestEpoch !== fetchEpochRef.current) return;
      const nextSubtitle = getDynamicSubtitle(completedModules);
      if (
        !force &&
        completedModules === lastCommittedModules &&
        loadedRecords === lastCommittedRecords &&
        nextSubtitle === lastCommittedSubtitle
      ) {
        return;
      }
      lastReportAt = Date.now();
      lastCommittedModules = completedModules;
      lastCommittedRecords = loadedRecords;
      lastCommittedSubtitle = nextSubtitle;
      const snapshot: WorkspaceLoadProgress = {
        title: baseTitle,
        subtitle: nextSubtitle,
        completedModules,
        totalModules,
        loadedRecords,
      };
      setWorkspaceLoadProgress((prev) =>
        prev.title === snapshot.title &&
        prev.subtitle === snapshot.subtitle &&
        prev.completedModules === snapshot.completedModules &&
        prev.totalModules === snapshot.totalModules &&
        prev.loadedRecords === snapshot.loadedRecords
          ? prev
          : snapshot
      );
    };

    const reportProgress = (force = false) => {
      if (requestEpoch !== fetchEpochRef.current) return;
      if (force) {
        clearPendingProgressFlush();
        commitProgress(true);
        return;
      }

      const elapsed = Date.now() - lastReportAt;
      const moduleDelta = completedModules - lastCommittedModules;
      const recordDelta = loadedRecords - lastCommittedRecords;
      const hasMeaningfulChange =
        moduleDelta >= PROGRESS_MODULE_STEP ||
        recordDelta >= PROGRESS_RECORD_STEP ||
        (moduleDelta > 0 && elapsed >= PROGRESS_MIN_INTERVAL_MS);

      if (!hasMeaningfulChange && moduleDelta === 0) {
        return;
      }

      if (elapsed >= PROGRESS_MIN_INTERVAL_MS && hasMeaningfulChange) {
        clearPendingProgressFlush();
        commitProgress(false);
        return;
      }

      if (progressFlushTimer === null) {
        const waitMs = Math.max(50, PROGRESS_MIN_INTERVAL_MS - elapsed);
        progressFlushTimer = setTimeout(() => {
          progressFlushTimer = null;
          commitProgress(false);
        }, waitMs);
      }
    };

    const applyCoreDataMap = (dataMap: { [key: string]: any }) => {
      setAllOrders(Array.isArray(dataMap.orders) ? dataMap.orders : []);
      setReceivables(Array.isArray(dataMap.receivables) ? dataMap.receivables : []);
      setProducts(Array.isArray(dataMap.products) ? dataMap.products : []);
      setCategories(Array.isArray(dataMap.categories) ? dataMap.categories : []);
      setFinishings(Array.isArray(dataMap.finishings) ? dataMap.finishings : []);
      setCustomers(Array.isArray(dataMap.customers) ? dataMap.customers : []);
      setExpenses(Array.isArray(dataMap.expenses) ? dataMap.expenses : []);

      if (dataMap.app_sequences) {
        setNoteCounter(dataMap.app_sequences.current_value);
        setNotePrefix(dataMap.app_sequences.prefix || 'INV-');
      } else {
        setNoteCounter(1);
        setNotePrefix('INV-');
      }

      const profilesFromDB = (Array.isArray(dataMap.profiles) ? dataMap.profiles : []) as { id: number, uuid: string | null, tenant_id?: string | null, branch_id?: string | null, name: string, level: UserLevel, position?: string | null, email?: string | null }[];
      const mappedProfiles: Profile[] = profilesFromDB.map(p => ({
        id: p.uuid || `temp-id-${p.id}`,
        name: p.name,
        level: p.level,
        ...(p.position ? { position: p.position } : {}),
        ...(p.email ? { email: p.email } : {}),
        ...(p.tenant_id ? { tenantId: p.tenant_id } : {}),
        ...(p.branch_id ? { branchId: p.branch_id } : {}),
      }));
      setUsers(mappedProfiles);

      // Process settings (prioritaskan baris cabang aktif untuk key operasional, dan baris global untuk branding/tema/akses)
      const settings = Array.isArray(dataMap.app_settings) ? dataMap.app_settings : [];
      const pickSetting = (key: string) => {
        const matches = settings.filter((s: any) => s.key === key);
        if (matches.length === 0) return undefined;
        if (GLOBAL_APP_SETTINGS_KEYS.has(key)) {
          return matches.find((s: any) => !s.branch_id) || matches[0];
        }
        if (effectiveBranchId) {
          return matches.find((s: any) => s.branch_id === effectiveBranchId) || undefined;
        }
        return matches[0];
      };

      const menuPermsSetting = pickSetting('menuPermissions');
      const notifSetting = pickSetting('notificationSettings');
      const tenantAiSetting = pickSetting(TENANT_AI_SETTINGS_APP_KEY);
      const storeInfoSetting = pickSetting('storeInfo');
      const themeSetting = pickSetting('themeSettings');
      const initialCashSetting = pickSetting('initialCash');
      const paymentMethodsSetting = pickSetting('paymentMethods');
      const finishingSpaceRulesSetting = pickSetting('finishingSpaceRules');
      const inventoryCheckStatusSetting = pickSetting('inventoryCheckStatus');
      const productCostGroupsSetting = pickSetting('productCostGroups');
      const bankInstallmentsSetting = pickSetting('bankInstallments');
      const cashDrawerStateSetting = pickSetting('cashDrawerState');
      const accountBalancesMetaSetting = pickSetting('accountBalancesMeta');
      const ownerFinanceConfigSetting = pickSetting('ownerFinanceConfig');
      const ownerMonthlyClosingsSetting = pickSetting('ownerMonthlyClosings');
      const payrollExpenseLinksSetting = pickSetting('payrollExpenseLinks');
      const wasteRecordsSetting = pickSetting('wasteRecords');
      const stockOpnameLogsSetting = pickSetting('stockOpnameLogs');
      const wasteItemProfilesSetting = pickSetting('wasteItemProfiles');
      const finishingCostMetadataSetting = pickSetting('finishingCostMetadata');

      // Simpan fallback lama berbasis app_settings untuk modul lazy (kompatibilitas skema terdahulu)
      appSettingsFallbacksRef.current = {
        expenseMetadata: pickSetting('expenseMetadata')?.value,
        inventoryMetadata: pickSetting('inventoryMetadata')?.value,
        productCostMetadata: pickSetting('productCostMetadata')?.value,
        purchases: pickSetting('purchases')?.value,
        supplierBills: pickSetting('supplierBills')?.value,
        privateExpenses: pickSetting('privateExpenses')?.value,
        cashDrawerLogs: pickSetting('cashDrawerLogs')?.value,
        cashTransfers: pickSetting('cashTransfers')?.value,
        ownerTransactions: pickSetting('ownerTransactions')?.value,
      };

      if (menuPermsSetting && menuPermsSetting.value) {
        setMenuPermissions(normalizeMenuPermissions(menuPermsSetting.value as MenuPermissions));
      }
      if (notifSetting && notifSetting.value) {
        setNotificationSettings({ ...DEFAULT_NOTIFICATION_SETTINGS, ...notifSetting.value });
      }
      if (isDemoMode) {
        const demoAi = readDemoTenantAiSettings();
        setTenantAiSettings(demoAi);
        setCachedTenantAiSettings(demoAi);
      } else {
        const hydratedTenantAi = normalizeTenantAiSettings(tenantAiSetting?.value);
        setTenantAiSettings(hydratedTenantAi);
        setCachedTenantAiSettings(hydratedTenantAi);
      }
      if (storeInfoSetting && storeInfoSetting.value) {
        setStoreInfo({ ...DEFAULT_STORE_INFO, ...(storeInfoSetting.value as Partial<StoreInfo>) });
      }
      if (themeSetting && themeSetting.value) {
        setThemeSettings({ ...DEFAULT_THEME_SETTINGS, ...(themeSetting.value as Partial<ThemeSettings>) });
      }
      if (paymentMethodsSetting && Array.isArray(paymentMethodsSetting.value)) {
        setPaymentMethods(paymentMethodsSetting.value);
      } else {
        setPaymentMethods(DEFAULT_PAYMENT_METHODS);
      }
      if (inventoryCheckStatusSetting && inventoryCheckStatusSetting.value && typeof inventoryCheckStatusSetting.value === 'object') {
        setInventoryCheckStatus(inventoryCheckStatusSetting.value);
      } else {
        setInventoryCheckStatus({});
      }
      if (productCostGroupsSetting && Array.isArray(productCostGroupsSetting.value)) {
        setProductCostGroups(productCostGroupsSetting.value);
      } else {
        setProductCostGroups([]);
      }
      if (bankInstallmentsSetting && Array.isArray(bankInstallmentsSetting.value)) {
        setBankInstallments(bankInstallmentsSetting.value);
      } else {
        setBankInstallments([]);
      }
      if (finishingSpaceRulesSetting && Array.isArray(finishingSpaceRulesSetting.value)) {
        setFinishingSpaceRules(finishingSpaceRulesSetting.value);
        try {
          const storageKey = getFinishingRulesStorageKey(effectiveBranchId || tenantIdRef.current);
          if (storageKey) {
            localStorage.setItem(storageKey, JSON.stringify(finishingSpaceRulesSetting.value));
          }
        } catch {
          // Ignore storage error
        }
      } else {
        setFinishingSpaceRules(DEFAULT_FINISHING_SPACE_RULES);
      }
      const parsedInitialCash = (initialCashSetting && typeof initialCashSetting.value === 'number') ? initialCashSetting.value : 0;
      setInitialCash(parsedInitialCash);
      if (cashDrawerStateSetting && cashDrawerStateSetting.value && typeof cashDrawerStateSetting.value === 'object') {
        setCashDrawerState(cashDrawerStateSetting.value as CashDrawerState);
      } else {
        setCashDrawerState(createDefaultCashDrawerState(parsedInitialCash));
      }
      if (accountBalancesMetaSetting && accountBalancesMetaSetting.value && typeof accountBalancesMetaSetting.value === 'object') {
        setAccountBalancesMeta(accountBalancesMetaSetting.value);
      } else {
        setAccountBalancesMeta({});
      }
      if (ownerFinanceConfigSetting && ownerFinanceConfigSetting.value && typeof ownerFinanceConfigSetting.value === 'object') {
        setOwnerFinanceConfig({ ...DEFAULT_OWNER_FINANCE_CONFIG, ...ownerFinanceConfigSetting.value });
      } else {
        setOwnerFinanceConfig(DEFAULT_OWNER_FINANCE_CONFIG);
      }
      if (ownerMonthlyClosingsSetting && Array.isArray(ownerMonthlyClosingsSetting.value)) {
        setOwnerMonthlyClosings(ownerMonthlyClosingsSetting.value);
      } else {
        setOwnerMonthlyClosings([]);
      }
      if (payrollExpenseLinksSetting && payrollExpenseLinksSetting.value && typeof payrollExpenseLinksSetting.value === 'object' && !Array.isArray(payrollExpenseLinksSetting.value)) {
        setPayrollExpenseLinks(payrollExpenseLinksSetting.value as Record<string, PayrollExpenseLink>);
      } else {
        setPayrollExpenseLinks({});
      }
      if (wasteRecordsSetting && Array.isArray(wasteRecordsSetting.value)) {
        setWasteRecords(wasteRecordsSetting.value as WasteRecord[]);
      } else {
        setWasteRecords([]);
      }
      if (stockOpnameLogsSetting && Array.isArray(stockOpnameLogsSetting.value)) {
        const parsedOpnameLogs = (stockOpnameLogsSetting.value as StockOpnameRecord[]).slice(0, MAX_STOCK_OPNAME_LOGS);
        stockOpnameLogsRef.current = parsedOpnameLogs;
        setStockOpnameLogs(parsedOpnameLogs);
      } else {
        stockOpnameLogsRef.current = [];
        setStockOpnameLogs([]);
      }
      if (wasteItemProfilesSetting && wasteItemProfilesSetting.value && typeof wasteItemProfilesSetting.value === 'object' && !Array.isArray(wasteItemProfilesSetting.value)) {
        const parsedWasteProfiles = wasteItemProfilesSetting.value as Record<number, WasteItemProfile>;
        wasteItemProfilesRef.current = parsedWasteProfiles;
        setWasteItemProfiles(parsedWasteProfiles);
      } else {
        wasteItemProfilesRef.current = {};
        setWasteItemProfiles({});
      }
      if (finishingCostMetadataSetting && finishingCostMetadataSetting.value && typeof finishingCostMetadataSetting.value === 'object' && !Array.isArray(finishingCostMetadataSetting.value)) {
        const parsedFinishingMeta = finishingCostMetadataSetting.value as Record<number, FinishingCostMeta>;
        finishingCostMetadataRef.current = parsedFinishingMeta;
        setFinishingCostMetadata(parsedFinishingMeta);
      } else {
        finishingCostMetadataRef.current = {};
        setFinishingCostMetadata({});
      }
    };

    const todayYmd = new Date().toISOString().substring(0, 10);
    const coreCacheKey = buildWorkspaceCacheKey(
      tenantIdRef.current,
      effectiveBranchId,
      'core_startup_30d',
      todayYmd
    );

    if (!isDemoMode && !progressOptions?.forceFresh) {
      const cachedCore = getWorkspaceSessionCache<{ [key: string]: any }>(coreCacheKey);
      if (cachedCore) {
        completedModules = totalModules;
        reportProgress(true);
        applyCoreDataMap(cachedCore);
        console.log("Core startup data restored from bounded session cache.");
        return;
      }
    }

    reportProgress(true);

    const trackBatch = (batchCount: number) => {
      if (batchCount <= 0) return;
      loadedRecords += batchCount;
      reportProgress(false);
    };

    const trackModule = <T,>(promise: Promise<T>): Promise<T> =>
      promise.finally(() => {
        completedModules += 1;
        reportProgress(completedModules === totalModules);
      });

    const fetchSequenceForBranch = async () => {
      if (effectiveBranchId) {
        const res = await supabase
          .from('app_sequences')
          .select('current_value, prefix')
          .eq('name', 'order_nota')
          .eq('branch_id', effectiveBranchId)
          .maybeSingle();
        if (!res.error) return res;
        if (!(res.error.message || '').toLowerCase().includes('branch_id')) return res;
      }
      return await supabase.from('app_sequences').select('current_value, prefix').eq('name', 'order_nota').maybeSingle();
    };

    // Mode Demo 1 Jam: tetap pakai jalur penuh lokal terisolasi (tanpa filter PostgREST / RPC produksi)
    if (isDemoMode) {
      const coreFetchPromises = {
        orders: trackModule(fetchAllWithPagination('orders', { branchId: null, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 3 })),
        receivables: trackModule(fetchAllWithPagination('receivables', { branchId: null, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 3 })),
        products: trackModule(fetchAllWithPagination('products', { branchId: null, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 2 })),
        categories: trackModule(fetchAllWithPagination('categories', { branchId: null, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 2 })),
        finishings: trackModule(fetchAllWithPagination('finishings', { branchId: null, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 2 })),
        customers: trackModule(fetchAllWithPagination('customers', { branchId: null, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 3 })),
        expenses: trackModule(fetchAllWithPagination('expenses', { branchId: null, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 3 })),
        profiles: trackModule(fetchAllWithPagination('profiles', { branchId: null, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 2 })),
        app_settings: trackModule(fetchAllWithPagination('app_settings', { branchId: null, mode: 'app_settings', onBatchLoaded: trackBatch, reportEveryBatches: 2 })),
        app_sequences: trackModule(fetchSequenceForBranch()),
      };

      let results: any[];
      try {
        results = await Promise.all(Object.values(coreFetchPromises));
      } finally {
        clearPendingProgressFlush();
      }
      if (requestEpoch !== fetchEpochRef.current) return;

      const dataMap: { [key: string]: any } = {};
      Object.keys(coreFetchPromises).forEach((key, index) => {
        const { data, error } = results[index];
        if (error) console.error(`Error fetching ${key}:`, error.message);
        dataMap[key] = data || (key === 'app_sequences' ? null : []);
      });
      reportProgress(true);
      applyCoreDataMap(dataMap);
      loadedLazyModulesRef.current.add('fullHistory');
      setLoadedLazyModules((prev) => (prev.includes('fullHistory') ? prev : [...prev, 'fullHistory']));
      setCoreLoadedCutoffYmd('');
      setIsFullPurchasesLoaded(true);
      setIsFullPayrollLoaded(true);
      console.log("Core startup demo data fetched and processed.");
      return;
    }

    // Produksi — Fase 1: Pemuatan default 30 hari terakhir + 100% piutang aktif & periode Kas Laci
    const appSettingsPromise = trackModule(
      fetchAllWithPagination('app_settings', { branchId: effectiveBranchId, mode: 'app_settings', onBatchLoaded: trackBatch, reportEveryBatches: 2 })
    );
    const appSequencesPromise = trackModule(fetchSequenceForBranch());
    const profilesPromise = trackModule(
      fetchAllWithPagination('profiles', { branchId: effectiveBranchId, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 2 })
    );
    const categoriesPromise = trackModule(
      fetchAllWithPagination('categories', { branchId: effectiveBranchId, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 2 })
    );
    const finishingsPromise = trackModule(
      fetchAllWithPagination('finishings', { branchId: effectiveBranchId, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 2 })
    );
    const productsPromise = trackModule(
      fetchAllWithPagination('products', { branchId: effectiveBranchId, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 2 })
    );
    const customersPromise = trackModule(
      fetchAllWithPagination('customers', { branchId: effectiveBranchId, mode: 'branch', onBatchLoaded: trackBatch, reportEveryBatches: 3 })
    );

    let dataMap: { [key: string]: any };
    try {
      // Ambil app_settings terlebih dahulu (tabel kecil) agar periodStartDate Kas Laci ikut tercakup
      const appSettingsRes = await appSettingsPromise;
      if (requestEpoch !== fetchEpochRef.current) return;

      const settingsList = Array.isArray(appSettingsRes.data) ? appSettingsRes.data : [];
      const cashDrawerRow = settingsList.find((s: any) =>
        s.key === 'cashDrawerState' && (effectiveBranchId ? s.branch_id === effectiveBranchId : true)
      );
      const cashDrawerPeriodStart =
        cashDrawerRow?.value && typeof cashDrawerRow.value === 'object'
          ? (cashDrawerRow.value as CashDrawerState).periodStartDate
          : null;

      const effectiveCutoffYmd = resolveEffectiveCutoffYmd(DEFAULT_STARTUP_WINDOW_DAYS, [cashDrawerPeriodStart]);
      setCoreLoadedCutoffYmd(effectiveCutoffYmd);

      // Jalankan query terarah berbasis indeks (30 hari / periode kas laci + 100% piutang aktif & produksi berjalan)
      const fetchTargetedReceivables = async () => {
        const [unpaidRes, activeProdRes, recentDeliveryRes, recentDueRes, recentPaidIdsRes] = await Promise.all([
          fetchAllWithPagination('receivables', {
            branchId: effectiveBranchId,
            mode: 'branch',
            onBatchLoaded: trackBatch,
            reportEveryBatches: 3,
            applyFilters: (q) => q.eq('paymentStatus', 'Belum Lunas'),
          }),
          fetchAllWithPagination('receivables', {
            branchId: effectiveBranchId,
            mode: 'branch',
            onBatchLoaded: trackBatch,
            reportEveryBatches: 3,
            applyFilters: (q) => q.neq('productionStatus', 'Telah Dikirim'),
          }),
          fetchAllWithPagination('receivables', {
            branchId: effectiveBranchId,
            mode: 'branch',
            onBatchLoaded: trackBatch,
            reportEveryBatches: 3,
            applyFilters: (q) => q.gte('deliveryDate', effectiveCutoffYmd),
          }),
          fetchAllWithPagination('receivables', {
            branchId: effectiveBranchId,
            mode: 'branch',
            onBatchLoaded: trackBatch,
            reportEveryBatches: 3,
            applyFilters: (q) => q.gte('due', effectiveCutoffYmd),
          }),
          supabase.rpc('get_recent_paid_receivable_ids', {
            p_branch_id: effectiveBranchId,
            p_since_date: effectiveCutoffYmd,
          }),
        ]);

        const baseMerged = mergeUniqueRecordsById<ReceivableItem>(
          Array.isArray(unpaidRes.data) ? unpaidRes.data : [],
          Array.isArray(activeProdRes.data) ? activeProdRes.data : [],
          Array.isArray(recentDeliveryRes.data) ? recentDeliveryRes.data : [],
          Array.isArray(recentDueRes.data) ? recentDueRes.data : []
        );

        let extraPaidReceivables: ReceivableItem[] = [];
        if (!recentPaidIdsRes.error && Array.isArray(recentPaidIdsRes.data) && recentPaidIdsRes.data.length > 0) {
          const existingIds = new Set(baseMerged.map((r) => r.id));
          const missingRecentPaidIds = recentPaidIdsRes.data
            .map((row: any) => (typeof row === 'string' ? row : row?.id))
            .filter((id: any): id is string => typeof id === 'string' && id.length > 0 && !existingIds.has(id));
          if (missingRecentPaidIds.length > 0) {
            const extraRes = await fetchRowsByIdsChunked<ReceivableItem>(
              supabase,
              'receivables',
              missingRecentPaidIds,
              { branchId: effectiveBranchId, onBatchLoaded: trackBatch }
            );
            if (!extraRes.error && Array.isArray(extraRes.data)) {
              extraPaidReceivables = extraRes.data;
            }
          }
        } else if (recentPaidIdsRes.error && !isMissingRpcOrBranchColumnError(recentPaidIdsRes.error)) {
          console.warn('RPC get_recent_paid_receivable_ids skipped:', recentPaidIdsRes.error.message);
        }

        const firstError = unpaidRes.error || activeProdRes.error || recentDeliveryRes.error || recentDueRes.error;
        return {
          data: mergeUniqueRecordsById<ReceivableItem>(baseMerged, extraPaidReceivables),
          error: firstError || null,
        };
      };

      const expensesPromise = trackModule(
        fetchAllWithPagination('expenses', {
          branchId: effectiveBranchId,
          mode: 'branch',
          onBatchLoaded: trackBatch,
          reportEveryBatches: 3,
          applyFilters: (q) => q.gte('date', effectiveCutoffYmd),
        })
      );

      const receivablesPromise = trackModule(fetchTargetedReceivables());

      const recentOrdersPromise = fetchAllWithPagination('orders', {
        branchId: effectiveBranchId,
        mode: 'branch',
        onBatchLoaded: trackBatch,
        reportEveryBatches: 3,
        applyFilters: (q) => q.gte('orderDate', effectiveCutoffYmd),
      });

      const olderUnprocessedOrdersPromise = supabase.rpc('get_older_unprocessed_orders', {
        p_branch_id: effectiveBranchId,
        p_before_date: effectiveCutoffYmd,
      });

      const ordersWithParentPromise = trackModule(
        (async () => {
          const [recentOrdersRes, olderUnprocessedRes, receivablesRes] = await Promise.all([
            recentOrdersPromise,
            olderUnprocessedOrdersPromise,
            receivablesPromise,
          ]);

          const recentOrders = Array.isArray(recentOrdersRes.data) ? (recentOrdersRes.data as SavedOrder[]) : [];
          let olderUnprocessed: SavedOrder[] = [];
          if (!olderUnprocessedRes.error && Array.isArray(olderUnprocessedRes.data)) {
            olderUnprocessed = olderUnprocessedRes.data as SavedOrder[];
          } else if (olderUnprocessedRes.error && !isMissingRpcOrBranchColumnError(olderUnprocessedRes.error)) {
            console.warn('RPC get_older_unprocessed_orders skipped:', olderUnprocessedRes.error.message);
          }

          const initialOrders = mergeUniqueRecordsById<SavedOrder>(recentOrders, olderUnprocessed);
          const loadedOrderIds = new Set(initialOrders.map((o) => o.id));
          const receivableList = Array.isArray(receivablesRes.data) ? (receivablesRes.data as ReceivableItem[]) : [];
          const missingOrderIds = receivableList
            .map((r) => r.id)
            .filter((id) => Boolean(id) && !loadedOrderIds.has(id));

          let parentOrders: SavedOrder[] = [];
          if (missingOrderIds.length > 0) {
            const parentRes = await fetchRowsByIdsChunked<SavedOrder>(
              supabase,
              'orders',
              missingOrderIds,
              { branchId: effectiveBranchId, onBatchLoaded: trackBatch }
            );
            if (!parentRes.error && Array.isArray(parentRes.data)) {
              parentOrders = parentRes.data;
            }
          }

          return {
            data: mergeUniqueRecordsById<SavedOrder>(initialOrders, parentOrders),
            error: recentOrdersRes.error || null,
          };
        })()
      );

      const [
        ordersRes,
        receivablesRes,
        productsRes,
        categoriesRes,
        finishingsRes,
        customersRes,
        expensesRes,
        profilesRes,
        appSequencesRes,
      ] = await Promise.all([
        ordersWithParentPromise,
        receivablesPromise,
        productsPromise,
        categoriesPromise,
        finishingsPromise,
        customersPromise,
        expensesPromise,
        profilesPromise,
        appSequencesPromise,
      ]);

      if (requestEpoch !== fetchEpochRef.current) return;

      const pairEntries: Array<[string, any]> = [
        ['orders', ordersRes],
        ['receivables', receivablesRes],
        ['products', productsRes],
        ['categories', categoriesRes],
        ['finishings', finishingsRes],
        ['customers', customersRes],
        ['expenses', expensesRes],
        ['profiles', profilesRes],
        ['app_settings', appSettingsRes],
        ['app_sequences', appSequencesRes],
      ];

      dataMap = {};
      pairEntries.forEach(([key, res]) => {
        if (res?.error) console.error(`Error fetching ${key}:`, res.error.message);
        dataMap[key] = res?.data || (key === 'app_sequences' ? null : []);
      });
    } finally {
      clearPendingProgressFlush();
    }

    if (requestEpoch !== fetchEpochRef.current) return;
    reportProgress(true);
    applyCoreDataMap(dataMap);

    // Simpan snapshot startup 30 hari ke cache sesi in-memory terbatas (otomatis di-skip jika baris > 8.000)
    setWorkspaceSessionCache(coreCacheKey, dataMap, { ttlMs: 3 * 60 * 1000 });
    console.log("Core startup 30-day data fetched and processed.");
  }, [isDemoMode, resetLazyModulesState]);

  const loadLazyModules = useCallback(async (
    groups: LazyModuleGroup[],
    options?: { branchIdOverride?: string | null; forceReload?: boolean }
  ) => {
    const uniqueGroups = Array.from(new Set(groups));
    if (uniqueGroups.length === 0) return;

    const effectiveBranchId = isDemoMode ? null : (options?.branchIdOverride ?? activeBranchIdRef.current ?? null);
    const requestEpoch = fetchEpochRef.current;

    const tasks = uniqueGroups.map((group) => {
      if (!options?.forceReload && loadedLazyModulesRef.current.has(group)) {
        return Promise.resolve();
      }
      const existingInFlight = inFlightLazyModulesRef.current.get(group);
      if (existingInFlight && !options?.forceReload) {
        return existingInFlight;
      }

      const task = (async () => {
        setLazyModuleError(null);
        setLoadingLazyModules((prev) => (prev.includes(group) ? prev : [...prev, group]));
        try {
          const fallbacks = appSettingsFallbacksRef.current;

          if (group === 'fullHistory') {
            if (!isDemoMode) {
              const [ordersRes, receivablesRes, expensesRes, allBillsRes] = await Promise.all([
                fetchAllWithPagination('orders', { branchId: effectiveBranchId, mode: 'branch' }),
                fetchAllWithPagination('receivables', { branchId: effectiveBranchId, mode: 'branch' }),
                fetchAllWithPagination('expenses', { branchId: effectiveBranchId, mode: 'branch' }),
                fetchAllWithPagination('supplier_bills', { branchId: effectiveBranchId, mode: 'branch' }),
              ]);
              if (requestEpoch !== fetchEpochRef.current) return;
              if (Array.isArray(ordersRes.data)) {
                setAllOrders((prev) => mergeUniqueRecordsById<SavedOrder>(ordersRes.data as SavedOrder[], prev));
              }
              if (Array.isArray(receivablesRes.data)) {
                setReceivables((prev) => mergeUniqueRecordsById<ReceivableItem>(receivablesRes.data as ReceivableItem[], prev));
              }
              if (Array.isArray(expensesRes.data)) {
                setExpenses((prev) => mergeUniqueRecordsById<ExpenseItem>(expensesRes.data as ExpenseItem[], prev));
              }
              if (Array.isArray(allBillsRes.data)) {
                const normalizedBills: SupplierBill[] = [...allBillsRes.data]
                  .map((b: any) => ({ ...b, payments: Array.isArray(b.payments) ? b.payments : [] }))
                  .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.id || '').localeCompare(a.id || ''));
                setSupplierBills((prev) => mergeUniqueRecordsById<SupplierBill>(normalizedBills, prev));
              }
            }
          } else if (group === 'hrPayroll') {
            const payrollCutoffYmd = resolveEffectiveCutoffYmd(90);
            const [empRes, salRes, attRes, payRes] = await Promise.all([
              fetchAllWithPagination('employees', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('salaries', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('attendance', {
                branchId: effectiveBranchId,
                mode: 'branch',
                ...(isDemoMode ? {} : { applyFilters: (q) => q.gte('date', payrollCutoffYmd) }),
              }),
              fetchAllWithPagination('payroll_records', {
                branchId: effectiveBranchId,
                mode: 'branch',
                ...(isDemoMode ? {} : { applyFilters: (q) => q.gte('endDate', payrollCutoffYmd) }),
              }),
            ]);
            if (requestEpoch !== fetchEpochRef.current) return;
            setEmployees(Array.isArray(empRes.data) ? empRes.data : []);
            setSalaries(Array.isArray(salRes.data) ? salRes.data : []);
            setAttendance(Array.isArray(attRes.data) ? attRes.data : []);
            setPayrollRecords(Array.isArray(payRes.data) ? payRes.data : []);
            setPayrollLoadedCutoffYmd(isDemoMode ? '' : payrollCutoffYmd);
            setIsFullPayrollLoaded(isDemoMode);
          } else if (group === 'procurement') {
            const purchasesCutoffYmd = resolveEffectiveCutoffYmd(60);
            const [supRes, purRes, unpaidBillRes, recentBillRes] = await Promise.all([
              fetchAllWithPagination('suppliers', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('purchases', {
                branchId: effectiveBranchId,
                mode: 'branch',
                ...(isDemoMode ? {} : { applyFilters: (q) => q.gte('date', purchasesCutoffYmd) }),
              }),
              fetchAllWithPagination('supplier_bills', {
                branchId: effectiveBranchId,
                mode: 'branch',
                ...(isDemoMode ? {} : { applyFilters: (q) => q.neq('status', 'Lunas') }),
              }),
              isDemoMode
                ? Promise.resolve({ data: [], error: null })
                : fetchAllWithPagination('supplier_bills', {
                    branchId: effectiveBranchId,
                    mode: 'branch',
                    applyFilters: (q) => q.gte('date', purchasesCutoffYmd),
                  }),
            ]);
            if (requestEpoch !== fetchEpochRef.current) return;
            setSuppliers(Array.isArray(supRes.data) ? supRes.data : []);
            if (Array.isArray(purRes.data)) {
              const normalizedPurchases: PurchaseRecord[] = [...purRes.data]
                .map((p: any) => ({ ...p, items: Array.isArray(p.items) ? p.items : [] }))
                .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
              setPurchases(normalizedPurchases);
            } else if (Array.isArray(fallbacks.purchases)) {
              setPurchases(fallbacks.purchases);
            } else {
              setPurchases([]);
            }
            setPurchasesLoadedCutoffYmd(isDemoMode ? '' : purchasesCutoffYmd);
            setIsFullPurchasesLoaded(isDemoMode);
            const mergedBillsRaw = mergeUniqueRecordsById<SupplierBill>(
              Array.isArray(unpaidBillRes.data) ? (unpaidBillRes.data as SupplierBill[]) : [],
              Array.isArray(recentBillRes.data) ? (recentBillRes.data as SupplierBill[]) : []
            );
            if (Array.isArray(unpaidBillRes.data) || Array.isArray(recentBillRes.data)) {
              const normalizedBills: SupplierBill[] = mergedBillsRaw
                .map((b: any) => ({ ...b, payments: Array.isArray(b.payments) ? b.payments : [] }))
                .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.id || '').localeCompare(a.id || ''));
              setSupplierBills(normalizedBills);
            } else if (Array.isArray(fallbacks.supplierBills)) {
              setSupplierBills(fallbacks.supplierBills);
            } else {
              setSupplierBills([]);
            }
          } else if (group === 'financeDetail') {
            const [ownerTxRes, logsRes, transfersRes, privateExpRes] = await Promise.all([
              fetchAllWithPagination('owner_transactions', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('cash_drawer_logs', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('cash_transfers', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('private_expenses', { branchId: effectiveBranchId, mode: 'branch' }),
            ]);
            if (requestEpoch !== fetchEpochRef.current) return;
            if (Array.isArray(ownerTxRes.data)) {
              const sortedOwnerTxs = ([...ownerTxRes.data] as OwnerTransaction[]).sort(
                (a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '')
              );
              setOwnerTransactions(sortedOwnerTxs);
            } else if (Array.isArray(fallbacks.ownerTransactions)) {
              setOwnerTransactions(fallbacks.ownerTransactions);
            } else {
              setOwnerTransactions([]);
            }
            if (Array.isArray(logsRes.data)) {
              const sortedLogs = ([...logsRes.data] as CashDrawerLog[]).sort(
                (a, b) => (b.timestamp || '').localeCompare(a.timestamp || '')
              );
              setCashDrawerLogs(sortedLogs);
            } else if (Array.isArray(fallbacks.cashDrawerLogs)) {
              setCashDrawerLogs(fallbacks.cashDrawerLogs);
            } else {
              setCashDrawerLogs([]);
            }
            if (Array.isArray(transfersRes.data)) {
              const sortedTransfers = ([...transfersRes.data] as CashTransferRecord[]).sort(
                (a, b) => (b.date || '').localeCompare(a.date || '') || (b.timestamp || '').localeCompare(a.timestamp || '')
              );
              setCashTransfers(sortedTransfers);
            } else if (Array.isArray(fallbacks.cashTransfers)) {
              setCashTransfers(fallbacks.cashTransfers);
            } else {
              setCashTransfers([]);
            }
            if (Array.isArray(privateExpRes.data)) {
              const sortedPrivate = ([...privateExpRes.data] as PrivateExpenseItem[]).sort(
                (a, b) => (b.date || '').localeCompare(a.date || '') || (b.id || '').localeCompare(a.id || '')
              );
              setPrivateExpenses(sortedPrivate);
            } else if (Array.isArray(fallbacks.privateExpenses)) {
              setPrivateExpenses(fallbacks.privateExpenses);
            } else {
              setPrivateExpenses([]);
            }
          } else if (group === 'inventoryMeta') {
            const [invRes, invMetaRes, costMetaRes, expMetaRes] = await Promise.all([
              fetchAllWithPagination('inventory', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('inventory_metadata', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('product_cost_metadata', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('expense_metadata', { branchId: effectiveBranchId, mode: 'branch' }),
            ]);
            if (requestEpoch !== fetchEpochRef.current) return;
            setInventory(Array.isArray(invRes.data) ? invRes.data : []);
            if (Array.isArray(invMetaRes.data)) {
              const invMetaMap: Record<number, InventoryItemMeta> = {};
              invMetaRes.data.forEach((row: any) => {
                const iid = Number(row.inventoryId);
                if (!Number.isFinite(iid)) return;
                invMetaMap[iid] = {
                  category: (row.category || 'Bahan Baku') as InventoryCategory,
                  ...(row.condition ? { condition: row.condition as InventoryCondition } : {}),
                  ...(row.notes ? { notes: row.notes } : {}),
                  ...(row.updatedAt ? { updatedAt: row.updatedAt } : {}),
                  ...(row.updatedBy ? { updatedBy: row.updatedBy } : {}),
                };
              });
              setInventoryMetadata(invMetaMap);
            } else if (fallbacks.inventoryMetadata && typeof fallbacks.inventoryMetadata === 'object') {
              setInventoryMetadata(fallbacks.inventoryMetadata);
            } else {
              setInventoryMetadata({});
            }
            if (Array.isArray(costMetaRes.data)) {
              const costMap: Record<number, ProductCostMeta> = {};
              costMetaRes.data.forEach((row: any) => {
                const pid = Number(row.productId);
                if (!Number.isFinite(pid)) return;
                costMap[pid] = {
                  costPrice: Number(row.costPrice || 0),
                  ...(row.costGroupId ? { costGroupId: row.costGroupId } : {}),
                  ...(row.updatedAt ? { updatedAt: row.updatedAt } : {}),
                  ...(row.updatedBy ? { updatedBy: row.updatedBy } : {}),
                };
              });
              productCostMetadataRef.current = costMap;
              setProductCostMetadata(costMap);
            } else if (fallbacks.productCostMetadata && typeof fallbacks.productCostMetadata === 'object') {
              productCostMetadataRef.current = fallbacks.productCostMetadata;
              setProductCostMetadata(fallbacks.productCostMetadata);
            } else {
              productCostMetadataRef.current = {};
              setProductCostMetadata({});
            }
            if (Array.isArray(expMetaRes.data)) {
              const expMetaMap: Record<number, ExpenseMetadata> = {};
              expMetaRes.data.forEach((row: any) => {
                const eid = Number(row.expenseId);
                if (!Number.isFinite(eid)) return;
                expMetaMap[eid] = {
                  fundingSource: (row.fundingSource || 'Kas Laci') as ExpenseFundingSource,
                  ...(row.fundingAccountId ? { fundingAccountId: row.fundingAccountId } : {}),
                  ...(row.fundingAccountName ? { fundingAccountName: row.fundingAccountName } : {}),
                  ...(row.purchaseId ? { purchaseId: row.purchaseId } : {}),
                  ...(row.ownerTxId ? { ownerTxId: row.ownerTxId } : {}),
                  ...(row.notes ? { notes: row.notes } : {}),
                  ...(row.createdBy ? { createdBy: row.createdBy } : {}),
                };
              });
              setExpenseMetadata(expMetaMap);
            } else if (fallbacks.expenseMetadata && typeof fallbacks.expenseMetadata === 'object') {
              setExpenseMetadata(fallbacks.expenseMetadata);
            } else {
              setExpenseMetadata({});
            }
          } else if (group === 'archiveAssets') {
            const [legacyIncRes, legacyExpRes, legacyRecRes, assetsRes, debtsRes] = await Promise.all([
              fetchAllWithPagination('legacy_data', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('legacy_expense', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('legacy_receivables', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('assets', { branchId: effectiveBranchId, mode: 'branch' }),
              fetchAllWithPagination('debts', { branchId: effectiveBranchId, mode: 'branch' }),
            ]);
            if (requestEpoch !== fetchEpochRef.current) return;
            setLegacyMonthlyIncomes(Array.isArray(legacyIncRes.data) ? legacyIncRes.data : []);
            setLegacyMonthlyExpenses(Array.isArray(legacyExpRes.data) ? legacyExpRes.data : []);
            setLegacyReceivables(Array.isArray(legacyRecRes.data) ? legacyRecRes.data : []);
            setAssets(Array.isArray(assetsRes.data) ? assetsRes.data : []);
            setDebts(Array.isArray(debtsRes.data) ? debtsRes.data : []);
          }

          if (requestEpoch === fetchEpochRef.current) {
            loadedLazyModulesRef.current.add(group);
            setLoadedLazyModules((prev) => (prev.includes(group) ? prev : [...prev, group]));
          }
        } catch (err) {
          console.error(`Error loading lazy module group "${group}":`, err);
          if (requestEpoch === fetchEpochRef.current) {
            setLazyModuleError('Koneksi sempat terganggu saat mengambil data modul. Silakan coba muat ulang.');
          }
        } finally {
          if (requestEpoch === fetchEpochRef.current) {
            inFlightLazyModulesRef.current.delete(group);
            setLoadingLazyModules((prev) => prev.filter((item) => item !== group));
          }
        }
      })();

      inFlightLazyModulesRef.current.set(group, task);
      return task;
    });

    await Promise.all(tasks);
  }, [isDemoMode]);

  const handleEnsureGlobalSearchDataLoaded = useCallback(async () => {
    if (!hasLoadedInitialDataRef.current) return;
    await loadLazyModules(GLOBAL_SEARCH_LAZY_MODULES);
  }, [loadLazyModules]);

  const isFullHistoryLoaded = isDemoMode || loadedLazyModules.includes('fullHistory');

  const handleSearchReceivablesHistory = useCallback(async (params: {
    query?: string;
    customer?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
  }): Promise<HistorySearchSummary> => {
    if (isDemoMode) {
      return {
        foundCount: 0,
        addedCount: 0,
        truncated: false,
        message: 'Mode Demo sudah memuat seluruh data simulasi secara lokal.',
      };
    }

    const effectiveBranchId = activeBranchIdRef.current ?? null;
    const requestEpoch = fetchEpochRef.current;
    const cleanQuery = sanitizePostgrestSearchTerm(params.query || '');
    const customerFilter = (params.customer || '').trim();
    const statusFilter = (params.status || '').trim();
    const startDate = (params.startDate || '').trim();
    const endDate = (params.endDate || '').trim();
    const limit = Math.max(20, Math.min(300, params.limit ?? 200));

    if (!cleanQuery && !customerFilter && !startDate && !endDate) {
      return {
        foundCount: 0,
        addedCount: 0,
        truncated: false,
        message: 'Masukkan nomor nota, nama pelanggan, atau rentang tanggal untuk mencari di riwayat lama.',
      };
    }

    const cacheKey = buildWorkspaceCacheKey(
      tenantIdRef.current,
      effectiveBranchId,
      'search_receivables_history',
      JSON.stringify({ cleanQuery, customerFilter, statusFilter, startDate, endDate, limit })
    );

    const cached = getWorkspaceSessionCache<{ orders: SavedOrder[]; receivables: ReceivableItem[]; truncated: boolean }>(cacheKey);
    if (cached) {
      if (requestEpoch === fetchEpochRef.current) {
        if (cached.orders.length > 0) {
          setAllOrders((prev) => mergeUniqueRecordsById<SavedOrder>(prev, cached.orders));
        }
        if (cached.receivables.length > 0) {
          setReceivables((prev) => mergeUniqueRecordsById<ReceivableItem>(prev, cached.receivables));
        }
      }
      const uniqueIds = new Set([...cached.orders.map((o) => o.id), ...cached.receivables.map((r) => r.id)]);
      return {
        foundCount: uniqueIds.size,
        addedCount: uniqueIds.size,
        truncated: cached.truncated,
        message:
          uniqueIds.size > 0
            ? `Ditemukan ${uniqueIds.size} nota dari riwayat${cached.truncated ? ` (dibatasi ${limit} teratas)` : ''}.`
            : 'Tidak ditemukan nota yang cocok di seluruh riwayat database.',
      };
    }

    const [ordersRes, receivablesRes] = await Promise.all([
      runBranchScopedLimitedQuery<SavedOrder>(
        'orders',
        effectiveBranchId,
        (q) => {
          let next = q;
          if (cleanQuery) {
            next = next.or(`id.ilike.%${cleanQuery}%,customer.ilike.%${cleanQuery}%`);
          }
          if (customerFilter) {
            next = next.eq('customer', customerFilter);
          }
          if (startDate) {
            next = next.gte('orderDate', startDate);
          }
          if (endDate) {
            next = next.lte('orderDate', endDate);
          }
          return next.order('orderDate', { ascending: false }).order('id', { ascending: false });
        },
        limit
      ),
      runBranchScopedLimitedQuery<ReceivableItem>(
        'receivables',
        effectiveBranchId,
        (q) => {
          let next = q;
          if (cleanQuery) {
            next = next.or(`id.ilike.%${cleanQuery}%,customer.ilike.%${cleanQuery}%`);
          }
          if (customerFilter) {
            next = next.eq('customer', customerFilter);
          }
          if (statusFilter) {
            next = next.eq('paymentStatus', statusFilter);
          }
          if (startDate) {
            next = next.gte('due', startDate);
          }
          if (endDate) {
            next = next.lte('due', endDate);
          }
          return next.order('due', { ascending: false }).order('id', { ascending: false });
        },
        limit
      ),
    ]);

    if (requestEpoch !== fetchEpochRef.current) {
      return { foundCount: 0, addedCount: 0, truncated: false, message: '' };
    }

    const baseOrders = ordersRes.data;
    const baseReceivables = receivablesRes.data;
    const orderIdSet = new Set(baseOrders.map((o) => o.id));
    const recIdSet = new Set(baseReceivables.map((r) => r.id));

    const missingOrderIds = baseReceivables.map((r) => r.id).filter((id) => Boolean(id) && !orderIdSet.has(id));
    const missingRecIds = baseOrders.map((o) => o.id).filter((id) => Boolean(id) && !recIdSet.has(id));

    const [extraOrdersRes, extraRecsRes] = await Promise.all([
      missingOrderIds.length > 0
        ? fetchRowsByIdsChunked<SavedOrder>(supabase, 'orders', missingOrderIds, { branchId: effectiveBranchId })
        : Promise.resolve({ data: [] as SavedOrder[], error: null }),
      missingRecIds.length > 0
        ? fetchRowsByIdsChunked<ReceivableItem>(supabase, 'receivables', missingRecIds, { branchId: effectiveBranchId })
        : Promise.resolve({ data: [] as ReceivableItem[], error: null }),
    ]);

    if (requestEpoch !== fetchEpochRef.current) {
      return { foundCount: 0, addedCount: 0, truncated: false, message: '' };
    }

    const mergedOrders = mergeUniqueRecordsById<SavedOrder>(baseOrders, extraOrdersRes.data);
    const mergedReceivables = mergeUniqueRecordsById<ReceivableItem>(baseReceivables, extraRecsRes.data);
    const truncated = ordersRes.truncated || receivablesRes.truncated;

    if (mergedOrders.length > 0) {
      setAllOrders((prev) => mergeUniqueRecordsById<SavedOrder>(prev, mergedOrders));
    }
    if (mergedReceivables.length > 0) {
      setReceivables((prev) => mergeUniqueRecordsById<ReceivableItem>(prev, mergedReceivables));
    }

    setWorkspaceSessionCache(
      cacheKey,
      { orders: mergedOrders, receivables: mergedReceivables, truncated },
      { ttlMs: 2 * 60 * 1000, approxRows: mergedOrders.length + mergedReceivables.length }
    );

    const uniqueIds = new Set([...mergedOrders.map((o) => o.id), ...mergedReceivables.map((r) => r.id)]);
    return {
      foundCount: uniqueIds.size,
      addedCount: uniqueIds.size,
      truncated,
      message:
        uniqueIds.size > 0
          ? `Ditemukan ${uniqueIds.size} nota dari seluruh riwayat database${truncated ? ` (dibatasi ${limit} hasil teratas — persempit kata kunci/tanggal jika perlu)` : ''}.`
          : 'Tidak ditemukan nota yang cocok di seluruh riwayat database.',
    };
  }, [isDemoMode]);

  const handleSearchExpensesHistory = useCallback(async (params: {
    query?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
  }): Promise<HistorySearchSummary> => {
    if (isDemoMode) {
      return {
        foundCount: 0,
        addedCount: 0,
        truncated: false,
        message: 'Mode Demo sudah memuat seluruh data pengeluaran simulasi secara lokal.',
      };
    }

    const effectiveBranchId = activeBranchIdRef.current ?? null;
    const requestEpoch = fetchEpochRef.current;
    const cleanQuery = sanitizePostgrestSearchTerm(params.query || '');
    const startDate = (params.startDate || '').trim();
    const endDate = (params.endDate || '').trim();
    const limit = Math.max(20, Math.min(300, params.limit ?? 300));

    if (!cleanQuery && !startDate && !endDate) {
      return {
        foundCount: 0,
        addedCount: 0,
        truncated: false,
        message: 'Masukkan kata kunci atau rentang tanggal untuk mencari data pengeluaran di riwayat.',
      };
    }

    const cacheKey = buildWorkspaceCacheKey(
      tenantIdRef.current,
      effectiveBranchId,
      'search_expenses_history',
      JSON.stringify({ cleanQuery, startDate, endDate, limit })
    );

    const cached = getWorkspaceSessionCache<{ expenses: ExpenseItem[]; truncated: boolean }>(cacheKey);
    if (cached) {
      if (requestEpoch === fetchEpochRef.current && cached.expenses.length > 0) {
        setExpenses((prev) => mergeUniqueRecordsById<ExpenseItem>(prev, cached.expenses));
      }
      return {
        foundCount: cached.expenses.length,
        addedCount: cached.expenses.length,
        truncated: cached.truncated,
        message:
          cached.expenses.length > 0
            ? `Ditemukan ${cached.expenses.length} data pengeluaran dari riwayat${cached.truncated ? ` (dibatasi ${limit} teratas)` : ''}.`
            : 'Tidak ditemukan data pengeluaran yang cocok di seluruh riwayat database.',
      };
    }

    const expRes = await runBranchScopedLimitedQuery<ExpenseItem>(
      'expenses',
      effectiveBranchId,
      (q) => {
        let next = q;
        if (cleanQuery) {
          next = next.or(`name.ilike.%${cleanQuery}%,category.ilike.%${cleanQuery}%`);
        }
        if (startDate) {
          next = next.gte('date', startDate);
        }
        if (endDate) {
          next = next.lte('date', endDate);
        }
        return next.order('date', { ascending: false }).order('id', { ascending: false });
      },
      limit
    );

    if (requestEpoch !== fetchEpochRef.current) {
      return { foundCount: 0, addedCount: 0, truncated: false, message: '' };
    }

    const foundExpenses = expRes.data;
    if (foundExpenses.length > 0) {
      setExpenses((prev) => mergeUniqueRecordsById<ExpenseItem>(prev, foundExpenses));
      // Sinkronkan metadata sumber dana untuk pengeluaran yang baru ditemukan
      const foundIds = foundExpenses.map((e) => e.id).filter((id) => Number.isFinite(id));
      if (foundIds.length > 0) {
        let metaQuery: any = supabase.from('expense_metadata').select('*').in('expenseId', foundIds.slice(0, 300));
        if (effectiveBranchId) metaQuery = metaQuery.eq('branch_id', effectiveBranchId);
        const { data: metaRows } = await metaQuery;
        if (requestEpoch === fetchEpochRef.current && Array.isArray(metaRows) && metaRows.length > 0) {
          setExpenseMetadata((prev) => {
            const next = { ...prev };
            metaRows.forEach((row: any) => {
              const eid = Number(row.expenseId);
              if (!Number.isFinite(eid)) return;
              next[eid] = {
                fundingSource: (row.fundingSource || 'Kas Laci') as ExpenseFundingSource,
                ...(row.fundingAccountId ? { fundingAccountId: row.fundingAccountId } : {}),
                ...(row.fundingAccountName ? { fundingAccountName: row.fundingAccountName } : {}),
                ...(row.purchaseId ? { purchaseId: row.purchaseId } : {}),
                ...(row.ownerTxId ? { ownerTxId: row.ownerTxId } : {}),
                ...(row.notes ? { notes: row.notes } : {}),
                ...(row.createdBy ? { createdBy: row.createdBy } : {}),
              };
            });
            return next;
          });
        }
      }
    }

    setWorkspaceSessionCache(
      cacheKey,
      { expenses: foundExpenses, truncated: expRes.truncated },
      { ttlMs: 2 * 60 * 1000, approxRows: foundExpenses.length }
    );

    return {
      foundCount: foundExpenses.length,
      addedCount: foundExpenses.length,
      truncated: expRes.truncated,
      message:
        foundExpenses.length > 0
          ? `Ditemukan ${foundExpenses.length} data pengeluaran dari riwayat database${expRes.truncated ? ` (dibatasi ${limit} hasil teratas — persempit tanggal/kata kunci)` : ''}.`
          : 'Tidak ditemukan data pengeluaran yang cocok di seluruh riwayat database.',
    };
  }, [isDemoMode]);

  const handleSearchProductionDeliveredHistory = useCallback(async (params: {
    query?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
  }): Promise<HistorySearchSummary> => {
    if (isDemoMode) {
      return {
        foundCount: 0,
        addedCount: 0,
        truncated: false,
        message: 'Mode Demo sudah memuat seluruh data produksi simulasi secara lokal.',
      };
    }

    const effectiveBranchId = activeBranchIdRef.current ?? null;
    const requestEpoch = fetchEpochRef.current;
    const cleanQuery = sanitizePostgrestSearchTerm(params.query || '');
    const startDate = (params.startDate || '').trim();
    const endDate = (params.endDate || '').trim();
    const limit = Math.max(20, Math.min(250, params.limit ?? 200));

    const cacheKey = buildWorkspaceCacheKey(
      tenantIdRef.current,
      effectiveBranchId,
      'search_delivered_history',
      JSON.stringify({ cleanQuery, startDate, endDate, limit })
    );

    const cached = getWorkspaceSessionCache<{ orders: SavedOrder[]; receivables: ReceivableItem[]; truncated: boolean }>(cacheKey);
    if (cached) {
      if (requestEpoch === fetchEpochRef.current) {
        if (cached.receivables.length > 0) {
          setReceivables((prev) => mergeUniqueRecordsById<ReceivableItem>(prev, cached.receivables));
        }
        if (cached.orders.length > 0) {
          setAllOrders((prev) => mergeUniqueRecordsById<SavedOrder>(prev, cached.orders));
        }
      }
      return {
        foundCount: cached.receivables.length,
        addedCount: cached.receivables.length,
        truncated: cached.truncated,
        message:
          cached.receivables.length > 0
            ? `Ditemukan ${cached.receivables.length} nota terkirim dari riwayat${cached.truncated ? ` (dibatasi ${limit} teratas)` : ''}.`
            : 'Tidak ditemukan riwayat penyerahan pada filter tersebut.',
      };
    }

    const recRes = await runBranchScopedLimitedQuery<ReceivableItem>(
      'receivables',
      effectiveBranchId,
      (q) => {
        let next = q.eq('productionStatus', 'Telah Dikirim');
        if (cleanQuery) {
          next = next.or(`id.ilike.%${cleanQuery}%,customer.ilike.%${cleanQuery}%`);
        }
        if (startDate) {
          next = next.gte('deliveryDate', startDate);
        }
        if (endDate) {
          next = next.lte('deliveryDate', endDate);
        }
        return next.order('deliveryDate', { ascending: false }).order('id', { ascending: false });
      },
      limit
    );

    if (requestEpoch !== fetchEpochRef.current) {
      return { foundCount: 0, addedCount: 0, truncated: false, message: '' };
    }

    const foundRecs = recRes.data;
    let parentOrders: SavedOrder[] = [];
    if (foundRecs.length > 0) {
      const parentRes = await fetchRowsByIdsChunked<SavedOrder>(
        supabase,
        'orders',
        foundRecs.map((r) => r.id),
        { branchId: effectiveBranchId }
      );
      if (!parentRes.error && Array.isArray(parentRes.data)) {
        parentOrders = parentRes.data;
      }
    }

    if (requestEpoch !== fetchEpochRef.current) {
      return { foundCount: 0, addedCount: 0, truncated: false, message: '' };
    }

    if (foundRecs.length > 0) {
      setReceivables((prev) => mergeUniqueRecordsById<ReceivableItem>(prev, foundRecs));
    }
    if (parentOrders.length > 0) {
      setAllOrders((prev) => mergeUniqueRecordsById<SavedOrder>(prev, parentOrders));
    }

    setWorkspaceSessionCache(
      cacheKey,
      { orders: parentOrders, receivables: foundRecs, truncated: recRes.truncated },
      { ttlMs: 2 * 60 * 1000, approxRows: foundRecs.length + parentOrders.length }
    );

    return {
      foundCount: foundRecs.length,
      addedCount: foundRecs.length,
      truncated: recRes.truncated,
      message:
        foundRecs.length > 0
          ? `Ditemukan ${foundRecs.length} nota terkirim dari riwayat database${recRes.truncated ? ` (dibatasi ${limit} teratas)` : ''}.`
          : 'Tidak ditemukan nota terkirim pada periode/kata kunci tersebut.',
    };
  }, [isDemoMode]);

  const handleSearchMasterData = useCallback(async (params: {
    tab: string;
    query: string;
    limit?: number;
  }): Promise<HistorySearchSummary> => {
    const cleanQuery = sanitizePostgrestSearchTerm(params.query || '');
    if (!cleanQuery) {
      return {
        foundCount: 0,
        addedCount: 0,
        truncated: false,
        message: 'Masukkan kata kunci untuk mencari data.',
      };
    }

    if (isDemoMode) {
      return {
        foundCount: 0,
        addedCount: 0,
        truncated: false,
        message: 'Pencarian lokal Mode Demo selesai.',
      };
    }

    const effectiveBranchId = activeBranchIdRef.current ?? null;
    const requestEpoch = fetchEpochRef.current;
    const limit = Math.max(20, Math.min(250, params.limit ?? 200));

    const tabConfig: Record<string, { table: string; filterExpr: string; label: string }> = {
      products: { table: 'products', filterExpr: `name.ilike.%${cleanQuery}%,category.ilike.%${cleanQuery}%`, label: 'produk' },
      categories: { table: 'categories', filterExpr: `name.ilike.%${cleanQuery}%`, label: 'kategori' },
      finishings: { table: 'finishings', filterExpr: `name.ilike.%${cleanQuery}%`, label: 'finishing' },
      customers: { table: 'customers', filterExpr: `name.ilike.%${cleanQuery}%,contact.ilike.%${cleanQuery}%`, label: 'pelanggan' },
      suppliers: { table: 'suppliers', filterExpr: `name.ilike.%${cleanQuery}%,contactPerson.ilike.%${cleanQuery}%`, label: 'pemasok' },
      karyawan: { table: 'employees', filterExpr: `name.ilike.%${cleanQuery}%,contact.ilike.%${cleanQuery}%`, label: 'karyawan' },
    };

    const cfg = tabConfig[params.tab];
    if (!cfg) {
      return { foundCount: 0, addedCount: 0, truncated: false, message: '' };
    }

    const res = await runBranchScopedLimitedQuery<any>(
      cfg.table,
      effectiveBranchId,
      (q) => q.or(cfg.filterExpr).order('name', { ascending: true }),
      limit
    );

    if (requestEpoch !== fetchEpochRef.current) {
      return { foundCount: 0, addedCount: 0, truncated: false, message: '' };
    }

    const rows = res.data;
    if (rows.length > 0) {
      if (params.tab === 'products') setProducts((prev) => mergeUniqueRecordsById<ProductData>(prev, rows));
      else if (params.tab === 'categories') setCategories((prev) => mergeUniqueRecordsById<CategoryData>(prev, rows));
      else if (params.tab === 'finishings') setFinishings((prev) => mergeUniqueRecordsById<FinishingData>(prev, rows));
      else if (params.tab === 'customers') setCustomers((prev) => mergeUniqueRecordsById<CustomerData>(prev, rows));
      else if (params.tab === 'suppliers') setSuppliers((prev) => mergeUniqueRecordsById<SupplierData>(prev, rows));
      else if (params.tab === 'karyawan') setEmployees((prev) => mergeUniqueRecordsById<EmployeeData>(prev, rows));
    }

    return {
      foundCount: rows.length,
      addedCount: rows.length,
      truncated: res.truncated,
      message:
        rows.length > 0
          ? `Ditemukan ${rows.length} data ${cfg.label} di database${res.truncated ? ` (dibatasi ${limit} teratas)` : ''}.`
          : `Tidak ditemukan data ${cfg.label} dengan kata kunci "${cleanQuery}".`,
    };
  }, [isDemoMode]);

  const handleSearchGlobalArchive = useCallback(async (query: string): Promise<HistorySearchSummary> => {
    const trimmed = (query || '').trim();
    if (!trimmed) {
      return { foundCount: 0, addedCount: 0, truncated: false, message: '' };
    }
    if (isDemoMode) {
      return { foundCount: 0, addedCount: 0, truncated: false, message: 'Semua data simulasi demo sudah dimuat.' };
    }
    const [recSum, expSum] = await Promise.all([
      handleSearchReceivablesHistory({ query: trimmed, limit: 60 }),
      handleSearchExpensesHistory({ query: trimmed, limit: 60 }),
    ]);
    const totalFound = recSum.foundCount + expSum.foundCount;
    return {
      foundCount: totalFound,
      addedCount: totalFound,
      truncated: recSum.truncated || expSum.truncated,
      message:
        totalFound > 0
          ? `Ditemukan ${recSum.foundCount} nota & ${expSum.foundCount} pengeluaran dari riwayat lama.`
          : `Tidak ditemukan nota atau pengeluaran "${trimmed}" di seluruh riwayat database.`,
    };
  }, [handleSearchExpensesHistory, handleSearchReceivablesHistory, isDemoMode]);

  const handleSelectOrderFromGlobalSearch = useCallback((orderId: string) => {
    setReceivablesSearchPreset({ query: orderId, nonce: Date.now() });
    setShowSuspendedExport(false);
    setActiveMenu('receivables');
  }, []);

  const handleSelectOrderInProduction = useCallback((orderId: string, targetTab?: ProductionStatus) => {
    const cleaned = (orderId || '').trim();
    if (cleaned) {
      setProductionSearchPreset({ query: cleaned, tab: targetTab, nonce: Date.now() });
    }
    setShowSuspendedExport(false);
    setActiveMenu('production');
  }, []);

  const handleOpenQRScannerGlobal = useCallback(() => {
    setQrScannerContext('global');
    setQRScannerOpen(true);
  }, []);

  const handleOpenQRScannerFromReceivables = useCallback(() => {
    setQrScannerContext('receivables');
    setQRScannerOpen(true);
  }, []);

  const handleSearchArchiveOrderForQR = useCallback(async (query: string): Promise<HistorySearchSummary> => {
    return await handleSearchReceivablesHistory({ query, limit: 25 });
  }, [handleSearchReceivablesHistory]);

  // --- Fase 3: Pemuatan On-Demand Per Periode untuk Menu Berat (Arus Kas, Pembelian, Absensi & Gaji, Laporan, Manajemen Data) ---
  const handleLoadHistoryPeriod = useCallback(async (params: {
    startDate: string;
    endDate: string;
    includeOrders?: boolean;
    includeReceivables?: boolean;
    includeExpenses?: boolean;
    includeExpenseMeta?: boolean;
  }): Promise<PeriodLoadSummary> => {
    if (isDemoMode) {
      return {
        loadedCount: 0,
        addedCount: 0,
        fromCache: true,
        message: 'Mode Demo sudah memuat seluruh data simulasi secara lokal.',
      };
    }

    const startDate = (params.startDate || '').trim();
    const endDate = (params.endDate || '').trim();
    if (!isValidYmd(startDate) || !isValidYmd(endDate)) {
      return {
        loadedCount: 0,
        addedCount: 0,
        fromCache: false,
        message: 'Rentang tanggal tidak valid. Pilih Dari Tanggal dan Sampai Tanggal terlebih dahulu.',
      };
    }

    const normStart = startDate <= endDate ? startDate : endDate;
    const normEnd = startDate <= endDate ? endDate : startDate;
    const includeOrders = params.includeOrders !== false;
    const includeReceivables = params.includeReceivables !== false;
    const includeExpenses = params.includeExpenses !== false;
    const includeExpenseMeta = params.includeExpenseMeta !== false;

    const effectiveBranchId = activeBranchIdRef.current ?? null;
    const requestEpoch = fetchEpochRef.current;

    const cacheKey = buildWorkspaceCacheKey(
      tenantIdRef.current,
      effectiveBranchId,
      'period_history',
      `${normStart}_${normEnd}_${includeOrders ? 1 : 0}${includeReceivables ? 1 : 0}${includeExpenses ? 1 : 0}`
    );

    const cached = getWorkspaceSessionCache<{
      orders: SavedOrder[];
      receivables: ReceivableItem[];
      expenses: ExpenseItem[];
      supplierBills: SupplierBill[];
      expenseMeta: Record<number, ExpenseMetadata>;
    }>(cacheKey);

    if (cached) {
      if (cached.orders.length > 0) {
        setAllOrders((prev) => mergeUniqueRecordsById<SavedOrder>(prev, cached.orders));
      }
      if (cached.receivables.length > 0) {
        setReceivables((prev) => mergeUniqueRecordsById<ReceivableItem>(prev, cached.receivables));
      }
      if (cached.expenses.length > 0) {
        setExpenses((prev) => mergeUniqueRecordsById<ExpenseItem>(prev, cached.expenses));
      }
      if (cached.supplierBills.length > 0) {
        setSupplierBills((prev) => mergeUniqueRecordsById<SupplierBill>(prev, cached.supplierBills));
      }
      if (Object.keys(cached.expenseMeta).length > 0) {
        setExpenseMetadata((prev) => ({ ...cached.expenseMeta, ...prev }));
      }
      setLoadedHistoryRanges((prev) => {
        if (prev.some((r) => r.startDate <= normStart && r.endDate >= normEnd)) return prev;
        return [...prev, { startDate: normStart, endDate: normEnd }];
      });
      const total = cached.orders.length + cached.receivables.length + cached.expenses.length;
      return {
        loadedCount: total,
        addedCount: total,
        fromCache: true,
        message: `Periode ${normStart} s/d ${normEnd} siap dari cache sesi (${cached.orders.length} order, ${cached.receivables.length} piutang, ${cached.expenses.length} pengeluaran).`,
      };
    }

    const [ordersRes, recDeliveryRes, recDueRes, expensesRes, billsRes] = await Promise.all([
      includeOrders
        ? fetchAllWithPagination('orders', {
            branchId: effectiveBranchId,
            mode: 'branch',
            applyFilters: (q) => q.gte('orderDate', normStart).lte('orderDate', normEnd),
          })
        : Promise.resolve({ data: [], error: null }),
      includeReceivables
        ? fetchAllWithPagination('receivables', {
            branchId: effectiveBranchId,
            mode: 'branch',
            applyFilters: (q) => q.gte('deliveryDate', normStart).lte('deliveryDate', normEnd),
          })
        : Promise.resolve({ data: [], error: null }),
      includeReceivables
        ? fetchAllWithPagination('receivables', {
            branchId: effectiveBranchId,
            mode: 'branch',
            applyFilters: (q) => q.gte('due', normStart).lte('due', normEnd),
          })
        : Promise.resolve({ data: [], error: null }),
      includeExpenses
        ? fetchAllWithPagination('expenses', {
            branchId: effectiveBranchId,
            mode: 'branch',
            applyFilters: (q) => q.gte('date', normStart).lte('date', normEnd),
          })
        : Promise.resolve({ data: [], error: null }),
      includeExpenses
        ? fetchAllWithPagination('supplier_bills', {
            branchId: effectiveBranchId,
            mode: 'branch',
            applyFilters: (q) => q.gte('date', normStart).lte('date', normEnd),
          })
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (requestEpoch !== fetchEpochRef.current) {
      return { loadedCount: 0, addedCount: 0, fromCache: false, message: '' };
    }

    let periodOrders: SavedOrder[] = Array.isArray(ordersRes.data) ? (ordersRes.data as SavedOrder[]) : [];
    let periodReceivables: ReceivableItem[] = mergeUniqueRecordsById<ReceivableItem>(
      Array.isArray(recDeliveryRes.data) ? (recDeliveryRes.data as ReceivableItem[]) : [],
      Array.isArray(recDueRes.data) ? (recDueRes.data as ReceivableItem[]) : []
    );
    const periodExpenses: ExpenseItem[] = Array.isArray(expensesRes.data) ? (expensesRes.data as ExpenseItem[]) : [];
    const periodBills: SupplierBill[] = Array.isArray(billsRes.data)
      ? (billsRes.data as any[]).map((b) => ({ ...b, payments: Array.isArray(b.payments) ? b.payments : [] }))
      : [];

    // Hydrate receivables matching orders in this period & parent orders matching receivables in this period
    if (includeReceivables && periodOrders.length > 0) {
      const existingRecIds = new Set(periodReceivables.map((r) => r.id));
      const missingRecIds = periodOrders.map((o) => o.id).filter((id) => Boolean(id) && !existingRecIds.has(id));
      if (missingRecIds.length > 0) {
        const extraRecRes = await fetchRowsByIdsChunked<ReceivableItem>(
          supabase,
          'receivables',
          missingRecIds,
          { branchId: effectiveBranchId }
        );
        if (requestEpoch !== fetchEpochRef.current) {
          return { loadedCount: 0, addedCount: 0, fromCache: false, message: '' };
        }
        if (!extraRecRes.error && Array.isArray(extraRecRes.data) && extraRecRes.data.length > 0) {
          periodReceivables = mergeUniqueRecordsById<ReceivableItem>(periodReceivables, extraRecRes.data);
        }
      }
    }

    if (includeOrders && periodReceivables.length > 0) {
      const existingOrdIds = new Set(periodOrders.map((o) => o.id));
      const missingOrdIds = periodReceivables.map((r) => r.id).filter((id) => Boolean(id) && !existingOrdIds.has(id));
      if (missingOrdIds.length > 0) {
        const extraOrdRes = await fetchRowsByIdsChunked<SavedOrder>(
          supabase,
          'orders',
          missingOrdIds,
          { branchId: effectiveBranchId }
        );
        if (requestEpoch !== fetchEpochRef.current) {
          return { loadedCount: 0, addedCount: 0, fromCache: false, message: '' };
        }
        if (!extraOrdRes.error && Array.isArray(extraOrdRes.data) && extraOrdRes.data.length > 0) {
          periodOrders = mergeUniqueRecordsById<SavedOrder>(periodOrders, extraOrdRes.data);
        }
      }
    }

    const hydratedExpenseMeta: Record<number, ExpenseMetadata> = {};
    if (includeExpenses && includeExpenseMeta && periodExpenses.length > 0) {
      const expenseIds = periodExpenses.map((e) => e.id).filter((id) => Number.isFinite(id));
      for (let i = 0; i < expenseIds.length; i += 200) {
        const slice = expenseIds.slice(i, i + 200);
        let metaQuery: any = supabase.from('expense_metadata').select('*').in('expenseId', slice);
        if (effectiveBranchId) metaQuery = metaQuery.eq('branch_id', effectiveBranchId);
        const { data: metaRows } = await metaQuery;
        if (Array.isArray(metaRows)) {
          metaRows.forEach((row: any) => {
            const eid = Number(row.expenseId);
            if (!Number.isFinite(eid)) return;
            hydratedExpenseMeta[eid] = {
              fundingSource: (row.fundingSource || 'Kas Laci') as ExpenseFundingSource,
              ...(row.fundingAccountId ? { fundingAccountId: row.fundingAccountId } : {}),
              ...(row.fundingAccountName ? { fundingAccountName: row.fundingAccountName } : {}),
              ...(row.purchaseId ? { purchaseId: row.purchaseId } : {}),
              ...(row.ownerTxId ? { ownerTxId: row.ownerTxId } : {}),
              ...(row.notes ? { notes: row.notes } : {}),
              ...(row.createdBy ? { createdBy: row.createdBy } : {}),
            };
          });
        }
      }
    }

    if (requestEpoch !== fetchEpochRef.current) {
      return { loadedCount: 0, addedCount: 0, fromCache: false, message: '' };
    }

    if (periodOrders.length > 0) {
      setAllOrders((prev) => mergeUniqueRecordsById<SavedOrder>(prev, periodOrders));
    }
    if (periodReceivables.length > 0) {
      setReceivables((prev) => mergeUniqueRecordsById<ReceivableItem>(prev, periodReceivables));
    }
    if (periodExpenses.length > 0) {
      setExpenses((prev) => mergeUniqueRecordsById<ExpenseItem>(prev, periodExpenses));
    }
    if (periodBills.length > 0) {
      setSupplierBills((prev) => mergeUniqueRecordsById<SupplierBill>(prev, periodBills));
    }
    if (Object.keys(hydratedExpenseMeta).length > 0) {
      setExpenseMetadata((prev) => ({ ...hydratedExpenseMeta, ...prev }));
    }

    setLoadedHistoryRanges((prev) => {
      if (prev.some((r) => r.startDate <= normStart && r.endDate >= normEnd)) return prev;
      return [...prev, { startDate: normStart, endDate: normEnd }];
    });

    setWorkspaceSessionCache(
      cacheKey,
      {
        orders: periodOrders,
        receivables: periodReceivables,
        expenses: periodExpenses,
        supplierBills: periodBills,
        expenseMeta: hydratedExpenseMeta,
      },
      {
        ttlMs: 3 * 60 * 1000,
        approxRows: periodOrders.length + periodReceivables.length + periodExpenses.length + periodBills.length,
      }
    );

    const total = periodOrders.length + periodReceivables.length + periodExpenses.length;
    return {
      loadedCount: total,
      addedCount: total,
      fromCache: false,
      message:
        total > 0
          ? `Periode ${normStart} s/d ${normEnd} dimuat (${periodOrders.length} order, ${periodReceivables.length} piutang, ${periodExpenses.length} pengeluaran).`
          : `Tidak ada data tambahan pada periode ${normStart} s/d ${normEnd}.`,
    };
  }, [isDemoMode]);

  const handleLoadFullHistoryOnDemand = useCallback(async (): Promise<PeriodLoadSummary> => {
    if (isDemoMode || loadedLazyModulesRef.current.has('fullHistory')) {
      return {
        loadedCount: 0,
        addedCount: 0,
        fromCache: true,
        message: 'Seluruh riwayat transaksi sudah dimuat di sesi ini.',
      };
    }
    await loadLazyModules(['fullHistory']);
    return {
      loadedCount: 1,
      addedCount: 1,
      fromCache: false,
      message: 'Seluruh riwayat transaksi berhasil dimuat.',
    };
  }, [isDemoMode, loadLazyModules]);

  const handleLoadPurchasesPeriod = useCallback(async (params: {
    month?: string;
    startDate?: string;
    endDate?: string;
    query?: string;
    loadAll?: boolean;
  }): Promise<PeriodLoadSummary> => {
    if (isDemoMode) {
      return {
        loadedCount: 0,
        addedCount: 0,
        fromCache: true,
        message: 'Mode Demo sudah memuat seluruh riwayat pembelian secara lokal.',
      };
    }

    const effectiveBranchId = activeBranchIdRef.current ?? null;
    const requestEpoch = fetchEpochRef.current;
    const cleanQuery = sanitizePostgrestSearchTerm(params.query || '');
    const monthRange = params.month ? getMonthRangeYmd(params.month) : null;
    const startDate = monthRange?.startDate || (isValidYmd(params.startDate) ? params.startDate.trim() : '');
    const endDate = monthRange?.endDate || (isValidYmd(params.endDate) ? params.endDate.trim() : '');

    if (params.loadAll) {
      const res = await fetchAllWithPagination('purchases', { branchId: effectiveBranchId, mode: 'branch' });
      if (requestEpoch !== fetchEpochRef.current) {
        return { loadedCount: 0, addedCount: 0, fromCache: false, message: '' };
      }
      const rows: PurchaseRecord[] = Array.isArray(res.data)
        ? (res.data as any[]).map((p) => ({ ...p, items: Array.isArray(p.items) ? p.items : [] }))
        : [];
      setPurchases((prev) =>
        mergeUniqueRecordsById<PurchaseRecord>(prev, rows).sort(
          (a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '')
        )
      );
      setIsFullPurchasesLoaded(true);
      return {
        loadedCount: rows.length,
        addedCount: rows.length,
        fromCache: false,
        message: `Seluruh riwayat pembelian (${rows.length} faktur) berhasil dimuat.`,
      };
    }

    const cacheKey = buildWorkspaceCacheKey(
      tenantIdRef.current,
      effectiveBranchId,
      'purchases_period',
      `${startDate}_${endDate}_${cleanQuery.toLowerCase()}`
    );
    const cached = getWorkspaceSessionCache<{ rows: PurchaseRecord[]; truncated: boolean }>(cacheKey);
    if (cached) {
      if (cached.rows.length > 0) {
        setPurchases((prev) =>
          mergeUniqueRecordsById<PurchaseRecord>(prev, cached.rows).sort(
            (a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '')
          )
        );
      }
      if (startDate && endDate && !cleanQuery) {
        setLoadedPurchaseRanges((prev) =>
          prev.some((r) => r.startDate <= startDate && r.endDate >= endDate)
            ? prev
            : [...prev, { startDate, endDate }]
        );
      }
      return {
        loadedCount: cached.rows.length,
        addedCount: cached.rows.length,
        fromCache: true,
        truncated: cached.truncated,
        message: `Ditemukan ${cached.rows.length} faktur pembelian dari cache sesi.`,
      };
    }

    let rows: PurchaseRecord[] = [];
    let truncated = false;

    if (cleanQuery) {
      const res = await runBranchScopedLimitedQuery<PurchaseRecord>(
        'purchases',
        effectiveBranchId,
        (q) => {
          let next = q.or(`invoiceNumber.ilike.%${cleanQuery}%,supplierName.ilike.%${cleanQuery}%`);
          if (startDate) next = next.gte('date', startDate);
          if (endDate) next = next.lte('date', endDate);
          return next.order('date', { ascending: false });
        },
        250
      );
      if (requestEpoch !== fetchEpochRef.current) {
        return { loadedCount: 0, addedCount: 0, fromCache: false, message: '' };
      }
      rows = res.data.map((p: any) => ({ ...p, items: Array.isArray(p.items) ? p.items : [] }));
      truncated = res.truncated;
    } else if (startDate && endDate) {
      const res = await fetchAllWithPagination('purchases', {
        branchId: effectiveBranchId,
        mode: 'branch',
        applyFilters: (q) => q.gte('date', startDate).lte('date', endDate),
      });
      if (requestEpoch !== fetchEpochRef.current) {
        return { loadedCount: 0, addedCount: 0, fromCache: false, message: '' };
      }
      rows = Array.isArray(res.data)
        ? (res.data as any[]).map((p) => ({ ...p, items: Array.isArray(p.items) ? p.items : [] }))
        : [];
    }

    if (rows.length > 0) {
      setPurchases((prev) =>
        mergeUniqueRecordsById<PurchaseRecord>(prev, rows).sort(
          (a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '')
        )
      );
    }

    if (startDate && endDate && !cleanQuery) {
      setLoadedPurchaseRanges((prev) =>
        prev.some((r) => r.startDate <= startDate && r.endDate >= endDate)
          ? prev
          : [...prev, { startDate, endDate }]
      );
    }

    setWorkspaceSessionCache(cacheKey, { rows, truncated }, { ttlMs: 3 * 60 * 1000, approxRows: rows.length });

    return {
      loadedCount: rows.length,
      addedCount: rows.length,
      fromCache: false,
      truncated,
      message:
        rows.length > 0
          ? `Dimuat ${rows.length} faktur pembelian${params.month ? ` untuk bulan ${params.month}` : cleanQuery ? ` cocok dengan "${cleanQuery}"` : ''}${truncated ? ' (dibatasi 250 teratas)' : ''}.`
          : `Tidak ditemukan faktur pembelian${params.month ? ` pada bulan ${params.month}` : cleanQuery ? ` untuk "${cleanQuery}"` : ''}.`,
    };
  }, [isDemoMode]);

  const handleLoadPayrollPeriod = useCallback(async (params: {
    startDate?: string;
    endDate?: string;
    loadAll?: boolean;
  }): Promise<PeriodLoadSummary> => {
    if (isDemoMode) {
      return {
        loadedCount: 0,
        addedCount: 0,
        fromCache: true,
        message: 'Mode Demo sudah memuat seluruh riwayat absensi & gaji secara lokal.',
      };
    }

    const effectiveBranchId = activeBranchIdRef.current ?? null;
    const requestEpoch = fetchEpochRef.current;

    if (params.loadAll) {
      const [attRes, payRes] = await Promise.all([
        fetchAllWithPagination('attendance', { branchId: effectiveBranchId, mode: 'branch' }),
        fetchAllWithPagination('payroll_records', { branchId: effectiveBranchId, mode: 'branch' }),
      ]);
      if (requestEpoch !== fetchEpochRef.current) {
        return { loadedCount: 0, addedCount: 0, fromCache: false, message: '' };
      }
      const attRows = Array.isArray(attRes.data) ? (attRes.data as AttendanceData[]) : [];
      const payRows = Array.isArray(payRes.data) ? (payRes.data as PayrollRecord[]) : [];
      setAttendance((prev) => mergeUniqueRecordsById<AttendanceData>(prev, attRows));
      setPayrollRecords((prev) => mergeUniqueRecordsById<PayrollRecord>(prev, payRows));
      setIsFullPayrollLoaded(true);
      return {
        loadedCount: attRows.length + payRows.length,
        addedCount: attRows.length + payRows.length,
        fromCache: false,
        message: `Seluruh riwayat SDM berhasil dimuat (${attRows.length} absensi, ${payRows.length} ringkasan gaji).`,
      };
    }

    const startDate = isValidYmd(params.startDate) ? params.startDate.trim() : '';
    const endDate = isValidYmd(params.endDate) ? params.endDate.trim() : new Date().toISOString().substring(0, 10);
    if (!startDate) {
      return {
        loadedCount: 0,
        addedCount: 0,
        fromCache: false,
        message: 'Pilih tanggal mulai periode terlebih dahulu.',
      };
    }

    const normStart = startDate <= endDate ? startDate : endDate;
    const normEnd = startDate <= endDate ? endDate : startDate;

    const cacheKey = buildWorkspaceCacheKey(
      tenantIdRef.current,
      effectiveBranchId,
      'payroll_period',
      `${normStart}_${normEnd}`
    );
    const cached = getWorkspaceSessionCache<{ attendance: AttendanceData[]; payrollRecords: PayrollRecord[] }>(cacheKey);
    if (cached) {
      if (cached.attendance.length > 0) {
        setAttendance((prev) => mergeUniqueRecordsById<AttendanceData>(prev, cached.attendance));
      }
      if (cached.payrollRecords.length > 0) {
        setPayrollRecords((prev) => mergeUniqueRecordsById<PayrollRecord>(prev, cached.payrollRecords));
      }
      setLoadedPayrollRanges((prev) =>
        prev.some((r) => r.startDate <= normStart && r.endDate >= normEnd)
          ? prev
          : [...prev, { startDate: normStart, endDate: normEnd }]
      );
      const total = cached.attendance.length + cached.payrollRecords.length;
      return {
        loadedCount: total,
        addedCount: total,
        fromCache: true,
        message: `Periode ${normStart} s/d ${normEnd} siap dari cache sesi (${cached.attendance.length} absensi, ${cached.payrollRecords.length} gaji).`,
      };
    }

    const [attRes, payRes] = await Promise.all([
      fetchAllWithPagination('attendance', {
        branchId: effectiveBranchId,
        mode: 'branch',
        applyFilters: (q) => q.gte('date', normStart).lte('date', normEnd),
      }),
      fetchAllWithPagination('payroll_records', {
        branchId: effectiveBranchId,
        mode: 'branch',
        applyFilters: (q) => q.gte('endDate', normStart).lte('startDate', normEnd),
      }),
    ]);

    if (requestEpoch !== fetchEpochRef.current) {
      return { loadedCount: 0, addedCount: 0, fromCache: false, message: '' };
    }

    const attRows = Array.isArray(attRes.data) ? (attRes.data as AttendanceData[]) : [];
    const payRows = Array.isArray(payRes.data) ? (payRes.data as PayrollRecord[]) : [];

    if (attRows.length > 0) {
      setAttendance((prev) => mergeUniqueRecordsById<AttendanceData>(prev, attRows));
    }
    if (payRows.length > 0) {
      setPayrollRecords((prev) => mergeUniqueRecordsById<PayrollRecord>(prev, payRows));
    }
    setLoadedPayrollRanges((prev) =>
      prev.some((r) => r.startDate <= normStart && r.endDate >= normEnd)
        ? prev
        : [...prev, { startDate: normStart, endDate: normEnd }]
    );

    setWorkspaceSessionCache(
      cacheKey,
      { attendance: attRows, payrollRecords: payRows },
      { ttlMs: 3 * 60 * 1000, approxRows: attRows.length + payRows.length }
    );

    const total = attRows.length + payRows.length;
    return {
      loadedCount: total,
      addedCount: total,
      fromCache: false,
      message:
        total > 0
          ? `Periode ${normStart} s/d ${normEnd} dimuat (${attRows.length} absensi, ${payRows.length} ringkasan gaji).`
          : `Tidak ditemukan absensi atau gaji tambahan pada periode ${normStart} s/d ${normEnd}.`,
    };
  }, [isDemoMode]);

  const isGlobalSearchDataLoading = GLOBAL_SEARCH_LAZY_MODULES.some((group) =>
    loadingLazyModules.includes(group)
  );

  useEffect(() => {
    if (!hasLoadedInitialData || !profile || isSwitchingBranch || isSyncingWorkspace) return;
    const neededGroups = MENU_LAZY_MODULES[activeMenu] || [];
    if (neededGroups.length > 0) {
      void loadLazyModules(neededGroups);
    }
  }, [activeMenu, hasLoadedInitialData, profile, isSwitchingBranch, isSyncingWorkspace, loadLazyModules]);

  useEffect(() => {
    if (!hasLoadedInitialData || !showSuspendedExport || isSwitchingBranch || isSyncingWorkspace) return;
    void loadLazyModules(ALL_LAZY_MODULE_GROUPS);
  }, [hasLoadedInitialData, showSuspendedExport, isSwitchingBranch, isSyncingWorkspace, loadLazyModules]);

  const handleSwitchBranch = useCallback(async (nextBranchId: string) => {
    if (isDemoMode || !nextBranchId || nextBranchId === activeBranchIdRef.current) return;
    if (!isOwnerFlag || isSwitchingBranch || isSyncingWorkspace) return;
    const targetBranch = branches.find((b) => b.id === nextBranchId);
    if (!targetBranch) return;

    const nextMenu: MenuKey = activeMenuRef.current === 'allBranchesReport' ? 'dashboard' : activeMenuRef.current;
    const activeLazyGroups = MENU_LAZY_MODULES[nextMenu] || [];

    setIsSwitchingBranch(true);
    // Bersihkan cache sesi saat pindah cabang untuk mencegah data lintas cabang & tekanan memori
    clearWorkspaceSessionCache();
    setWorkspaceLoadProgress({
      title: `Memuat data ${targetBranch.name}...`,
      subtitle: 'Data inti 30 hari terakhir, piutang aktif, produk, dan kas sedang disinkronkan untuk cabang ini.',
      completedModules: 0,
      totalModules: CORE_STARTUP_MODULE_COUNT,
      loadedRecords: 0,
    });
    try {
      activeBranchIdRef.current = nextBranchId;
      activeBranchIdGlobal = nextBranchId;
      setActiveBranchId(nextBranchId);
      try {
        if (tenantIdRef.current) {
          writeSavedActiveBranch(tenantIdRef.current, nextBranchId);
        }
      } catch {
        // Ignore storage error
      }
      await fetchCoreData(nextBranchId, {
        title: `Memuat data ${targetBranch.name}...`,
        subtitle: 'Menyiapkan data inti 30 hari terakhir, piutang aktif, produk, dan pengaturan cabang terpilih.',
        forceFresh: true,
      });
      if (activeLazyGroups.length > 0) {
        await loadLazyModules(activeLazyGroups, { branchIdOverride: nextBranchId, forceReload: true });
      }
      setActiveMenu(nextMenu);
    } catch (err) {
      console.error('Error switching branch:', err);
    } finally {
      setIsSwitchingBranch(false);
    }
  }, [branches, fetchCoreData, isDemoMode, isOwnerFlag, isSwitchingBranch, isSyncingWorkspace, loadLazyModules]);

  const handleManualSyncWorkspace = useCallback(async (customTitle?: string) => {
    if (isSyncingWorkspace || isSwitchingBranch || isLoadingInitialData || isInitializingWorkspace) return;
    const activeLazyGroups = showSuspendedExport
      ? ALL_LAZY_MODULE_GROUPS
      : (MENU_LAZY_MODULES[activeMenuRef.current] || []);

    setIsSyncingWorkspace(true);
    clearWorkspaceSessionCache();
    setWorkspaceLoadProgress({
      title: customTitle || 'Menyinkronkan ulang data toko...',
      subtitle: 'Memperbarui transaksi inti 30 hari terakhir, piutang aktif, produk, dan modul yang sedang dibuka.',
      completedModules: 0,
      totalModules: CORE_STARTUP_MODULE_COUNT,
      loadedRecords: 0,
    });
    try {
      await fetchCoreData(activeBranchIdRef.current, {
        title: customTitle || 'Menyinkronkan ulang data toko...',
        subtitle: 'Memperbarui transaksi inti 30 hari terakhir, piutang aktif, produk, dan modul yang sedang dibuka.',
        forceFresh: true,
      });
      if (activeLazyGroups.length > 0) {
        await loadLazyModules(activeLazyGroups, { branchIdOverride: activeBranchIdRef.current, forceReload: true });
      }
    } catch (err) {
      console.error('Error syncing workspace data:', err);
    } finally {
      setIsSyncingWorkspace(false);
    }
  }, [fetchCoreData, isInitializingWorkspace, isLoadingInitialData, isSwitchingBranch, isSyncingWorkspace, loadLazyModules, showSuspendedExport]);

  const handleEnterDemoMode = useCallback(() => {
    let demoRec = getDemoSession();
    if (!demoRec) {
      demoRec = generateDemoCredentials({
        storeName: 'Cetak Cepat Studio Demo',
        ownerName: 'Pengguna Demo Cepat',
        activateImmediately: true,
      });
      resetDemoDatabase(demoRec);
    } else {
      demoRec = activateDemoSession(demoRec);
    }
    if (!demoRec) return;

    demoModeClientFlag = true;
    setIsDemoExpiredModalOpen(false);
    setDemoRemainingMs(getDemoRemainingMs(demoRec));
    setActiveMenu('dashboard');
    setIsDemoMode(true);
    if (typeof window !== 'undefined' && normalizePathname(window.location.pathname) !== '/') {
      window.history.replaceState({}, '', '/');
      setCurrentPathname('/');
    }
  }, []);

  const handleExitDemoMode = useCallback((options?: { expired?: boolean }) => {
    endDemoSession();
    resetDemoDatabase();
    demoModeClientFlag = false;
    activeUserIdRef.current = null;
    tenantIdRef.current = null;
    clearAllData();
    setSession(null);
    setProfile(null);
    setMyAccountModalState({ isOpen: false, tab: 'profile' });
    setDemoRemainingMs(0);
    setIsDemoMode(false);
    setHasLoadedInitialData(false);
    setWorkspaceLoadError(null);
    setIsInitializingWorkspace(false);
    setIsLoadingInitialData(false);
    setIsSyncingWorkspace(false);
    if (options?.expired) {
      setIsDemoExpiredModalOpen(true);
    } else {
      setIsDemoExpiredModalOpen(false);
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '/');
        setCurrentPathname('/');
      }
    }
  }, [clearAllData]);

  const handleTenantSelected = useCallback((tenant: SelectedTenant) => {
    saveSelectedTenant(tenant);
    setSelectedTenant(tenant);
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/login');
      setCurrentPathname('/login');
    }
  }, []);

  const handleChangeTenant = useCallback(() => {
    clearSelectedTenant();
    setSelectedTenant(null);
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
      setCurrentPathname('/');
    }
  }, []);

  const handleNavigateToRegister = useCallback((targetPath?: string) => {
    if (typeof window !== 'undefined') {
      const nextPath =
        targetPath && targetPath.startsWith('/') && !targetPath.startsWith('//')
          ? targetPath
          : '/registrasi';
      window.history.pushState({}, '', nextPath);
      setCurrentPathname(nextPath);
    }
  }, []);

  const handleSignInStart = useCallback(() => {
    isVerifyingTenantLoginRef.current = true;
    setAuthSessionNotice(null);
  }, []);

  const handleSignInComplete = useCallback((success: boolean, verifiedSession?: any) => {
    isVerifyingTenantLoginRef.current = false;
    if (success && verifiedSession) {
      setAuthSessionNotice(null);
      clearAllDemoStorage();
      resetDemoDatabase();
      setWorkspaceLoadError(null);
      setHasLoadedInitialData(false);
      setIsInitializingWorkspace(true);
      setIsLoadingInitialData(true);
      setWorkspaceLoadProgress({
        title: 'Membuka workspace toko...',
        subtitle: 'Memverifikasi profil pengguna, pengaturan toko, dan cabang aktif.',
        completedModules: 0,
        totalModules: 0,
        loadedRecords: 0,
      });
      setSession(verifiedSession);
      void initializeSessionRef.current?.();
    }
  }, []);

  const handleRemoteSessionInvalidated = useCallback(async (noticeMessage: string) => {
    if (isHandlingRemoteRevokeRef.current) return;
    isHandlingRemoteRevokeRef.current = true;
    try {
      void clearAppBadge();
      clearWorkspaceSessionCache();
      clearDeviceAuthSession();
      setAuthSessionNotice(noticeMessage);
      await prodSupabase.auth.signOut({ scope: 'local' }).catch(() => {});
      activeUserIdRef.current = null;
      tenantIdRef.current = null;
      clearAllData();
      setSession(null);
      setMyAccountModalState({ isOpen: false, tab: 'profile' });
      setHasLoadedInitialData(false);
      setWorkspaceLoadError(null);
      setIsInitializingWorkspace(false);
      setIsLoadingInitialData(false);
      setIsSyncingWorkspace(false);
    } finally {
      isHandlingRemoteRevokeRef.current = false;
    }
  }, [clearAllData]);

  const handleRestartDemo = useCallback(() => {
    const fresh = generateDemoCredentials({
      storeName: 'Cetak Cepat Studio Demo',
      ownerName: 'Pengguna Demo Cepat',
      activateImmediately: true,
    });
    resetDemoDatabase(fresh);
    demoModeClientFlag = true;
    setIsDemoExpiredModalOpen(false);
    setDemoRemainingMs(getDemoRemainingMs(fresh));
    setActiveMenu('dashboard');
    setIsDemoMode(true);
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/');
      setCurrentPathname('/');
    }
  }, []);

  useEffect(() => {
    if (isAdminDomain || isDevRoute || isRegisterRoute || isOnlineStoreRoute) {
      setIsInitializingWorkspace(false);
      setIsLoadingInitialData(false);
      return;
    }

    if (isDemoMode) {
      demoModeClientFlag = true;
      let cancelled = false;
      const initializeDemoSession = async () => {
        setWorkspaceLoadError(null);
        setHasLoadedInitialData(false);
        setIsInitializingWorkspace(true);
        setIsLoadingInitialData(true);
        setWorkspaceLoadProgress({
          title: 'Menyiapkan ruang simulasi demo...',
          subtitle: 'Memuat data contoh order, produk, dan laporan operasional untuk sesi 1 jam.',
          completedModules: 0,
          totalModules: 0,
          loadedRecords: 0,
        });
        try {
          const demoRecord = getDemoSession();
          if (!demoRecord || !demoRecord.isActive) {
            if (!cancelled) handleExitDemoMode({ expired: true });
            return;
          }

          const { data: { session: demoAuthSession } } = await demoSupabase.auth.getSession();
          if (!demoAuthSession?.user) {
            if (!cancelled) handleExitDemoMode({ expired: true });
            return;
          }

          if (cancelled) return;
          setUnprovisionedNotice('');
          setSession(demoAuthSession);
          setDemoRemainingMs(getDemoRemainingMs(demoRecord));

          activeUserIdRef.current = demoRecord.userId;
          tenantIdRef.current = demoRecord.tenantId;

          const demoProfile: Profile = {
            id: demoRecord.userId,
            name: demoRecord.ownerName,
            level: 'Admin',
            position: 'Mode Demo 1 Jam',
            email: demoRecord.email,
            tenantId: demoRecord.tenantId,
            branchId: null,
          };
          setProfile(demoProfile);
          setTenantInfo({
            id: demoRecord.tenantId,
            name: demoRecord.storeName,
            plan: 'demo_quick_1h',
            status: 'trial',
            trialEndsAt: new Date(demoRecord.expiresAt).toISOString(),
            currentPeriodEnd: new Date(demoRecord.expiresAt).toISOString(),
            maxUsers: 1,
            maxBranches: 1,
            autoRenew: false,
          });
          setBranches([]);

          await fetchCoreData(null, {
            title: 'Menyiapkan ruang simulasi demo...',
            subtitle: 'Memuat data inti simulasi operasional toko percetakan.',
          });
          if (!cancelled) {
            setMenuPermissions(DEMO_MENU_PERMISSIONS);
            setActiveMenu(prev => (isMenuAllowed(prev, { isDemoMode: true }) ? prev : 'dashboard'));
            setHasLoadedInitialData(true);
          }
        } catch (err) {
          console.error('Error initializing local demo session:', err);
          if (!cancelled) handleExitDemoMode();
        } finally {
          if (!cancelled) {
            setIsInitializingWorkspace(false);
            setIsLoadingInitialData(false);
          }
        }
      };

      void initializeDemoSession();
      return () => {
        cancelled = true;
      };
    }

    demoModeClientFlag = false;

    if (!isSupabaseConfigured || !prodSupabase) {
      setIsInitializingWorkspace(false);
      setIsLoadingInitialData(false);
      return;
    }

    const initializeSession = async () => {
      const runId = ++sessionInitRunIdRef.current;
      let hasAuthenticatedUser = false;
      setWorkspaceLoadError(null);
      setIsInitializingWorkspace(true);
      setWorkspaceLoadProgress({
        title: 'Memeriksa sesi masuk...',
        subtitle: 'Memverifikasi akun dan akses workspace toko Anda.',
        completedModules: 0,
        totalModules: 0,
        loadedRecords: 0,
      });

      try {
        const { data: { session }, error: sessionError } = await prodSupabase.auth.getSession();
        if (runId !== sessionInitRunIdRef.current) return;
        
        if (sessionError) {
          console.error("Error getting session, possibly invalid token. Signing out.", sessionError);
          clearDeviceAuthSession();
          await prodSupabase.auth.signOut({ scope: 'local' }).catch(() => {});
          clearAllData();
          setSession(null);
          setHasLoadedInitialData(false);
          return;
        }

        if (session?.user) {
          hasAuthenticatedUser = true;
          // Pastikan tidak ada sisa data demo lokal saat sesi produksi aktif
          clearAllDemoStorage();
          resetDemoDatabase();
        }

        setSession(session);
        
        if (session?.user) {
          setUnprovisionedNotice('');
          setIsLoadingInitialData(true);
          setWorkspaceLoadProgress({
            title: 'Memverifikasi profil & akses toko...',
            subtitle: 'Menyiapkan informasi toko, hak akses, dan paket aktif.',
            completedModules: 0,
            totalModules: 0,
            loadedRecords: 0,
          });

          let { data: userProfile, error: profileError } = await prodSupabase
            .from('profiles')
            .select('id, uuid, tenant_id, branch_id, name, level, position, email')
            .eq('uuid', session.user.id)
            .single();
          if (runId !== sessionInitRunIdRef.current) return;

          if (profileError || !userProfile || !userProfile.tenant_id) {
            // Pastikan akun Developer murni tidak otomatis dibuatkan workspace POS
            let isDeveloperOnly = false;
            try {
              if (session.access_token) {
                const saRes = await fetch('/api/super-admin/check', {
                  headers: { Authorization: `Bearer ${session.access_token}` },
                });
                const saJson = await saRes.json().catch(() => ({}));
                isDeveloperOnly = Boolean(saJson?.isSuperAdmin);
              }
            } catch {
              isDeveloperOnly = false;
            }

            if (!isDeveloperOnly && session.user.user_metadata?.store_name) {
              const { error: bootstrapError } = await prodSupabase.rpc('bootstrap_saas_workspace', {
                p_store_name: String(session.user.user_metadata?.store_name || userProfile?.name || DEFAULT_STORE_FULL_NAME),
                p_owner_name: String(session.user.user_metadata?.full_name || userProfile?.name || session.user.email || 'Owner'),
              });
              if (!bootstrapError) {
                const retryRes = await prodSupabase
                  .from('profiles')
                  .select('id, uuid, tenant_id, branch_id, name, level, position, email')
                  .eq('uuid', session.user.id)
                  .single();
                userProfile = retryRes.data;
                profileError = retryRes.error;

                if (userProfile?.tenant_id) {
                  try {
                    const { data: existingMenuPerms } = await prodSupabase
                      .from('app_settings')
                      .select('key')
                      .eq('tenant_id', userProfile.tenant_id)
                      .is('branch_id', null)
                      .eq('key', 'menuPermissions')
                      .maybeSingle();
                    if (!existingMenuPerms) {
                      await prodSupabase.from('app_settings').insert({
                        tenant_id: userProfile.tenant_id,
                        branch_id: null,
                        key: 'menuPermissions',
                        value: createNewTenantMenuPermissions(),
                      });
                    }
                  } catch (seedErr) {
                    console.warn('Gagal inisialisasi menuPermissions default tenant baru:', seedErr);
                  }
                }
              }
            } else if (isDeveloperOnly) {
              // Sesi akun Tim Developer pada rute POS tidak boleh memblokir pengguna:
              // bersihkan sesi POS secara lokal lalu arahkan langsung ke pemilihan toko (TenantSelector).
              isCleaningDeveloperPosSessionRef.current = true;
              try {
                clearWorkspaceSessionCache();
                clearDeviceAuthSession();
                await prodSupabase.auth.signOut({ scope: 'local' }).catch(() => {});
                activeUserIdRef.current = null;
                tenantIdRef.current = null;
                clearAllData();
                setSession(null);
                setUnprovisionedNotice('');
                setHasLoadedInitialData(false);
                setWorkspaceLoadError(null);
                setIsInitializingWorkspace(false);
                setIsLoadingInitialData(false);
                setAuthSessionNotice(
                  'Sesi akun Tim Developer dibersihkan secara lokal agar Anda dapat langsung masuk ke aplikasi POS toko.'
                );
                if (typeof window !== 'undefined') {
                  window.history.replaceState({}, '', '/');
                  setCurrentPathname('/');
                }
              } finally {
                isCleaningDeveloperPosSessionRef.current = false;
              }
              return;
            }
          }

          if (runId !== sessionInitRunIdRef.current) return;

          if (profileError || !userProfile || !userProfile.tenant_id) {
            activeUserIdRef.current = null;
            setUnprovisionedNotice(
              'Akun Anda belum terhubung ke workspace toko POS manapun. Hubungi pemilik toko atau tim support.'
            );
            return;
          } else {
            // Validasi status perangkat tertaut hanya setelah profil workspace POS & tenant_id valid
            const localDeviceSession = getStoredDeviceSession();
            if (localDeviceSession && localDeviceSession.userId === session.user.id && session.access_token) {
              const hb = await sendDeviceHeartbeat({
                accessToken: session.access_token,
                userId: session.user.id,
                branchId: userProfile.branch_id || activeBranchIdRef.current,
              });
              if (runId !== sessionInitRunIdRef.current) return;
              if (hb.status === 'revoked' || hb.status === 'expired') {
                await handleRemoteSessionInvalidated(hb.message);
                return;
              }
              if (hb.status === 'valid') {
                lastHeartbeatAtRef.current = Date.now();
              }
            }

            activeUserIdRef.current = session.user.id;
            tenantIdRef.current = userProfile.tenant_id || null;
            const mappedProfile: Profile = {
                id: userProfile.uuid,
                name: userProfile.name,
                level: userProfile.level,
                ...(userProfile.position ? { position: userProfile.position } : {}),
                ...(userProfile.email ? { email: userProfile.email } : {}),
                ...(userProfile.tenant_id ? { tenantId: userProfile.tenant_id } : {}),
                ...(userProfile.branch_id ? { branchId: userProfile.branch_id } : {}),
            };
            setProfile(mappedProfile);

            let resolvedOwnerFlag = false;
            if (userProfile.tenant_id) {
              const baseSelect =
                'id, name, owner_user_id, plan, status, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, max_users, max_branches, auto_renew, cancelled_at, cancel_at_period_end, created_at';
              let tenantRes: { data: Record<string, any> | null; error: { message?: string } | null } = await prodSupabase
                .from('tenants')
                .select(`${baseSelect}, public_slug, menu_permissions_override`)
                .eq('id', userProfile.tenant_id)
                .single();
              if (tenantRes.error) {
                tenantRes = await prodSupabase
                  .from('tenants')
                  .select(`${baseSelect}, menu_permissions_override`)
                  .eq('id', userProfile.tenant_id)
                  .single();
                if (tenantRes.error) {
                  tenantRes = await prodSupabase
                    .from('tenants')
                    .select(baseSelect)
                    .eq('id', userProfile.tenant_id)
                    .single();
                }
              }
              const tenantRow = tenantRes.data;
              if (runId !== sessionInitRunIdRef.current) return;
              if (tenantRow) {
                resolvedOwnerFlag = Boolean(
                  tenantRow.owner_user_id
                    ? tenantRow.owner_user_id === session.user.id
                    : userProfile.level === 'Admin'
                );
                setIsOwnerFlag(resolvedOwnerFlag);
                setTenantInfo({
                  id: tenantRow.id,
                  name: tenantRow.name,
                  publicSlug: tenantRow.public_slug || null,
                  ownerUserId: tenantRow.owner_user_id || null,
                  plan: tenantRow.plan,
                  status: tenantRow.status,
                  trialEndsAt: tenantRow.trial_ends_at,
                  currentPeriodEnd: tenantRow.current_period_end,
                  pastDueSince: tenantRow.past_due_since,
                  gracePeriodEndsAt: tenantRow.grace_period_ends_at,
                  maxUsers: tenantRow.max_users,
                  maxBranches: tenantRow.max_branches,
                  autoRenew: tenantRow.auto_renew,
                  cancelledAt: tenantRow.cancelled_at,
                  cancelAtPeriodEnd: tenantRow.cancel_at_period_end,
                  menuOverrides: sanitizeTenantMenuOverrides(tenantRow.menu_permissions_override),
                  createdAt: tenantRow.created_at,
                });
              }
            }

            const branchFetchResult = await fetchBranches(session.access_token);
            if (runId !== sessionInitRunIdRef.current) return;
            const isOwnerEffective = branchFetchResult.isOwner || resolvedOwnerFlag;
            let initialBranchId: string | null = userProfile.branch_id || null;

            if (isOwnerEffective && branchFetchResult.branches.length > 0) {
              let savedBranchId: string | null = null;
              try {
                if (userProfile.tenant_id) {
                  savedBranchId = readSavedActiveBranch(userProfile.tenant_id);
                }
              } catch {
                savedBranchId = null;
              }
              const matchedSaved = savedBranchId
                ? branchFetchResult.branches.find((b) => b.id === savedBranchId)
                : null;
              const defaultBranch =
                branchFetchResult.branches.find((b) => b.isDefault) || branchFetchResult.branches[0];
              initialBranchId = matchedSaved?.id || initialBranchId || defaultBranch?.id || null;
            } else if (!initialBranchId && branchFetchResult.branches.length > 0) {
              initialBranchId = branchFetchResult.branches[0].id;
            }

            activeBranchIdRef.current = initialBranchId;
            activeBranchIdGlobal = initialBranchId;
            setActiveBranchId(initialBranchId);

            // Jika sesi lama belum memiliki catatan perangkat lokal, daftarkan di latar belakang secara aman
            const existingLocalDevice = getStoredDeviceSession();
            if (
              (!existingLocalDevice || existingLocalDevice.userId !== session.user.id) &&
              session.access_token
            ) {
              void registerCurrentDeviceSession({
                accessToken: session.access_token,
                userId: session.user.id,
                rememberDevice: getRememberDevicePreference(),
                branchId: initialBranchId,
              })
                .then((reg) => {
                  if (reg.ok && reg.storedSession) {
                    lastHeartbeatAtRef.current = Date.now();
                  }
                })
                .catch(() => {});
            }

            await fetchCoreData(initialBranchId, {
              title: 'Memuat data inti toko & riwayat transaksi...',
              subtitle: 'Menyiapkan dashboard utama, piutang aktif, katalog, dan operasional toko.',
            });
            if (runId !== sessionInitRunIdRef.current) return;

            setHasLoadedInitialData(true);

            if (typeof window !== 'undefined' && normalizePathname(window.location.pathname) === '/login') {
              window.history.replaceState({}, '', '/');
              setCurrentPathname('/');
            }
          }
        } else {
          tenantIdRef.current = null;
          clearAllData();
          setHasLoadedInitialData(false);
        }
      } catch (error) {
        console.error("Error initializing session:", error);
        if (runId !== sessionInitRunIdRef.current) return;
        if (hasAuthenticatedUser) {
          setWorkspaceLoadError(
            'Koneksi sempat terganggu saat memuat data toko. Silakan periksa jaringan internet Anda lalu klik "Coba Muat Ulang".'
          );
        } else {
          clearAllData();
          setHasLoadedInitialData(false);
        }
      } finally {
        if (runId === sessionInitRunIdRef.current) {
          setIsInitializingWorkspace(false);
          setIsLoadingInitialData(false);
        }
      }
    };

    initializeSessionRef.current = initializeSession;
    initializeSession();

    const { data: { subscription } } = prodSupabase.auth.onAuthStateChange((_event, session) => {
      console.log("Auth state changed, event:", _event);
      // Tahan pembaruan state saat halaman /login sedang memverifikasi kecocokan tenant_id
      if (isVerifyingTenantLoginRef.current) {
        return;
      }
      setSession(session);
      if (_event === 'SIGNED_OUT') {
        sessionInitRunIdRef.current += 1;
        activeUserIdRef.current = null;
        tenantIdRef.current = null;
        clearAllData();
        setHasLoadedInitialData(false);
        setWorkspaceLoadError(null);
        setIsInitializingWorkspace(false);
        setIsLoadingInitialData(false);
        setIsSyncingWorkspace(false);
        if (typeof window !== 'undefined' && !isAdminDomain && !isCleaningDeveloperPosSessionRef.current) {
          const activePath = normalizePathname(window.location.pathname);
          const isAllowedLocalDevPath =
            !isAppDomain &&
            (activePath === '/dev' || activePath === '/dev/admin' || activePath.startsWith('/dev/'));
          if (
            activePath !== '/register' &&
            activePath !== '/registrasi' &&
            activePath !== '/demo' &&
            activePath !== '/cek-order' &&
            !activePath.startsWith('/cek-order/') &&
            !isAllowedLocalDevPath
          ) {
            const nextPath = getStoredSelectedTenant() ? '/login' : '/';
            window.history.replaceState({}, '', nextPath);
            setCurrentPathname(nextPath);
          }
        }
      } else if (_event === 'SIGNED_IN') {
        clearAllDemoStorage();
        resetDemoDatabase();
        if (session?.user?.id && activeUserIdRef.current === session.user.id && hasLoadedInitialDataRef.current) {
          return;
        }
        setWorkspaceLoadError(null);
        setHasLoadedInitialData(false);
        setIsInitializingWorkspace(true);
        setIsLoadingInitialData(true);
        void initializeSession();
      }
    });

    console.log("End: useEffect for auth has run.");
    
    return () => {
      console.log("Cleaning up auth subscription.");
      initializeSessionRef.current = null;
      subscription.unsubscribe();
    };
  }, [fetchCoreData, fetchBranches, clearAllData, handleExitDemoMode, handleRemoteSessionInvalidated, isAdminDomain, isAppDomain, isDevRoute, isRegisterRoute, isOnlineStoreRoute, isDemoMode]);

  // Heartbeat & validasi status perangkat tertaut secara berkala (fokus tab, kembali aktif, & tiap 3 menit)
  // Terisolasi penuh dari Mode Demo dan Portal Developer (/dev/admin, admin.nalamedia.com)
  useEffect(() => {
    if (
      isDemoMode ||
      isDevRoute ||
      isAdminDomain ||
      isRegisterRoute ||
      isCekOrderRoute ||
      isOnlineStoreRoute ||
      !session?.user?.id ||
      !profile?.tenantId
    ) {
      return;
    }

    const activeUserId = session.user.id;
    let cancelled = false;

    const runHeartbeatCheck = async (minIntervalMs: number) => {
      if (cancelled || isHeartbeatInFlightRef.current || isHandlingRemoteRevokeRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastHeartbeatAtRef.current < minIntervalMs) return;

      isHeartbeatInFlightRef.current = true;
      try {
        const token = await getAccessToken();
        if (!token || cancelled) return;

        const hb = await sendDeviceHeartbeat({
          accessToken: token,
          userId: activeUserId,
          branchId: activeBranchIdRef.current,
        });
        if (cancelled) return;

        if (hb.status === 'revoked' || hb.status === 'expired') {
          await handleRemoteSessionInvalidated(hb.message);
          return;
        }
        if (hb.status === 'missing_local') {
          await registerCurrentDeviceSession({
            accessToken: token,
            userId: activeUserId,
            rememberDevice: getRememberDevicePreference(),
            branchId: activeBranchIdRef.current,
          }).catch(() => {});
          lastHeartbeatAtRef.current = Date.now();
          return;
        }
        if (hb.status === 'valid') {
          lastHeartbeatAtRef.current = Date.now();
        }
      } finally {
        isHeartbeatInFlightRef.current = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void runHeartbeatCheck(20_000);
      }
    };
    const handleWindowFocus = () => {
      void runHeartbeatCheck(20_000);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);
    const intervalId = window.setInterval(() => {
      void runHeartbeatCheck(60_000);
    }, 180_000);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
      window.clearInterval(intervalId);
    };
  }, [
    getAccessToken,
    handleRemoteSessionInvalidated,
    isAdminDomain,
    isCekOrderRoute,
    isOnlineStoreRoute,
    isDemoMode,
    isDevRoute,
    isRegisterRoute,
    profile?.tenantId,
    session?.user?.id,
  ]);

  // Countdown timer tepat 1 jam untuk mode Uji Cepat Demo
  useEffect(() => {
    if (!isDemoMode) return;

    const checkRemaining = () => {
      const current = getDemoSession();
      const remaining = getDemoRemainingMs(current);
      setDemoRemainingMs(remaining);
      if (!current || remaining <= 0) {
        handleExitDemoMode({ expired: true });
      }
    };

    checkRemaining();
    const intervalId = window.setInterval(checkRemaining, 1000);
    return () => window.clearInterval(intervalId);
  }, [isDemoMode, handleExitDemoMode]);

  // --- Recalculate Derived State ---
  useEffect(() => {
    if (isLoading) return; // Don't run on initial empty arrays

    const processedOrderIds = new Set<string>();
    for (let i = 0; i < receivables.length; i += 1) {
      const r = receivables[i];
      if (r.productionStatus !== 'Dalam Antrian') {
        processedOrderIds.add(r.id);
      }
    }
    setUnprocessedOrders(allOrders.filter(o => !processedOrderIds.has(o.id)));

    // Gunakan Map O(1) sebagai pengganti allOrders.find() O(N*M) agar tidak membekukan browser pada data besar
    const ordersById = new Map<string, SavedOrder>();
    for (let i = 0; i < allOrders.length; i += 1) {
      ordersById.set(allOrders[i].id, allOrders[i]);
    }

    const newBoardData: KanbanData = { queue: [], printing: [], warehouse: [], delivered: [] };
    for (let i = 0; i < receivables.length; i += 1) {
      const r = receivables[i];
      const order = ordersById.get(r.id);
      if (order) {
        const cardData: CardData = { id: order.id, customer: order.customer, details: order.details };
        switch (r.productionStatus) {
          case 'Dalam Antrian': newBoardData.queue.push(cardData); break;
          case 'Proses Cetak': newBoardData.printing.push(cardData); break;
          case 'Siap Ambil': newBoardData.warehouse.push(cardData); break;
          case 'Telah Dikirim': newBoardData.delivered.push(cardData); break;
        }
      }
    }
    setBoardData(newBoardData);
  }, [allOrders, receivables, isLoading]);


  // --- Real-time Subscription ---
  useEffect(() => {
    if (!profile) return;

    const handleRealtimeUpdate = (payload: any) => {
        const { table, eventType, new: newRecord, old: oldRecord } = payload;
        if (table === 'branch_daily_chats') return;
        const activeTenantId = tenantIdRef.current;
        const recordTenantId = newRecord?.tenant_id || oldRecord?.tenant_id;
        if (activeTenantId && recordTenantId && recordTenantId !== activeTenantId) {
            return;
        }
        // Isolasi Realtime Per-Cabang: abaikan perubahan dari cabang lain
        const currentBranch = activeBranchIdRef.current;
        if (!isDemoMode && currentBranch && table !== 'tenants') {
            const recordBranchId = newRecord?.branch_id ?? oldRecord?.branch_id;
            if (table === 'app_settings') {
                if (recordBranchId && recordBranchId !== currentBranch) {
                    return;
                }
            } else if (recordBranchId && recordBranchId !== currentBranch) {
                return;
            }
        }
        if (!isDemoMode) {
            invalidateWorkspaceBranchCache(activeTenantId, currentBranch);
        }
        console.log('Real-time change received!', payload);
        
        const genericUpdate = <T extends { id: any }>(
            setter: React.Dispatch<React.SetStateAction<T[]>>,
            prependOnInsert = false
        ) => {
            switch (eventType) {
                case 'INSERT':
                    setter(prev => {
                        if (prev.some(item => item.id === newRecord.id)) {
                            return prev.map(item => item.id === newRecord.id ? (newRecord as T) : item);
                        }
                        return prependOnInsert ? [newRecord as T, ...prev] : [...prev, newRecord as T];
                    });
                    break;
                case 'UPDATE':
                    setter(prev => prev.map(item => item.id === newRecord.id ? (newRecord as T) : item));
                    break;
                case 'DELETE':
                    setter(prev => prev.filter(item => item.id !== oldRecord.id));
                    break;
            }
        };
        
        switch (table) {
            case 'orders':
                genericUpdate(setAllOrders);
                if (!isDemoMode && (eventType === 'INSERT' || eventType === 'UPDATE')) {
                    const detailsText = String(newRecord?.details || '');
                    if (detailsText.includes('(#ONL-') && typeof window !== 'undefined') {
                        window.dispatchEvent(new Event('nalamedia:online-store-orders-changed'));
                    }
                }
                break;
            case 'receivables': genericUpdate(setReceivables); break;
            case 'products': genericUpdate(setProducts); break;
            case 'categories': genericUpdate(setCategories); break;
            case 'finishings': genericUpdate(setFinishings); break;
            case 'customers': genericUpdate(setCustomers); break;
            case 'suppliers': genericUpdate(setSuppliers); break;
            case 'employees': genericUpdate(setEmployees); break;
            case 'salaries': genericUpdate(setSalaries); break;
            case 'attendance': genericUpdate(setAttendance); break;
            case 'payroll_records': genericUpdate(setPayrollRecords); break;
            case 'inventory': genericUpdate(setInventory); break;
            case 'expenses': genericUpdate(setExpenses); break;
            case 'legacy_data': genericUpdate(setLegacyMonthlyIncomes); break;
            case 'legacy_expense': genericUpdate(setLegacyMonthlyExpenses); break;
            case 'legacy_receivables': genericUpdate(setLegacyReceivables); break;
            case 'assets': genericUpdate(setAssets); break;
            case 'debts': genericUpdate(setDebts); break;
            case 'purchases': genericUpdate(setPurchases, true); break;
            case 'supplier_bills': genericUpdate(setSupplierBills, true); break;
            case 'owner_transactions': genericUpdate(setOwnerTransactions, true); break;
            case 'cash_drawer_logs': genericUpdate(setCashDrawerLogs, true); break;
            case 'cash_transfers': genericUpdate(setCashTransfers, true); break;
            case 'private_expenses': genericUpdate(setPrivateExpenses, true); break;

            case 'product_cost_metadata':
                if (eventType === 'INSERT' || eventType === 'UPDATE') {
                    const pid = Number(newRecord.productId);
                    if (Number.isFinite(pid)) {
                        const entry: ProductCostMeta = {
                            costPrice: Number(newRecord.costPrice || 0),
                            ...(newRecord.costGroupId ? { costGroupId: newRecord.costGroupId } : {}),
                            ...(newRecord.updatedAt ? { updatedAt: newRecord.updatedAt } : {}),
                            ...(newRecord.updatedBy ? { updatedBy: newRecord.updatedBy } : {}),
                        };
                        setProductCostMetadata(prev => {
                            const next = { ...prev, [pid]: entry };
                            productCostMetadataRef.current = next;
                            return next;
                        });
                    }
                } else if (eventType === 'DELETE') {
                    const pid = Number(oldRecord.productId);
                    if (Number.isFinite(pid)) {
                        setProductCostMetadata(prev => {
                            if (!(pid in prev)) return prev;
                            const next = { ...prev };
                            delete next[pid];
                            productCostMetadataRef.current = next;
                            return next;
                        });
                    }
                }
                break;

            case 'inventory_metadata':
                if (eventType === 'INSERT' || eventType === 'UPDATE') {
                    const iid = Number(newRecord.inventoryId);
                    if (Number.isFinite(iid)) {
                        const entry: InventoryItemMeta = {
                            category: (newRecord.category || 'Bahan Baku') as InventoryCategory,
                            ...(newRecord.condition ? { condition: newRecord.condition as InventoryCondition } : {}),
                            ...(newRecord.notes ? { notes: newRecord.notes } : {}),
                            ...(newRecord.updatedAt ? { updatedAt: newRecord.updatedAt } : {}),
                            ...(newRecord.updatedBy ? { updatedBy: newRecord.updatedBy } : {}),
                        };
                        setInventoryMetadata(prev => ({ ...prev, [iid]: entry }));
                    }
                } else if (eventType === 'DELETE') {
                    const iid = Number(oldRecord.inventoryId);
                    if (Number.isFinite(iid)) {
                        setInventoryMetadata(prev => {
                            if (!(iid in prev)) return prev;
                            const next = { ...prev };
                            delete next[iid];
                            return next;
                        });
                    }
                }
                break;

            case 'expense_metadata':
                if (eventType === 'INSERT' || eventType === 'UPDATE') {
                    const eid = Number(newRecord.expenseId);
                    if (Number.isFinite(eid)) {
                        const entry: ExpenseMetadata = {
                            fundingSource: (newRecord.fundingSource || 'Kas Laci') as ExpenseFundingSource,
                            ...(newRecord.fundingAccountId ? { fundingAccountId: newRecord.fundingAccountId } : {}),
                            ...(newRecord.fundingAccountName ? { fundingAccountName: newRecord.fundingAccountName } : {}),
                            ...(newRecord.purchaseId ? { purchaseId: newRecord.purchaseId } : {}),
                            ...(newRecord.ownerTxId ? { ownerTxId: newRecord.ownerTxId } : {}),
                            ...(newRecord.notes ? { notes: newRecord.notes } : {}),
                            ...(newRecord.createdBy ? { createdBy: newRecord.createdBy } : {}),
                        };
                        setExpenseMetadata(prev => ({ ...prev, [eid]: entry }));
                    }
                } else if (eventType === 'DELETE') {
                    const eid = Number(oldRecord.expenseId);
                    if (Number.isFinite(eid)) {
                        setExpenseMetadata(prev => {
                            if (!(eid in prev)) return prev;
                            const next = { ...prev };
                            delete next[eid];
                            return next;
                        });
                    }
                }
                break;

            case 'profiles':
                switch (eventType) {
                    case 'INSERT':
                        setUsers(prev => {
                            if (prev.some(u => u.id === newRecord.uuid)) return prev;
                            return [...prev, {
                                id: newRecord.uuid,
                                name: newRecord.name,
                                level: newRecord.level,
                                ...(newRecord.position ? { position: newRecord.position } : {}),
                                ...(newRecord.email ? { email: newRecord.email } : {}),
                                ...(newRecord.tenant_id ? { tenantId: newRecord.tenant_id } : {}),
                            }];
                        });
                        break;
                    case 'UPDATE':
                        setUsers(prev => prev.map(u => u.id === newRecord.uuid ? {
                            ...u,
                            name: newRecord.name,
                            level: newRecord.level,
                            position: newRecord.position || undefined,
                            email: newRecord.email || u.email,
                        } : u));
                        if (profile?.id === newRecord.uuid) {
                            setProfile(prev => prev ? {
                                ...prev,
                                name: newRecord.name,
                                level: newRecord.level,
                                position: newRecord.position || undefined,
                                email: newRecord.email || prev.email,
                            } : null);
                        }
                        break;
                    case 'DELETE':
                        setUsers(prev => prev.filter(u => u.id !== oldRecord.uuid));
                        break;
                }
                break;
            
            case 'app_settings':
                if (eventType === 'INSERT' || eventType === 'UPDATE') {
                    const { key, value } = newRecord;
                    switch (key) {
                        case 'menuPermissions':
                            setMenuPermissions(normalizeMenuPermissions(value as MenuPermissions));
                            break;
                        case 'notificationSettings':
                            setNotificationSettings(prev => ({ ...prev, ...value }));
                            break;
                        case TENANT_AI_SETTINGS_APP_KEY: {
                            const nextTenantAi = normalizeTenantAiSettings(value);
                            setTenantAiSettings(nextTenantAi);
                            dispatchTenantAiSettingsChanged(nextTenantAi);
                            break;
                        }
                        case 'storeInfo':
                            if (value && typeof value === 'object') {
                                setStoreInfo({ ...DEFAULT_STORE_INFO, ...(value as Partial<StoreInfo>) });
                            }
                            break;
                        case 'themeSettings':
                            if (value && typeof value === 'object') {
                                setThemeSettings({ ...DEFAULT_THEME_SETTINGS, ...(value as Partial<ThemeSettings>) });
                            }
                            break;
                        case 'paymentMethods': setPaymentMethods(Array.isArray(value) ? value : DEFAULT_PAYMENT_METHODS); break;
                        case 'inventoryCheckStatus':
                            if (value && typeof value === 'object') setInventoryCheckStatus(value as InventoryCheckStatus);
                            break;
                        case 'productCostGroups':
                            if (Array.isArray(value)) setProductCostGroups(value as ProductCostGroup[]);
                            break;
                        case 'bankInstallments':
                            if (Array.isArray(value)) setBankInstallments(value);
                            break;
                        case 'finishingSpaceRules':
                            if (Array.isArray(value)) {
                                setFinishingSpaceRules(value);
                                try {
                                    const storageKey = getFinishingRulesStorageKey(tenantIdRef.current);
                                    if (storageKey) localStorage.setItem(storageKey, JSON.stringify(value));
                                } catch {}
                            }
                            break;
                        case 'initialCash': setInitialCash(typeof value === 'number' ? value : 0); break;
                        case 'cashDrawerState':
                            if (value && typeof value === 'object') setCashDrawerState(value as CashDrawerState);
                            break;
                        case 'accountBalancesMeta':
                            if (value && typeof value === 'object') setAccountBalancesMeta(value as Record<string, AccountBalanceMeta>);
                            break;
                        case 'ownerFinanceConfig':
                            if (value && typeof value === 'object') setOwnerFinanceConfig({ ...DEFAULT_OWNER_FINANCE_CONFIG, ...(value as OwnerFinanceConfig) });
                            break;
                        case 'ownerMonthlyClosings':
                            if (Array.isArray(value)) setOwnerMonthlyClosings(value as OwnerMonthlyClosing[]);
                            break;
                        case 'payrollExpenseLinks':
                            if (value && typeof value === 'object' && !Array.isArray(value)) {
                                setPayrollExpenseLinks(value as Record<string, PayrollExpenseLink>);
                            }
                            break;
                        case 'wasteRecords':
                            if (Array.isArray(value)) {
                                setWasteRecords(value as WasteRecord[]);
                            }
                            break;
                        case 'stockOpnameLogs':
                            if (Array.isArray(value)) {
                                const next = (value as StockOpnameRecord[]).slice(0, MAX_STOCK_OPNAME_LOGS);
                                stockOpnameLogsRef.current = next;
                                setStockOpnameLogs(next);
                            }
                            break;
                        case 'wasteItemProfiles':
                            if (value && typeof value === 'object' && !Array.isArray(value)) {
                                const next = value as Record<number, WasteItemProfile>;
                                wasteItemProfilesRef.current = next;
                                setWasteItemProfiles(next);
                            }
                            break;
                        case 'finishingCostMetadata':
                            if (value && typeof value === 'object' && !Array.isArray(value)) {
                                const next = value as Record<number, FinishingCostMeta>;
                                finishingCostMetadataRef.current = next;
                                setFinishingCostMetadata(next);
                            }
                            break;
                    }
                }
                break;

            case 'app_sequences':
                if ((eventType === 'INSERT' || eventType === 'UPDATE') && newRecord.name === 'order_nota') {
                    setNoteCounter(newRecord.current_value);
                    setNotePrefix(newRecord.prefix || 'INV-');
                }
                break;

            case 'tenants':
                if (!isDemoMode && eventType === 'UPDATE' && newRecord.id && newRecord.id === profile.tenantId) {
                    let subscriptionWindowChanged = false;
                    setTenantInfo(prev => {
                        if (prev) {
                            const nextPlan = newRecord.plan ?? prev.plan ?? 'trial';
                            const nextStatus = newRecord.status ?? prev.status ?? 'trial';
                            const nextTrialEndsAt =
                                newRecord.trial_ends_at !== undefined ? newRecord.trial_ends_at : prev.trialEndsAt;
                            const nextPeriodEnd =
                                newRecord.current_period_end !== undefined
                                    ? newRecord.current_period_end
                                    : prev.currentPeriodEnd;
                            subscriptionWindowChanged =
                                nextPlan !== prev.plan ||
                                nextStatus !== prev.status ||
                                (nextTrialEndsAt ?? null) !== (prev.trialEndsAt ?? null) ||
                                (nextPeriodEnd ?? null) !== (prev.currentPeriodEnd ?? null);
                        }
                        return {
                            ...(prev || { id: newRecord.id, name: newRecord.name || '', plan: 'trial', status: 'trial' }),
                            id: newRecord.id,
                            name: newRecord.name ?? prev?.name ?? '',
                            publicSlug: newRecord.public_slug !== undefined ? newRecord.public_slug : prev?.publicSlug,
                            plan: newRecord.plan ?? prev?.plan ?? 'trial',
                            status: newRecord.status ?? prev?.status ?? 'trial',
                            trialEndsAt: newRecord.trial_ends_at !== undefined ? newRecord.trial_ends_at : prev?.trialEndsAt,
                            currentPeriodEnd: newRecord.current_period_end !== undefined ? newRecord.current_period_end : prev?.currentPeriodEnd,
                            pastDueSince: newRecord.past_due_since !== undefined ? newRecord.past_due_since : prev?.pastDueSince,
                            gracePeriodEndsAt: newRecord.grace_period_ends_at !== undefined ? newRecord.grace_period_ends_at : prev?.gracePeriodEndsAt,
                            maxUsers: newRecord.max_users !== undefined ? newRecord.max_users : prev?.maxUsers,
                            maxBranches: newRecord.max_branches !== undefined ? newRecord.max_branches : prev?.maxBranches,
                            autoRenew: newRecord.auto_renew !== undefined ? newRecord.auto_renew : prev?.autoRenew,
                            cancelledAt: newRecord.cancelled_at !== undefined ? newRecord.cancelled_at : prev?.cancelledAt,
                            cancelAtPeriodEnd: newRecord.cancel_at_period_end !== undefined ? newRecord.cancel_at_period_end : prev?.cancelAtPeriodEnd,
                            createdAt: newRecord.created_at !== undefined ? newRecord.created_at : prev?.createdAt,
                        };
                    });
                    if (typeof window !== 'undefined') {
                        window.setTimeout(() => {
                            if (!subscriptionWindowChanged) return;
                            if (
                                tenantAddonsSnapshotRef.current &&
                                tenantAddonsSnapshotRef.current.tenantId === profile.tenantId
                            ) {
                                tenantAddonsSnapshotRef.current = {
                                    ...tenantAddonsSnapshotRef.current,
                                    isDirty: true,
                                };
                            }
                            invalidateWorkspaceCacheByPrefix(`${profile.tenantId}::global::addons:status::`);
                            window.dispatchEvent(new Event('nalamedia:tenant-addons-changed'));
                        }, 0);
                    }
                }
                break;
            case 'tenant_addons': {
                const targetTenantId = newRecord?.tenant_id || oldRecord?.tenant_id;
                if (
                    !isDemoMode &&
                    typeof window !== 'undefined' &&
                    (!targetTenantId || targetTenantId === profile.tenantId)
                ) {
                    if (
                        tenantAddonsSnapshotRef.current &&
                        tenantAddonsSnapshotRef.current.tenantId === profile.tenantId
                    ) {
                        tenantAddonsSnapshotRef.current = {
                            ...tenantAddonsSnapshotRef.current,
                            isDirty: true,
                        };
                    }
                    if (profile.tenantId) {
                        invalidateWorkspaceCacheByPrefix(`${profile.tenantId}::global::addons:status::`);
                        invalidateWorkspaceCacheByPrefix(`${profile.tenantId}::global::onlineStore:config::`);
                    }
                    window.dispatchEvent(new Event('nalamedia:tenant-addons-changed'));
                }
                break;
            }
            case 'online_store_orders':
                if (!isDemoMode && typeof window !== 'undefined') {
                    window.dispatchEvent(new Event('nalamedia:online-store-orders-changed'));
                }
                break;
            case 'online_store_customer_accounts':
                if (!isDemoMode && typeof window !== 'undefined') {
                    window.dispatchEvent(new Event('nalamedia:online-store-customers-changed'));
                }
                break;
        }
    };

    const activeRealtimeClient: any = isDemoMode ? demoSupabase : prodSupabase;
    if (!activeRealtimeClient) return;

    console.log("Setting up optimized real-time subscription...");

    const channel = activeRealtimeClient
        .channel(`tenant-changes-${profile.tenantId || 'default'}`)
        .on(
            'postgres_changes',
            { event: '*', schema: 'public' },
            handleRealtimeUpdate
        )
        .subscribe();

    return () => {
        console.log("Removing real-time subscription.");
        activeRealtimeClient.removeChannel(channel);
    };
  }, [profile, isDemoMode]);

  useEffect(() => {
    if (isDemoMode || isDevRoute || !profile?.tenantId) return;
    let lastSyncAt = 0;
    const syncOnFocus = () => {
      const now = Date.now();
      if (now - lastSyncAt < 3000) return;
      lastSyncAt = now;
      void refreshTenantInfo();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncOnFocus();
    };
    window.addEventListener('focus', syncOnFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', syncOnFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isDemoMode, isDevRoute, profile?.tenantId, refreshTenantInfo]);


  // --- Notification Generation ---
  // This section generates notifications based on current app state and user settings.
  const navigateTo = useCallback(
    (menu: MenuKey) => {
      const ctx = {
        isDemoMode,
        plan: tenantInfo?.plan,
        menuOverrides: tenantInfo?.menuOverrides,
      };
      if (!isMenuAllowed(menu, ctx)) return;
      if (!isDemoMode && profile) {
        const rolePerms = menuPermissions[profile.level] || [];
        if (menu !== 'allBranchesReport' && !rolePerms.includes(menu)) return;
      }
      setActiveMenu(menu);
    },
    [isDemoMode, tenantInfo?.plan, tenantInfo?.menuOverrides, profile, menuPermissions]
  );

  useEffect(() => {
      if (!profile) {
          setNotifications([]);
          return;
      }

      const generateNotifications = () => {
          const newNotifications: NotificationItem[] = [];
          const now = new Date();
          const ctx = {
              isDemoMode,
              plan: tenantInfo?.plan,
              menuOverrides: tenantInfo?.menuOverrides,
          };
          const rolePerms = (menuPermissions[profile.level] || []).filter(perm =>
              isMenuAllowed(perm.split('/')[0], ctx)
          );
          const hasMenuAccess = (menuKey: string): boolean =>
              rolePerms.includes(menuKey) || rolePerms.some(p => p.startsWith(`${menuKey}/`));
          const effectiveOwnerForNotif = !isDemoMode && Boolean(
              tenantInfo?.ownerUserId ? tenantInfo.ownerUserId === profile.id : isOwnerFlag || profile.level === 'Admin'
          );
          const canViewBilling = canRoleViewBillingNotifications(profile.level, effectiveOwnerForNotif);

          // 1. Low Stock Alert (hanya untuk peran dengan akses menu Inventori)
          if (notificationSettings.lowStockAlert && hasMenuAccess('inventory')) {
              inventory.forEach(item => {
                  if (item.stock <= notificationSettings.lowStockThreshold) {
                      newNotifications.push({
                          id: `low-stock-${item.id}`,
                          icon: <ExclamationTriangleIcon className="h-5 w-5 text-red-500" />,
                          text: `Stok '${item.name}' menipis! Sisa ${item.stock} ${item.unit}.`,
                          time: now.toISOString(),
                          type: 'warning',
                          onNavigate: () => navigateTo('inventory'),
                      });
                  }
              });
          }
          
          // 2. Receivables Alerts moved to Receivables.tsx
          
          // 3. New Orders in Queue Alert (hanya untuk peran dengan akses Produksi atau Order)
          if (notificationSettings.newOrderInQueueAlert && unprocessedOrders.length > 0 && (hasMenuAccess('production') || hasMenuAccess('sales'))) {
              newNotifications.push({
                  id: 'new-orders-summary',
                  icon: <ShoppingCartIcon className="h-5 w-5 text-blue-500" />,
                  text: `Ada ${unprocessedOrders.length} order baru di antrian produksi.`,
                  time: now.toISOString(),
                  type: 'info',
                  onNavigate: () => navigateTo(hasMenuAccess('production') ? 'production' : 'sales'),
              });
          }

          // 4. Upcoming / Overdue Supplier Bills & Bank Installments (strictly canViewBilling & akses Pengeluaran)
          if (canViewBilling && hasMenuAccess('expenses')) {
              const todayLocal = new Date().toISOString().substring(0, 10);
              supplierBills.forEach(bill => {
                  if (bill.status === 'Belum Lunas' && bill.dueDate) {
                      const diffDays = Math.ceil((new Date(bill.dueDate).getTime() - new Date(todayLocal).getTime()) / (1000 * 60 * 60 * 24));
                      if (diffDays < 0) {
                          newNotifications.push({
                              id: `sup-overdue-${bill.id}`,
                              icon: <ExclamationTriangleIcon className="h-5 w-5 text-red-500" />,
                              text: `Tagihan pemasok '${bill.supplierName}' (${bill.invoiceNumber}) telah jatuh tempo.`,
                              time: now.toISOString(),
                              type: 'warning',
                              onNavigate: () => navigateTo('expenses'),
                          });
                      } else if (diffDays <= 3) {
                          newNotifications.push({
                              id: `sup-soon-${bill.id}`,
                              icon: <CreditCardIcon className="h-5 w-5 text-amber-500" />,
                              text: `Tagihan pemasok '${bill.supplierName}' jatuh tempo dalam ${diffDays} hari.`,
                              time: now.toISOString(),
                              type: 'info',
                              onNavigate: () => navigateTo('expenses'),
                          });
                      }
                  }
              });
              bankInstallments.forEach(inst => {
                  if (inst.status === 'Aktif' && inst.nextDueDate) {
                      const diffDays = Math.ceil((new Date(inst.nextDueDate).getTime() - new Date(todayLocal).getTime()) / (1000 * 60 * 60 * 24));
                      if (diffDays <= 3) {
                          newNotifications.push({
                              id: `bank-due-${inst.id}`,
                              icon: <CreditCardIcon className="h-5 w-5 text-purple-500" />,
                              text: diffDays < 0
                                  ? `Cicilan bank '${inst.name}' melewati tanggal jatuh tempo.`
                                  : `Cicilan bank '${inst.name}' jatuh tempo dalam ${diffDays} hari.`,
                              time: now.toISOString(),
                              type: diffDays < 0 ? 'warning' : 'info',
                              onNavigate: () => navigateTo('expenses'),
                          });
                      }
                  }
              });
          }
          
          // 5. Inventory Check Reminder (hanya untuk peran dengan akses Inventori)
          if (inventory.length > 0 && hasMenuAccess('inventory')) {
              const lastChecked = inventoryCheckStatus.lastCheckedAt;
              if (!lastChecked) {
                  newNotifications.push({
                      id: 'inventory-check-never',
                      icon: <ExclamationTriangleIcon className="h-5 w-5 text-amber-500" />,
                      text: 'Inventori belum pernah dikonfirmasi pemeriksaannya. Cek kondisi barang sekarang.',
                      time: now.toISOString(),
                      type: 'warning',
                      onNavigate: () => navigateTo('inventory'),
                  });
              } else {
                  const diffDays = Math.floor((now.getTime() - new Date(lastChecked).getTime()) / (1000 * 60 * 60 * 24));
                  if (diffDays >= 7) {
                      newNotifications.push({
                          id: 'inventory-check-overdue',
                          icon: <ExclamationTriangleIcon className="h-5 w-5 text-red-500" />,
                          text: `Inventori sudah ${diffDays} hari belum diperiksa (terakhir oleh ${inventoryCheckStatus.lastCheckedBy || '-'}).`,
                          time: now.toISOString(),
                          type: 'warning',
                          onNavigate: () => navigateTo('inventory'),
                      });
                  }
              }
          }

          setNotifications(newNotifications.sort((a,b) => b.time.localeCompare(a.time)));
      };

      generateNotifications();
  }, [inventory, inventoryCheckStatus, unprocessedOrders, supplierBills, bankInstallments, notificationSettings, profile, navigateTo, menuPermissions, isDemoMode, tenantInfo?.plan, tenantInfo?.menuOverrides, tenantInfo?.ownerUserId, isOwnerFlag]);

  const handleDismissNotification = useCallback((id: string) => {
      setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);

  // --- Fase D1-A: App Badging API + Notifikasi Browser & Getar Per Kejadian (0 Perubahan Skema DB) ---
  const notifScopeRef = useRef<string>('');
  const notifHydratedRef = useRef<boolean>(false);
  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const seenPaymentKeysRef = useRef<Set<string>>(new Set());
  const seenReadyIdsRef = useRef<Set<string>>(new Set());
  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  const [deviceNotifPrefs, setDeviceNotifPrefs] = useState<DeviceNotificationPrefs>(() =>
      loadDeviceNotificationPrefs({ tenantId: null, branchId: null, userId: null })
  );

  const deviceNotifScope = useMemo(
      () => ({
          tenantId: isDemoMode ? 'demo-tenant' : tenantInfo?.id || profile?.tenantId || null,
          branchId: isDemoMode ? 'demo-branch' : activeBranchId || null,
          userId: profile?.id || null,
      }),
      [isDemoMode, tenantInfo?.id, profile?.tenantId, activeBranchId, profile?.id]
  );

  useEffect(() => {
      const refreshPrefs = () => {
          setDeviceNotifPrefs(loadDeviceNotificationPrefs(deviceNotifScope));
      };
      refreshPrefs();
      window.addEventListener(DEVICE_NOTIFICATION_PREFS_EVENT, refreshPrefs);
      return () => window.removeEventListener(DEVICE_NOTIFICATION_PREFS_EVENT, refreshPrefs);
  }, [deviceNotifScope]);

  // Sinkronisasi lencana ikon aplikasi (App Badging API) & bersihkan saat logout / pindah cabang
  useEffect(() => {
      if (!profile || isSwitchingBranch) {
          void clearAppBadge();
          return;
      }
      void syncAppBadge(notifications.length);
  }, [profile, isSwitchingBranch, notifications.length]);

  // Sinkronisasi otomatis langganan Web Push saat pindah cabang (Owner) atau muat ulang sesi
  useEffect(() => {
      if (isDemoMode || !profile?.id || !activeBranchId || isSwitchingBranch || !deviceNotifPrefs.browserEnabled) {
          return;
      }
      void syncExistingWebPushSubscription({
          branchId: activeBranchId,
          eventPrefs: deviceNotifPrefs.events,
          isDemoMode,
      });
  }, [isDemoMode, profile?.id, activeBranchId, isSwitchingBranch, deviceNotifPrefs.browserEnabled]);

  // Deteksi kejadian baru (realtime / sinkronisasi) saat aplikasi aktif/latar belakang dengan deduplikasi per cabang/akun
  useEffect(() => {
      const scopeKey = `${deviceNotifScope.tenantId || 'default'}:${deviceNotifScope.branchId || 'default'}:${deviceNotifScope.userId || 'anon'}:${profile?.level || ''}`;

      if (!profile || isSwitchingBranch) {
          notifHydratedRef.current = false;
          notifScopeRef.current = '';
          seenOrderIdsRef.current = new Set();
          seenPaymentKeysRef.current = new Set();
          seenReadyIdsRef.current = new Set();
          seenAlertIdsRef.current = new Set();
          return;
      }

      if (!hasLoadedInitialData || isLoading) {
          return;
      }

      const currentOrderIds = unprocessedOrders.map(o => o.id);
      const currentPaymentEntries: Array<{ key: string; orderId: string; customer: string; amount: number }> = [];
      receivables.forEach(r => {
          (r.payments || []).forEach((p, idx) => {
              const pKey = `${r.id}:${p.id || `${p.date || ''}-${p.amount}-${idx}`}`;
              currentPaymentEntries.push({
                  key: pKey,
                  orderId: r.id,
                  customer: r.customer,
                  amount: Number(p.amount || 0),
              });
          });
      });
      const currentReadyCards = boardData.warehouse || [];
      const currentAlertIds = notifications.map(n => n.id);

      // Saat sesi baru / pindah cabang / hidrasi pertama: catat baseline tanpa memicu spam notifikasi
      if (!notifHydratedRef.current || notifScopeRef.current !== scopeKey) {
          notifScopeRef.current = scopeKey;
          notifHydratedRef.current = true;
          seenOrderIdsRef.current = new Set(currentOrderIds);
          seenPaymentKeysRef.current = new Set(currentPaymentEntries.map(e => e.key));
          seenReadyIdsRef.current = new Set(currentReadyCards.map(c => c.id));
          seenAlertIdsRef.current = new Set(currentAlertIds);
          return;
      }

      const ctx = {
          isDemoMode,
          plan: tenantInfo?.plan,
          menuOverrides: tenantInfo?.menuOverrides,
      };
      const rolePerms = (menuPermissions[profile.level] || []).filter(perm =>
          isMenuAllowed(perm.split('/')[0], ctx)
      );
      const effectiveOwnerForNotif = !isDemoMode && Boolean(
          tenantInfo?.ownerUserId ? tenantInfo.ownerUserId === profile.id : isOwnerFlag || profile.level === 'Admin'
      );
      const allowedEvents = getAllowedDeviceNotificationEvents({
          userLevel: profile.level,
          isTenantOwner: effectiveOwnerForNotif,
          menuPermissions: rolePerms,
      });

      // 1. Order baru masuk antrian (bebas nominal rupiah)
      if (notificationSettings.newOrderInQueueAlert) {
          const addedOrders = unprocessedOrders.filter(o => !seenOrderIdsRef.current.has(o.id));
          if (addedOrders.length > 0) {
              const first = addedOrders[0];
              void dispatchDeviceNotification({
                  eventType: 'new_order',
                  title: addedOrders.length === 1 ? 'Order Baru Masuk' : `${addedOrders.length} Order Baru Masuk`,
                  body: addedOrders.length === 1
                      ? `Nota ${first.id} — ${first.customer}`
                      : `Terbaru: Nota ${first.id} (${first.customer}) dan ${addedOrders.length - 1} lainnya.`,
                  tag: `nala-new-order-${first.id}`,
                  prefs: deviceNotifPrefs,
                  allowedEvents,
              });
          }
      }
      seenOrderIdsRef.current = new Set(currentOrderIds);

      // 2. Pembayaran baru masuk (hanya peran berhak canViewBilling & receivables)
      const addedPayments = currentPaymentEntries.filter(
          e => e.amount > 0 && !seenPaymentKeysRef.current.has(e.key)
      );
      if (addedPayments.length > 0) {
          const latestPay = addedPayments[addedPayments.length - 1];
          const formattedAmt = new Intl.NumberFormat('id-ID', {
              style: 'currency',
              currency: 'IDR',
              minimumFractionDigits: 0,
              maximumFractionDigits: 0,
          }).format(Math.round(latestPay.amount));
          void dispatchDeviceNotification({
              eventType: 'payment_received',
              title: addedPayments.length === 1 ? 'Pembayaran Masuk' : `${addedPayments.length} Pembayaran Masuk`,
              body: `Nota ${latestPay.orderId} — ${latestPay.customer} (${formattedAmt})`,
              tag: `nala-payment-${latestPay.key}`,
              prefs: deviceNotifPrefs,
              allowedEvents,
          });
      }
      seenPaymentKeysRef.current = new Set(currentPaymentEntries.map(e => e.key));

      // 3. Order selesai / siap ambil (bebas nominal rupiah)
      const addedReady = currentReadyCards.filter(c => !seenReadyIdsRef.current.has(c.id));
      if (addedReady.length > 0) {
          const firstReady = addedReady[0];
          void dispatchDeviceNotification({
              eventType: 'order_ready',
              title: addedReady.length === 1 ? 'Order Siap Ambil' : `${addedReady.length} Order Siap Ambil`,
              body: `Nota ${firstReady.id} — ${firstReady.customer}`,
              tag: `nala-ready-${firstReady.id}`,
              prefs: deviceNotifPrefs,
              allowedEvents,
          });
      }
      seenReadyIdsRef.current = new Set(currentReadyCards.map(c => c.id));

      // 4. Peringatan baru stok menipis atau tagihan/cicilan jatuh tempo (sudah tersaring peran)
      const addedAlerts = notifications.filter(n => !seenAlertIdsRef.current.has(n.id));
      const newLowStock = addedAlerts.find(n => n.id.startsWith('low-stock-'));
      if (newLowStock) {
          void dispatchDeviceNotification({
              eventType: 'low_stock',
              title: 'Peringatan Stok Menipis',
              body: newLowStock.text,
              tag: newLowStock.id,
              prefs: deviceNotifPrefs,
              allowedEvents,
          });
      }
      const newBillDue = addedAlerts.find(
          n => n.id.startsWith('sup-overdue-') || n.id.startsWith('sup-soon-') || n.id.startsWith('bank-due-')
      );
      if (newBillDue) {
          void dispatchDeviceNotification({
              eventType: 'bill_due',
              title: 'Pengingat Jatuh Tempo',
              body: newBillDue.text,
              tag: newBillDue.id,
              prefs: deviceNotifPrefs,
              allowedEvents,
          });
      }
      seenAlertIdsRef.current = new Set(currentAlertIds);
  }, [
      profile,
      isSwitchingBranch,
      hasLoadedInitialData,
      isLoading,
      unprocessedOrders,
      receivables,
      boardData.warehouse,
      notifications,
      notificationSettings.newOrderInQueueAlert,
      deviceNotifScope,
      deviceNotifPrefs,
      menuPermissions,
      isDemoMode,
      tenantInfo?.plan,
      tenantInfo?.menuOverrides,
      tenantInfo?.ownerUserId,
      isOwnerFlag,
  ]);

  // --- Data Handlers ---
  const handleCreateTeamMember = useCallback(async (payload: {
    name: string;
    email: string;
    password: string;
    level: UserLevel;
    position?: string;
    branchId?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (isDemoMode) {
      return { ok: false, error: 'Manajemen akun tim hanya aktif di akun Trial Resmi / berbayar.' };
    }
    try {
      const { data: { session: currentSession } } = await prodSupabase.auth.getSession();
      const accessToken = currentSession?.access_token;
      if (!accessToken) {
        return { ok: false, error: 'Sesi login Anda tidak ditemukan. Silakan masuk ulang.' };
      }

      const res = await fetch('/api/team/create-member', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
      });

      const rawText = await res.text();
      let body: any = {};
      try {
        body = rawText ? JSON.parse(rawText) : {};
      } catch {
        body = {};
      }

      if (!res.ok) {
        const fallbackMsg = res.status === 404 || res.status === 502
          ? `Layanan pembuatan akun tim sedang tidak terjangkau (HTTP ${res.status}). Silakan coba beberapa saat lagi.`
          : `Gagal membuat akun tim baru (HTTP ${res.status}).`;
        return { ok: false, error: body?.error || fallbackMsg };
      }

      if (body?.profile) {
        const createdProfile: Profile = body.profile;
        setUsers(prev => (prev.some(u => u.id === createdProfile.id) ? prev : [...prev, createdProfile]));
      }
      void fetchBranches(accessToken);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Koneksi ke server pembuatan akun tim gagal.' };
    }
  }, [fetchBranches, isDemoMode]);

  const handleResetTeamPassword = useCallback(async (userId: string, newPassword: string): Promise<{ ok: boolean; error?: string }> => {
    if (isDemoMode) {
      return { ok: false, error: 'Reset password tim hanya aktif di akun Trial Resmi / berbayar.' };
    }
    try {
      const { data: { session: currentSession } } = await prodSupabase.auth.getSession();
      const accessToken = currentSession?.access_token;
      if (!accessToken) {
        return { ok: false, error: 'Sesi login Anda tidak ditemukan. Silakan masuk ulang.' };
      }

      const res = await fetch('/api/team/reset-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ userId, newPassword }),
      });

      const rawText = await res.text();
      let body: any = {};
      try {
        body = rawText ? JSON.parse(rawText) : {};
      } catch {
        body = {};
      }
      if (!res.ok) {
        return { ok: false, error: body?.error || `Gagal mereset password anggota tim (HTTP ${res.status}).` };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Koneksi ke server gagal.' };
    }
  }, [isDemoMode]);

  const handleDeleteTeamMember = useCallback(async (userId: string): Promise<{ ok: boolean; error?: string }> => {
    if (isDemoMode) {
      return { ok: false, error: 'Hapus anggota tim hanya aktif di akun Trial Resmi / berbayar.' };
    }
    try {
      const { data: { session: currentSession } } = await prodSupabase.auth.getSession();
      const accessToken = currentSession?.access_token;
      if (!accessToken) {
        return { ok: false, error: 'Sesi login Anda tidak ditemukan. Silakan masuk ulang.' };
      }

      const res = await fetch('/api/team/delete-member', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ userId }),
      });

      const rawText = await res.text();
      let body: any = {};
      try {
        body = rawText ? JSON.parse(rawText) : {};
      } catch {
        body = {};
      }
      if (!res.ok) {
        return { ok: false, error: body?.error || `Gagal menghapus anggota tim (HTTP ${res.status}).` };
      }

      setUsers(prev => prev.filter(u => u.id !== userId));
      void fetchBranches(accessToken);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Koneksi ke server gagal.' };
    }
  }, [fetchBranches, isDemoMode]);

  const handleUpdateUser = useCallback(async (updatedUser: Profile) => {
    const { error } = await supabase
        .from('profiles')
        .update({
          name: updatedUser.name,
          level: updatedUser.level,
          position: updatedUser.position || null,
        })
        .eq('uuid', updatedUser.id);

    if (error) {
        console.error("Error updating user profile:", error);
        alert(`Gagal memperbarui profil: ${error.message}`);
    } else {
        setUsers(prev => prev.map(u => u.id === updatedUser.id ? { ...u, ...updatedUser } : u));
        if (profile?.id === updatedUser.id) {
          setProfile(prev => prev ? { ...prev, ...updatedUser } : null);
        }
        alert("Profil pengguna berhasil diperbarui.");
    }
  }, [profile?.id]);

  const handleUpdateMenuPermissions = useCallback(async (newPermissions: MenuPermissions) => {
    const { error } = await upsertAppSettingRow('menuPermissions', newPermissions);

    if (error) {
        console.error("Error updating menu permissions:", error);
        alert(`Gagal menyimpan hak akses menu: ${error.message}`);
    } else {
        setMenuPermissions(normalizeMenuPermissions(newPermissions));
        alert("Hak akses menu berhasil diperbarui.");
    }
  }, [upsertAppSettingRow]);

  const handleUpdateNotificationSettings = useCallback(async (newSettings: NotificationSettings) => {
    const { error } = await upsertAppSettingRow('notificationSettings', newSettings);
        
    if (error) {
        console.error("Error updating notification settings:", error);
        alert(`Gagal menyimpan pengaturan notifikasi: ${error.message}`);
    } else {
        setNotificationSettings(newSettings);
        alert("Pengaturan notifikasi berhasil diperbarui.");
    }
  }, [upsertAppSettingRow]);

  const handleUpdateStoreInfo = useCallback(async (newInfo: StoreInfo): Promise<{ ok: boolean; error?: string }> => {
    const rawName = (newInfo.name || '').trim();
    const rawShort = (newInfo.shortTitle || '').trim().slice(0, 15);
    const hasCustomName = Boolean(rawName) && rawName.toLowerCase() !== DEFAULT_STORE_FULL_NAME.toLowerCase();
    const hasCustomShort = Boolean(rawShort) && rawShort.toLowerCase() !== DEFAULT_STORE_SHORT_TITLE.toLowerCase();

    const resolvedName = hasCustomName
      ? rawName
      : hasCustomShort
        ? rawShort
        : (rawName || DEFAULT_STORE_FULL_NAME);
    const resolvedShort = hasCustomShort
      ? rawShort
      : hasCustomName
        ? rawName.slice(0, 15)
        : (rawShort || DEFAULT_STORE_SHORT_TITLE);

    const sanitized: StoreInfo = {
      ...newInfo,
      name: resolvedName,
      shortTitle: resolvedShort,
      slogan: (newInfo.slogan || '').trim().slice(0, 30),
    };
    setStoreInfo(sanitized);
    const { error } = await upsertAppSettingRow('storeInfo', sanitized);

    if (error) {
        console.error("Error updating store info:", error);
        return { ok: false, error: `Gagal menyimpan info toko ke database: ${error.message}` };
    }
    return { ok: true };
  }, [upsertAppSettingRow]);

  const handleUploadStoreLogo = useCallback(async (file: File): Promise<{ ok: boolean; logoUrl?: string; previewUrl?: string; error?: string }> => {
    try {
      if (!file.type.startsWith('image/')) {
        return { ok: false, error: 'File harus berupa gambar (PNG, JPG, WebP, atau SVG).' };
      }
      if (file.size > 3 * 1024 * 1024) {
        return { ok: false, error: 'Ukuran file maksimal 3 MB.' };
      }

      const { blob, ext, contentType, dataUriFallback } = await prepareLogoBlob(file);
      const currentTenantId = tenantIdRef.current;

      if (currentTenantId && (isDemoMode || (isSupabaseConfigured && prodSupabase))) {
        const storagePath = `${currentTenantId}/logo-${Date.now()}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from('store-logos')
          .upload(storagePath, blob, { contentType, upsert: true });

        if (!uploadErr) {
          const { data: signedData } = await supabase.storage
            .from('store-logos')
            .createSignedUrl(storagePath, 60 * 60 * 24);
          const previewUrl = signedData?.signedUrl || dataUriFallback || '';
          setResolvedLogoUrl(previewUrl);
          return {
            ok: true,
            logoUrl: `storage:${storagePath}`,
            previewUrl,
          };
        }
        console.warn('Storage upload fallback to compressed data URI:', uploadErr.message);
      }

      if (dataUriFallback && dataUriFallback.length <= 220 * 1024) {
        setResolvedLogoUrl(dataUriFallback);
        return {
          ok: true,
          logoUrl: dataUriFallback,
          previewUrl: dataUriFallback,
        };
      }

      return { ok: false, error: 'Gagal mengunggah logo ke Storage. Pastikan bucket store-logos tersedia atau gunakan gambar lebih kecil.' };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses file logo.';
      return { ok: false, error: msg };
    }
  }, [isDemoMode]);

  const handleUpdateThemeSettings = useCallback(async (newTheme: ThemeSettings) => {
    setThemeSettings(newTheme);
    const { error } = await upsertAppSettingRow('themeSettings', newTheme);
    if (error) {
      console.error("Error updating theme settings:", error);
      alert(`Tema diterapkan secara lokal, namun gagal sinkron ke database: ${error.message}`);
    }
  }, [upsertAppSettingRow]);
  
  const handleUpdatePaymentMethods = useCallback(async (newMethods: PaymentMethod[]) => {
    const { error } = await upsertAppSettingRow('paymentMethods', newMethods);

    if (error) {
        console.error("Error updating payment methods:", error);
        alert(`Gagal menyimpan metode pembayaran: ${error.message}`);
    } else {
        // State will be updated by real-time subscription
        alert("Metode pembayaran berhasil diperbarui.");
    }
  }, [upsertAppSettingRow]);

  const handleUpdateInitialCash = useCallback(async (amount: number) => {
    setInitialCash(amount);
    const { error } = await upsertAppSettingRow('initialCash', amount);

    if (error) {
        console.error("Error updating initial cash:", error);
        alert(`Gagal menyimpan kas awal: ${error.message}`);
    }
  }, [upsertAppSettingRow]);

  const handleUpdateCashDrawerInitial = useCallback(async (
    amount: number,
    periodStartDate?: string,
    notes?: string,
    settledOverride?: {
      rawCashInToday: number;
      rawCashOutToday: number;
      rawTransferInToday: number;
      rawTransferOutToday: number;
    },
    resolution?: CashDrawerInitialAdjustmentResolution
  ): Promise<boolean> => {
    const todayLocal = getLocalToday();
    const startDate = periodStartDate || cashDrawerState.periodStartDate || todayLocal;
    const isStartDateChanged = startDate !== cashDrawerState.periodStartDate;
    const prevSnapshot: CashDrawerState = { ...cashDrawerState };
    const absDelta = resolution ? Math.abs(Number(resolution.delta || 0)) : 0;
    const primaryCashMethod = paymentMethods.find(m => m.type === 'Tunai');
    const primaryCashId = primaryCashMethod?.id || 'cash-default';
    const primaryCashName = primaryCashMethod?.name || 'Kas Laci';

    const buildNextDrawerState = (extraSettledCashOut = 0): CashDrawerState => ({
      periodStartDate: startDate,
      periodStartAt: new Date().toISOString(),
      openingCash: amount,
      settledCashInOnStartDate: settledOverride
        ? settledOverride.rawCashInToday
        : isStartDateChanged ? 0 : (cashDrawerState.settledCashInOnStartDate || 0),
      settledCashOutOnStartDate: settledOverride
        ? settledOverride.rawCashOutToday + extraSettledCashOut
        : isStartDateChanged ? extraSettledCashOut : (cashDrawerState.settledCashOutOnStartDate || 0) + extraSettledCashOut,
      settledCashTransferInOnStartDate: settledOverride
        ? settledOverride.rawTransferInToday
        : isStartDateChanged ? 0 : (cashDrawerState.settledCashTransferInOnStartDate || 0),
      settledCashTransferOutOnStartDate: settledOverride
        ? settledOverride.rawTransferOutToday
        : isStartDateChanged ? 0 : (cashDrawerState.settledCashTransferOutOnStartDate || 0),
    });

    const finalizeRefresh = () => {
      void fetchServerCashBalances();
      serverOwnerSummaryCacheRef.current.clear();
    };

    // 1. SELISIH NAIK (+): Suntik Modal Owner atau Pindah dari Rekening Bank / Kas Dipegang Owner
    if (resolution && absDelta > 0 && (resolution.type === 'suntik_modal' || resolution.type === 'transfer_from_account')) {
      const isTransferFromAccount = resolution.type === 'transfer_from_account';
      if (isTransferFromAccount && resolution.sourceAccountId) {
        const allowed = await ensureTransferOutAllowed(
          resolution.sourceAccountId,
          absDelta,
          resolution.sourceAccountName
        );
        if (!allowed) return false;
      }

      const keepDrawerStateIntact = !settledOverride && !isStartDateChanged;
      const newTransfer: CashTransferRecord = {
        id: `TRF-ADJ-${Date.now()}`,
        date: todayLocal,
        timestamp: new Date().toISOString(),
        transferType: isTransferFromAccount ? 'Pindah Akun' : 'Suntik Modal',
        fromAccountId: isTransferFromAccount ? resolution.sourceAccountId : undefined,
        fromAccountName: isTransferFromAccount ? (resolution.sourceAccountName || 'Rekening Usaha') : (ownerFinanceConfig.ownerName || 'Owner'),
        // Jika state kas awal tetap utuh, dana masuk via transferIn ke Kas Laci.
        // Jika openingCash langsung di-set ke amount (mode cepat / ubah tanggal), kosongkan toAccountId agar tidak terhitung 2x di laci.
        toAccountId: keepDrawerStateIntact ? primaryCashId : undefined,
        toAccountName: keepDrawerStateIntact ? primaryCashName : `${primaryCashName} (Penyesuaian Kas Awal)`,
        amount: absDelta,
        adminFee: 0,
        netAmount: absDelta,
        notes: notes || (isTransferFromAccount
          ? `Tambah kas laci dari ${resolution.sourceAccountName || 'akun lain'}`
          : 'Suntik modal owner ke kas laci'),
        createdBy: profile?.name,
      };

      const { error: trfErr } = await supabase.from('cash_transfers').insert(newTransfer);
      if (trfErr) {
        alert(`Gagal mencatat mutasi penambahan kas laci: ${trfErr.message}`);
        return false;
      }
      setCashTransfers(prev => (prev.some(t => t.id === newTransfer.id) ? prev : [newTransfer, ...prev]));

      if (!keepDrawerStateIntact) {
        const nextState = buildNextDrawerState();
        const newLog: CashDrawerLog = {
          id: `LOG-${Date.now()}`,
          type: 'Penyesuaian Kas Awal',
          timestamp: new Date().toISOString(),
          periodStartDate: startDate,
          periodEndDate: todayLocal,
          openingCash: amount,
          cashInTotal: 0,
          cashOutTotal: 0,
          nonCashTotal: 0,
          expectedCash: amount,
          depositAmount: 0,
          remainingCash: amount,
          operator: profile?.name,
          notes: newTransfer.notes,
          previousState: prevSnapshot,
        };
        const [res1, res2, res3] = await Promise.all([
          upsertAppSettingRow('cashDrawerState', nextState),
          supabase.from('cash_drawer_logs').insert(newLog),
          upsertAppSettingRow('initialCash', amount),
        ]);
        if (res1.error || res2.error || res3.error) {
          alert(`Mutasi tercatat, tetapi gagal memperbarui kas laci: ${res1.error?.message || res2.error?.message || res3.error?.message}`);
          return false;
        }
        setCashDrawerState(nextState);
        setCashDrawerLogs(prev => (prev.some(l => l.id === newLog.id) ? prev : [newLog, ...prev]));
        setInitialCash(amount);
      }

      finalizeRefresh();
      alert(
        isTransferFromAccount
          ? `Dana Rp ${absDelta.toLocaleString('id-ID')} berhasil dipindahkan dari ${resolution.sourceAccountName} ke Kas Laci.`
          : `Suntik Modal Rp ${absDelta.toLocaleString('id-ID')} berhasil dicatat ke Kas Laci & Arus Kas.`
      );
      return true;
    }

    // 2. SELISIH KURANG (-): Dibawa/Titip Owner, Setor ke Bank, atau Prive -> otomatis buat log Setor (anti double-cut)
    if (
      resolution &&
      absDelta > 0 &&
      (resolution.type === 'owner_hold' || resolution.type === 'bank_account' || resolution.type === 'owner_prive')
    ) {
      const nextState = buildNextDrawerState();
      const baseOpeningBefore = settledOverride ? amount + absDelta : cashDrawerState.openingCash;
      const newLog: CashDrawerLog = {
        id: `SETOR-ADJ-${Date.now()}`,
        type: 'Setor',
        timestamp: new Date().toISOString(),
        periodStartDate: startDate,
        periodEndDate: todayLocal,
        openingCash: baseOpeningBefore,
        cashInTotal: 0,
        cashOutTotal: 0,
        nonCashTotal: 0,
        expectedCash: baseOpeningBefore,
        depositAmount: absDelta,
        remainingCash: amount,
        recipient: resolution.recipient || (resolution.type === 'bank_account' ? (resolution.targetAccountName || 'Rekening Bank') : 'Owner'),
        depositMode: resolution.type,
        depositToAccountId: resolution.type === 'owner_hold'
          ? OWNER_HOLD_ACCOUNT_ID
          : resolution.type === 'bank_account'
            ? resolution.targetAccountId
            : undefined,
        depositToAccountName: resolution.type === 'owner_hold'
          ? OWNER_HOLD_ACCOUNT_NAME
          : resolution.type === 'bank_account'
            ? resolution.targetAccountName
            : undefined,
        operator: profile?.name,
        notes: notes || (
          resolution.type === 'owner_hold'
            ? 'Penyesuaian kas awal laci → Dibawa / Titip Owner (Kas Dipegang Owner)'
            : resolution.type === 'bank_account'
              ? `Penyesuaian kas awal laci → Setor ke ${resolution.targetAccountName || 'Rekening Bank'}`
              : 'Penyesuaian kas awal laci → Diambil Permanen Owner (Prive)'
        ),
        previousState: prevSnapshot,
      };

      const [res1, res2, res3] = await Promise.all([
        upsertAppSettingRow('cashDrawerState', nextState),
        supabase.from('cash_drawer_logs').insert(newLog),
        upsertAppSettingRow('initialCash', amount),
      ]);
      if (res1.error || res2.error || res3.error) {
        alert(`Gagal menyimpan log penyesuaian setor kas: ${res1.error?.message || res2.error?.message || res3.error?.message}`);
        return false;
      }
      setCashDrawerState(nextState);
      setCashDrawerLogs(prev => (prev.some(l => l.id === newLog.id) ? prev : [newLog, ...prev]));
      setInitialCash(amount);
      finalizeRefresh();
      const targetDesc = resolution.type === 'owner_hold'
        ? 'masuk ke Kas Dipegang Owner (tetap aset toko)'
        : resolution.type === 'bank_account'
          ? `masuk ke rekening ${resolution.targetAccountName || 'Bank'}`
          : 'dicatat sebagai Prive / Keluar Usaha';
      alert(`Kas laci diperbarui & selisih Rp ${absDelta.toLocaleString('id-ID')} otomatis dicatat ke log Setor (${targetDesc}).`);
      return true;
    }

    // 3. SELISIH KURANG (-): Mengembalikan Modal Owner (kurangi dana talangan / suntik modal, tanpa potong laci 2x)
    if (resolution && absDelta > 0 && resolution.type === 'return_owner_capital') {
      const nextState = buildNextDrawerState();
      const newLog: CashDrawerLog = {
        id: `LOG-${Date.now()}`,
        type: 'Penyesuaian Kas Awal',
        timestamp: new Date().toISOString(),
        periodStartDate: startDate,
        periodEndDate: todayLocal,
        openingCash: amount,
        cashInTotal: 0,
        cashOutTotal: 0,
        nonCashTotal: 0,
        expectedCash: amount,
        depositAmount: 0,
        remainingCash: amount,
        operator: profile?.name,
        notes: notes || `Pengembalian modal / dana talangan owner sebesar Rp ${absDelta.toLocaleString('id-ID')}`,
        previousState: prevSnapshot,
      };
      const newTransfer: CashTransferRecord = {
        id: `TRF-RET-${Date.now()}`,
        date: todayLocal,
        timestamp: new Date().toISOString(),
        transferType: 'Tarik Owner',
        // fromAccountId dikosongkan karena pengurangan saldo laci sudah tercermin di penurunan openingCash (anti double-cut)
        fromAccountName: 'Penyesuaian Kas Laci (Pengembalian Modal)',
        toAccountName: ownerFinanceConfig.ownerName || 'Owner',
        amount: absDelta,
        adminFee: 0,
        netAmount: absDelta,
        notes: notes || 'Pengembalian modal / dana talangan owner dari selisih kas awal laci',
        createdBy: profile?.name,
      };

      const [res1, res2, res3, res4] = await Promise.all([
        upsertAppSettingRow('cashDrawerState', nextState),
        supabase.from('cash_drawer_logs').insert(newLog),
        upsertAppSettingRow('initialCash', amount),
        supabase.from('cash_transfers').insert(newTransfer),
      ]);
      if (res1.error || res2.error || res3.error || res4.error) {
        alert(`Gagal mencatat pengembalian modal owner: ${res1.error?.message || res2.error?.message || res3.error?.message || res4.error?.message}`);
        return false;
      }
      setCashDrawerState(nextState);
      setCashDrawerLogs(prev => (prev.some(l => l.id === newLog.id) ? prev : [newLog, ...prev]));
      setInitialCash(amount);
      setCashTransfers(prev => (prev.some(t => t.id === newTransfer.id) ? prev : [newTransfer, ...prev]));
      finalizeRefresh();
      alert(`Kas laci diperbarui & pengembalian modal owner Rp ${absDelta.toLocaleString('id-ID')} berhasil dicatat.`);
      return true;
    }

    // 4. SELISIH KURANG (-): Pengeluaran Operasional (lupa dicatat) -> catat ke expenses dari Kas Laci (anti double-cut)
    if (resolution && absDelta > 0 && resolution.type === 'operational_expense') {
      const keepDrawerStateIntact = !settledOverride && !isStartDateChanged;
      const expenseDate = keepDrawerStateIntact ? todayLocal : startDate;
      const expensePayload = {
        name: resolution.expenseName || 'Pengeluaran Operasional (Penyesuaian Kas Laci)',
        category: resolution.expenseCategory || 'Operasional Lainnya',
        amount: absDelta,
        date: expenseDate,
      };

      const { data: expData, error: expErr } = await supabase
        .from('expenses')
        .insert(expensePayload)
        .select()
        .single();
      if (expErr || !expData) {
        alert(`Gagal mencatat pengeluaran operasional dari selisih kas laci: ${expErr?.message || 'Unknown error'}`);
        return false;
      }

      const metaObj: ExpenseMetadata = {
        fundingSource: 'Kas Laci',
        notes: notes || 'Dicatat otomatis dari penyelarasan selisih kas laci',
        createdBy: profile?.name,
      };
      const tenantId = tenantIdRef.current;
      const metaRow = {
        expenseId: expData.id,
        fundingSource: metaObj.fundingSource,
        fundingAccountId: null,
        fundingAccountName: null,
        purchaseId: null,
        ownerTxId: null,
        notes: metaObj.notes || null,
        createdBy: metaObj.createdBy || null,
        ...(tenantId ? { tenant_id: tenantId } : {}),
      };
      const conflictTarget = tenantId ? 'tenant_id,expenseId' : 'expenseId';
      await supabase.from('expense_metadata').upsert(metaRow, { onConflict: conflictTarget });
      setExpenseMetadata(prev => ({ ...prev, [expData.id]: metaObj }));
      setExpenses(prev => (prev.some(e => e.id === expData.id) ? prev : [expData as ExpenseItem, ...prev]));

      if (!keepDrawerStateIntact) {
        // Karena openingCash langsung disesuaikan ke `amount`, offset pengeluaran baru pada startDate agar tidak terpotong 2x
        const nextState = buildNextDrawerState(absDelta);
        const newLog: CashDrawerLog = {
          id: `LOG-${Date.now()}`,
          type: 'Penyesuaian Kas Awal',
          timestamp: new Date().toISOString(),
          periodStartDate: startDate,
          periodEndDate: todayLocal,
          openingCash: amount,
          cashInTotal: 0,
          cashOutTotal: 0,
          nonCashTotal: 0,
          expectedCash: amount,
          depositAmount: 0,
          remainingCash: amount,
          operator: profile?.name,
          notes: notes || `Penyelarasan kas laci → Pengeluaran: ${expensePayload.name} (Rp ${absDelta.toLocaleString('id-ID')})`,
          previousState: prevSnapshot,
        };
        const [res1, res2, res3] = await Promise.all([
          upsertAppSettingRow('cashDrawerState', nextState),
          supabase.from('cash_drawer_logs').insert(newLog),
          upsertAppSettingRow('initialCash', amount),
        ]);
        if (res1.error || res2.error || res3.error) {
          alert(`Pengeluaran tercatat, tetapi gagal memperbarui kas laci: ${res1.error?.message || res2.error?.message || res3.error?.message}`);
          return false;
        }
        setCashDrawerState(nextState);
        setCashDrawerLogs(prev => (prev.some(l => l.id === newLog.id) ? prev : [newLog, ...prev]));
        setInitialCash(amount);
      }

      finalizeRefresh();
      alert(`Pengeluaran "${expensePayload.name}" sebesar Rp ${absDelta.toLocaleString('id-ID')} otomatis tercatat dari Kas Laci & saldo laci terselaraskan.`);
      return true;
    }

    // 5. Default / Setup Awal / Koreksi Saldo Awal Saja
    const nextState = buildNextDrawerState();
    const newLog: CashDrawerLog = {
      id: `LOG-${Date.now()}`,
      type: 'Penyesuaian Kas Awal',
      timestamp: new Date().toISOString(),
      periodStartDate: startDate,
      periodEndDate: todayLocal,
      openingCash: amount,
      cashInTotal: 0,
      cashOutTotal: 0,
      nonCashTotal: 0,
      expectedCash: amount,
      depositAmount: 0,
      remainingCash: amount,
      operator: profile?.name,
      notes: notes || (settledOverride
        ? `Samakan kas laci ke kondisi fisik saat ini (${startDate})`
        : isStartDateChanged
          ? `Atur kas awal & mulai hitung sejak ${startDate}`
          : 'Penyesuaian kas awal laci'),
      previousState: prevSnapshot,
    };

    const [res1, res2, res3] = await Promise.all([
      upsertAppSettingRow('cashDrawerState', nextState),
      supabase.from('cash_drawer_logs').insert(newLog),
      upsertAppSettingRow('initialCash', amount),
    ]);
    if (res1.error || res2.error || res3.error) {
      alert(`Gagal menyimpan log kas awal: ${res1.error?.message || res2.error?.message || res3.error?.message}`);
      return false;
    } else {
      setCashDrawerState(nextState);
      setCashDrawerLogs(prev => (prev.some(l => l.id === newLog.id) ? prev : [newLog, ...prev]));
      setInitialCash(amount);
      finalizeRefresh();
      alert("Kas awal laci berhasil diperbarui dan dicatat ke log.");
      return true;
    }
  }, [cashDrawerState, paymentMethods, ownerFinanceConfig.ownerName, profile, upsertAppSettingRow, ensureTransferOutAllowed, fetchServerCashBalances]);

  const handleSetorCash = useCallback(async (payload: {
    depositAmount: number;
    physicalCash?: number;
    recipient: string;
    depositMode?: 'owner_hold' | 'bank_account' | 'owner_prive';
    depositToAccountId?: string;
    depositToAccountName?: string;
    notes?: string;
    summary: {
      periodStartDate: string;
      periodEndDate: string;
      openingCash: number;
      cashInTotal: number;
      cashOutTotal: number;
      nonCashTotal: number;
      expectedCash: number;
      rawCashInToday: number;
      rawCashOutToday: number;
      rawTransferInToday: number;
      rawTransferOutToday: number;
      breakdownByMethod: Record<string, number>;
    };
  }) => {
    const todayLocal = getLocalToday();
    const baseCash = payload.physicalCash !== undefined ? payload.physicalCash : payload.summary.expectedCash;
    if (payload.depositAmount > baseCash) {
      alert(formatInsufficientCashMessage('Tunai + Kas Awal (Kas Laci)', baseCash, payload.depositAmount));
      return;
    }
    const remainingCash = Math.max(0, baseCash - payload.depositAmount);
    const discrepancy = payload.physicalCash !== undefined ? payload.physicalCash - payload.summary.expectedCash : undefined;
    const prevSnapshot: CashDrawerState = { ...cashDrawerState };

    const resolvedMode: 'owner_hold' | 'bank_account' | 'owner_prive' =
      payload.depositMode || (payload.depositToAccountId ? 'bank_account' : 'owner_prive');

    const newLog: CashDrawerLog = {
      id: `SETOR-${Date.now()}`,
      type: 'Setor',
      timestamp: new Date().toISOString(),
      periodStartDate: payload.summary.periodStartDate,
      periodEndDate: payload.summary.periodEndDate,
      openingCash: payload.summary.openingCash,
      cashInTotal: payload.summary.cashInTotal,
      cashOutTotal: payload.summary.cashOutTotal,
      nonCashTotal: payload.summary.nonCashTotal,
      expectedCash: payload.summary.expectedCash,
      physicalCash: payload.physicalCash,
      discrepancy,
      depositAmount: payload.depositAmount,
      remainingCash,
      recipient: payload.recipient,
      depositMode: resolvedMode,
      depositToAccountId: payload.depositToAccountId,
      depositToAccountName: payload.depositToAccountName,
      operator: profile?.name,
      notes: payload.notes,
      breakdownByMethod: payload.summary.breakdownByMethod,
      previousState: prevSnapshot,
    };

    const nextState: CashDrawerState = {
      periodStartDate: todayLocal,
      periodStartAt: new Date().toISOString(),
      openingCash: remainingCash,
      settledCashInOnStartDate: payload.summary.rawCashInToday,
      settledCashOutOnStartDate: payload.summary.rawCashOutToday,
      settledCashTransferInOnStartDate: payload.summary.rawTransferInToday,
      settledCashTransferOutOnStartDate: payload.summary.rawTransferOutToday,
    };

    const [res1, res2, res3] = await Promise.all([
      upsertAppSettingRow('cashDrawerState', nextState),
      supabase.from('cash_drawer_logs').insert(newLog),
      upsertAppSettingRow('initialCash', remainingCash),
    ]);

    if (res1.error || res2.error || res3.error) {
      alert(`Gagal menyimpan setoran kas: ${res1.error?.message || res2.error?.message || res3.error?.message}`);
    } else {
      setCashDrawerState(nextState);
      setCashDrawerLogs(prev => (prev.some(l => l.id === newLog.id) ? prev : [newLog, ...prev]));
      setInitialCash(remainingCash);
      void fetchServerCashBalances();
      const targetInfo = resolvedMode === 'owner_hold'
        ? ` (titipan kas toko di kantong Kas Dipegang Owner)`
        : resolvedMode === 'bank_account' && payload.depositToAccountName
          ? ` ke rekening ${payload.depositToAccountName}`
          : ` (pengambilan permanen / prive owner)`;
      alert(`Setor ke ${payload.recipient}${targetInfo} berhasil dicatat! Sisa modal di laci: Rp ${remainingCash.toLocaleString('id-ID')}`);
    }
  }, [cashDrawerState, profile, upsertAppSettingRow, fetchServerCashBalances]);

  const handleDeleteCashDrawerLog = useCallback(async (logId: string) => {
    const targetIdx = cashDrawerLogs.findIndex(l => l.id === logId);
    if (targetIdx === -1) return;
    const targetLog = cashDrawerLogs[targetIdx];

    let nextState = cashDrawerState;
    let nextOpening = initialCash;
    let stateRestored = false;

    if (targetIdx === 0) {
      if (targetLog.previousState) {
        nextState = targetLog.previousState;
        nextOpening = targetLog.previousState.openingCash;
        stateRestored = true;
      } else if (targetLog.type === 'Setor') {
        nextState = {
          periodStartDate: targetLog.periodStartDate,
          periodStartAt: targetLog.timestamp,
          openingCash: targetLog.openingCash,
          settledCashInOnStartDate: 0,
          settledCashOutOnStartDate: 0,
          settledCashTransferInOnStartDate: 0,
          settledCashTransferOutOnStartDate: 0,
        };
        nextOpening = targetLog.openingCash;
        stateRestored = true;
      }
    }

    const promises: Promise<any>[] = [
      Promise.resolve(supabase.from('cash_drawer_logs').delete().eq('id', logId)),
    ];
    if (stateRestored) {
      promises.push(
        Promise.resolve(upsertAppSettingRow('cashDrawerState', nextState)),
        Promise.resolve(upsertAppSettingRow('initialCash', nextOpening))
      );
    }
    const results = await Promise.all(promises);
    const err = results.find(r => r?.error)?.error;
    if (err) {
      alert(`Gagal menghapus log kas laci: ${err.message}`);
      return;
    }

    setCashDrawerLogs(prev => prev.filter(l => l.id !== logId));
    if (stateRestored) {
      setCashDrawerState(nextState);
      setInitialCash(nextOpening);
      alert('Log kas terbaru dibatalkan dan posisi Kas Akhir (Laci) dikembalikan ke kondisi sebelumnya.');
    }
  }, [cashDrawerLogs, cashDrawerState, initialCash, upsertAppSettingRow]);

  const handleSaveFinishingSpaceRules = useCallback(async (newRules: FinishingSpaceRule[]) => {
    setFinishingSpaceRules(newRules);
    try {
      const storageKey = getFinishingRulesStorageKey(tenantIdRef.current);
      if (storageKey) {
        localStorage.setItem(storageKey, JSON.stringify(newRules));
      }
    } catch {
      // Ignore storage error
    }
    const { error } = await upsertAppSettingRow('finishingSpaceRules', newRules);
    if (error) {
      console.error("Error saving finishing space rules:", error);
      alert(`Aturan tersimpan secara lokal, namun gagal sinkron ke server: ${error.message}`);
    } else {
      alert("Aturan penambahan space finishing berhasil disimpan.");
    }
  }, [upsertAppSettingRow]);

  const allocateNextNotaNumber = useCallback(async (offsetFallback = 0): Promise<{
    notaId: string;
    usedFallback: boolean;
    usedCounter: number;
    prefixUsed: string;
  }> => {
    if (offsetFallback === 0) {
      try {
        const branchParam = !isDemoMode && activeBranchIdRef.current
          ? { p_branch_id: activeBranchIdRef.current }
          : undefined;
        let rpcResult = branchParam
          ? await supabase.rpc('next_order_nota_number', branchParam)
          : await supabase.rpc('next_order_nota_number');
        if (rpcResult.error && branchParam && (rpcResult.error.message || '').toLowerCase().includes('next_order_nota_number')) {
          rpcResult = await supabase.rpc('next_order_nota_number');
        }
        const { data, error } = rpcResult;
        if (!error && data && typeof data === 'object' && typeof (data as any).nota_id === 'string') {
          const rpcRes = data as { nota_id: string; used_value?: number; next_value?: number; prefix?: string };
          const nextPrefix = rpcRes.prefix || notePrefix || 'INV-';
          const nextVal = typeof rpcRes.next_value === 'number' ? rpcRes.next_value : noteCounter + 1;
          setNotePrefix(nextPrefix);
          setNoteCounter(nextVal);
          return {
            notaId: rpcRes.nota_id,
            usedFallback: false,
            usedCounter: typeof rpcRes.used_value === 'number' ? rpcRes.used_value : nextVal - 1,
            prefixUsed: nextPrefix,
          };
        }
        if (error) {
          const msg = (error.message || '').toLowerCase();
          if (msg.includes('suspended')) {
            throw new Error(error.message);
          }
        }
      } catch (rpcErr: unknown) {
        if (rpcErr instanceof Error && rpcErr.message.toLowerCase().includes('suspended')) {
          throw rpcErr;
        }
      }
    }

    const fallbackVal = noteCounter + offsetFallback;
    const prefixUsed = notePrefix || 'INV-';
    return {
      notaId: `${prefixUsed}${fallbackVal.toString().padStart(5, '0')}`,
      usedFallback: true,
      usedCounter: fallbackVal,
      prefixUsed,
    };
  }, [isDemoMode, noteCounter, notePrefix]);

  const syncAppSequenceFallback = useCallback(async (prefix: string, nextValue: number) => {
    const tenantId = tenantIdRef.current;
    const branchId = isDemoMode ? null : activeBranchIdRef.current;
    const payload: Record<string, any> = tenantId
      ? {
          tenant_id: tenantId,
          ...(branchId ? { branch_id: branchId } : {}),
          name: 'order_nota',
          prefix,
          current_value: nextValue,
        }
      : { name: 'order_nota', prefix, current_value: nextValue };
    const conflictTarget = tenantId
      ? (branchId ? 'tenant_id,branch_id,name' : 'tenant_id,name')
      : 'name';
    const upsertRes = await supabase.from('app_sequences').upsert(payload, { onConflict: conflictTarget });
    if (!upsertRes.error) return upsertRes;

    const msg = (upsertRes.error.message || '').toLowerCase();
    if (msg.includes('on conflict') || msg.includes('constraint') || msg.includes('branch_id') || upsertRes.error.code === '42P10') {
      let query: any = supabase.from('app_sequences').select('name').eq('name', 'order_nota');
      if (tenantId) query = query.eq('tenant_id', tenantId);
      if (branchId && !msg.includes('branch_id')) query = query.eq('branch_id', branchId);
      const { data: existing } = await query.maybeSingle();
      if (existing) {
        let upd: any = supabase.from('app_sequences').update({ prefix, current_value: nextValue }).eq('name', 'order_nota');
        if (tenantId) upd = upd.eq('tenant_id', tenantId);
        if (branchId && !msg.includes('branch_id')) upd = upd.eq('branch_id', branchId);
        return await upd;
      }
      const cleanPayload = { ...payload };
      if (msg.includes('branch_id')) delete cleanPayload.branch_id;
      return await supabase.from('app_sequences').insert(cleanPayload);
    }
    return upsertRes;
  }, [isDemoMode]);

  const handleSaveOrder = useCallback(async (newOrder: SavedOrder): Promise<{ ok: boolean; savedId?: string; error?: string }> => {
      if (tenantInfo?.status === 'suspended') {
          const msg = 'Workspace sedang dinonaktifkan (suspended). Transaksi baru tidak dapat disimpan.';
          alert(msg);
          return { ok: false, error: msg };
      }
      try {
          let lastError: any = null;
          for (let attempt = 0; attempt < 3; attempt++) {
              const alloc = await allocateNextNotaNumber(attempt);
              const candidateOrder: SavedOrder = { ...newOrder, id: alloc.notaId };
              const { data, error } = await supabase.from('orders').insert(candidateOrder).select().single();
              if (!error && data) {
                  if (alloc.usedFallback) {
                      const nextSeq = alloc.usedCounter + 1;
                      setNoteCounter(nextSeq);
                      const { error: seqError } = await syncAppSequenceFallback(alloc.prefixUsed, nextSeq);
                      if (seqError) console.error('Failed to update sequence:', seqError.message);
                  }
                  setAllOrders(prev => (prev.some(o => o.id === data.id) ? prev : [...prev, data as SavedOrder]));
                  dispatchOperationalWebPushClient({
                      isDemoMode,
                      branchId: activeBranchId,
                      eventType: 'new_order',
                      orderId: data.id,
                      customerName: data.customer,
                      dedupeKey: `order-${data.id}`,
                  });
                  return { ok: true, savedId: data.id };
              }
              lastError = error;
              const isDuplicate = error?.code === '23505' || (error?.message || '').toLowerCase().includes('duplicate');
              if (!isDuplicate) break;
          }
          const errMsg = lastError?.message || 'Unknown error';
          alert(`Gagal menyimpan order: ${errMsg}`);
          return { ok: false, error: errMsg };
      } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Gagal menyimpan order.';
          alert(msg);
          return { ok: false, error: msg };
      }
  }, [tenantInfo?.status, allocateNextNotaNumber, syncAppSequenceFallback, isDemoMode, activeBranchId]);

  const handleSaveLegacyOrder = useCallback(async (legacyOrder: SavedOrder): Promise<{ ok: boolean; savedId?: string; error?: string }> => {
    if (tenantInfo?.status === 'suspended') {
      const msg = 'Workspace sedang dinonaktifkan (suspended).';
      alert(msg);
      return { ok: false, error: msg };
    }
    try {
      let orderData: any = null;
      let orderError: any = null;
      let usedAlloc: { notaId: string; usedFallback: boolean; usedCounter: number; prefixUsed: string } | null = null;

      for (let attempt = 0; attempt < 3; attempt++) {
        const alloc = await allocateNextNotaNumber(attempt);
        usedAlloc = alloc;
        const candidate: SavedOrder = { ...legacyOrder, id: alloc.notaId };
        const res = await supabase.from('orders').insert(candidate).select().single();
        if (!res.error && res.data) {
          orderData = res.data;
          orderError = null;
          break;
        }
        orderError = res.error;
        const isDuplicate = res.error?.code === '23505' || (res.error?.message || '').toLowerCase().includes('duplicate');
        if (!isDuplicate) break;
      }

      if (orderError || !orderData) {
        const msg = orderError?.message || 'Unknown error';
        alert(`Gagal menyimpan order data lama: ${msg}`);
        return { ok: false, error: msg };
      }

      if (usedAlloc?.usedFallback) {
        const nextSeq = usedAlloc.usedCounter + 1;
        setNoteCounter(nextSeq);
        const { error: seqError } = await syncAppSequenceFallback(usedAlloc.prefixUsed, nextSeq);
        if (seqError) console.error('Failed to update sequence for legacy order');
      }

      setAllOrders(prev => (prev.some(o => o.id === orderData.id) ? prev : [...prev, orderData as SavedOrder]));

      // 3. Create a receivable with 'Data Lama' status
      const dueDate = new Date(legacyOrder.orderDate);
      dueDate.setDate(dueDate.getDate() + notificationSettings.defaultDueDateDays);
      const newDueDate = dueDate.toISOString().substring(0, 10);

      const newReceivable: Omit<ReceivableItem, 'payments'> = {
          id: orderData.id,
          customer: legacyOrder.customer,
          amount: legacyOrder.totalPrice,
          due: newDueDate,
          paymentStatus: 'Belum Lunas',
          productionStatus: 'Data Lama'
      };

      const { error: receivableError } = await supabase.from('receivables').insert(newReceivable);
      if (receivableError) {
          alert(`Order data lama berhasil disimpan, tapi gagal membuat data piutang: ${receivableError.message}`);
          return { ok: false, error: receivableError.message };
      }

      setReceivables(prev => (prev.some(r => r.id === newReceivable.id) ? prev : [...prev, { ...newReceivable, payments: [] }]));
      alert(`Piutang lama ${orderData.id} berhasil disimpan dan ditambahkan ke halaman Pembayaran.`);
      return { ok: true, savedId: orderData.id };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan order data lama.';
      alert(msg);
      return { ok: false, error: msg };
    }
  }, [tenantInfo?.status, allocateNextNotaNumber, syncAppSequenceFallback, notificationSettings]);

  const handleSaveOnlineStoreOrderToPos = useCallback(async (newOrder: SavedOrder): Promise<{ ok: boolean; savedId?: string; error?: string }> => {
    if (tenantInfo?.status === 'suspended') {
      return {
        ok: false,
        error: 'Workspace sedang dinonaktifkan (suspended). Transaksi baru tidak dapat disimpan.',
      };
    }
    try {
      let orderData: SavedOrder | null = null;
      let orderError: any = null;
      let usedAlloc: { notaId: string; usedFallback: boolean; usedCounter: number; prefixUsed: string } | null = null;

      for (let attempt = 0; attempt < 3; attempt++) {
        const alloc = await allocateNextNotaNumber(attempt);
        usedAlloc = alloc;
        const candidate: SavedOrder = { ...newOrder, id: alloc.notaId };
        const res = await supabase.from('orders').insert(candidate).select().single();
        if (!res.error && res.data) {
          orderData = res.data as SavedOrder;
          orderError = null;
          break;
        }
        orderError = res.error;
        const isDuplicate = res.error?.code === '23505' || (res.error?.message || '').toLowerCase().includes('duplicate');
        if (!isDuplicate) break;
      }

      if (orderError || !orderData) {
        return { ok: false, error: orderError?.message || 'Gagal menyimpan nota POS.' };
      }

      if (usedAlloc?.usedFallback) {
        const nextSeq = usedAlloc.usedCounter + 1;
        setNoteCounter(nextSeq);
        const { error: seqError } = await syncAppSequenceFallback(usedAlloc.prefixUsed, nextSeq);
        if (seqError) console.error('Failed to update sequence for online store order:', seqError.message);
      }

      setAllOrders(prev => (prev.some(o => o.id === orderData!.id) ? prev : [...prev, orderData!]));

      const dueDate = new Date(orderData.orderDate || new Date().toISOString().substring(0, 10));
      dueDate.setDate(dueDate.getDate() + (notificationSettings.defaultDueDateDays || 7));
      const newDueDate = Number.isNaN(dueDate.getTime())
        ? new Date(Date.now() + 7 * 86400_000).toISOString().substring(0, 10)
        : dueDate.toISOString().substring(0, 10);

      const newReceivable: Omit<ReceivableItem, 'payments'> = {
        id: orderData.id,
        customer: orderData.customer,
        amount: orderData.totalPrice,
        due: newDueDate,
        paymentStatus: 'Belum Lunas',
        productionStatus: 'Dalam Antrian',
      };

      const { error: receivableError } = await supabase.from('receivables').insert(newReceivable);
      if (receivableError) {
        return {
          ok: false,
          error: `Nota ${orderData.id} tersimpan di orders, namun gagal membuat data piutang: ${receivableError.message}`,
        };
      }

      setReceivables(prev => (prev.some(r => r.id === newReceivable.id) ? prev : [...prev, { ...newReceivable, payments: [] }]));

      dispatchOperationalWebPushClient({
        isDemoMode,
        branchId: activeBranchId,
        eventType: 'new_order',
        orderId: orderData.id,
        customerName: orderData.customer,
        dedupeKey: `order-${orderData.id}`,
      });

      return { ok: true, savedId: orderData.id };
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal menyimpan order Online Store ke POS.',
      };
    }
  }, [tenantInfo?.status, allocateNextNotaNumber, syncAppSequenceFallback, notificationSettings.defaultDueDateDays, isDemoMode, activeBranchId]);

  const formatAuditRp = (amount: number): string =>
    `Rp${Math.round(Number(amount) || 0).toLocaleString('id-ID')}`;

  const isActivityLogTableMissingError = (error: any): boolean => {
    if (!error) return false;
    const code = String(error.code || '').toUpperCase();
    const msg = String(error.message || '').toLowerCase();
    return (
      code === '42P01' ||
      code === 'PGRST205' ||
      (msg.includes('activity_logs') &&
        (msg.includes('does not exist') ||
          msg.includes('could not find') ||
          msg.includes('schema cache') ||
          msg.includes('relation')))
    );
  };

  const triggerActivityLogAutoRetentionTick = useCallback((branchId?: string | null) => {
    if (isDemoMode || !isSupabaseConfigured || activityLogTableUnavailableRef.current) return;
    const key = branchId || 'default';
    const nowMs = Date.now();
    const lastMs = lastActivityRetentionTickMsRef.current[key] || 0;
    if (nowMs - lastMs < 30 * 60 * 1000) return;
    lastActivityRetentionTickMsRef.current[key] = nowMs;

    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        await fetch('/api/activity-logs/retention-tick', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(branchId ? { branchId } : {}),
        });
      } catch {
        // Non-blocking: kegagalan jaringan pada tick retensi tidak mengganggu operasional
      }
    })();
  }, [isDemoMode, getAccessToken]);

  const recordActivityLog = useCallback((input: RecordActivityLogInput) => {
    if (!isDemoMode && activityLogTableUnavailableRef.current) return;
    if (!isDemoMode && !isSupabaseConfigured) return;

    const ownerActive =
      isDemoMode ||
      isOwnerFlag ||
      (Boolean(tenantInfo?.ownerUserId) && tenantInfo?.ownerUserId === profile?.id);
    const activeBranchObj =
      branches.find(b => b.id === activeBranchIdRef.current) ||
      branches.find(b => b.isDefault) ||
      branches[0] ||
      null;

    const payload: Record<string, unknown> = {
      ...(tenantIdRef.current ? { tenant_id: tenantIdRef.current } : {}),
      ...(activeBranchIdRef.current ? { branch_id: activeBranchIdRef.current } : {}),
      branch_name: activeBranchObj?.name || storeInfo.name || null,
      actor_user_id: profile?.id || '00000000-0000-0000-0000-000000000000',
      actor_name: (profile?.name || 'Pengguna').slice(0, 120),
      actor_role: ownerActive ? 'Owner' : (profile?.level || 'Staf'),
      category: input.category,
      action: String(input.action || 'unknown').slice(0, 80),
      entity_type: String(input.entityType || 'system').slice(0, 40),
      entity_id: String(input.entityId || '-').slice(0, 120),
      entity_label: input.entityLabel ? String(input.entityLabel).slice(0, 160) : null,
      summary: String(input.summary || '-').slice(0, 500),
      before_data: input.beforeData ?? null,
      after_data: input.afterData ?? null,
    };

    void (async () => {
      try {
        const { error } = await supabase.from('activity_logs').insert(payload);
        if (error) {
          if (isActivityLogTableMissingError(error)) {
            activityLogTableUnavailableRef.current = true;
          } else {
            console.warn('[ActivityLog] Gagal merekam log aktivitas:', error.message);
          }
        } else {
          triggerActivityLogAutoRetentionTick(activeBranchIdRef.current);
        }
      } catch (err) {
        console.warn('[ActivityLog] Error non-blocking:', err);
      }
    })();
  }, [isDemoMode, isOwnerFlag, tenantInfo?.ownerUserId, profile?.id, profile?.name, profile?.level, branches, storeInfo.name, triggerActivityLogAutoRetentionTick]);

  const handleUpdateCashDrawerLog = useCallback(async (
    logId: string,
    payload: {
      depositMode: 'owner_hold' | 'bank_account' | 'owner_prive';
      depositToAccountId?: string;
      depositToAccountName?: string;
      recipient: string;
      notes?: string;
    },
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ): Promise<boolean> => {
    const isOwnerAccount = Boolean(
      profile && (tenantInfo?.ownerUserId ? tenantInfo.ownerUserId === profile.id : (isOwnerFlag || profile.level === 'Admin'))
    );
    const canEditBilling = Boolean(
      isDemoMode || isOwnerAccount || profile?.level === 'Admin' || profile?.level === 'Kasir'
    );
    if (!canEditBilling) {
      alert('Anda tidak memiliki izin untuk mengubah log setor kas.');
      return false;
    }

    const targetLog = cashDrawerLogs.find(l => l.id === logId);
    if (!targetLog || targetLog.type !== 'Setor') {
      alert('Catatan setor kas tidak ditemukan atau bukan tipe Setor.');
      return false;
    }

    const cleanRecipient = (payload.recipient || '').trim() || targetLog.recipient || 'Owner';
    const cleanNotes = (payload.notes || '').trim();
    const resolvedMode = payload.depositMode;

    let nextToAccountId: string | undefined;
    let nextToAccountName: string | undefined;
    if (resolvedMode === 'owner_hold') {
      nextToAccountId = OWNER_HOLD_ACCOUNT_ID;
      nextToAccountName = OWNER_HOLD_ACCOUNT_NAME;
    } else if (resolvedMode === 'bank_account') {
      if (!payload.depositToAccountId) {
        alert('Pilih rekening bank / dompet tujuan setoran.');
        return false;
      }
      const matchedMethod = paymentMethods.find(m => m.id === payload.depositToAccountId);
      nextToAccountId = payload.depositToAccountId;
      nextToAccountName = matchedMethod?.name || payload.depositToAccountName || 'Rekening Usaha';
    } else {
      nextToAccountId = undefined;
      nextToAccountName = undefined;
    }

    const freshServer = isDemoMode ? null : await fetchServerCashBalances();
    const cashSnapshot = mergeServerCashSnapshot(clientStoreCashSnapshotRef.current, freshServer ?? serverCashBalances);
    const setorBalanceCheck = validateSetorLogEditBalanceImpact({
      snapshot: cashSnapshot,
      log: targetLog,
      nextDepositMode: resolvedMode,
      nextDepositToAccountId: resolvedMode === 'bank_account' ? nextToAccountId : undefined,
      accountBalancesMeta,
      paymentMethods,
    });
    if (!setorBalanceCheck.ok) {
      alert(setorBalanceCheck.message || 'Saldo akun tujuan sebelumnya tidak mencukupi.');
      return false;
    }

    const { error } = await supabase
      .from('cash_drawer_logs')
      .update({
        recipient: cleanRecipient,
        depositMode: resolvedMode,
        depositToAccountId: nextToAccountId || null,
        depositToAccountName: nextToAccountName || null,
        notes: cleanNotes || null,
      })
      .eq('id', logId);

    if (error) {
      alert(`Gagal memperbarui log setor kas: ${error.message}`);
      return false;
    }

    setCashDrawerLogs(prev =>
      prev.map(l =>
        l.id === logId
          ? {
              ...l,
              recipient: cleanRecipient,
              depositMode: resolvedMode,
              depositToAccountId: nextToAccountId,
              depositToAccountName: nextToAccountName,
              notes: cleanNotes || undefined,
            }
          : l
      )
    );

    const describeMode = (mode?: string, accName?: string) => {
      if (mode === 'owner_hold') return 'Kas Dipegang Owner';
      if (mode === 'bank_account' || accName) return `Transfer Bank (${accName || '-'})`;
      return 'Prive / Keluar Usaha';
    };
    const oldDesc = describeMode(targetLog.depositMode, targetLog.depositToAccountName);
    const newDesc = describeMode(resolvedMode, nextToAccountName);
    const cleanReason = (auditMeta?.reason || '').trim();
    const acknowledgedWarnings = (auditMeta?.warningAcknowledged || []).filter(Boolean);

    recordActivityLog({
      category: 'payment',
      action: 'cash_drawer_deposit_edited',
      entityType: 'cash_drawer_log',
      entityId: logId,
      entityLabel: `Setor ${targetLog.periodStartDate} s/d ${targetLog.periodEndDate}`,
      summary:
        `Koreksi tujuan Setor Dana (${formatAuditRp(targetLog.depositAmount)}): ${oldDesc} → ${newDesc}` +
        (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
        (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode/Saldo]' : ''),
      beforeData: {
        depositMode: targetLog.depositMode || 'owner_prive',
        depositToAccountName: targetLog.depositToAccountName || null,
        recipient: targetLog.recipient || null,
      },
      afterData: {
        depositMode: resolvedMode,
        depositToAccountName: nextToAccountName || null,
        recipient: cleanRecipient,
        ...(cleanReason ? { reason: cleanReason } : {}),
        ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
      },
    });

    if (!isDemoMode) {
      void fetchServerCashBalances();
      void fetchServerOwnerMonthlySummary(true);
    }
    return true;
  }, [
    isDemoMode,
    isOwnerFlag,
    profile,
    tenantInfo?.ownerUserId,
    cashDrawerLogs,
    paymentMethods,
    accountBalancesMeta,
    serverCashBalances,
    recordActivityLog,
    fetchServerCashBalances,
    fetchServerOwnerMonthlySummary,
  ]);

  const fetchActivityLogs = useCallback(async (params: ActivityLogQueryParams): Promise<ActivityLogQueryResult> => {
    const ownerActive =
      isDemoMode ||
      isOwnerFlag ||
      (Boolean(tenantInfo?.ownerUserId) && tenantInfo?.ownerUserId === profile?.id);
    const canView = ownerActive || profile?.level === 'Admin';
    if (!canView) {
      return { rows: [], totalCount: 0, hasMore: false, permissionDenied: true };
    }

    if (!isDemoMode) {
      triggerActivityLogAutoRetentionTick(activeBranchIdRef.current);
    }

    const safePage = Math.max(1, Math.floor(params.page || 1));
    const safePageSize = Math.min(50, Math.max(10, Math.floor(params.pageSize || 20)));
    const from = (safePage - 1) * safePageSize;
    const to = from + safePageSize - 1;

    try {
      let query: any = supabase
        .from('activity_logs')
        .select(
          'id,tenant_id,branch_id,branch_name,actor_user_id,actor_name,actor_role,category,action,entity_type,entity_id,entity_label,summary,before_data,after_data,created_at',
          { count: 'exact' }
        )
        .order('created_at', { ascending: false });

      if (!isDemoMode) {
        const branchId = activeBranchIdRef.current;
        if (branchId && (!ownerActive || params.branchScope !== 'all')) {
          query = query.eq('branch_id', branchId);
        }
      }

      if (params.category && params.category !== 'all') {
        query = query.eq('category', params.category);
      }

      const effectiveRange = params.timeRange || (!params.startDate && !params.endDate ? '7d' : undefined);
      if (effectiveRange) {
        const rangeMs =
          effectiveRange === '60m'
            ? 60 * 60 * 1000
            : effectiveRange === '24h'
            ? 24 * 60 * 60 * 1000
            : 7 * 24 * 60 * 60 * 1000;
        const sinceIso = new Date(Date.now() - rangeMs).toISOString();
        query = query.gte('created_at', sinceIso);
      } else {
        if (params.startDate && isValidYmd(params.startDate)) {
          const startBound = new Date(`${params.startDate}T00:00:00`);
          if (!isNaN(startBound.getTime())) {
            query = query.gte('created_at', startBound.toISOString());
          }
        }

        if (params.endDate && isValidYmd(params.endDate)) {
          const endBound = new Date(`${params.endDate}T23:59:59.999`);
          if (!isNaN(endBound.getTime())) {
            query = query.lte('created_at', endBound.toISOString());
          }
        }
      }

      const actorTerm = sanitizePostgrestSearchTerm(params.actorQuery || '');
      if (actorTerm) {
        query = query.ilike('actor_name', `%${actorTerm}%`);
      }

      const searchTerm = sanitizePostgrestSearchTerm(params.searchQuery || '');
      if (searchTerm) {
        query = query.or(
          `summary.ilike.%${searchTerm}%,entity_id.ilike.%${searchTerm}%,entity_label.ilike.%${searchTerm}%,action.ilike.%${searchTerm}%`
        );
      }

      const { data, error, count } = await query.range(from, to);

      if (error) {
        if (isActivityLogTableMissingError(error)) {
          activityLogTableUnavailableRef.current = true;
          return { rows: [], totalCount: 0, hasMore: false, migrationMissing: true };
        }
        const code = String(error.code || '').toUpperCase();
        const msg = String(error.message || '').toLowerCase();
        if (code === '42501' || msg.includes('permission denied') || msg.includes('row-level security')) {
          return { rows: [], totalCount: 0, hasMore: false, permissionDenied: true };
        }
        return { rows: [], totalCount: 0, hasMore: false, error: error.message || 'Gagal memuat log aktivitas.' };
      }

      activityLogTableUnavailableRef.current = false;
      const rows = Array.isArray(data) ? (data as ActivityLogItem[]) : [];
      const totalCount = typeof count === 'number' ? count : from + rows.length;
      return {
        rows,
        totalCount,
        hasMore: from + rows.length < totalCount,
      };
    } catch (err: unknown) {
      return {
        rows: [],
        totalCount: 0,
        hasMore: false,
        error: err instanceof Error ? err.message : 'Gagal memuat log aktivitas.',
      };
    }
  }, [isDemoMode, isOwnerFlag, tenantInfo?.ownerUserId, profile?.id, profile?.level, triggerActivityLogAutoRetentionTick]);

  const handleUpdateOrder = useCallback(async (updatedOrder: SavedOrder) => {
      const prevOrder = allOrders.find(o => o.id === updatedOrder.id);
      // First, update the order itself
      const { error: orderError } = await supabase
        .from('orders')
        .update(updatedOrder)
        .eq('id', updatedOrder.id);
      
      if (orderError) { 
        alert(`Gagal update order: ${orderError?.message}`); 
        return; 
      }

      setAllOrders(prev => prev.map(o => (o.id === updatedOrder.id ? { ...o, ...updatedOrder } : o)));

      // Now, check if a corresponding receivable exists and update its amount and status to sync.
      const existingReceivable = receivables.find(r => r.id === updatedOrder.id);
      if (existingReceivable) {
        const totalPaid = existingReceivable.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;
        const discount = existingReceivable.discount || 0;
        const newPaymentStatus: PaymentStatus = (totalPaid + discount >= updatedOrder.totalPrice) ? 'Lunas' : 'Belum Lunas';

        const updatePayload = {
            amount: updatedOrder.totalPrice,
            paymentStatus: newPaymentStatus,
        };

        const { error: receivableError } = await supabase
            .from('receivables')
            .update(updatePayload)
            .eq('id', updatedOrder.id);
        
        if (receivableError) {
            alert(`Order berhasil diupdate, tetapi gagal sinkronisasi harga & status ke data pembayaran: ${receivableError.message}`);
        } else {
            setReceivables(prev => prev.map(r => (r.id === updatedOrder.id ? { ...r, ...updatePayload } : r)));
        }
      }

      recordActivityLog({
        category: 'order',
        action: 'order_updated',
        entityType: 'order',
        entityId: updatedOrder.id,
        entityLabel: updatedOrder.customer,
        summary: `Edit order ${updatedOrder.id} (${updatedOrder.customer}): total ${formatAuditRp(prevOrder?.totalPrice ?? updatedOrder.totalPrice)} → ${formatAuditRp(updatedOrder.totalPrice)}`,
        beforeData: prevOrder ? { customer: prevOrder.customer, totalPrice: prevOrder.totalPrice, itemCount: prevOrder.orderItems?.length || 0 } : null,
        afterData: { customer: updatedOrder.customer, totalPrice: updatedOrder.totalPrice, itemCount: updatedOrder.orderItems?.length || 0 },
      });
  }, [allOrders, receivables, recordActivityLog]);

  const handleProcessOrder = useCallback(async (orderId: string) => {
    const existingReceivable = receivables.find(r => r.id === orderId);

    if (existingReceivable) {
        const prevStatus = existingReceivable.productionStatus;
        const { error } = await supabase
            .from('receivables')
            .update({ productionStatus: 'Proses Cetak' })
            .eq('id', orderId);
        if (error) {
            alert(`Gagal update status produksi: ${error.message}`);
        } else {
            setReceivables(prev => prev.map(r => (r.id === orderId ? { ...r, productionStatus: 'Proses Cetak' } : r)));
            recordActivityLog({
              category: 'order',
              action: 'order_processed',
              entityType: 'order',
              entityId: orderId,
              entityLabel: existingReceivable.customer,
              summary: `Order ${orderId} (${existingReceivable.customer}) diproses ke cetak (${prevStatus} → Proses Cetak)`,
              beforeData: { productionStatus: prevStatus },
              afterData: { productionStatus: 'Proses Cetak' },
            });
        }
    } else {
        const order = allOrders.find(o => o.id === orderId);
        if (!order) return;

        const dueDate = new Date(order.orderDate);
        dueDate.setDate(dueDate.getDate() + notificationSettings.defaultDueDateDays);
        const newDueDate = dueDate.toISOString().substring(0, 10);

        const newReceivable: Omit<ReceivableItem, 'payments'> = {
            id: order.id,
            customer: order.customer,
            amount: order.totalPrice,
            due: newDueDate,
            paymentStatus: 'Belum Lunas',
            productionStatus: 'Proses Cetak'
        };
        const { error } = await supabase.from('receivables').insert(newReceivable);
        if (error) {
            alert(`Gagal proses order: ${error?.message}`);
        } else {
            setReceivables(prev => (prev.some(r => r.id === order.id) ? prev : [...prev, { ...newReceivable, payments: [] }]));
            recordActivityLog({
              category: 'order',
              action: 'order_processed',
              entityType: 'order',
              entityId: order.id,
              entityLabel: order.customer,
              summary: `Order ${order.id} (${order.customer}) masuk Proses Cetak (${formatAuditRp(order.totalPrice)}, JT ${newDueDate})`,
              beforeData: { productionStatus: 'Order Baru' },
              afterData: { productionStatus: 'Proses Cetak', due: newDueDate, amount: order.totalPrice },
            });
        }
    }
  }, [allOrders, receivables, notificationSettings, recordActivityLog]);

  const handleDeleteOrder = useCallback(async (orderId: string) => {
      const prevOrder = allOrders.find(o => o.id === orderId);
      const { error } = await supabase.from('orders').delete().eq('id', orderId);
      if (error) {
          alert(`Gagal hapus order: ${error.message}`);
          return;
      }
      // Pastikan piutang terkait ikut terhapus meski trigger DB belum terpasang
      await supabase.from('receivables').delete().eq('id', orderId);
      setAllOrders(prev => prev.filter(o => o.id !== orderId));
      setReceivables(prev => prev.filter(r => r.id !== orderId));
      recordActivityLog({
        category: 'order',
        action: 'order_deleted',
        entityType: 'order',
        entityId: orderId,
        entityLabel: prevOrder?.customer,
        summary: `Hapus order ${orderId}${prevOrder ? ` (${prevOrder.customer}, ${formatAuditRp(prevOrder.totalPrice)})` : ''}`,
        beforeData: prevOrder ? { customer: prevOrder.customer, totalPrice: prevOrder.totalPrice, orderDate: prevOrder.orderDate } : null,
        afterData: null,
      });
  }, [allOrders, recordActivityLog]);

  const handleUpdateNoteSettings = useCallback(async (prefix: string, startNumber: number) => {
    const cleanPrefix = prefix.trim() || 'INV-';
    const { error } = await syncAppSequenceFallback(cleanPrefix, startNumber);
        
    if (error) { 
        alert(`Gagal update pengaturan nota: ${error.message}`); 
    } else { 
        setNotePrefix(cleanPrefix);
        setNoteCounter(startNumber);
        alert('Pengaturan nomor nota berhasil diperbarui.');
    }
  }, [syncAppSequenceFallback]);
  
  const handleProcessPayment = useCallback(async (orderId: string, paymentDetails: Payment, newDiscount?: number, updatedItems?: OrderItemData[], newTotalAmount?: number) => {
    const receivable = receivables.find(r => r.id === orderId);
    if (!receivable) return;
    
    const finalTotalAmount = newTotalAmount !== undefined ? newTotalAmount : receivable.amount;
    
    if (updatedItems) {
        const { error: orderUpdateError } = await supabase
            .from('orders')
            .update({ orderItems: updatedItems, totalPrice: finalTotalAmount })
            .eq('id', orderId);

        if (orderUpdateError) {
            alert(`Gagal memperbarui detail order: ${orderUpdateError.message}`);
            return;
        }
        setAllOrders(prev => prev.map(o => (o.id === orderId ? { ...o, orderItems: updatedItems, totalPrice: finalTotalAmount } : o)));
    }

    const existingPayments = receivable.payments || [];
    const prevPaid = existingPayments.reduce((sum, p) => sum + p.amount, 0);
    const prevDiscount = receivable.discount || 0;
    const prevPaymentStatus = receivable.paymentStatus;
    const updatedPayments = [...existingPayments, paymentDetails];
    const totalPaid = updatedPayments.reduce((sum, p) => sum + p.amount, 0);
    
    const discount = newDiscount !== undefined ? newDiscount : prevDiscount;
    
    const newPaymentStatus: PaymentStatus =
        totalPaid + discount >= finalTotalAmount ? 'Lunas' : 'Belum Lunas';
    
    const updatePayload: any = {
        amount: finalTotalAmount,
        payments: updatedPayments,
        paymentStatus: newPaymentStatus,
    };

    if (newDiscount !== undefined) {
        updatePayload.discount = newDiscount;
    }

    const { error } = await supabase.from('receivables').update(updatePayload).eq('id', orderId);
    
    if (error) {
        alert(`Gagal proses bayar: ${error?.message}`);
    } else {
        setReceivables(prev => prev.map(r => (r.id === orderId ? { ...r, ...updatePayload } : r)));
        const discountChanged = newDiscount !== undefined && newDiscount !== prevDiscount;
        const actionType = newPaymentStatus === 'Lunas' ? 'payment_settled' : 'payment_recorded';
        recordActivityLog({
          category: 'payment',
          action: actionType,
          entityType: 'receivable',
          entityId: orderId,
          entityLabel: receivable.customer,
          summary: `${newPaymentStatus === 'Lunas' ? 'Pelunasan' : 'Pembayaran/DP'} ${orderId} (${receivable.customer}): ${formatAuditRp(paymentDetails.amount)} via ${paymentDetails.methodName}${discountChanged ? `, diskon ${formatAuditRp(discount)}` : ''} (${prevPaymentStatus} → ${newPaymentStatus})`,
          beforeData: { totalPaid: prevPaid, discount: prevDiscount, amount: receivable.amount, paymentStatus: prevPaymentStatus },
          afterData: { totalPaid, discount, amount: finalTotalAmount, paymentStatus: newPaymentStatus, paidAmount: paymentDetails.amount, method: paymentDetails.methodName },
        });
        dispatchOperationalWebPushClient({
          isDemoMode,
          branchId: activeBranchId,
          eventType: 'payment_received',
          orderId,
          customerName: receivable.customer,
          paymentAmount: paymentDetails.amount,
          dedupeKey: `${orderId}-${updatedPayments.length}-${paymentDetails.date}-${paymentDetails.amount}`,
        });
    }
  }, [receivables, recordActivityLog, isDemoMode, activeBranchId]);

  const handleRefreshSingleReceivable = useCallback(async (orderId: string) => {
    if (isDemoMode || !orderId) return;
    try {
      const { data, error } = await supabase
        .from('receivables')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();

      if (error || !data) return;

      const freshRow = data as ReceivableItem;
      setReceivables(prev => {
        const exists = prev.some(r => r.id === freshRow.id);
        return exists
          ? prev.map(r => (r.id === freshRow.id ? { ...r, ...freshRow } : r))
          : [...prev, freshRow];
      });
      void fetchServerCashBalances();
    } catch {
      // Non-fatal: webhook/sync already persisted authoritative settlement in DB
    }
  }, [isDemoMode, fetchServerCashBalances]);

  const handleUpdateReceivablePayments = useCallback(async (
    orderId: string,
    updatedPayments: Payment[],
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ): Promise<boolean> => {
    const isOwnerAccount = Boolean(
      profile && (tenantInfo?.ownerUserId ? tenantInfo.ownerUserId === profile.id : (isOwnerFlag || profile.level === 'Admin'))
    );
    const canEditBilling = Boolean(
      isDemoMode || isOwnerAccount || profile?.level === 'Admin' || profile?.level === 'Kasir'
    );
    if (!canEditBilling) {
      alert('Anda tidak memiliki izin untuk mengubah data pembayaran.');
      return false;
    }

    const receivable = receivables.find(r => r.id === orderId);
    if (!receivable) {
      alert('Data nota pembayaran tidak ditemukan.');
      return false;
    }
    if (receivable.paymentStatus !== 'Lunas') {
      alert('Mode edit ini khusus untuk transaksi berstatus Lunas.');
      return false;
    }

    const existingPayments = receivable.payments || [];
    const oldTotalPaid = Math.round(existingPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0));

    const cleanedPayments: Payment[] = updatedPayments.map((p) => {
      const matchedMethod = paymentMethods.find((m) => m.id === p.methodId);
      return {
        amount: Math.round(Number(p.amount || 0)),
        date: String(p.date || '').slice(0, 10),
        methodId: matchedMethod?.id || p.methodId,
        methodName: matchedMethod?.name || p.methodName || 'Tunai',
      };
    });

    if (cleanedPayments.length === 0) {
      alert('Minimal harus ada 1 rincian pembayaran.');
      return false;
    }
    if (cleanedPayments.some((p) => !p.date || !p.methodId || !Number.isFinite(p.amount) || p.amount === 0)) {
      alert('Pastikan tanggal, metode pembayaran, dan nominal pada setiap baris sudah valid.');
      return false;
    }

    const newTotalPaid = Math.round(cleanedPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0));
    if (newTotalPaid !== oldTotalPaid) {
      alert(
        `Total nominal koreksi (${formatAuditRp(newTotalPaid)}) harus tepat sama dengan total pembayaran sebelumnya (${formatAuditRp(oldTotalPaid)}) agar status tetap Lunas dan laporan tetap sinkron.`
      );
      return false;
    }

    const freshServer = isDemoMode ? null : await fetchServerCashBalances();
    const cashSnapshot = mergeServerCashSnapshot(clientStoreCashSnapshotRef.current, freshServer ?? serverCashBalances);
    const payBalanceCheck = validateReceivablePaymentsBalanceImpact({
      snapshot: cashSnapshot,
      existingPayments,
      nextPayments: cleanedPayments,
      paymentMethods,
      cashDrawerState,
      accountBalancesMeta,
    });
    if (!payBalanceCheck.ok) {
      alert(payBalanceCheck.message || 'Saldo akun asal tidak mencukupi untuk koreksi pembayaran ini.');
      return false;
    }

    const discount = Math.max(0, Number(receivable.discount || 0));
    const newPaymentStatus: PaymentStatus =
      newTotalPaid + discount >= receivable.amount ? 'Lunas' : receivable.paymentStatus;

    const { error } = await supabase
      .from('receivables')
      .update({ payments: cleanedPayments, paymentStatus: newPaymentStatus })
      .eq('id', orderId);

    if (error) {
      alert(`Gagal memperbarui data pembayaran: ${error.message}`);
      return false;
    }

    setReceivables((prev) =>
      prev.map((r) =>
        r.id === orderId ? { ...r, payments: cleanedPayments, paymentStatus: newPaymentStatus } : r
      )
    );

    const formatPaymentList = (list: Payment[]) =>
      list
        .map((p) => `${p.methodName || 'Tunai'} ${formatAuditRp(p.amount)} (${p.date})`)
        .join(' + ');

    const oldSummary = formatPaymentList(existingPayments);
    const newSummary = formatPaymentList(cleanedPayments);
    const oldDates = Array.from(new Set(existingPayments.map((p) => p.date))).join(', ');
    const newDates = Array.from(new Set(cleanedPayments.map((p) => p.date))).join(', ');
    const cleanReason = (auditMeta?.reason || '').trim();
    const acknowledgedWarnings = (auditMeta?.warningAcknowledged || []).filter(Boolean);

    recordActivityLog({
      category: 'payment',
      action: 'payment_settled_edited',
      entityType: 'receivable',
      entityId: orderId,
      entityLabel: receivable.customer,
      summary:
        `Koreksi pembayaran Lunas ${orderId} (${receivable.customer}): ${oldSummary} → ${newSummary}` +
        (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
        (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode/Saldo]' : ''),
      beforeData: {
        totalPaid: oldTotalPaid,
        paymentStatus: receivable.paymentStatus,
        method: oldSummary,
        paymentDate: oldDates,
      },
      afterData: {
        totalPaid: newTotalPaid,
        paymentStatus: newPaymentStatus,
        method: newSummary,
        paymentDate: newDates,
        ...(cleanReason ? { reason: cleanReason } : {}),
        ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
      },
    });

    if (!isDemoMode) {
      void fetchServerCashBalances();
      void fetchServerOwnerMonthlySummary(true);
    }

    return true;
  }, [
    isDemoMode,
    isOwnerFlag,
    profile,
    tenantInfo?.ownerUserId,
    receivables,
    paymentMethods,
    cashDrawerState,
    accountBalancesMeta,
    serverCashBalances,
    recordActivityLog,
    fetchServerCashBalances,
    fetchServerOwnerMonthlySummary,
  ]);
  
  const handlePayUnprocessedOrder = useCallback(async (orderId: string, paymentDetails: Payment, newDiscount: number, updatedItems?: OrderItemData[], newTotalAmount?: number) => {
    const order = allOrders.find(o => o.id === orderId);
    if (!order) {
        alert('Order tidak ditemukan!');
        return;
    }

    const finalTotalAmount = newTotalAmount !== undefined ? newTotalAmount : order.totalPrice;
    
    if (updatedItems) {
        const { error: orderUpdateError } = await supabase
            .from('orders')
            .update({ orderItems: updatedItems, totalPrice: finalTotalAmount })
            .eq('id', orderId);

        if (orderUpdateError) {
            alert(`Gagal memperbarui detail order: ${orderUpdateError.message}`);
            return;
        }
        setAllOrders(prev => prev.map(o => (o.id === orderId ? { ...o, orderItems: updatedItems, totalPrice: finalTotalAmount } : o)));
    }
    
    const totalPaid = paymentDetails.amount;
    let newPaymentStatus: PaymentStatus = 'Belum Lunas';
    if (totalPaid + newDiscount >= finalTotalAmount) {
        newPaymentStatus = 'Lunas';
    }

    const dueDate = new Date(order.orderDate);
    dueDate.setDate(dueDate.getDate() + notificationSettings.defaultDueDateDays);
    const newDueDate = dueDate.toISOString().substring(0, 10);

    const newReceivable: ReceivableItem = {
        id: order.id, customer: order.customer, amount: finalTotalAmount,
        due: newDueDate, paymentStatus: newPaymentStatus,
        productionStatus: 'Dalam Antrian', payments: [paymentDetails],
        discount: newDiscount,
    };

    const { error } = await supabase.from('receivables').insert(newReceivable);
    if (error) {
        alert(`Gagal memproses pembayaran untuk order baru: ${error?.message}`);
    } else {
        setReceivables(prev => (prev.some(r => r.id === newReceivable.id) ? prev : [...prev, newReceivable]));
        recordActivityLog({
          category: 'payment',
          action: newPaymentStatus === 'Lunas' ? 'payment_settled' : 'payment_dp_recorded',
          entityType: 'receivable',
          entityId: order.id,
          entityLabel: order.customer,
          summary: `${newPaymentStatus === 'Lunas' ? 'Bayar lunas' : 'DP'} order baru ${order.id} (${order.customer}): ${formatAuditRp(paymentDetails.amount)} via ${paymentDetails.methodName}${newDiscount > 0 ? `, diskon ${formatAuditRp(newDiscount)}` : ''}`,
          beforeData: { totalPaid: 0, discount: 0, amount: order.totalPrice, paymentStatus: 'Order Baru' },
          afterData: { totalPaid, discount: newDiscount, amount: finalTotalAmount, paymentStatus: newPaymentStatus, method: paymentDetails.methodName },
        });
        dispatchOperationalWebPushClient({
          isDemoMode,
          branchId: activeBranchId,
          eventType: 'payment_received',
          orderId: order.id,
          customerName: order.customer,
          paymentAmount: paymentDetails.amount,
          dedupeKey: `${order.id}-1-${paymentDetails.date}-${paymentDetails.amount}`,
        });
    }
  }, [allOrders, notificationSettings, recordActivityLog, isDemoMode, activeBranchId]);

  const handleUpdateReceivableDueDate = useCallback(async (orderId: string, newDueDate: string) => {
    const prevRec = receivables.find(r => r.id === orderId);
    const { error } = await supabase.from('receivables').update({ due: newDueDate }).eq('id', orderId);
    if (error) {
        alert(`Gagal memperbarui tanggal jatuh tempo: ${error.message}`);
    } else {
        setReceivables(prev => prev.map(r => (r.id === orderId ? { ...r, due: newDueDate } : r)));
        recordActivityLog({
          category: 'payment',
          action: 'due_date_updated',
          entityType: 'receivable',
          entityId: orderId,
          entityLabel: prevRec?.customer,
          summary: `Ubah jatuh tempo ${orderId}${prevRec ? ` (${prevRec.customer})` : ''}: ${prevRec?.due || '-'} → ${newDueDate}`,
          beforeData: { due: prevRec?.due || null },
          afterData: { due: newDueDate },
        });
    }
  }, [receivables, recordActivityLog]);

  const handleBulkUpdateReceivableDueDate = useCallback(async (orderIds: string[], newDueDate: string) => {
    if (orderIds.length === 0) return;
    const { error } = await supabase.from('receivables').update({ due: newDueDate }).in('id', orderIds);
    if (error) {
        alert(`Gagal memperbarui tanggal jatuh tempo secara massal: ${error.message}`);
    } else {
        const idSet = new Set(orderIds);
        setReceivables(prev => prev.map(r => (idSet.has(r.id) ? { ...r, due: newDueDate } : r)));
        recordActivityLog({
          category: 'payment',
          action: 'due_date_bulk_updated',
          entityType: 'receivable',
          entityId: orderIds.slice(0, 3).join(', ') + (orderIds.length > 3 ? ` (+${orderIds.length - 3})` : ''),
          entityLabel: `${orderIds.length} nota`,
          summary: `Ubah jatuh tempo massal ${orderIds.length} nota menjadi ${newDueDate}`,
          beforeData: { noteCount: orderIds.length },
          afterData: { due: newDueDate, noteCount: orderIds.length },
        });
        alert(`${orderIds.length} nota berhasil diperbarui tanggal jatuh temponya.`);
    }
  }, [recordActivityLog]);


  const handleBulkProcessPayment = useCallback(async (allocations: BulkReceivableAllocation[], paymentDate: string, paymentMethodId: string) => {
    const method = paymentMethods.find(m => m.id === paymentMethodId);
    if (!method) {
      alert('Silakan pilih metode pembayaran yang valid.');
      return;
    }

    const receivablesMap = new Map<string, ReceivableItem>();
    receivables.forEach(r => receivablesMap.set(r.id, r));
    const ordersMap = new Map<string, SavedOrder>();
    allOrders.forEach(o => ordersMap.set(o.id, o));
    const errors: string[] = [];

    const tasks = allocations.map(async alloc => {
      const requestedAmt = Math.round(Number(alloc.amount || 0));
      if (requestedAmt <= 0) return;

      if (alloc.legacyItem) {
        const legacyItem = alloc.legacyItem;
        const cappedAmount = Math.min(requestedAmt, Math.max(0, legacyItem.amount));
        if (cappedAmount <= 0) return;

        const notaNumber = legacyItem.nota_id.toString().padStart(5, '0');
        const newNotaId = `Nota-${notaNumber}`;
        const payment: Payment = {
          amount: cappedAmount,
          date: paymentDate,
          methodId: method.id,
          methodName: method.name,
        };

        const newOrder: SavedOrder = {
          id: newNotaId,
          customer: legacyItem.customer,
          orderDate: legacyItem.order_date,
          orderItems: [{
            id: Date.now() + Math.floor(Math.random() * 1000),
            productId: null,
            finishing: 'Tanpa Finishing',
            description: legacyItem.description,
            length: legacyItem.length ? legacyItem.length.toString() : '0',
            width: legacyItem.width ? legacyItem.width.toString() : '0',
            qty: legacyItem.qty,
          }],
          details: legacyItem.description,
          totalPrice: legacyItem.amount,
        };

        const { error: orderError } = await supabase.from('orders').insert(newOrder);
        if (orderError) {
          errors.push(`${newNotaId}: ${orderError.message}`);
          return;
        }

        const newStatus: PaymentStatus = cappedAmount >= legacyItem.amount ? 'Lunas' : 'Belum Lunas';
        const dueDate = new Date(legacyItem.order_date);
        dueDate.setDate(dueDate.getDate() + notificationSettings.defaultDueDateDays);
        const newDueDate = dueDate.toISOString().substring(0, 10);

        const newReceivable: ReceivableItem = {
          id: newNotaId,
          customer: legacyItem.customer,
          amount: legacyItem.amount,
          due: newDueDate,
          paymentStatus: newStatus,
          productionStatus: 'Telah Dikirim',
          payments: [payment],
          discount: 0,
        };

        const { error: recError } = await supabase.from('receivables').insert(newReceivable);
        if (recError) {
          errors.push(`${newNotaId}: ${recError.message}`);
          return;
        }

        const { error: delError } = await supabase.from('legacy_receivables').delete().eq('id', legacyItem.id);
        if (delError) {
          errors.push(`Hapus legacy ${newNotaId}: ${delError.message}`);
        }
        return;
      }

      const receivable = receivablesMap.get(alloc.orderId);
      if (receivable) {
        const existingPaid = receivable.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;
        const discount = receivable.discount || 0;
        const remainingAmount = Math.max(0, receivable.amount - discount - existingPaid);
        const cappedAmount = Math.min(requestedAmt, remainingAmount);
        if (cappedAmount <= 0) return;

        const newPayment: Payment = {
          amount: cappedAmount,
          date: paymentDate,
          methodId: method.id,
          methodName: method.name,
        };
        const updatedPayments = [...(receivable.payments || []), newPayment];
        const newTotalPaid = existingPaid + cappedAmount;
        const nextStatus: PaymentStatus = newTotalPaid + discount >= receivable.amount ? 'Lunas' : 'Belum Lunas';

        const { error } = await supabase
          .from('receivables')
          .update({ payments: updatedPayments, paymentStatus: nextStatus })
          .eq('id', receivable.id);
        if (error) {
          errors.push(`${receivable.id}: ${error.message}`);
        }
        return;
      }

      const order = ordersMap.get(alloc.orderId);
      if (order) {
        const cappedAmount = Math.min(requestedAmt, Math.max(0, order.totalPrice));
        if (cappedAmount <= 0) return;

        const payment: Payment = {
          amount: cappedAmount,
          date: paymentDate,
          methodId: method.id,
          methodName: method.name,
        };
        const dueDate = new Date(order.orderDate);
        dueDate.setDate(dueDate.getDate() + notificationSettings.defaultDueDateDays);
        const newDueDate = dueDate.toISOString().substring(0, 10);
        const nextStatus: PaymentStatus = cappedAmount >= order.totalPrice ? 'Lunas' : 'Belum Lunas';

        const newReceivable: ReceivableItem = {
          id: order.id,
          customer: order.customer,
          amount: order.totalPrice,
          due: newDueDate,
          paymentStatus: nextStatus,
          productionStatus: 'Dalam Antrian',
          payments: [payment],
          discount: 0,
        };
        const { error } = await supabase.from('receivables').insert(newReceivable);
        if (error) {
          errors.push(`${order.id}: ${error.message}`);
        }
      }
    });

    await Promise.all(tasks);
    const validAllocs = allocations.filter(a => Math.round(Number(a.amount || 0)) > 0);
    const totalRequested = validAllocs.reduce((sum, a) => sum + Math.round(Number(a.amount || 0)), 0);
    if (validAllocs.length > errors.length) {
      const successCount = validAllocs.length - errors.length;
      recordActivityLog({
        category: 'payment',
        action: 'payment_bulk_recorded',
        entityType: 'receivable',
        entityId: validAllocs.slice(0, 3).map(a => a.orderId || (a.legacyItem ? `Nota-${String(a.legacyItem.nota_id).padStart(5, '0')}` : '')).filter(Boolean).join(', '),
        entityLabel: `${successCount} nota`,
        summary: `Pembayaran massal ${successCount} nota sebesar ${formatAuditRp(totalRequested)} via ${method.name} (${paymentDate})`,
        beforeData: null,
        afterData: { successCount, failedCount: errors.length, totalAmount: totalRequested, method: method.name, paymentDate },
      });
    }
    if (errors.length > 0) {
      alert(`Sebagian pembayaran gagal diproses:\n${errors.join('\n')}`);
    }
  }, [receivables, allOrders, paymentMethods, notificationSettings, recordActivityLog]);

  const saveAppSetting = useCallback(async (key: string, value: any) => {
    const { error } = await upsertAppSettingRow(key, value);
    if (error) {
      console.error(`Error saving setting ${key}:`, error);
      alert(`Gagal menyimpan ${key}: ${error.message}`);
      return false;
    }
    return true;
  }, [upsertAppSettingRow]);

  const upsertExpenseMetadataRow = useCallback(async (expenseId: number, meta: ExpenseMetadata) => {
    const tenantId = tenantIdRef.current;
    const baseRow = {
      expenseId,
      fundingSource: meta.fundingSource,
      fundingAccountId: meta.fundingAccountId || null,
      fundingAccountName: meta.fundingAccountName || null,
      purchaseId: meta.purchaseId || null,
      ownerTxId: meta.ownerTxId || null,
      notes: meta.notes || null,
      createdBy: meta.createdBy || null,
    };
    const payload = tenantId ? { ...baseRow, tenant_id: tenantId } : baseRow;
    const conflictTarget = tenantId ? 'tenant_id,expenseId' : 'expenseId';
    let { error } = await supabase.from('expense_metadata').upsert(payload, { onConflict: conflictTarget });
    if (error && tenantId) {
      const msg = (error.message || '').toLowerCase();
      if (msg.includes('on conflict') || msg.includes('constraint') || error.code === '42P10') {
        const retry = await supabase.from('expense_metadata').upsert(payload, { onConflict: 'expenseId' });
        error = retry.error;
      }
    }
    if (error) {
      console.error(`Error saving expense_metadata ${expenseId}:`, error);
      alert(`Gagal menyimpan metadata pengeluaran: ${error.message}`);
      return false;
    }
    setExpenseMetadata(prev => ({ ...prev, [expenseId]: meta }));
    return true;
  }, []);

  const deleteExpenseMetadataRow = useCallback(async (expenseId: number) => {
    const { error } = await supabase
      .from('expense_metadata')
      .delete()
      .eq('expenseId', expenseId);
    if (error) {
      console.error(`Error deleting expense_metadata ${expenseId}:`, error);
      alert(`Gagal menghapus metadata pengeluaran: ${error.message}`);
      return false;
    }
    setExpenseMetadata(prev => {
      if (!(expenseId in prev)) return prev;
      const next = { ...prev };
      delete next[expenseId];
      return next;
    });
    return true;
  }, []);

  const handleAddExpense = useCallback(async (newExpense: Omit<ExpenseItem, 'id'>, metadata?: ExpenseMetadata): Promise<boolean> => {
    const allowed = await ensureCashOutAllowed({
      fundingSource: metadata?.fundingSource || 'Kas Laci',
      fundingAccountId: metadata?.fundingAccountId,
      fundingAccountName: metadata?.fundingAccountName,
      amount: Number(newExpense.amount || 0),
      hideBalanceAmounts: true,
    });
    if (!allowed) return false;
    const { data, error } = await supabase.from('expenses').insert(newExpense).select().single();
    if (error) {
      alert(`Gagal tambah pengeluaran: ${error.message}`);
      return false;
    }
    if (data && metadata) {
      await upsertExpenseMetadataRow(data.id, { ...metadata, createdBy: profile?.name });
    }
    void fetchServerCashBalances();
    return true;
  }, [profile, upsertExpenseMetadataRow, ensureCashOutAllowed, fetchServerCashBalances]);

  // --- Purchases / Barang Masuk Handlers ---
  const handleAddPurchase = useCallback(async (payload: {
    invoiceNumber: string;
    date: string;
    supplierId: number;
    supplierName: string;
    items: PurchaseItem[];
    totalAmount: number;
    paymentType: 'Lunas' | 'Kredit';
    fundingSource: ExpenseFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    dpAmount: number;
    dueDate: string;
    notes: string;
  }): Promise<boolean> => {
    const cashOutAmount = payload.paymentType === 'Lunas'
      ? Number(payload.totalAmount || 0)
      : Number(payload.dpAmount || 0);
    if (cashOutAmount > 0) {
      const allowed = await ensureCashOutAllowed({
        fundingSource: payload.fundingSource,
        fundingAccountId: payload.fundingSource === 'Transfer Bank' ? payload.fundingAccountId : undefined,
        fundingAccountName: payload.fundingAccountName,
        amount: cashOutAmount,
      });
      if (!allowed) return false;
    }

    const purchaseId = `PB-${Date.now()}`;
    let createdExpenseId: number | undefined;
    let createdBillId: string | undefined;

    // 1. Pembelian tetap mengambil list barang dari Stok/Inventori namun tidak mengubah angka stok fisik (stok dikelola manual)
    const itemSummary = payload.items.map(i => `${i.itemName} (${i.qty} ${i.unit})`).join(', ');

    // 2. Payment Handling: Lunas -> Operational Expense | Kredit -> Supplier Bill (+ DP if > 0)
    if (payload.paymentType === 'Lunas') {
      const { data: expData, error: expErr } = await supabase
        .from('expenses')
        .insert({
          name: `Pembelian Bahan: ${payload.supplierName} (${payload.invoiceNumber})`,
          category: 'Bahan Cetak, Kertas, Tinta, Dll',
          amount: payload.totalAmount,
          date: payload.date,
        })
        .select()
        .single();
      if (expErr) {
        alert(`Stok bertambah, tapi gagal mencatat ke Pengeluaran Operasional: ${expErr.message}`);
      } else if (expData) {
        createdExpenseId = expData.id;
        setExpenses(prev => (prev.some(e => e.id === expData.id) ? prev : [expData as ExpenseItem, ...prev]));
        await upsertExpenseMetadataRow(expData.id, {
          fundingSource: payload.fundingSource,
          fundingAccountId: payload.fundingAccountId,
          fundingAccountName: payload.fundingAccountName,
          purchaseId,
          notes: itemSummary,
          createdBy: profile?.name,
        });
      }
    } else {
      // Kredit / Tempo
      const billId = `BILL-${Date.now()}`;
      createdBillId = billId;
      const initialPayments = [];
      if (payload.dpAmount > 0) {
        initialPayments.push({
          id: `PAY-${Date.now()}`,
          date: payload.date,
          amount: payload.dpAmount,
          fundingSource: payload.fundingSource as InstallmentFundingSource,
          fundingAccountId: payload.fundingAccountId,
          fundingAccountName: payload.fundingAccountName,
          notes: `DP Barang Masuk (${payload.invoiceNumber})`,
          paidBy: profile?.name,
        });
      }
      const newBill: SupplierBill = {
        id: billId,
        purchaseId,
        invoiceNumber: payload.invoiceNumber,
        supplierId: payload.supplierId,
        supplierName: payload.supplierName,
        description: itemSummary,
        date: payload.date,
        dueDate: payload.dueDate,
        totalAmount: payload.totalAmount,
        payments: initialPayments,
        status: payload.dpAmount >= payload.totalAmount ? 'Lunas' : 'Belum Lunas',
        notes: payload.notes || undefined,
      };
      const { error: billErr } = await supabase.from('supplier_bills').insert(newBill);
      if (billErr) {
        alert(`Gagal menyimpan tagihan pemasok: ${billErr.message}`);
        return false;
      }
      setSupplierBills(prev => (prev.some(b => b.id === newBill.id) ? prev : [newBill, ...prev]));
    }

    // 3. Save PurchaseRecord
    const newPurchase: PurchaseRecord = {
      id: purchaseId,
      invoiceNumber: payload.invoiceNumber,
      date: payload.date,
      supplierId: payload.supplierId,
      supplierName: payload.supplierName,
      items: payload.items,
      totalAmount: payload.totalAmount,
      paymentType: payload.paymentType,
      fundingSource: payload.fundingSource,
      fundingAccountId: payload.fundingAccountId,
      fundingAccountName: payload.fundingAccountName,
      dpAmount: payload.dpAmount,
      dueDate: payload.dueDate,
      expenseId: createdExpenseId,
      supplierBillId: createdBillId,
      notes: payload.notes || undefined,
      createdBy: profile?.name,
      createdAt: new Date().toISOString(),
    };

    const { error: purchaseErr } = await supabase.from('purchases').insert(newPurchase);
    if (purchaseErr) {
      if (createdBillId) {
        await supabase.from('supplier_bills').delete().eq('id', createdBillId);
        setSupplierBills(prev => prev.filter(b => b.id !== createdBillId));
      }
      alert(`Gagal menyimpan pembelian: ${purchaseErr.message}`);
      return false;
    }

    setPurchases(prev => (prev.some(p => p.id === newPurchase.id) ? prev : [newPurchase, ...prev]));
    void fetchServerCashBalances();
    alert('Pembelian / barang masuk berhasil dicatat ke keuangan (stok inventori dikelola manual).');
    return true;
  }, [profile, upsertExpenseMetadataRow, ensureCashOutAllowed, fetchServerCashBalances]);

  const handleDeletePurchase = useCallback(async (purchase: PurchaseRecord) => {
    // 1. Stok inventori dikelola manual sehingga penghapusan pembelian tidak mengubah angka stok
    // 2. Remove linked operational expense if Lunas
    if (purchase.expenseId) {
      const { error: expDelErr } = await supabase.from('expenses').delete().eq('id', purchase.expenseId);
      if (expDelErr) {
        alert(`Gagal menghapus pengeluaran terkait pembelian: ${expDelErr.message}`);
        return;
      }
      if (expenseMetadata[purchase.expenseId]) {
        await deleteExpenseMetadataRow(purchase.expenseId);
      }
    }
    // 3. Remove linked supplier bill if Kredit
    if (purchase.supplierBillId) {
      const { error: billDelErr } = await supabase.from('supplier_bills').delete().eq('id', purchase.supplierBillId);
      if (billDelErr) {
        alert(`Gagal menghapus tagihan pemasok terkait: ${billDelErr.message}`);
        return;
      }
      setSupplierBills(prev => prev.filter(b => b.id !== purchase.supplierBillId));
    }
    // 4. Remove purchase record
    const { error: purchaseDelErr } = await supabase.from('purchases').delete().eq('id', purchase.id);
    if (purchaseDelErr) {
      alert(`Gagal menghapus data pembelian: ${purchaseDelErr.message}`);
      return;
    }
    setPurchases(prev => prev.filter(p => p.id !== purchase.id));
  }, [expenseMetadata, deleteExpenseMetadataRow]);

  const handleUpdatePurchasePayment = useCallback(async (
    purchaseId: string,
    payload: {
      date: string;
      fundingSource: ExpenseFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      notes?: string;
    },
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ): Promise<boolean> => {
    const isOwnerAccount = Boolean(
      profile && (tenantInfo?.ownerUserId ? tenantInfo.ownerUserId === profile.id : (isOwnerFlag || profile.level === 'Admin'))
    );
    const canEditFinance = Boolean(
      isDemoMode || isOwnerAccount || profile?.level === 'Admin' || profile?.level === 'Office' || profile?.level === 'Kasir'
    );
    if (!canEditFinance) {
      alert('Anda tidak memiliki izin untuk mengoreksi pembayaran pembelian.');
      return false;
    }

    const targetPurchase = purchases.find(p => p.id === purchaseId);
    if (!targetPurchase) {
      alert('Data faktur pembelian tidak ditemukan.');
      return false;
    }

    const resolvedDate = (payload.date || '').trim();
    if (!resolvedDate) {
      alert('Tanggal bayar harus diisi.');
      return false;
    }

    const resolvedAccountId =
      payload.fundingSource === 'Transfer Bank'
        ? payload.fundingAccountId || undefined
        : payload.fundingSource === 'Kas Dipegang Owner'
        ? OWNER_HOLD_ACCOUNT_ID
        : undefined;
    const resolvedAccountName =
      payload.fundingSource === 'Transfer Bank'
        ? payload.fundingAccountName || 'Rekening Usaha'
        : payload.fundingSource === 'Kas Dipegang Owner'
        ? OWNER_HOLD_ACCOUNT_NAME
        : 'Kas Laci';

    const mappedPurchaseAccId = payload.fundingSource === 'Transfer Bank' ? (resolvedAccountId || null) : null;
    const mappedPurchaseAccName =
      payload.fundingSource === 'Transfer Bank'
        ? (resolvedAccountName || null)
        : payload.fundingSource === 'Kas Dipegang Owner'
        ? OWNER_HOLD_ACCOUNT_NAME
        : null;

    const cleanNotes = payload.notes !== undefined ? (payload.notes.trim() || undefined) : targetPurchase.notes;
    const cleanReason = (auditMeta?.reason || '').trim();
    const acknowledgedWarnings = (auditMeta?.warningAcknowledged || []).filter(Boolean);

    if (targetPurchase.paymentType === 'Lunas') {
      const linkedExpenseId =
        targetPurchase.expenseId ||
        Number(
          Object.keys(expenseMetadata).find(
            (key) => expenseMetadata[Number(key)]?.purchaseId === targetPurchase.id
          ) || 0
        ) ||
        undefined;
      const existingExp = linkedExpenseId ? expenses.find(e => e.id === linkedExpenseId) : undefined;
      const existingMeta = linkedExpenseId ? expenseMetadata[linkedExpenseId] : undefined;
      const lockedAmount = Number(targetPurchase.totalAmount || existingExp?.amount || 0);
      const prevFundingSource: ExpenseFundingSource = existingMeta?.fundingSource || targetPurchase.fundingSource || 'Kas Laci';
      const prevFundingAccId = existingMeta?.fundingAccountId ?? targetPurchase.fundingAccountId;
      const prevFundingAccName = existingMeta?.fundingAccountName ?? targetPurchase.fundingAccountName;
      const prevDate = existingExp?.date || targetPurchase.date;

      const allowed = await ensureCashOutAllowed({
        fundingSource: payload.fundingSource,
        fundingAccountId: resolvedAccountId,
        fundingAccountName: resolvedAccountName,
        amount: lockedAmount,
        txDate: resolvedDate,
        previousDate: prevDate,
        previousOutflow: {
          fundingSource: prevFundingSource,
          fundingAccountId: prevFundingAccId,
          amount: lockedAmount,
        },
        hideBalanceAmounts: true,
      });
      if (!allowed) return false;

      const { error: purErr } = await supabase
        .from('purchases')
        .update({
          date: resolvedDate,
          fundingSource: payload.fundingSource,
          fundingAccountId: mappedPurchaseAccId,
          fundingAccountName: mappedPurchaseAccName,
          notes: cleanNotes || null,
        })
        .eq('id', purchaseId);

      if (purErr) {
        alert(`Gagal memperbarui pembayaran faktur pembelian: ${purErr.message}`);
        return false;
      }

      if (linkedExpenseId) {
        const { error: expErr } = await supabase
          .from('expenses')
          .update({ date: resolvedDate })
          .eq('id', linkedExpenseId);
        if (expErr) {
          alert(`Pembelian terupdate, tapi gagal menyinkronkan tanggal di Pengeluaran Operasional: ${expErr.message}`);
        } else {
          setExpenses(prev =>
            prev.map(item => (item.id === linkedExpenseId ? { ...item, date: resolvedDate } : item))
          );
        }

        await upsertExpenseMetadataRow(linkedExpenseId, {
          ...existingMeta,
          fundingSource: payload.fundingSource,
          fundingAccountId: resolvedAccountId,
          fundingAccountName: resolvedAccountName,
          purchaseId: targetPurchase.id,
          createdBy: existingMeta?.createdBy || profile?.name,
        });
      }

      setPurchases(prev =>
        prev.map(p =>
          p.id === purchaseId
            ? {
                ...p,
                date: resolvedDate,
                fundingSource: payload.fundingSource,
                fundingAccountId: mappedPurchaseAccId || undefined,
                fundingAccountName: mappedPurchaseAccName || undefined,
                notes: cleanNotes,
              }
            : p
        )
      );

      const oldDesc = `${prevFundingSource}${prevFundingAccName ? ` (${prevFundingAccName})` : ''}`;
      const newDesc = `${payload.fundingSource}${resolvedAccountName ? ` (${resolvedAccountName})` : ''}`;
      recordActivityLog({
        category: 'payment',
        action: 'purchase_payment_edited',
        entityType: 'purchase',
        entityId: purchaseId,
        entityLabel: `${targetPurchase.supplierName} (${targetPurchase.invoiceNumber})`,
        summary:
          `Koreksi bayar pembelian ${targetPurchase.invoiceNumber} (${formatAuditRp(lockedAmount)}): ${oldDesc} [${prevDate}] → ${newDesc} [${resolvedDate}]` +
          (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
          (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode]' : ''),
        beforeData: {
          paymentType: 'Lunas',
          date: prevDate,
          amount: lockedAmount,
          fundingSource: prevFundingSource,
          fundingAccountName: prevFundingAccName || null,
        },
        afterData: {
          paymentType: 'Lunas',
          date: resolvedDate,
          amount: lockedAmount,
          fundingSource: payload.fundingSource,
          fundingAccountName: resolvedAccountName || null,
          ...(cleanReason ? { reason: cleanReason } : {}),
          ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
        },
      });
    } else {
      // Kredit / Tempo: hanya izinkan koreksi sumber dana/tanggal DP awal bila belum lunas dan belum ada cicilan lanjutan
      const dpAmount = Number(targetPurchase.dpAmount || 0);
      if (dpAmount <= 0) {
        alert('Pembelian kredit ini tidak memiliki DP awal untuk dikoreksi.');
        return false;
      }
      const linkedBill = supplierBills.find(
        b => b.id === targetPurchase.supplierBillId || b.purchaseId === targetPurchase.id
      );
      if (!linkedBill || !Array.isArray(linkedBill.payments) || linkedBill.payments.length === 0) {
        alert('Tagihan pemasok terkait DP pembelian ini tidak ditemukan. Silakan koreksi melalui menu Pengeluaran → Cicilan Bank & Pemasok.');
        return false;
      }
      if (linkedBill.status === 'Lunas' || linkedBill.payments.length > 1) {
        alert('Tagihan ini sudah memiliki cicilan lanjutan atau sudah Lunas. Silakan koreksi pembayaran per baris di Pengeluaran → Cicilan Bank & Pemasok.');
        return false;
      }

      const dpPayment = linkedBill.payments[0];
      const lockedDpAmount = Number(dpPayment.amount || dpAmount);
      const allowed = await ensureCashOutAllowed({
        fundingSource: payload.fundingSource,
        fundingAccountId: resolvedAccountId,
        fundingAccountName: resolvedAccountName,
        amount: lockedDpAmount,
        txDate: resolvedDate,
        previousDate: dpPayment.date,
        previousOutflow: {
          fundingSource: dpPayment.fundingSource,
          fundingAccountId: dpPayment.fundingAccountId,
          amount: lockedDpAmount,
        },
        hideBalanceAmounts: true,
      });
      if (!allowed) return false;

      const updatedPayments: BillPayment[] = linkedBill.payments.map((p, idx) =>
        idx === 0
          ? {
              ...p,
              date: resolvedDate,
              fundingSource: payload.fundingSource as InstallmentFundingSource,
              fundingAccountId: resolvedAccountId,
              fundingAccountName: resolvedAccountName,
              notes: p.notes || `DP Barang Masuk (${targetPurchase.invoiceNumber})`,
            }
          : p
      );

      const { error: billErr } = await supabase
        .from('supplier_bills')
        .update({ payments: updatedPayments })
        .eq('id', linkedBill.id);

      if (billErr) {
        alert(`Gagal memperbarui pembayaran DP pada Tagihan Pemasok: ${billErr.message}`);
        return false;
      }

      const { error: purErr } = await supabase
        .from('purchases')
        .update({
          fundingSource: payload.fundingSource,
          fundingAccountId: mappedPurchaseAccId,
          fundingAccountName: mappedPurchaseAccName,
          notes: cleanNotes || null,
        })
        .eq('id', purchaseId);

      if (purErr) {
        await supabase
          .from('supplier_bills')
          .update({ payments: linkedBill.payments })
          .eq('id', linkedBill.id);
        alert(`Gagal menyinkronkan data pembelian: ${purErr.message}`);
        return false;
      }

      setSupplierBills(prev =>
        prev.map(b => (b.id === linkedBill.id ? { ...b, payments: updatedPayments } : b))
      );
      setPurchases(prev =>
        prev.map(p =>
          p.id === purchaseId
            ? {
                ...p,
                fundingSource: payload.fundingSource,
                fundingAccountId: mappedPurchaseAccId || undefined,
                fundingAccountName: mappedPurchaseAccName || undefined,
                notes: cleanNotes,
              }
            : p
        )
      );

      const oldDesc = `${dpPayment.fundingSource}${dpPayment.fundingAccountName ? ` (${dpPayment.fundingAccountName})` : ''}`;
      const newDesc = `${payload.fundingSource}${resolvedAccountName ? ` (${resolvedAccountName})` : ''}`;
      recordActivityLog({
        category: 'payment',
        action: 'purchase_dp_payment_edited',
        entityType: 'purchase',
        entityId: purchaseId,
        entityLabel: `${targetPurchase.supplierName} (${targetPurchase.invoiceNumber})`,
        summary:
          `Koreksi DP pembelian ${targetPurchase.invoiceNumber} (${formatAuditRp(lockedDpAmount)}): ${oldDesc} [${dpPayment.date}] → ${newDesc} [${resolvedDate}]` +
          (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
          (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode]' : ''),
        beforeData: {
          paymentType: 'Kredit (DP)',
          date: dpPayment.date,
          amount: lockedDpAmount,
          fundingSource: dpPayment.fundingSource,
          fundingAccountName: dpPayment.fundingAccountName || null,
        },
        afterData: {
          paymentType: 'Kredit (DP)',
          date: resolvedDate,
          amount: lockedDpAmount,
          fundingSource: payload.fundingSource,
          fundingAccountName: resolvedAccountName || null,
          ...(cleanReason ? { reason: cleanReason } : {}),
          ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
        },
      });
    }

    serverOwnerSummaryCacheRef.current.clear();
    if (!isDemoMode) {
      void fetchServerCashBalances();
      void fetchServerOwnerMonthlySummary(true);
    }
    return true;
  }, [
    isDemoMode,
    isOwnerFlag,
    profile,
    tenantInfo?.ownerUserId,
    purchases,
    expenses,
    expenseMetadata,
    supplierBills,
    ensureCashOutAllowed,
    upsertExpenseMetadataRow,
    recordActivityLog,
    fetchServerCashBalances,
    fetchServerOwnerMonthlySummary,
  ]);

  // --- Supplier Bills Handlers ---
  const handleAddSupplierBill = useCallback(async (
    billData: Omit<SupplierBill, 'id' | 'payments' | 'status'> & {
      priorPaidAmount?: number;
      priorPaidDate?: string;
      priorPaidNotes?: string;
    }
  ) => {
    const { priorPaidAmount, priorPaidDate, priorPaidNotes, ...rest } = billData;
    const priorAmt = Number(priorPaidAmount || 0);
    const initialPayments: BillPayment[] = priorAmt > 0
      ? [{
          id: `PAY-MIG-${Date.now()}`,
          date: priorPaidDate || rest.date,
          amount: priorAmt,
          fundingSource: 'Sistem Lama (Sudah Tercatat)',
          notes: priorPaidNotes?.trim() || 'Cicilan sudah tercatat di pengeluaran sistem lama',
          paidBy: profile?.name,
        }]
      : [];
    const totalPaid = initialPayments.reduce((s, p) => s + p.amount, 0);
    const newBill: SupplierBill = {
      ...rest,
      id: `BILL-${Date.now()}`,
      payments: initialPayments,
      status: totalPaid >= rest.totalAmount ? 'Lunas' : 'Belum Lunas',
    };
    const { error } = await supabase.from('supplier_bills').insert(newBill);
    if (error) {
      alert(`Gagal menambah tagihan pemasok: ${error.message}`);
      return;
    }
    setSupplierBills(prev => (prev.some(b => b.id === newBill.id) ? prev : [newBill, ...prev]));
  }, [profile]);

  const handleAddSupplierBillsBatch = useCallback(async (
    billsData: Array<Omit<SupplierBill, 'id' | 'payments' | 'status'> & {
      priorPaidAmount?: number;
      priorPaidDate?: string;
      priorPaidNotes?: string;
    }>
  ) => {
    if (billsData.length === 0) return;
    const baseTs = Date.now();
    const createdBills: SupplierBill[] = billsData.map((billData, idx) => {
      const { priorPaidAmount, priorPaidDate, priorPaidNotes, ...rest } = billData;
      const priorAmt = Number(priorPaidAmount || 0);
      const initialPayments: BillPayment[] = priorAmt > 0
        ? [{
            id: `PAY-MIG-${baseTs}-${idx}`,
            date: priorPaidDate || rest.date,
            amount: priorAmt,
            fundingSource: 'Sistem Lama (Sudah Tercatat)',
            notes: priorPaidNotes?.trim() || 'Cicilan sudah tercatat di pengeluaran sistem lama',
            paidBy: profile?.name,
          }]
        : [];
      const totalPaid = initialPayments.reduce((s, p) => s + p.amount, 0);
      return {
        ...rest,
        id: `BILL-${baseTs}-${idx}`,
        payments: initialPayments,
        status: totalPaid >= rest.totalAmount ? 'Lunas' : 'Belum Lunas',
      };
    });
    const { error } = await supabase.from('supplier_bills').insert(createdBills);
    if (error) {
      alert(`Gagal menambah batch tagihan pemasok: ${error.message}`);
      return;
    }
    const createdIds = new Set(createdBills.map(b => b.id));
    setSupplierBills(prev => [...createdBills, ...prev.filter(b => !createdIds.has(b.id))]);
  }, [profile]);

  const handleUpdateSupplierBill = useCallback(async (updatedBill: SupplierBill) => {
    const targetBill = supplierBills.find(bill => bill.id === updatedBill.id);
    if (!targetBill) return;
    const totalPaid = targetBill.payments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const nextStatus: 'Lunas' | 'Belum Lunas' = totalPaid >= updatedBill.totalAmount ? 'Lunas' : 'Belum Lunas';

    const { error } = await supabase
      .from('supplier_bills')
      .update({
        invoiceNumber: updatedBill.invoiceNumber,
        supplierId: updatedBill.supplierId,
        supplierName: updatedBill.supplierName,
        description: updatedBill.description,
        date: updatedBill.date,
        dueDate: updatedBill.dueDate,
        totalAmount: updatedBill.totalAmount,
        notes: updatedBill.notes ? updatedBill.notes : null,
        status: nextStatus,
      })
      .eq('id', updatedBill.id);

    if (error) {
      alert(`Gagal memperbarui tagihan pemasok: ${error.message}`);
      return;
    }

    setSupplierBills(prev =>
      prev.map(bill =>
        bill.id === updatedBill.id
          ? {
              ...bill,
              invoiceNumber: updatedBill.invoiceNumber,
              supplierId: updatedBill.supplierId,
              supplierName: updatedBill.supplierName,
              description: updatedBill.description,
              date: updatedBill.date,
              dueDate: updatedBill.dueDate,
              totalAmount: updatedBill.totalAmount,
              notes: updatedBill.notes,
              status: nextStatus,
            }
          : bill
      )
    );
  }, [supplierBills]);

  const handlePaySupplierBill = useCallback(async (
    billId: string,
    payment: {
      date: string;
      amount: number;
      fundingSource: InstallmentFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      notes?: string;
    }
  ): Promise<boolean> => {
    const targetBill = supplierBills.find(bill => bill.id === billId);
    if (!targetBill) return false;

    const allowed = await ensureCashOutAllowed({
      fundingSource: payment.fundingSource,
      fundingAccountId: payment.fundingAccountId,
      fundingAccountName: payment.fundingAccountName,
      amount: Number(payment.amount || 0),
      hideBalanceAmounts: true,
    });
    if (!allowed) return false;

    const newPayment: BillPayment = {
      id: `PAY-${Date.now()}`,
      ...payment,
      paidBy: profile?.name,
    };
    const newPayments = [...targetBill.payments, newPayment];
    const totalPaid = newPayments.reduce((s, p) => s + p.amount, 0);
    const nextStatus: 'Lunas' | 'Belum Lunas' = totalPaid >= targetBill.totalAmount ? 'Lunas' : 'Belum Lunas';

    const { error } = await supabase
      .from('supplier_bills')
      .update({ payments: newPayments, status: nextStatus })
      .eq('id', billId);

    if (error) {
      alert(`Gagal menyimpan pembayaran tagihan pemasok: ${error.message}`);
      return false;
    }

    setSupplierBills(prev =>
      prev.map(bill => (bill.id === billId ? { ...bill, payments: newPayments, status: nextStatus } : bill))
    );
    void fetchServerCashBalances();
    return true;
  }, [supplierBills, profile, ensureCashOutAllowed, fetchServerCashBalances]);

  const handleBulkPaySupplierBills = useCallback(async (payload: {
    allocations: Array<{ billId: string; amount: number }>;
    date: string;
    fundingSource: InstallmentFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    notes?: string;
  }): Promise<boolean> => {
    const validAllocations = payload.allocations.filter(a => a.amount > 0);
    if (validAllocations.length === 0) return false;
    const totalBulkAmount = validAllocations.reduce((s, a) => s + Number(a.amount || 0), 0);
    const allowed = await ensureCashOutAllowed({
      fundingSource: payload.fundingSource,
      fundingAccountId: payload.fundingAccountId,
      fundingAccountName: payload.fundingAccountName,
      amount: totalBulkAmount,
      hideBalanceAmounts: true,
    });
    if (!allowed) return false;

    const allocMap = new Map<string, number>();
    validAllocations.forEach(a => {
      allocMap.set(a.billId, (allocMap.get(a.billId) || 0) + a.amount);
    });
    const baseTs = Date.now();
    const isMulti = allocMap.size > 1;
    let idx = 0;

    const updates: Array<{
      billId: string;
      invoiceNumber: string;
      payments: BillPayment[];
      status: 'Lunas' | 'Belum Lunas';
    }> = [];

    supplierBills.forEach(bill => {
      const payAmt = allocMap.get(bill.id);
      if (!payAmt || payAmt <= 0) return;
      const newPayment: BillPayment = {
        id: `PAY-${baseTs}-${idx++}`,
        date: payload.date,
        amount: payAmt,
        fundingSource: payload.fundingSource,
        fundingAccountId: payload.fundingAccountId,
        fundingAccountName: payload.fundingAccountName,
        notes: payload.notes?.trim()
          ? isMulti
            ? `${payload.notes.trim()} (Multi-Nota)`
            : payload.notes.trim()
          : isMulti
          ? 'Pembayaran Multi-Nota'
          : undefined,
        paidBy: profile?.name,
      };
      const newPayments = [...bill.payments, newPayment];
      const totalPaid = newPayments.reduce((s, p) => s + p.amount, 0);
      updates.push({
        billId: bill.id,
        invoiceNumber: bill.invoiceNumber,
        payments: newPayments,
        status: totalPaid >= bill.totalAmount ? 'Lunas' : 'Belum Lunas',
      });
    });

    if (updates.length === 0) return false;

    const results = await Promise.all(
      updates.map(async u => {
        const { error } = await supabase
          .from('supplier_bills')
          .update({ payments: u.payments, status: u.status })
          .eq('id', u.billId);
        return { u, error };
      })
    );

    const succeededMap = new Map<string, { payments: BillPayment[]; status: 'Lunas' | 'Belum Lunas' }>();
    const errors: string[] = [];
    results.forEach(({ u, error }) => {
      if (error) {
        errors.push(`${u.invoiceNumber || u.billId}: ${error.message}`);
      } else {
        succeededMap.set(u.billId, { payments: u.payments, status: u.status });
      }
    });

    if (succeededMap.size > 0) {
      setSupplierBills(prev =>
        prev.map(bill => {
          const patch = succeededMap.get(bill.id);
          return patch ? { ...bill, ...patch } : bill;
        })
      );
      void fetchServerCashBalances();
    }

    if (errors.length > 0) {
      alert(`Sebagian pembayaran tagihan gagal disimpan:\n${errors.join('\n')}`);
      return false;
    }
    return true;
  }, [supplierBills, profile, ensureCashOutAllowed, fetchServerCashBalances]);

  const handleUpdateSupplierBillPayment = useCallback(async (
    billId: string,
    paymentId: string,
    payment: {
      date: string;
      amount: number;
      fundingSource: InstallmentFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      notes?: string;
    },
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ): Promise<boolean> => {
    const isOwnerAccount = Boolean(
      profile && (tenantInfo?.ownerUserId ? tenantInfo.ownerUserId === profile.id : (isOwnerFlag || profile.level === 'Admin'))
    );
    const canEditFinance = Boolean(
      isDemoMode || isOwnerAccount || profile?.level === 'Admin' || profile?.level === 'Office' || profile?.level === 'Kasir'
    );
    if (!canEditFinance) {
      alert('Anda tidak memiliki izin untuk mengoreksi pembayaran tagihan pemasok.');
      return false;
    }

    const targetBill = supplierBills.find(bill => bill.id === billId);
    if (!targetBill) return false;

    const oldPayment = targetBill.payments.find(p => p.id === paymentId);
    if (!oldPayment) return false;

    const effectiveAmount = targetBill.status === 'Lunas'
      ? Number(oldPayment.amount || 0)
      : Number(payment.amount || 0);
    const normalizedPayment = {
      ...payment,
      amount: effectiveAmount,
    };

    const allowed = await ensureCashOutAllowed({
      fundingSource: normalizedPayment.fundingSource,
      fundingAccountId: normalizedPayment.fundingAccountId,
      fundingAccountName: normalizedPayment.fundingAccountName,
      amount: effectiveAmount,
      txDate: normalizedPayment.date,
      previousDate: oldPayment.date,
      previousOutflow: {
        fundingSource: oldPayment.fundingSource,
        fundingAccountId: oldPayment.fundingAccountId,
        amount: oldPayment.amount,
      },
      hideBalanceAmounts: true,
    });
    if (!allowed) return false;

    const newPayments = targetBill.payments.map(p =>
      p.id === paymentId ? { ...p, ...normalizedPayment } : p
    );
    const totalPaid = newPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const nextStatus: 'Lunas' | 'Belum Lunas' = totalPaid >= targetBill.totalAmount ? 'Lunas' : 'Belum Lunas';

    const { error } = await supabase
      .from('supplier_bills')
      .update({ payments: newPayments, status: nextStatus })
      .eq('id', billId);

    if (error) {
      alert(`Gagal memperbarui riwayat pembayaran tagihan: ${error.message}`);
      return false;
    }

    setSupplierBills(prev =>
      prev.map(bill => (bill.id === billId ? { ...bill, payments: newPayments, status: nextStatus } : bill))
    );

    if (targetBill.purchaseId && targetBill.payments[0]?.id === paymentId) {
      const mappedPurchaseFunding: ExpenseFundingSource =
        normalizedPayment.fundingSource === 'Kas Laci'
          ? 'Kas Laci'
          : normalizedPayment.fundingSource === 'Kas Dipegang Owner'
          ? 'Kas Dipegang Owner'
          : 'Transfer Bank';
      const mappedAccId =
        mappedPurchaseFunding === 'Transfer Bank' ? (normalizedPayment.fundingAccountId || null) : null;
      const mappedAccName =
        mappedPurchaseFunding === 'Transfer Bank'
          ? (normalizedPayment.fundingAccountName || null)
          : mappedPurchaseFunding === 'Kas Dipegang Owner'
          ? OWNER_HOLD_ACCOUNT_NAME
          : null;

      const { error: purchaseSyncErr } = await supabase
        .from('purchases')
        .update({
          fundingSource: mappedPurchaseFunding,
          fundingAccountId: mappedAccId,
          fundingAccountName: mappedAccName,
          dpAmount: effectiveAmount,
        })
        .eq('id', targetBill.purchaseId);
      if (!purchaseSyncErr) {
        setPurchases(prev =>
          prev.map(p =>
            p.id === targetBill.purchaseId
              ? {
                  ...p,
                  fundingSource: mappedPurchaseFunding,
                  fundingAccountId: mappedAccId || undefined,
                  fundingAccountName: mappedAccName || undefined,
                  dpAmount: effectiveAmount,
                }
              : p
          )
        );
      }
    }

    const oldSourceDesc = `${oldPayment.fundingSource}${oldPayment.fundingAccountName ? ` (${oldPayment.fundingAccountName})` : ''}`;
    const newSourceDesc = `${normalizedPayment.fundingSource}${normalizedPayment.fundingAccountName ? ` (${normalizedPayment.fundingAccountName})` : ''}`;
    const cleanReason = (auditMeta?.reason || '').trim();
    const acknowledgedWarnings = (auditMeta?.warningAcknowledged || []).filter(Boolean);

    recordActivityLog({
      category: 'payment',
      action: 'supplier_bill_payment_edited',
      entityType: 'supplier_bill',
      entityId: billId,
      entityLabel: `${targetBill.supplierName} (${targetBill.invoiceNumber})`,
      summary:
        `Koreksi bayar tagihan ${targetBill.invoiceNumber} (${formatAuditRp(effectiveAmount)}): ${oldSourceDesc} [${oldPayment.date}] → ${newSourceDesc} [${normalizedPayment.date}]` +
        (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
        (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode]' : ''),
      beforeData: {
        amount: oldPayment.amount,
        date: oldPayment.date,
        fundingSource: oldPayment.fundingSource,
        fundingAccountName: oldPayment.fundingAccountName || null,
        billStatus: targetBill.status,
      },
      afterData: {
        amount: effectiveAmount,
        date: normalizedPayment.date,
        fundingSource: normalizedPayment.fundingSource,
        fundingAccountName: normalizedPayment.fundingAccountName || null,
        billStatus: nextStatus,
        ...(cleanReason ? { reason: cleanReason } : {}),
        ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
      },
    });

    if (!isDemoMode) {
      void fetchServerCashBalances();
      void fetchServerOwnerMonthlySummary(true);
    }
    return true;
  }, [
    isDemoMode,
    isOwnerFlag,
    profile,
    tenantInfo?.ownerUserId,
    supplierBills,
    ensureCashOutAllowed,
    recordActivityLog,
    fetchServerCashBalances,
    fetchServerOwnerMonthlySummary,
  ]);

  const handleDeleteSupplierBillPayment = useCallback(async (billId: string, paymentId: string) => {
    const targetBill = supplierBills.find(bill => bill.id === billId);
    if (!targetBill) return;

    const newPayments = targetBill.payments.filter(p => p.id !== paymentId);
    const totalPaid = newPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const nextStatus: 'Lunas' | 'Belum Lunas' = totalPaid >= targetBill.totalAmount ? 'Lunas' : 'Belum Lunas';

    const { error } = await supabase
      .from('supplier_bills')
      .update({ payments: newPayments, status: nextStatus })
      .eq('id', billId);

    if (error) {
      alert(`Gagal menghapus pembayaran tagihan: ${error.message}`);
      return;
    }

    setSupplierBills(prev =>
      prev.map(bill => (bill.id === billId ? { ...bill, payments: newPayments, status: nextStatus } : bill))
    );
  }, [supplierBills]);

  const handleDeleteSupplierBill = useCallback(async (billId: string) => {
    const { error } = await supabase.from('supplier_bills').delete().eq('id', billId);
    if (error) {
      alert(`Gagal menghapus tagihan pemasok: ${error.message}`);
      return;
    }
    setSupplierBills(prev => prev.filter(b => b.id !== billId));
  }, []);

  // --- Bank Installments Handlers (Synced with Debts) ---
  const handleAddBankInstallment = useCallback(async (payload: {
    debtId?: number;
    syncToDebts: boolean;
    name: string;
    installmentType?: BankInstallmentType;
    creditLimit: number;
    remainingPrincipal: number;
    tenorMonths?: number;
    startDate?: string;
    monthlyInstallment?: number;
    priorPaidCount?: number;
    dueDayOfMonth?: number;
    nextDueDate?: string;
    notes?: string;
  }) => {
    let linkedDebtId = payload.debtId;
    if (!linkedDebtId && payload.syncToDebts) {
      const { data: debtData, error: debtErr } = await supabase
        .from('debts')
        .insert({ name: payload.name, value: payload.remainingPrincipal })
        .select()
        .single();
      if (!debtErr && debtData) {
        linkedDebtId = debtData.id;
      }
    }

    const derivedDueDay =
      payload.dueDayOfMonth ||
      (payload.startDate ? Number(payload.startDate.slice(8, 10)) : undefined) ||
      (payload.nextDueDate ? Number(payload.nextDueDate.slice(8, 10)) : undefined);

    const draftInstallment: BankInstallment = {
      id: `BANK-${Date.now()}`,
      debtId: linkedDebtId,
      name: payload.name,
      installmentType: payload.installmentType || 'flexible',
      creditLimit: payload.creditLimit,
      remainingPrincipal: payload.remainingPrincipal,
      tenorMonths: payload.tenorMonths,
      startDate: payload.startDate,
      monthlyInstallment: payload.monthlyInstallment,
      priorPaidCount: payload.priorPaidCount,
      dueDayOfMonth: derivedDueDay,
      nextDueDate: payload.nextDueDate,
      notes: payload.notes,
      payments: [],
      status: payload.remainingPrincipal <= 0 ? 'Lunas' : 'Aktif',
    };
    const schedule = computeBankInstallmentSchedule(draftInstallment);
    const newInstallment: BankInstallment = {
      ...draftInstallment,
      nextDueDate: payload.nextDueDate || schedule.computedNextDueDate || undefined,
    };
    const updated = [newInstallment, ...bankInstallments];
    setBankInstallments(updated);
    await saveAppSetting('bankInstallments', updated);
  }, [bankInstallments, saveAppSetting]);

  const handleUpdateBankInstallment = useCallback(async (updatedInst: BankInstallment) => {
    let targetDebtId: number | undefined;
    const newRemaining = Math.max(0, Number(updatedInst.remainingPrincipal || 0));

    const updated = bankInstallments.map(inst => {
      if (inst.id !== updatedInst.id) return inst;
      targetDebtId = inst.debtId;
      const merged: BankInstallment = {
        ...inst,
        name: updatedInst.name,
        installmentType: updatedInst.installmentType || inst.installmentType || 'flexible',
        creditLimit: Number(updatedInst.creditLimit || 0),
        remainingPrincipal: newRemaining,
        tenorMonths: updatedInst.tenorMonths,
        startDate: updatedInst.startDate,
        monthlyInstallment: updatedInst.monthlyInstallment,
        priorPaidCount: updatedInst.priorPaidCount,
        dueDayOfMonth: updatedInst.dueDayOfMonth,
        nextDueDate: updatedInst.nextDueDate,
        notes: updatedInst.notes,
        status: newRemaining <= 0 ? ('Lunas' as const) : ('Aktif' as const),
      };
      if (merged.startDate && merged.tenorMonths && !updatedInst.nextDueDate) {
        const sched = computeBankInstallmentSchedule(merged);
        if (sched.computedNextDueDate) {
          merged.nextDueDate = sched.computedNextDueDate;
        }
      }
      return merged;
    });

    setBankInstallments(updated);
    await saveAppSetting('bankInstallments', updated);

    if (targetDebtId) {
      await supabase.from('debts').update({ name: updatedInst.name, value: newRemaining }).eq('id', targetDebtId);
    }
  }, [bankInstallments, saveAppSetting]);

  const handlePayBankInstallment = useCallback(async (
    installmentId: string,
    payment: {
      date: string;
      totalPaid: number;
      principalPaid: number;
      interestPaid: number;
      fundingSource: InstallmentFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      installmentPeriod?: string;
      installmentNumber?: number;
      nextDueDate?: string;
      notes?: string;
    }
  ): Promise<boolean> => {
    const allowed = await ensureCashOutAllowed({
      fundingSource: payment.fundingSource,
      fundingAccountId: payment.fundingAccountId,
      fundingAccountName: payment.fundingAccountName,
      amount: Number(payment.totalPaid || 0),
      hideBalanceAmounts: true,
    });
    if (!allowed) return false;

    let targetDebtId: number | undefined;
    let newRemaining = 0;

    const updated = bankInstallments.map(inst => {
      if (inst.id !== installmentId) return inst;
      targetDebtId = inst.debtId;
      newRemaining = Math.max(0, inst.remainingPrincipal - payment.principalPaid);
      const newPay = {
        id: `BPAY-${Date.now()}`,
        date: payment.date,
        totalPaid: payment.totalPaid,
        principalPaid: payment.principalPaid,
        interestPaid: payment.interestPaid,
        fundingSource: payment.fundingSource,
        fundingAccountId: payment.fundingAccountId,
        fundingAccountName: payment.fundingAccountName,
        installmentPeriod: payment.installmentPeriod,
        installmentNumber: payment.installmentNumber,
        notes: payment.notes,
        paidBy: profile?.name,
      };
      const nextInst: BankInstallment = {
        ...inst,
        remainingPrincipal: newRemaining,
        nextDueDate: payment.nextDueDate !== undefined ? payment.nextDueDate : inst.nextDueDate,
        payments: [...inst.payments, newPay],
        status: newRemaining <= 0 ? ('Lunas' as const) : ('Aktif' as const),
      };
      if (nextInst.startDate && nextInst.tenorMonths && payment.nextDueDate === undefined) {
        const sched = computeBankInstallmentSchedule(nextInst);
        nextInst.nextDueDate = sched.computedNextDueDate || undefined;
      }
      return nextInst;
    });

    setBankInstallments(updated);
    await saveAppSetting('bankInstallments', updated);

    if (targetDebtId) {
      await supabase.from('debts').update({ value: newRemaining }).eq('id', targetDebtId);
    }
    void fetchServerCashBalances();
    return true;
  }, [bankInstallments, profile, saveAppSetting, ensureCashOutAllowed, fetchServerCashBalances]);

  const handleUpdateBankInstallmentPayment = useCallback(async (
    installmentId: string,
    paymentId: string,
    payment: {
      date: string;
      totalPaid: number;
      principalPaid: number;
      interestPaid: number;
      fundingSource: InstallmentFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      installmentPeriod?: string;
      installmentNumber?: number;
      notes?: string;
    },
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ): Promise<boolean> => {
    const isOwnerAccount = Boolean(
      profile && (tenantInfo?.ownerUserId ? tenantInfo.ownerUserId === profile.id : (isOwnerFlag || profile.level === 'Admin'))
    );
    const canEditFinance = Boolean(
      isDemoMode || isOwnerAccount || profile?.level === 'Admin' || profile?.level === 'Office' || profile?.level === 'Kasir'
    );
    if (!canEditFinance) {
      alert('Anda tidak memiliki izin untuk mengoreksi pembayaran cicilan bank.');
      return false;
    }

    const targetInst = bankInstallments.find(inst => inst.id === installmentId);
    const oldPay = targetInst?.payments.find(p => p.id === paymentId);
    if (!targetInst || !oldPay) return false;

    const isSettledLoan = targetInst.status === 'Lunas';
    const normalizedPayment = isSettledLoan
      ? {
          ...payment,
          totalPaid: Number(oldPay.totalPaid || 0),
          principalPaid: Number(oldPay.principalPaid || 0),
          interestPaid: Number(oldPay.interestPaid || 0),
        }
      : payment;

    const allowed = await ensureCashOutAllowed({
      fundingSource: normalizedPayment.fundingSource,
      fundingAccountId: normalizedPayment.fundingAccountId,
      fundingAccountName: normalizedPayment.fundingAccountName,
      amount: Number(normalizedPayment.totalPaid || 0),
      txDate: normalizedPayment.date,
      previousDate: oldPay.date,
      previousOutflow: {
        fundingSource: oldPay.fundingSource,
        fundingAccountId: oldPay.fundingAccountId,
        amount: oldPay.totalPaid,
      },
      hideBalanceAmounts: true,
    });
    if (!allowed) return false;

    let targetDebtId: number | undefined;
    let newRemaining = 0;

    const updated = bankInstallments.map(inst => {
      if (inst.id !== installmentId) return inst;
      const prevPay = inst.payments.find(p => p.id === paymentId);
      if (!prevPay) return inst;
      targetDebtId = inst.debtId;
      const principalDiff = Number(normalizedPayment.principalPaid || 0) - Number(prevPay.principalPaid || 0);
      newRemaining = Math.max(0, Number(inst.remainingPrincipal || 0) - principalDiff);
      const newPayments = inst.payments.map(p =>
        p.id === paymentId ? { ...p, ...normalizedPayment } : p
      );
      const nextInst: BankInstallment = {
        ...inst,
        remainingPrincipal: newRemaining,
        payments: newPayments,
        status: isSettledLoan ? 'Lunas' : newRemaining <= 0 ? ('Lunas' as const) : ('Aktif' as const),
      };
      if (nextInst.startDate && nextInst.tenorMonths) {
        const sched = computeBankInstallmentSchedule(nextInst);
        nextInst.nextDueDate = sched.computedNextDueDate || undefined;
      }
      return nextInst;
    });

    setBankInstallments(updated);
    await saveAppSetting('bankInstallments', updated);

    if (targetDebtId) {
      await supabase.from('debts').update({ value: newRemaining }).eq('id', targetDebtId);
    }

    const oldSourceDesc = `${oldPay.fundingSource}${oldPay.fundingAccountName ? ` (${oldPay.fundingAccountName})` : ''}`;
    const newSourceDesc = `${normalizedPayment.fundingSource}${normalizedPayment.fundingAccountName ? ` (${normalizedPayment.fundingAccountName})` : ''}`;
    const cleanReason = (auditMeta?.reason || '').trim();
    const acknowledgedWarnings = (auditMeta?.warningAcknowledged || []).filter(Boolean);

    recordActivityLog({
      category: 'payment',
      action: 'bank_installment_payment_edited',
      entityType: 'bank_installment',
      entityId: installmentId,
      entityLabel: targetInst.name,
      summary:
        `Koreksi angsuran ${targetInst.name} (${formatAuditRp(normalizedPayment.totalPaid)}): ${oldSourceDesc} [${oldPay.date}] → ${newSourceDesc} [${normalizedPayment.date}]` +
        (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
        (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode]' : ''),
      beforeData: {
        totalPaid: oldPay.totalPaid,
        principalPaid: oldPay.principalPaid,
        date: oldPay.date,
        fundingSource: oldPay.fundingSource,
        fundingAccountName: oldPay.fundingAccountName || null,
      },
      afterData: {
        totalPaid: normalizedPayment.totalPaid,
        principalPaid: normalizedPayment.principalPaid,
        date: normalizedPayment.date,
        fundingSource: normalizedPayment.fundingSource,
        fundingAccountName: normalizedPayment.fundingAccountName || null,
        ...(cleanReason ? { reason: cleanReason } : {}),
        ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
      },
    });

    if (!isDemoMode) {
      void fetchServerCashBalances();
      void fetchServerOwnerMonthlySummary(true);
    }
    return true;
  }, [
    isDemoMode,
    isOwnerFlag,
    profile,
    tenantInfo?.ownerUserId,
    bankInstallments,
    saveAppSetting,
    ensureCashOutAllowed,
    recordActivityLog,
    fetchServerCashBalances,
    fetchServerOwnerMonthlySummary,
  ]);

  const handleDeleteBankInstallmentPayment = useCallback(async (installmentId: string, paymentId: string) => {
    let targetDebtId: number | undefined;
    let newRemaining = 0;

    const updated = bankInstallments.map(inst => {
      if (inst.id !== installmentId) return inst;
      const oldPay = inst.payments.find(p => p.id === paymentId);
      if (!oldPay) return inst;
      targetDebtId = inst.debtId;
      newRemaining = Math.max(0, Number(inst.remainingPrincipal || 0) + Number(oldPay.principalPaid || 0));
      const newPayments = inst.payments.filter(p => p.id !== paymentId);
      const nextInst: BankInstallment = {
        ...inst,
        remainingPrincipal: newRemaining,
        payments: newPayments,
        status: newRemaining <= 0 ? ('Lunas' as const) : ('Aktif' as const),
      };
      if (nextInst.startDate && nextInst.tenorMonths) {
        const sched = computeBankInstallmentSchedule(nextInst);
        nextInst.nextDueDate = sched.computedNextDueDate || undefined;
      }
      return nextInst;
    });

    setBankInstallments(updated);
    await saveAppSetting('bankInstallments', updated);

    if (targetDebtId) {
      await supabase.from('debts').update({ value: newRemaining }).eq('id', targetDebtId);
    }
    void fetchServerCashBalances();
  }, [bankInstallments, saveAppSetting, fetchServerCashBalances]);

  const handleDeleteBankInstallment = useCallback(async (installmentId: string) => {
    const updated = bankInstallments.filter(b => b.id !== installmentId);
    setBankInstallments(updated);
    await saveAppSetting('bankInstallments', updated);
    void fetchServerCashBalances();
  }, [bankInstallments, saveAppSetting, fetchServerCashBalances]);

  // --- Private / Non-Operational Expenses Handlers ---
  const handleAddPrivateExpense = useCallback(async (item: Omit<PrivateExpenseItem, 'id'>): Promise<boolean> => {
    const allowed = await ensureCashOutAllowed({
      fundingSource: item.fundingSource,
      fundingAccountId: item.fundingAccountId,
      fundingAccountName: item.fundingAccountName,
      amount: Number(item.amount || 0),
      hideBalanceAmounts: true,
    });
    if (!allowed) return false;

    const newItem: PrivateExpenseItem = {
      ...item,
      id: `PRIV-${Date.now()}`,
      needsReimburse: Boolean(item.needsReimburse),
      reimbursed: Boolean(item.reimbursed),
      createdBy: profile?.name,
    };
    const { error } = await supabase.from('private_expenses').insert(newItem);
    if (error) {
      alert(`Gagal menambah pengeluaran pribadi/non-operasional: ${error.message}`);
      return false;
    }
    setPrivateExpenses(prev => (prev.some(p => p.id === newItem.id) ? prev : [newItem, ...prev]));
    void fetchServerCashBalances();
    return true;
  }, [profile, ensureCashOutAllowed, fetchServerCashBalances]);

  const handleUpdatePrivateExpense = useCallback(async (
    updatedItem: PrivateExpenseItem,
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ): Promise<boolean> => {
    const isOwnerAccount = Boolean(
      profile && (tenantInfo?.ownerUserId ? tenantInfo.ownerUserId === profile.id : (isOwnerFlag || profile.level === 'Admin'))
    );
    const canEditFinance = Boolean(
      isDemoMode || isOwnerAccount || profile?.level === 'Admin' || profile?.level === 'Office' || profile?.level === 'Kasir'
    );
    if (!canEditFinance) {
      alert('Anda tidak memiliki izin untuk mengoreksi pengeluaran pribadi/non-operasional.');
      return false;
    }

    const oldItem = privateExpenses.find(p => p.id === updatedItem.id);
    const allowed = await ensureCashOutAllowed({
      fundingSource: updatedItem.fundingSource,
      fundingAccountId: updatedItem.fundingAccountId,
      fundingAccountName: updatedItem.fundingAccountName,
      amount: Number(updatedItem.amount || 0),
      txDate: updatedItem.date,
      previousDate: oldItem?.date,
      previousOutflow: oldItem
        ? {
            fundingSource: oldItem.fundingSource,
            fundingAccountId: oldItem.fundingAccountId,
            amount: oldItem.amount,
          }
        : undefined,
      hideBalanceAmounts: true,
    });
    if (!allowed) return false;

    const { error } = await supabase
      .from('private_expenses')
      .update({
        name: updatedItem.name,
        category: updatedItem.category,
        amount: updatedItem.amount,
        date: updatedItem.date,
        fundingSource: updatedItem.fundingSource,
        fundingAccountId: updatedItem.fundingAccountId || null,
        fundingAccountName: updatedItem.fundingAccountName || null,
        guestOrEvent: updatedItem.guestOrEvent || null,
        needsReimburse: Boolean(updatedItem.needsReimburse),
        reimbursed: Boolean(updatedItem.reimbursed),
        notes: updatedItem.notes || null,
      })
      .eq('id', updatedItem.id);
    if (error) {
      alert(`Gagal memperbarui pengeluaran pribadi/non-operasional: ${error.message}`);
      return false;
    }
    setPrivateExpenses(prev => prev.map(p => (p.id === updatedItem.id ? { ...p, ...updatedItem } : p)));

    if (oldItem) {
      const oldSourceDesc = `${oldItem.fundingSource}${oldItem.fundingAccountName ? ` (${oldItem.fundingAccountName})` : ''}`;
      const newSourceDesc = `${updatedItem.fundingSource}${updatedItem.fundingAccountName ? ` (${updatedItem.fundingAccountName})` : ''}`;
      const cleanReason = (auditMeta?.reason || '').trim();
      const acknowledgedWarnings = (auditMeta?.warningAcknowledged || []).filter(Boolean);

      recordActivityLog({
        category: 'payment',
        action: 'private_expense_edited',
        entityType: 'private_expense',
        entityId: updatedItem.id,
        entityLabel: updatedItem.name,
        summary:
          `Koreksi pengeluaran pribadi "${updatedItem.name}" (${formatAuditRp(updatedItem.amount)}): ${oldSourceDesc} [${oldItem.date}] → ${newSourceDesc} [${updatedItem.date}]` +
          (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
          (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode]' : ''),
        beforeData: {
          amount: oldItem.amount,
          date: oldItem.date,
          fundingSource: oldItem.fundingSource,
          fundingAccountName: oldItem.fundingAccountName || null,
        },
        afterData: {
          amount: updatedItem.amount,
          date: updatedItem.date,
          fundingSource: updatedItem.fundingSource,
          fundingAccountName: updatedItem.fundingAccountName || null,
          ...(cleanReason ? { reason: cleanReason } : {}),
          ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
        },
      });
    }

    if (!isDemoMode) {
      void fetchServerCashBalances();
      void fetchServerOwnerMonthlySummary(true);
    }
    return true;
  }, [
    isDemoMode,
    isOwnerFlag,
    profile,
    tenantInfo?.ownerUserId,
    privateExpenses,
    ensureCashOutAllowed,
    recordActivityLog,
    fetchServerCashBalances,
    fetchServerOwnerMonthlySummary,
  ]);

  const handleToggleReimbursePrivateExpense = useCallback(async (id: string) => {
    const target = privateExpenses.find(p => p.id === id);
    if (!target) return;
    const nextReimbursed = !target.reimbursed;
    const { error } = await supabase
      .from('private_expenses')
      .update({ reimbursed: nextReimbursed })
      .eq('id', id);
    if (error) {
      alert(`Gagal memperbarui status reimburse: ${error.message}`);
      return;
    }
    setPrivateExpenses(prev => prev.map(p => (p.id === id ? { ...p, reimbursed: nextReimbursed } : p)));
  }, [privateExpenses]);

  const handleDeletePrivateExpense = useCallback(async (id: string) => {
    const { error } = await supabase.from('private_expenses').delete().eq('id', id);
    if (error) {
      alert(`Gagal menghapus pengeluaran pribadi/non-operasional: ${error.message}`);
      return;
    }
    setPrivateExpenses(prev => prev.filter(p => p.id !== id));
    void fetchServerCashBalances();
  }, [fetchServerCashBalances]);

  // --- Mutasi Antar Akun & Rekonsiliasi Saldo ---
  const handleAddCashTransfer = useCallback(async (payload: Omit<CashTransferRecord, 'id' | 'timestamp' | 'createdBy'>): Promise<boolean> => {
    if ((payload.transferType === 'Pindah Akun' || payload.transferType === 'Tarik Owner') && payload.fromAccountId) {
      const allowed = await ensureTransferOutAllowed(payload.fromAccountId, Number(payload.amount || 0), payload.fromAccountName);
      if (!allowed) return false;
    }
    const newTransfer: CashTransferRecord = {
      ...payload,
      id: `TRF-${Date.now()}`,
      timestamp: new Date().toISOString(),
      createdBy: profile?.name,
    };
    const { error } = await supabase.from('cash_transfers').insert(newTransfer);
    if (error) {
      alert(`Gagal mencatat mutasi dana: ${error.message}`);
      return false;
    }
    setCashTransfers(prev => (prev.some(t => t.id === newTransfer.id) ? prev : [newTransfer, ...prev]));
    void fetchServerCashBalances();
    serverOwnerSummaryCacheRef.current.clear();
    alert('Mutasi dana berhasil dicatat.');
    return true;
  }, [profile, ensureTransferOutAllowed, fetchServerCashBalances]);

  const handleUpdateCashTransfer = useCallback(async (
    transferId: string,
    payload: Omit<CashTransferRecord, 'id' | 'timestamp' | 'createdBy'>,
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ): Promise<boolean> => {
    const isOwnerAccount = Boolean(
      profile && (tenantInfo?.ownerUserId ? tenantInfo.ownerUserId === profile.id : (isOwnerFlag || profile.level === 'Admin'))
    );
    const canEditFinance = Boolean(
      isDemoMode || isOwnerAccount || profile?.level === 'Admin' || profile?.level === 'Office' || profile?.level === 'Kasir'
    );
    if (!canEditFinance) {
      alert('Anda tidak memiliki izin untuk mengubah catatan mutasi dana.');
      return false;
    }

    const oldTransfer = cashTransfers.find(t => t.id === transferId);
    if (!oldTransfer) {
      alert('Data mutasi dana tidak ditemukan.');
      return false;
    }

    const linkedOwnerTx = ownerTransactions.find(tx => tx.linkedTransferId === transferId);
    const effectiveType = linkedOwnerTx ? 'Tarik Owner' : payload.transferType;
    const effectiveAmount = linkedOwnerTx ? Number(oldTransfer.amount || 0) : Number(payload.amount || 0);
    const effectiveFee = effectiveType === 'Pindah Akun' ? Math.max(0, Number(payload.adminFee || 0)) : 0;
    const effectiveNetAmount = effectiveType === 'Pindah Akun' ? Math.max(0, effectiveAmount - effectiveFee) : effectiveAmount;

    if (effectiveAmount <= 0) {
      alert('Nominal mutasi harus lebih dari Rp 0.');
      return false;
    }
    if (effectiveType === 'Pindah Akun') {
      if (!payload.fromAccountId || !payload.toAccountId) {
        alert('Pilih akun asal dan akun tujuan.');
        return false;
      }
      if (payload.fromAccountId === payload.toAccountId) {
        alert('Akun asal dan akun tujuan tidak boleh sama.');
        return false;
      }
      if (effectiveFee >= effectiveAmount) {
        alert('Biaya admin/potongan harus lebih kecil dari nominal.');
        return false;
      }
    } else if (effectiveType === 'Suntik Modal' && !payload.toAccountId) {
      alert('Pilih akun tujuan yang menerima modal.');
      return false;
    } else if (effectiveType === 'Tarik Owner' && !payload.fromAccountId) {
      alert('Pilih akun sumber dana yang ditarik.');
      return false;
    }

    const resolveAccountAsOutflow = (accId?: string, accName?: string): { fundingSource: ExpenseFundingSource; fundingAccountId?: string; fundingAccountName?: string } => {
      if (!accId || cashMethodIds.has(accId) || accId === 'cash-drawer') {
        return { fundingSource: 'Kas Laci', fundingAccountName: 'Kas Laci' };
      }
      if (accId === OWNER_HOLD_ACCOUNT_ID) {
        return { fundingSource: 'Kas Dipegang Owner', fundingAccountId: OWNER_HOLD_ACCOUNT_ID, fundingAccountName: OWNER_HOLD_ACCOUNT_NAME };
      }
      return { fundingSource: 'Transfer Bank', fundingAccountId: accId, fundingAccountName: accName };
    };

    const nextFromId = effectiveType !== 'Suntik Modal' ? payload.fromAccountId : undefined;
    const nextFromName = effectiveType !== 'Suntik Modal' ? payload.fromAccountName : undefined;
    const nextToId = effectiveType !== 'Tarik Owner' ? payload.toAccountId : undefined;
    const nextToName = effectiveType !== 'Tarik Owner' ? payload.toAccountName : (oldTransfer.toAccountName || ownerFinanceConfig.ownerName || 'Owner');
    const cleanNotes = (payload.notes || '').trim() || undefined;

    const freshServer = isDemoMode ? null : await fetchServerCashBalances();
    const cashSnapshot = mergeServerCashSnapshot(clientStoreCashSnapshotRef.current, freshServer ?? serverCashBalances);
    const transferBalanceCheck = validateCashTransferEditBalanceImpact({
      snapshot: cashSnapshot,
      oldTransfer,
      nextTransfer: {
        date: payload.date,
        transferType: effectiveType,
        fromAccountId: nextFromId,
        fromAccountName: nextFromName,
        toAccountId: nextToId,
        toAccountName: nextToName,
        amount: effectiveAmount,
        adminFee: effectiveFee > 0 ? effectiveFee : undefined,
        netAmount: effectiveNetAmount,
      },
      paymentMethods,
      cashMethodIds,
      cashDrawerState,
      accountBalancesMeta,
    });
    if (!transferBalanceCheck.ok) {
      alert(transferBalanceCheck.message || 'Saldo akun tidak mencukupi untuk koreksi mutasi ini.');
      return false;
    }

    const { error } = await supabase
      .from('cash_transfers')
      .update({
        date: payload.date,
        transferType: effectiveType,
        fromAccountId: nextFromId || null,
        fromAccountName: nextFromName || null,
        toAccountId: nextToId || null,
        toAccountName: nextToName || null,
        amount: effectiveAmount,
        adminFee: effectiveFee > 0 ? effectiveFee : null,
        netAmount: effectiveNetAmount,
        notes: cleanNotes || null,
      })
      .eq('id', transferId);

    if (error) {
      alert(`Gagal memperbarui catatan mutasi dana: ${error.message}`);
      return false;
    }

    setCashTransfers(prev =>
      prev.map(t =>
        t.id === transferId
          ? {
              ...t,
              date: payload.date,
              transferType: effectiveType,
              fromAccountId: nextFromId,
              fromAccountName: nextFromName,
              toAccountId: nextToId,
              toAccountName: nextToName,
              amount: effectiveAmount,
              adminFee: effectiveFee > 0 ? effectiveFee : undefined,
              netAmount: effectiveNetAmount,
              notes: cleanNotes,
            }
          : t
      )
    );

    if (linkedOwnerTx) {
      const mappedOwnerSource = resolveAccountAsOutflow(nextFromId, nextFromName);
      const { error: txErr } = await supabase
        .from('owner_transactions')
        .update({
          date: payload.date,
          fundingSource: mappedOwnerSource.fundingSource,
          fundingAccountId: nextFromId || null,
          fundingAccountName: nextFromName || null,
          notes: cleanNotes || null,
        })
        .eq('id', linkedOwnerTx.id);
      if (!txErr) {
        setOwnerTransactions(prev =>
          prev.map(tx =>
            tx.id === linkedOwnerTx.id
              ? {
                  ...tx,
                  date: payload.date,
                  fundingSource: mappedOwnerSource.fundingSource,
                  fundingAccountId: nextFromId,
                  fundingAccountName: nextFromName,
                  notes: cleanNotes,
                }
              : tx
          )
        );
      }
    }

    const oldRoute = `${oldTransfer.transferType}: ${oldTransfer.fromAccountName || '-'} → ${oldTransfer.toAccountName || '-'}`;
    const newRoute = `${effectiveType}: ${nextFromName || '-'} → ${nextToName || '-'}`;
    const cleanReason = (auditMeta?.reason || '').trim();
    const acknowledgedWarnings = (auditMeta?.warningAcknowledged || []).filter(Boolean);

    recordActivityLog({
      category: 'payment',
      action: 'cash_transfer_edited',
      entityType: 'cash_transfer',
      entityId: transferId,
      entityLabel: effectiveType,
      summary:
        `Koreksi mutasi kas (${formatAuditRp(effectiveAmount)}): ${oldRoute} [${oldTransfer.date}] → ${newRoute} [${payload.date}]` +
        (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
        (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode/Saldo]' : ''),
      beforeData: {
        transferType: oldTransfer.transferType,
        date: oldTransfer.date,
        fromAccountName: oldTransfer.fromAccountName || null,
        toAccountName: oldTransfer.toAccountName || null,
        amount: oldTransfer.amount,
        adminFee: oldTransfer.adminFee || 0,
      },
      afterData: {
        transferType: effectiveType,
        date: payload.date,
        fromAccountName: nextFromName || null,
        toAccountName: nextToName || null,
        amount: effectiveAmount,
        adminFee: effectiveFee,
        ...(cleanReason ? { reason: cleanReason } : {}),
        ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
      },
    });

    serverOwnerSummaryCacheRef.current.clear();
    if (!isDemoMode) {
      void fetchServerCashBalances();
      void fetchServerOwnerMonthlySummary(true);
    }
    return true;
  }, [
    isDemoMode,
    isOwnerFlag,
    profile,
    tenantInfo?.ownerUserId,
    cashTransfers,
    ownerTransactions,
    paymentMethods,
    cashMethodIds,
    cashDrawerState,
    accountBalancesMeta,
    serverCashBalances,
    ownerFinanceConfig.ownerName,
    recordActivityLog,
    fetchServerCashBalances,
    fetchServerOwnerMonthlySummary,
  ]);

  const handleDeleteCashTransfer = useCallback(async (id: string) => {
    const { error } = await supabase.from('cash_transfers').delete().eq('id', id);
    if (error) {
      alert(`Gagal menghapus mutasi dana: ${error.message}`);
      return;
    }
    setCashTransfers(prev => prev.filter(t => t.id !== id));

    if (ownerTransactions.some(tx => tx.linkedTransferId === id)) {
      const { error: txDelErr } = await supabase
        .from('owner_transactions')
        .delete()
        .eq('linkedTransferId', id);
      if (txDelErr) {
        alert(`Mutasi dihapus, tapi gagal menghapus transaksi owner terkait: ${txDelErr.message}`);
        return;
      }
      setOwnerTransactions(prev => prev.filter(tx => tx.linkedTransferId !== id));
    }
    void fetchServerCashBalances();
    serverOwnerSummaryCacheRef.current.clear();
  }, [ownerTransactions, fetchServerCashBalances]);

  const handleSaveAccountBalanceMeta = useCallback(async (methodId: string, meta: AccountBalanceMeta) => {
    const nextMeta: AccountBalanceMeta = {
      ...meta,
      lastRealCheckedBy: meta.lastRealBalance !== undefined ? (profile?.name || meta.lastRealCheckedBy) : meta.lastRealCheckedBy,
    };
    const updated = {
      ...accountBalancesMeta,
      [methodId]: nextMeta,
    };
    setAccountBalancesMeta(updated);
    const ok = await saveAppSetting('accountBalancesMeta', updated);
    if (ok) {
      void fetchServerCashBalances();
      alert('Saldo awal & rekonsiliasi saldo real berhasil disimpan.');
    }
  }, [accountBalancesMeta, profile, saveAppSetting, fetchServerCashBalances]);

  // --- Keuangan Owner (Paket 1) ---
  const handleSaveOwnerFinanceConfig = useCallback(async (nextConfig: OwnerFinanceConfig) => {
    setOwnerFinanceConfig(nextConfig);
    const ok = await saveAppSetting('ownerFinanceConfig', nextConfig);
    if (ok) {
      alert('Pengaturan Owner Dashboard berhasil disimpan.');
    }
  }, [saveAppSetting]);

  const handlePayOwnerSalary = useCallback(async (payload: {
    month: string;
    date: string;
    amount: number;
    fundingSource: ExpenseFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    notes?: string;
  }): Promise<boolean> => {
    const allowed = await ensureCashOutAllowed({
      fundingSource: payload.fundingSource,
      fundingAccountId: payload.fundingAccountId,
      fundingAccountName: payload.fundingAccountName,
      amount: Number(payload.amount || 0),
    });
    if (!allowed) return false;

    const txId = `OWN-${Date.now()}`;
    const [yr, mo] = payload.month.split('-').map(Number);
    const monthLabel = yr && mo
      ? new Date(Date.UTC(yr, mo - 1, 15)).toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })
      : payload.month;

    const expenseInsert = {
      name: `Gaji Owner (${monthLabel})`,
      category: 'Gaji Owner',
      amount: payload.amount,
      date: payload.date,
    };

    const { data: expData, error: expErr } = await supabase
      .from('expenses')
      .insert(expenseInsert)
      .select()
      .single();

    if (expErr || !expData) {
      alert(`Gagal mencatat Gaji Owner ke Pengeluaran Operasional: ${expErr?.message || 'Unknown error'}`);
      return false;
    }

    await upsertExpenseMetadataRow(expData.id, {
      fundingSource: payload.fundingSource,
      fundingAccountId: payload.fundingAccountId,
      fundingAccountName: payload.fundingAccountName,
      ownerTxId: txId,
      notes: payload.notes || `Gaji Bulanan Owner ${monthLabel}`,
      createdBy: profile?.name,
    });

    const newTx: OwnerTransaction = {
      id: txId,
      type: 'salary_paid',
      month: payload.month,
      date: payload.date,
      amount: payload.amount,
      fundingSource: payload.fundingSource,
      fundingAccountId: payload.fundingAccountId,
      fundingAccountName: payload.fundingAccountName,
      linkedExpenseId: expData.id,
      notes: payload.notes,
      createdBy: profile?.name,
      createdAt: new Date().toISOString(),
    };

    const { error: txErr } = await supabase.from('owner_transactions').insert(newTx);
    if (txErr) {
      alert(`Pengeluaran tercatat, tapi gagal menyimpan transaksi Gaji Owner: ${txErr.message}`);
      return false;
    }
    setOwnerTransactions(prev => (prev.some(t => t.id === newTx.id) ? prev : [newTx, ...prev]));
    void fetchServerCashBalances();
    void fetchServerOwnerMonthlySummary(true);
    alert('Gaji Owner berhasil dibayarkan & otomatis tercatat di Pengeluaran Operasional.');
    return true;
  }, [profile, upsertExpenseMetadataRow, ensureCashOutAllowed, fetchServerCashBalances, fetchServerOwnerMonthlySummary]);

  const handleAccrueOwnerSalary = useCallback(async (payload: {
    month: string;
    date: string;
    amount: number;
    notes?: string;
  }): Promise<boolean> => {
    const newTx: OwnerTransaction = {
      id: `OWN-ACC-${Date.now()}`,
      type: 'salary_accrual',
      month: payload.month,
      date: payload.date,
      amount: payload.amount,
      notes: payload.notes,
      createdBy: profile?.name,
      createdAt: new Date().toISOString(),
    };
    const { error } = await supabase.from('owner_transactions').insert(newTx);
    if (error) {
      alert(`Gagal mencatat gaji terhutang Owner: ${error.message}`);
      return false;
    }
    setOwnerTransactions(prev => (prev.some(t => t.id === newTx.id) ? prev : [newTx, ...prev]));
    void fetchServerOwnerMonthlySummary(true);
    alert('Gaji terhutang Owner berhasil dicatat (saldo kas toko tidak dipotong sampai Anda melunasinya).');
    return true;
  }, [profile, fetchServerOwnerMonthlySummary]);

  const handleDeleteOwnerTransaction = useCallback(async (txId: string) => {
    const target = ownerTransactions.find(t => t.id === txId);
    if (!target) return;

    if (target.linkedExpenseId) {
      const { error } = await supabase.from('expenses').delete().eq('id', target.linkedExpenseId);
      if (error) {
        alert(`Gagal menghapus pengeluaran terkait di Pengeluaran Operasional: ${error.message}`);
        return;
      }
      if (expenseMetadata[target.linkedExpenseId]) {
        await deleteExpenseMetadataRow(target.linkedExpenseId);
      }
    }

    if (target.linkedTransferId) {
      const { error: trfDelErr } = await supabase.from('cash_transfers').delete().eq('id', target.linkedTransferId);
      if (trfDelErr) {
        alert(`Gagal menghapus mutasi Arus Kas terkait: ${trfDelErr.message}`);
        return;
      }
      setCashTransfers(prev => prev.filter(t => t.id !== target.linkedTransferId));
    }

    const { error: txDelErr } = await supabase.from('owner_transactions').delete().eq('id', txId);
    if (txDelErr) {
      alert(`Gagal menghapus transaksi owner: ${txDelErr.message}`);
      return;
    }
    setOwnerTransactions(prev => prev.filter(t => t.id !== txId));
    void fetchServerCashBalances();
    void fetchServerOwnerMonthlySummary(true);
  }, [ownerTransactions, expenseMetadata, deleteExpenseMetadataRow, fetchServerCashBalances, fetchServerOwnerMonthlySummary]);

  const handleUpdateOwnerTransaction = useCallback(async (
    txId: string,
    payload: {
      date: string;
      fundingSource?: ExpenseFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      notes?: string;
    },
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ): Promise<boolean> => {
    const isOwnerAccount = Boolean(
      profile && (tenantInfo?.ownerUserId ? tenantInfo.ownerUserId === profile.id : (isOwnerFlag || profile.level === 'Admin'))
    );
    const canEditFinance = Boolean(
      isDemoMode || isOwnerAccount || profile?.level === 'Admin' || profile?.level === 'Office' || profile?.level === 'Kasir'
    );
    if (!canEditFinance) {
      alert('Anda tidak memiliki izin untuk mengoreksi transaksi Owner.');
      return false;
    }

    const targetTx = ownerTransactions.find(t => t.id === txId);
    if (!targetTx) {
      alert('Data transaksi Owner tidak ditemukan.');
      return false;
    }

    const resolvedDate = (payload.date || '').trim();
    if (!resolvedDate) {
      alert('Tanggal transaksi harus diisi.');
      return false;
    }

    const cleanNotes = (payload.notes || '').trim() || undefined;
    const cleanReason = (auditMeta?.reason || '').trim();
    const acknowledgedWarnings = (auditMeta?.warningAcknowledged || []).filter(Boolean);
    const lockedAmount = Number(targetTx.amount || 0);

    const isTransferLinked = Boolean(targetTx.linkedTransferId) || targetTx.type === 'bonus_payout' || targetTx.type === 'prive';
    const isExpenseLinked = Boolean(targetTx.linkedExpenseId);

    if (isTransferLinked) {
      const nextFunding: ExpenseFundingSource = payload.fundingSource || targetTx.fundingSource || 'Transfer Bank';
      const primaryCashMethod = paymentMethods.find(m => m.type === 'Tunai');
      let fromAccountId: string | undefined;
      let fromAccountName: string;

      if (nextFunding === 'Kas Laci') {
        fromAccountId = primaryCashMethod?.id || 'cash-default';
        fromAccountName = primaryCashMethod?.name || 'Kas Laci';
      } else if (nextFunding === 'Kas Dipegang Owner') {
        fromAccountId = OWNER_HOLD_ACCOUNT_ID;
        fromAccountName = OWNER_HOLD_ACCOUNT_NAME;
      } else {
        fromAccountId = payload.fundingAccountId || undefined;
        fromAccountName = payload.fundingAccountName || 'Rekening Usaha';
        if (!fromAccountId) {
          alert('Pilih rekening tujuan/sumber Transfer Bank terlebih dahulu.');
          return false;
        }
      }

      const prevFunding: ExpenseFundingSource = targetTx.fundingSource || 'Kas Laci';
      const prevAccId =
        prevFunding === 'Transfer Bank'
          ? targetTx.fundingAccountId
          : prevFunding === 'Kas Dipegang Owner'
          ? OWNER_HOLD_ACCOUNT_ID
          : undefined;

      const allowed = await ensureCashOutAllowed({
        fundingSource: nextFunding,
        fundingAccountId: nextFunding === 'Transfer Bank' ? fromAccountId : nextFunding === 'Kas Dipegang Owner' ? OWNER_HOLD_ACCOUNT_ID : undefined,
        fundingAccountName: fromAccountName,
        amount: lockedAmount,
        txDate: resolvedDate,
        previousDate: targetTx.date,
        previousOutflow: {
          fundingSource: prevFunding,
          fundingAccountId: prevAccId,
          amount: lockedAmount,
        },
      });
      if (!allowed) return false;

      const oldTransfer = targetTx.linkedTransferId
        ? cashTransfers.find(t => t.id === targetTx.linkedTransferId)
        : undefined;
      const transferNotes =
        targetTx.type === 'prive'
          ? (cleanNotes ? (cleanNotes.startsWith('Prive Darurat:') ? cleanNotes : `Prive Darurat: ${cleanNotes}`) : `Penarikan Prive Darurat Owner (${targetTx.month})`)
          : (cleanNotes || `Pencairan Bonus Owner (${targetTx.month})`);

      if (targetTx.linkedTransferId) {
        const { error: trfErr } = await supabase
          .from('cash_transfers')
          .update({
            date: resolvedDate,
            fromAccountId: fromAccountId || null,
            fromAccountName: fromAccountName || null,
            notes: transferNotes,
          })
          .eq('id', targetTx.linkedTransferId);
        if (trfErr) {
          alert(`Gagal menyinkronkan mutasi Tarik Owner di Arus Kas: ${trfErr.message}`);
          return false;
        }
      }

      const { error: txErr } = await supabase
        .from('owner_transactions')
        .update({
          date: resolvedDate,
          fundingSource: nextFunding,
          fundingAccountId: fromAccountId || null,
          fundingAccountName: fromAccountName || null,
          notes: cleanNotes || null,
        })
        .eq('id', txId);

      if (txErr) {
        if (targetTx.linkedTransferId && oldTransfer) {
          await supabase
            .from('cash_transfers')
            .update({
              date: oldTransfer.date,
              fromAccountId: oldTransfer.fromAccountId || null,
              fromAccountName: oldTransfer.fromAccountName || null,
              notes: oldTransfer.notes || null,
            })
            .eq('id', targetTx.linkedTransferId);
        }
        alert(`Gagal memperbarui transaksi Owner: ${txErr.message}`);
        return false;
      }

      if (targetTx.linkedTransferId) {
        setCashTransfers(prev =>
          prev.map(t =>
            t.id === targetTx.linkedTransferId
              ? {
                  ...t,
                  date: resolvedDate,
                  fromAccountId,
                  fromAccountName,
                  notes: transferNotes,
                }
              : t
          )
        );
      }
      setOwnerTransactions(prev =>
        prev.map(tx =>
          tx.id === txId
            ? {
                ...tx,
                date: resolvedDate,
                fundingSource: nextFunding,
                fundingAccountId: fromAccountId,
                fundingAccountName: fromAccountName,
                notes: cleanNotes,
              }
            : tx
        )
      );

      const oldDesc = `${prevFunding}${targetTx.fundingAccountName ? ` (${targetTx.fundingAccountName})` : ''}`;
      const newDesc = `${nextFunding}${fromAccountName ? ` (${fromAccountName})` : ''}`;
      recordActivityLog({
        category: 'payment',
        action: 'owner_transaction_edited',
        entityType: 'owner_transaction',
        entityId: txId,
        entityLabel: targetTx.type === 'prive' ? 'Prive Darurat' : 'Pencairan Bonus Owner',
        summary:
          `Koreksi ${targetTx.type === 'prive' ? 'Prive Darurat' : 'Bonus Owner'} (${formatAuditRp(lockedAmount)}): ${oldDesc} [${targetTx.date}] → ${newDesc} [${resolvedDate}]` +
          (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
          (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode]' : ''),
        beforeData: {
          type: targetTx.type,
          date: targetTx.date,
          amount: lockedAmount,
          fundingSource: prevFunding,
          fundingAccountName: targetTx.fundingAccountName || null,
        },
        afterData: {
          type: targetTx.type,
          date: resolvedDate,
          amount: lockedAmount,
          fundingSource: nextFunding,
          fundingAccountName: fromAccountName || null,
          ...(cleanReason ? { reason: cleanReason } : {}),
          ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
        },
      });
    } else if (isExpenseLinked && targetTx.linkedExpenseId) {
      const nextFunding: ExpenseFundingSource = payload.fundingSource || targetTx.fundingSource || 'Transfer Bank';
      const usedAccountId =
        nextFunding === 'Kas Dipegang Owner'
          ? OWNER_HOLD_ACCOUNT_ID
          : nextFunding === 'Kas Laci'
          ? undefined
          : payload.fundingAccountId || undefined;
      const usedAccountName =
        nextFunding === 'Kas Dipegang Owner'
          ? OWNER_HOLD_ACCOUNT_NAME
          : nextFunding === 'Kas Laci'
          ? 'Kas Laci'
          : payload.fundingAccountName || 'Rekening Usaha';

      if (nextFunding === 'Transfer Bank' && !usedAccountId) {
        alert('Pilih rekening Transfer Bank terlebih dahulu.');
        return false;
      }

      const existingMeta = expenseMetadata[targetTx.linkedExpenseId];
      const prevFunding: ExpenseFundingSource = existingMeta?.fundingSource || targetTx.fundingSource || 'Kas Laci';
      const prevAccId =
        prevFunding === 'Transfer Bank'
          ? (existingMeta?.fundingAccountId ?? targetTx.fundingAccountId)
          : prevFunding === 'Kas Dipegang Owner'
          ? OWNER_HOLD_ACCOUNT_ID
          : undefined;

      const allowed = await ensureCashOutAllowed({
        fundingSource: nextFunding,
        fundingAccountId: usedAccountId,
        fundingAccountName: usedAccountName,
        amount: lockedAmount,
        txDate: resolvedDate,
        previousDate: targetTx.date,
        previousOutflow: {
          fundingSource: prevFunding,
          fundingAccountId: prevAccId,
          amount: lockedAmount,
        },
      });
      if (!allowed) return false;

      const { error: expErr } = await supabase
        .from('expenses')
        .update({ date: resolvedDate })
        .eq('id', targetTx.linkedExpenseId);
      if (expErr) {
        alert(`Gagal menyinkronkan tanggal ke Pengeluaran Operasional: ${expErr.message}`);
        return false;
      }

      await upsertExpenseMetadataRow(targetTx.linkedExpenseId, {
        ...existingMeta,
        fundingSource: nextFunding,
        fundingAccountId: usedAccountId,
        fundingAccountName: usedAccountName,
        ownerTxId: txId,
        notes: cleanNotes ?? existingMeta?.notes,
        createdBy: existingMeta?.createdBy || profile?.name,
      });

      const { error: txErr } = await supabase
        .from('owner_transactions')
        .update({
          date: resolvedDate,
          fundingSource: nextFunding,
          fundingAccountId: usedAccountId || null,
          fundingAccountName: usedAccountName || null,
          notes: cleanNotes || null,
        })
        .eq('id', txId);

      if (txErr) {
        alert(`Pengeluaran terupdate, tapi gagal memperbarui transaksi Owner: ${txErr.message}`);
        return false;
      }

      setExpenses(prev =>
        prev.map(item => (item.id === targetTx.linkedExpenseId ? { ...item, date: resolvedDate } : item))
      );
      setOwnerTransactions(prev =>
        prev.map(tx =>
          tx.id === txId
            ? {
                ...tx,
                date: resolvedDate,
                fundingSource: nextFunding,
                fundingAccountId: usedAccountId,
                fundingAccountName: usedAccountName,
                notes: cleanNotes,
              }
            : tx
        )
      );

      const oldDesc = `${prevFunding}${targetTx.fundingAccountName ? ` (${targetTx.fundingAccountName})` : ''}`;
      const newDesc = `${nextFunding}${usedAccountName ? ` (${usedAccountName})` : ''}`;
      recordActivityLog({
        category: 'payment',
        action: 'owner_transaction_edited',
        entityType: 'owner_transaction',
        entityId: txId,
        entityLabel: targetTx.type === 'salary_paid' ? 'Gaji Owner' : 'Pemakaian Pos Alokasi',
        summary:
          `Koreksi ${targetTx.type === 'salary_paid' ? 'Gaji Owner' : 'Pemakaian Pos'} (${formatAuditRp(lockedAmount)}): ${oldDesc} [${targetTx.date}] → ${newDesc} [${resolvedDate}]` +
          (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
          (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode]' : ''),
        beforeData: {
          type: targetTx.type,
          date: targetTx.date,
          amount: lockedAmount,
          fundingSource: prevFunding,
          fundingAccountName: targetTx.fundingAccountName || null,
        },
        afterData: {
          type: targetTx.type,
          date: resolvedDate,
          amount: lockedAmount,
          fundingSource: nextFunding,
          fundingAccountName: usedAccountName || null,
          ...(cleanReason ? { reason: cleanReason } : {}),
          ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
        },
      });
    } else {
      // Transaksi non-kas (salary_accrual / reserve_usage tanpa linkedExpenseId): hanya tanggal & catatan
      const { error: txErr } = await supabase
        .from('owner_transactions')
        .update({
          date: resolvedDate,
          notes: cleanNotes || null,
        })
        .eq('id', txId);

      if (txErr) {
        alert(`Gagal memperbarui catatan transaksi Owner: ${txErr.message}`);
        return false;
      }

      setOwnerTransactions(prev =>
        prev.map(tx => (tx.id === txId ? { ...tx, date: resolvedDate, notes: cleanNotes } : tx))
      );

      recordActivityLog({
        category: 'payment',
        action: 'owner_transaction_edited',
        entityType: 'owner_transaction',
        entityId: txId,
        entityLabel: targetTx.type === 'salary_accrual' ? 'Gaji Terhutang Owner' : 'Pemakaian Pos (Non-Kas)',
        summary:
          `Koreksi catatan ${targetTx.type === 'salary_accrual' ? 'Gaji Terhutang' : 'Pemakaian Pos Non-Kas'} (${formatAuditRp(lockedAmount)}): [${targetTx.date}] → [${resolvedDate}]` +
          (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
          (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode]' : ''),
        beforeData: { type: targetTx.type, date: targetTx.date, notes: targetTx.notes || null },
        afterData: {
          type: targetTx.type,
          date: resolvedDate,
          notes: cleanNotes || null,
          ...(cleanReason ? { reason: cleanReason } : {}),
          ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
        },
      });
    }

    serverOwnerSummaryCacheRef.current.clear();
    if (!isDemoMode) {
      void fetchServerCashBalances();
      void fetchServerOwnerMonthlySummary(true);
    }
    return true;
  }, [
    isDemoMode,
    isOwnerFlag,
    profile,
    tenantInfo?.ownerUserId,
    ownerTransactions,
    cashTransfers,
    expenseMetadata,
    paymentMethods,
    ensureCashOutAllowed,
    upsertExpenseMetadataRow,
    recordActivityLog,
    fetchServerCashBalances,
    fetchServerOwnerMonthlySummary,
  ]);

  // --- Keuangan Owner (Paket 2: Tutup Buku, Bonus, Pemakaian Pos) ---
  const handleCloseOwnerMonth = useCallback(async (
    closing: Omit<OwnerMonthlyClosing, 'id' | 'closedAt' | 'closedBy'>
  ): Promise<boolean> => {
    if (ownerMonthlyClosings.some(c => c.month === closing.month)) {
      alert(`Bulan ${closing.month} sudah berstatus Tutup Buku. Buka kembali tutup buku bulan tersebut jika ingin menghitung ulang.`);
      return false;
    }

    const newClosing: OwnerMonthlyClosing = {
      ...closing,
      id: `CLS-${Date.now()}`,
      closedAt: new Date().toISOString(),
      closedBy: profile?.name,
    };

    const updated = [newClosing, ...ownerMonthlyClosings].sort((a, b) => b.month.localeCompare(a.month));
    setOwnerMonthlyClosings(updated);
    const ok = await saveAppSetting('ownerMonthlyClosings', updated);
    if (ok) {
      alert(`Tutup Buku periode ${closing.month} berhasil dikunci & saldo 4 pos alokasi telah diperbarui.`);
    }
    return ok;
  }, [ownerMonthlyClosings, profile, saveAppSetting]);

  const handleDeleteOwnerMonthlyClosing = useCallback(async (closingId: string) => {
    const updated = ownerMonthlyClosings.filter(c => c.id !== closingId);
    setOwnerMonthlyClosings(updated);
    await saveAppSetting('ownerMonthlyClosings', updated);
  }, [ownerMonthlyClosings, saveAppSetting]);

  const handlePayoutOwnerBonus = useCallback(async (payload: {
    month: string;
    date: string;
    amount: number;
    fundingSource: ExpenseFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    notes?: string;
  }): Promise<boolean> => {
    const allowed = await ensureCashOutAllowed({
      fundingSource: payload.fundingSource,
      fundingAccountId: payload.fundingAccountId,
      fundingAccountName: payload.fundingAccountName,
      amount: Number(payload.amount || 0),
    });
    if (!allowed) return false;

    const primaryCashMethod = paymentMethods.find(m => m.type === 'Tunai');
    let fromAccountId: string | undefined;
    let fromAccountName: string;

    if (payload.fundingSource === 'Kas Laci') {
      fromAccountId = primaryCashMethod?.id || 'cash-default';
      fromAccountName = primaryCashMethod?.name || 'Kas Laci';
    } else if (payload.fundingSource === 'Kas Dipegang Owner') {
      fromAccountId = OWNER_HOLD_ACCOUNT_ID;
      fromAccountName = OWNER_HOLD_ACCOUNT_NAME;
    } else {
      fromAccountId = payload.fundingAccountId || undefined;
      fromAccountName = payload.fundingAccountName || 'Rekening Usaha';
    }

    const transferId = `TRF-BNS-${Date.now()}`;
    const txId = `OWN-BNS-${Date.now()}`;

    const newTransfer: CashTransferRecord = {
      id: transferId,
      date: payload.date,
      timestamp: new Date().toISOString(),
      transferType: 'Tarik Owner',
      fromAccountId,
      fromAccountName,
      toAccountName: ownerFinanceConfig.ownerName || 'Owner',
      amount: payload.amount,
      adminFee: 0,
      netAmount: payload.amount,
      notes: payload.notes || `Pencairan Bonus Owner (${payload.month})`,
      createdBy: profile?.name,
    };

    const { error: trfErr } = await supabase.from('cash_transfers').insert(newTransfer);
    if (trfErr) {
      alert(`Gagal mencatat mutasi Tarik Owner ke Arus Kas: ${trfErr.message}`);
      return false;
    }
    setCashTransfers(prev => (prev.some(t => t.id === newTransfer.id) ? prev : [newTransfer, ...prev]));

    const newTx: OwnerTransaction = {
      id: txId,
      type: 'bonus_payout',
      bucket: 'bonus',
      month: payload.month,
      date: payload.date,
      amount: payload.amount,
      fundingSource: payload.fundingSource,
      fundingAccountId: fromAccountId,
      fundingAccountName: fromAccountName,
      linkedTransferId: transferId,
      notes: payload.notes,
      createdBy: profile?.name,
      createdAt: new Date().toISOString(),
    };

    const { error: txErr } = await supabase.from('owner_transactions').insert(newTx);
    if (txErr) {
      await supabase.from('cash_transfers').delete().eq('id', transferId);
      setCashTransfers(prev => prev.filter(t => t.id !== transferId));
      alert(`Gagal mencatat Pencairan Bonus Owner: ${txErr.message}`);
      return false;
    }
    setOwnerTransactions(prev => (prev.some(t => t.id === newTx.id) ? prev : [newTx, ...prev]));
    void fetchServerCashBalances();
    void fetchServerOwnerMonthlySummary(true);
    alert('Pencairan Bonus Owner berhasil dicatat & otomatis sinkron ke mutasi Arus Kas.');
    return true;
  }, [paymentMethods, ownerFinanceConfig.ownerName, profile, ensureCashOutAllowed, fetchServerCashBalances, fetchServerOwnerMonthlySummary]);

  // --- Keuangan Owner (Paket 3: Penarikan Prive Darurat) ---
  const handleWithdrawOwnerPrive = useCallback(async (payload: {
    month: string;
    date: string;
    amount: number;
    fundingSource: ExpenseFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    notes?: string;
  }): Promise<boolean> => {
    const allowed = await ensureCashOutAllowed({
      fundingSource: payload.fundingSource,
      fundingAccountId: payload.fundingAccountId,
      fundingAccountName: payload.fundingAccountName,
      amount: Number(payload.amount || 0),
    });
    if (!allowed) return false;

    const primaryCashMethod = paymentMethods.find(m => m.type === 'Tunai');
    let fromAccountId: string | undefined;
    let fromAccountName: string;

    if (payload.fundingSource === 'Kas Laci') {
      fromAccountId = primaryCashMethod?.id || 'cash-default';
      fromAccountName = primaryCashMethod?.name || 'Kas Laci';
    } else if (payload.fundingSource === 'Kas Dipegang Owner') {
      fromAccountId = OWNER_HOLD_ACCOUNT_ID;
      fromAccountName = OWNER_HOLD_ACCOUNT_NAME;
    } else {
      fromAccountId = payload.fundingAccountId || undefined;
      fromAccountName = payload.fundingAccountName || 'Rekening Usaha';
    }

    const transferId = `TRF-PRV-${Date.now()}`;
    const txId = `OWN-PRV-${Date.now()}`;

    const newTransfer: CashTransferRecord = {
      id: transferId,
      date: payload.date,
      timestamp: new Date().toISOString(),
      transferType: 'Tarik Owner',
      fromAccountId,
      fromAccountName,
      toAccountName: ownerFinanceConfig.ownerName || 'Owner',
      amount: payload.amount,
      adminFee: 0,
      netAmount: payload.amount,
      notes: payload.notes ? `Prive Darurat: ${payload.notes}` : `Penarikan Prive Darurat Owner (${payload.month})`,
      createdBy: profile?.name,
    };

    const { error: trfErr } = await supabase.from('cash_transfers').insert(newTransfer);
    if (trfErr) {
      alert(`Gagal mencatat mutasi Tarik Owner (Prive) ke Arus Kas: ${trfErr.message}`);
      return false;
    }
    setCashTransfers(prev => (prev.some(t => t.id === newTransfer.id) ? prev : [newTransfer, ...prev]));

    const newTx: OwnerTransaction = {
      id: txId,
      type: 'prive',
      month: payload.month,
      date: payload.date,
      amount: payload.amount,
      fundingSource: payload.fundingSource,
      fundingAccountId: fromAccountId,
      fundingAccountName: fromAccountName,
      linkedTransferId: transferId,
      notes: payload.notes,
      createdBy: profile?.name,
      createdAt: new Date().toISOString(),
    };

    const { error: txErr } = await supabase.from('owner_transactions').insert(newTx);
    if (txErr) {
      await supabase.from('cash_transfers').delete().eq('id', transferId);
      setCashTransfers(prev => prev.filter(t => t.id !== transferId));
      alert(`Gagal mencatat Penarikan Prive Darurat: ${txErr.message}`);
      return false;
    }
    setOwnerTransactions(prev => (prev.some(t => t.id === newTx.id) ? prev : [newTx, ...prev]));
    void fetchServerCashBalances();
    void fetchServerOwnerMonthlySummary(true);
    alert('Penarikan Prive Darurat berhasil dicatat & otomatis sinkron sebagai Tarik Owner di Arus Kas.');
    return true;
  }, [paymentMethods, ownerFinanceConfig.ownerName, profile, ensureCashOutAllowed, fetchServerCashBalances, fetchServerOwnerMonthlySummary]);

  const handleUseOwnerAllocationBucket = useCallback(async (payload: {
    bucket: Exclude<OwnerAllocationBucket, 'bonus'>;
    month: string;
    date: string;
    amount: number;
    recordOperationalExpense: boolean;
    isCapexAssetPurchase?: boolean;
    expenseCategory?: string;
    expenseName?: string;
    fundingSource?: ExpenseFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    notes?: string;
    addFixedAsset?: {
      name: string;
      value: number;
    };
  }): Promise<boolean> => {
    const isCapex = Boolean(payload.recordOperationalExpense && payload.isCapexAssetPurchase);
    if (payload.recordOperationalExpense) {
      const allowed = await ensureCashOutAllowed({
        fundingSource: payload.fundingSource || 'Transfer Bank',
        fundingAccountId: payload.fundingAccountId,
        fundingAccountName: payload.fundingAccountName,
        amount: Number(payload.amount || 0),
      });
      if (!allowed) return false;
    }

    const txId = `OWN-POS-${Date.now()}`;
    const bucketLabelMap: Record<Exclude<OwnerAllocationBucket, 'bonus'>, string> = {
      reserve: 'Cadangan Usaha',
      equipment: 'Investasi Mesin / Pengembangan',
      buffer: 'Buffer Kewajiban & Kas',
    };

    let linkedExpenseId: number | undefined;
    let usedFundingSource: ExpenseFundingSource | undefined;
    let usedAccountId: string | undefined;
    let usedAccountName: string | undefined;

    if (payload.recordOperationalExpense) {
      usedFundingSource = payload.fundingSource || 'Transfer Bank';
      if (usedFundingSource === 'Kas Dipegang Owner') {
        usedAccountId = OWNER_HOLD_ACCOUNT_ID;
        usedAccountName = OWNER_HOLD_ACCOUNT_NAME;
      } else if (usedFundingSource === 'Kas Laci') {
        usedAccountId = undefined;
        usedAccountName = 'Kas Laci';
      } else {
        usedAccountId = payload.fundingAccountId || undefined;
        usedAccountName = payload.fundingAccountName || 'Rekening Usaha';
      }

      const resolvedCategory = isCapex
        ? CAPEX_EXPENSE_CATEGORY
        : (payload.expenseCategory?.trim() || bucketLabelMap[payload.bucket]);
      const resolvedNote = isCapex
        ? `[CapEx Aset] ${payload.notes?.trim() || `Sumber Alokasi: ${bucketLabelMap[payload.bucket]}`}`
        : (payload.notes || `Sumber Alokasi: ${bucketLabelMap[payload.bucket]}`);

      const { data: expData, error: expErr } = await supabase
        .from('expenses')
        .insert({
          name: payload.expenseName?.trim() || `Pemakaian Pos ${bucketLabelMap[payload.bucket]}`,
          category: resolvedCategory,
          amount: payload.amount,
          date: payload.date,
        })
        .select()
        .single();

      if (expErr || !expData) {
        alert(`Gagal mencatat pengeluaran terkait pos alokasi: ${expErr?.message || 'Unknown error'}`);
        return false;
      }

      linkedExpenseId = expData.id;
      setExpenses(prev => (prev.some(e => e.id === expData.id) ? prev : [expData as ExpenseItem, ...prev]));
      await upsertExpenseMetadataRow(expData.id, {
        fundingSource: usedFundingSource,
        fundingAccountId: usedAccountId,
        fundingAccountName: usedAccountName,
        ownerTxId: txId,
        notes: resolvedNote,
        createdBy: profile?.name,
      });
    }

    let assetAddedMsg = '';
    if (payload.addFixedAsset && payload.addFixedAsset.name.trim() && payload.addFixedAsset.value > 0) {
      const { error: assetErr } = await supabase.from('assets').insert({
        name: payload.addFixedAsset.name.trim(),
        value: Math.round(payload.addFixedAsset.value),
      });
      if (assetErr) {
        alert(`Pemakaian pos tersimpan, tetapi gagal menambah ke Daftar Aset Tetap: ${assetErr.message}`);
      } else {
        assetAddedMsg = ' & otomatis masuk ke Daftar Aset Tetap';
      }
    }

    const newTx: OwnerTransaction = {
      id: txId,
      type: 'reserve_usage',
      bucket: payload.bucket,
      month: payload.month,
      date: payload.date,
      amount: payload.amount,
      fundingSource: usedFundingSource,
      fundingAccountId: usedAccountId,
      fundingAccountName: usedAccountName,
      linkedExpenseId,
      notes: isCapex
        ? `[CapEx Aset] ${payload.notes?.trim() || payload.expenseName?.trim() || bucketLabelMap[payload.bucket]}`
        : payload.notes,
      createdBy: profile?.name,
      createdAt: new Date().toISOString(),
    };

    const { error: txErr } = await supabase.from('owner_transactions').insert(newTx);
    if (txErr) {
      alert(`Gagal mencatat pemakaian pos alokasi: ${txErr.message}`);
      return false;
    }
    setOwnerTransactions(prev => (prev.some(t => t.id === newTx.id) ? prev : [newTx, ...prev]));
    if (payload.recordOperationalExpense) {
      void fetchServerCashBalances();
      void fetchServerOwnerMonthlySummary(true);
    }
    alert(
      payload.recordOperationalExpense
        ? isCapex
          ? `Investasi Aset (CapEx) dari pos ${bucketLabelMap[payload.bucket]} berhasil dicatat sebagai arus kas keluar non-P&L${assetAddedMsg}.`
          : `Pemakaian pos ${bucketLabelMap[payload.bucket]} berhasil dicatat, masuk Pengeluaran Operasional${assetAddedMsg}.`
        : `Pemakaian pos ${bucketLabelMap[payload.bucket]} berhasil dicatat pada saldo kantong alokasi${assetAddedMsg}.`
    );
    return true;
  }, [profile, upsertExpenseMetadataRow, ensureCashOutAllowed, fetchServerCashBalances, fetchServerOwnerMonthlySummary]);

  const handlePayPayrollToExpense = useCallback(async (payload: {
    records: PayrollRecord[];
    employeeNamesById: Record<number, string>;
    date: string;
    fundingSource: ExpenseFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    mode: 'combined' | 'per_employee';
    notes?: string;
  }): Promise<{ ok: boolean; count?: number; error?: string }> => {
    const eligibleRecords = (payload.records || []).filter(
      (r) => !payrollExpenseLinks[String(r.id)] && Number(r.totalSalary || 0) > 0
    );
    if (eligibleRecords.length === 0) {
      return {
        ok: false,
        error: 'Semua slip gaji yang dipilih sudah pernah dicatat ke Pengeluaran atau bernilai Rp 0.',
      };
    }

    const totalAmount = eligibleRecords.reduce((sum, r) => sum + Number(r.totalSalary || 0), 0);
    const allowed = await ensureCashOutAllowed({
      fundingSource: payload.fundingSource,
      fundingAccountId: payload.fundingAccountId,
      fundingAccountName: payload.fundingAccountName,
      amount: totalAmount,
    });
    if (!allowed) {
      return { ok: false, error: 'Saldo sumber dana tidak mencukupi untuk pembayaran gaji ini.' };
    }

    let usedAccountId: string | undefined;
    let usedAccountName: string | undefined;
    if (payload.fundingSource === 'Kas Dipegang Owner') {
      usedAccountId = OWNER_HOLD_ACCOUNT_ID;
      usedAccountName = OWNER_HOLD_ACCOUNT_NAME;
    } else if (payload.fundingSource === 'Kas Laci') {
      usedAccountId = undefined;
      usedAccountName = 'Kas Laci';
    } else {
      usedAccountId = payload.fundingAccountId || undefined;
      usedAccountName = payload.fundingAccountName || 'Rekening Usaha';
    }

    const nowIso = new Date().toISOString();
    const nextLinks: Record<string, PayrollExpenseLink> = { ...payrollExpenseLinks };
    const insertedExpenses: ExpenseItem[] = [];
    const customNote = (payload.notes || '').trim();

    if (payload.mode === 'combined' || eligibleRecords.length === 1) {
      const sortedStarts = eligibleRecords.map(r => r.startDate).filter(Boolean).sort();
      const sortedEnds = eligibleRecords.map(r => r.endDate).filter(Boolean).sort();
      const periodLabel = sortedStarts[0] && sortedEnds[sortedEnds.length - 1]
        ? `${sortedStarts[0]} s/d ${sortedEnds[sortedEnds.length - 1]}`
        : payload.date;
      const singleName = eligibleRecords.length === 1
        ? (payload.employeeNamesById[eligibleRecords[0].employeeId] || `Karyawan #${eligibleRecords[0].employeeId}`)
        : '';
      const expenseName = eligibleRecords.length === 1
        ? `Gaji Karyawan - ${singleName} (${periodLabel})`
        : `Gaji Karyawan (${eligibleRecords.length} orang, ${periodLabel})`;
      const employeeSummary = eligibleRecords
        .map(r => `${payload.employeeNamesById[r.employeeId] || `Karyawan #${r.employeeId}`}`)
        .join(', ');
      const metaNote = [
        `Pembayaran slip gaji (${eligibleRecords.length} orang): ${employeeSummary}`,
        customNote ? `Catatan: ${customNote}` : '',
      ].filter(Boolean).join(' | ');

      const { data: expData, error: expErr } = await supabase
        .from('expenses')
        .insert({
          name: expenseName,
          category: 'Gaji Karyawan',
          amount: totalAmount,
          date: payload.date,
        })
        .select()
        .single();

      if (expErr || !expData) {
        return { ok: false, error: `Gagal mencatat pengeluaran gaji: ${expErr?.message || 'Unknown error'}` };
      }

      insertedExpenses.push(expData as ExpenseItem);
      await upsertExpenseMetadataRow(expData.id, {
        fundingSource: payload.fundingSource,
        fundingAccountId: usedAccountId,
        fundingAccountName: usedAccountName,
        notes: metaNote,
        createdBy: profile?.name,
      });

      eligibleRecords.forEach((rec) => {
        nextLinks[String(rec.id)] = {
          expenseId: expData.id,
          paidAt: nowIso,
          paidDate: payload.date,
          fundingSource: payload.fundingSource,
          fundingAccountId: usedAccountId,
          fundingAccountName: usedAccountName,
          amount: Number(rec.totalSalary || 0),
          paidBy: profile?.name,
          batchMode: eligibleRecords.length > 1 ? 'combined' : 'per_employee',
        };
      });
    } else {
      for (const rec of eligibleRecords) {
        const empName = payload.employeeNamesById[rec.employeeId] || `Karyawan #${rec.employeeId}`;
        const periodLabel = `${rec.startDate} s/d ${rec.endDate}`;
        const { data: expData, error: expErr } = await supabase
          .from('expenses')
          .insert({
            name: `Gaji Karyawan - ${empName} (${periodLabel})`,
            category: 'Gaji Karyawan',
            amount: Number(rec.totalSalary || 0),
            date: payload.date,
          })
          .select()
          .single();

        if (expErr || !expData) {
          if (insertedExpenses.length > 0) {
            setExpenses(prev => {
              const existingIds = new Set(prev.map(item => item.id));
              const fresh = insertedExpenses.filter(item => !existingIds.has(item.id));
              return [...fresh, ...prev];
            });
            setPayrollExpenseLinks(nextLinks);
            await saveAppSetting('payrollExpenseLinks', nextLinks);
            void fetchServerCashBalances();
            void fetchServerOwnerMonthlySummary(true);
          }
          return {
            ok: false,
            error: `Gagal mencatat gaji ${empName}: ${expErr?.message || 'Unknown error'}`,
          };
        }

        insertedExpenses.push(expData as ExpenseItem);
        await upsertExpenseMetadataRow(expData.id, {
          fundingSource: payload.fundingSource,
          fundingAccountId: usedAccountId,
          fundingAccountName: usedAccountName,
          notes: [
            `Slip Gaji ${empName} (${periodLabel})`,
            customNote ? `Catatan: ${customNote}` : '',
          ].filter(Boolean).join(' | '),
          createdBy: profile?.name,
        });

        nextLinks[String(rec.id)] = {
          expenseId: expData.id,
          paidAt: nowIso,
          paidDate: payload.date,
          fundingSource: payload.fundingSource,
          fundingAccountId: usedAccountId,
          fundingAccountName: usedAccountName,
          amount: Number(rec.totalSalary || 0),
          paidBy: profile?.name,
          batchMode: 'per_employee',
        };
      }
    }

    if (insertedExpenses.length > 0) {
      setExpenses(prev => {
        const existingIds = new Set(prev.map(item => item.id));
        const fresh = insertedExpenses.filter(item => !existingIds.has(item.id));
        return [...fresh, ...prev];
      });
    }
    setPayrollExpenseLinks(nextLinks);
    await saveAppSetting('payrollExpenseLinks', nextLinks);
    void fetchServerCashBalances();
    void fetchServerOwnerMonthlySummary(true);
    return { ok: true, count: eligibleRecords.length };
  }, [
    payrollExpenseLinks,
    ensureCashOutAllowed,
    upsertExpenseMetadataRow,
    profile?.name,
    saveAppSetting,
    fetchServerCashBalances,
    fetchServerOwnerMonthlySummary,
  ]);

  const handleUpdatePayrollPayment = useCallback(async (
    payrollRecordId: number,
    payload: {
      date: string;
      fundingSource: ExpenseFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      notes?: string;
    },
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ): Promise<boolean> => {
    const isOwnerAccount = Boolean(
      profile && (tenantInfo?.ownerUserId ? tenantInfo.ownerUserId === profile.id : (isOwnerFlag || profile.level === 'Admin'))
    );
    const canEditFinance = Boolean(
      isDemoMode || isOwnerAccount || profile?.level === 'Admin' || profile?.level === 'Office' || profile?.level === 'Kasir'
    );
    if (!canEditFinance) {
      alert('Anda tidak memiliki izin untuk mengoreksi sumber dana pembayaran gaji.');
      return false;
    }

    const link = payrollExpenseLinks[String(payrollRecordId)];
    if (!link) {
      alert('Slip gaji ini belum terhubung ke catatan Pengeluaran.');
      return false;
    }

    const resolvedDate = (payload.date || '').trim();
    if (!resolvedDate) {
      alert('Tanggal bayar gaji harus diisi.');
      return false;
    }

    const usedAccountId =
      payload.fundingSource === 'Kas Dipegang Owner'
        ? OWNER_HOLD_ACCOUNT_ID
        : payload.fundingSource === 'Kas Laci'
        ? undefined
        : payload.fundingAccountId || undefined;
    const usedAccountName =
      payload.fundingSource === 'Kas Dipegang Owner'
        ? OWNER_HOLD_ACCOUNT_NAME
        : payload.fundingSource === 'Kas Laci'
        ? 'Kas Laci'
        : payload.fundingAccountName || 'Rekening Usaha';

    if (payload.fundingSource === 'Transfer Bank' && !usedAccountId) {
      alert('Pilih rekening Transfer Bank terlebih dahulu.');
      return false;
    }

    let linkedExp = expenses.find(e => e.id === link.expenseId);
    if (!linkedExp) {
      const { data: fetchedExp } = await supabase
        .from('expenses')
        .select('*')
        .eq('id', link.expenseId)
        .maybeSingle();
      if (fetchedExp) {
        linkedExp = fetchedExp as ExpenseItem;
      }
    }

    const existingMeta = expenseMetadata[link.expenseId];
    const linkedPayrollKeys = Object.keys(payrollExpenseLinks).filter(
      (key) => payrollExpenseLinks[key]?.expenseId === link.expenseId
    );
    const batchTotalFromLinks = linkedPayrollKeys.reduce(
      (sum, key) => sum + Number(payrollExpenseLinks[key]?.amount || 0),
      0
    );
    const lockedAmount = Number(linkedExp?.amount || batchTotalFromLinks || link.amount || 0);
    const prevFundingSource: ExpenseFundingSource = existingMeta?.fundingSource || link.fundingSource || 'Kas Laci';
    const prevFundingAccountId =
      prevFundingSource === 'Transfer Bank'
        ? (existingMeta?.fundingAccountId ?? link.fundingAccountId)
        : prevFundingSource === 'Kas Dipegang Owner'
        ? OWNER_HOLD_ACCOUNT_ID
        : undefined;
    const prevFundingAccountName = existingMeta?.fundingAccountName ?? link.fundingAccountName;
    const prevDate = linkedExp?.date || link.paidDate;

    const allowed = await ensureCashOutAllowed({
      fundingSource: payload.fundingSource,
      fundingAccountId: usedAccountId,
      fundingAccountName: usedAccountName,
      amount: lockedAmount,
      txDate: resolvedDate,
      previousDate: prevDate,
      previousOutflow: {
        fundingSource: prevFundingSource,
        fundingAccountId: prevFundingAccountId,
        amount: lockedAmount,
      },
      hideBalanceAmounts: true,
    });
    if (!allowed) return false;

    const { error: expErr } = await supabase
      .from('expenses')
      .update({ date: resolvedDate })
      .eq('id', link.expenseId);

    if (expErr) {
      alert(`Gagal memperbarui tanggal pembayaran gaji di Pengeluaran: ${expErr.message}`);
      return false;
    }

    setExpenses(prev =>
      prev.map(item => (item.id === link.expenseId ? { ...item, date: resolvedDate } : item))
    );

    const cleanNotes = payload.notes !== undefined ? (payload.notes.trim() || undefined) : existingMeta?.notes;
    await upsertExpenseMetadataRow(link.expenseId, {
      ...existingMeta,
      fundingSource: payload.fundingSource,
      fundingAccountId: usedAccountId,
      fundingAccountName: usedAccountName,
      notes: cleanNotes,
      createdBy: existingMeta?.createdBy || profile?.name,
    });

    const nextLinks: Record<string, PayrollExpenseLink> = { ...payrollExpenseLinks };
    linkedPayrollKeys.forEach((key) => {
      nextLinks[key] = {
        ...nextLinks[key],
        paidDate: resolvedDate,
        fundingSource: payload.fundingSource,
        fundingAccountId: usedAccountId,
        fundingAccountName: usedAccountName,
      };
    });
    setPayrollExpenseLinks(nextLinks);
    await saveAppSetting('payrollExpenseLinks', nextLinks);

    const oldDesc = `${prevFundingSource}${prevFundingAccountName ? ` (${prevFundingAccountName})` : ''}`;
    const newDesc = `${payload.fundingSource}${usedAccountName ? ` (${usedAccountName})` : ''}`;
    const cleanReason = (auditMeta?.reason || '').trim();
    const acknowledgedWarnings = (auditMeta?.warningAcknowledged || []).filter(Boolean);
    const batchSuffix = linkedPayrollKeys.length > 1 ? ` [${linkedPayrollKeys.length} slip gabungan]` : '';

    recordActivityLog({
      category: 'payment',
      action: 'payroll_payment_edited',
      entityType: 'payroll',
      entityId: String(link.expenseId),
      entityLabel: linkedExp?.name || `Gaji Karyawan #${link.expenseId}`,
      summary:
        `Koreksi sumber dana gaji${batchSuffix} (${formatAuditRp(lockedAmount)}): ${oldDesc} [${prevDate}] → ${newDesc} [${resolvedDate}]` +
        (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
        (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode]' : ''),
      beforeData: {
        expenseId: link.expenseId,
        date: prevDate,
        amount: lockedAmount,
        fundingSource: prevFundingSource,
        fundingAccountName: prevFundingAccountName || null,
        linkedSlips: linkedPayrollKeys.length,
      },
      afterData: {
        expenseId: link.expenseId,
        date: resolvedDate,
        amount: lockedAmount,
        fundingSource: payload.fundingSource,
        fundingAccountName: usedAccountName || null,
        linkedSlips: linkedPayrollKeys.length,
        ...(cleanReason ? { reason: cleanReason } : {}),
        ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
      },
    });

    serverOwnerSummaryCacheRef.current.clear();
    if (!isDemoMode) {
      void fetchServerCashBalances();
      void fetchServerOwnerMonthlySummary(true);
    }
    return true;
  }, [
    isDemoMode,
    isOwnerFlag,
    profile,
    tenantInfo?.ownerUserId,
    payrollExpenseLinks,
    expenses,
    expenseMetadata,
    ensureCashOutAllowed,
    upsertExpenseMetadataRow,
    saveAppSetting,
    recordActivityLog,
    fetchServerCashBalances,
    fetchServerOwnerMonthlySummary,
  ]);
  
  const handleProductionMove = useCallback(async (orderId: string, from: ProductionStatus, to: ProductionStatus) => {
    const statusMap: Record<ProductionStatus, ProductionStatusDisplay> = { queue: 'Dalam Antrian', printing: 'Proses Cetak', warehouse: 'Siap Ambil', delivered: 'Telah Dikirim' };
    const fromLabel = statusMap[from];
    const nextStatus = statusMap[to];
    const targetRec = receivables.find(r => r.id === orderId);
    const { error } = await supabase.from('receivables').update({ productionStatus: nextStatus }).eq('id', orderId);
    if (error) {
      alert(`Gagal pindah status: ${error.message}`);
    } else {
      setReceivables(prev => prev.map(r => (r.id === orderId ? { ...r, productionStatus: nextStatus } : r)));
      recordActivityLog({
        category: 'order',
        action: 'production_status_changed',
        entityType: 'order',
        entityId: orderId,
        entityLabel: targetRec?.customer,
        summary: `Status produksi ${orderId}${targetRec ? ` (${targetRec.customer})` : ''}: ${fromLabel} → ${nextStatus}`,
        beforeData: { productionStatus: fromLabel },
        afterData: { productionStatus: nextStatus },
      });
      if (to === 'warehouse' && from !== 'warehouse') {
        dispatchOperationalWebPushClient({
          isDemoMode,
          branchId: activeBranchId,
          eventType: 'order_ready',
          orderId,
          customerName: targetRec?.customer || 'Pelanggan',
          dedupeKey: `${orderId}-ready`,
        });
      }
    }
  }, [receivables, recordActivityLog, isDemoMode, activeBranchId]);

  const handleDeliverOrder = useCallback(async (orderId: string, deliveryNote: string) => {
    const targetRec = receivables.find(r => r.id === orderId);
    const updatePayload = {
      productionStatus: 'Telah Dikirim' as ProductionStatusDisplay,
      deliveryDate: new Date().toISOString().substring(0, 10),
      deliveryNote: deliveryNote,
    };
    const { error } = await supabase.from('receivables').update(updatePayload).eq('id', orderId);
    if (error) {
      alert(`Gagal menyerahkan order: ${error.message}`);
    } else {
      setReceivables(prev => prev.map(r => (r.id === orderId ? { ...r, ...updatePayload } : r)));
      recordActivityLog({
        category: 'order',
        action: 'order_delivered',
        entityType: 'order',
        entityId: orderId,
        entityLabel: targetRec?.customer,
        summary: `Serah terima order ${orderId}${targetRec ? ` (${targetRec.customer})` : ''}${deliveryNote ? ` — catatan: ${deliveryNote}` : ''}`,
        beforeData: { productionStatus: targetRec?.productionStatus || 'Siap Ambil' },
        afterData: { productionStatus: 'Telah Dikirim', deliveryDate: updatePayload.deliveryDate, deliveryNote: deliveryNote || null },
      });
    }
  }, [receivables, recordActivityLog]);

  const handleCancelQueue = useCallback(async (orderId: string) => {
    const targetRec = receivables.find(r => r.id === orderId);
    const { error } = await supabase.from('receivables').delete().eq('id', orderId);
    if (error) {
      alert(`Gagal batal antrian: ${error.message}`);
    } else {
      setReceivables(prev => prev.filter(r => r.id !== orderId));
      recordActivityLog({
        category: 'order',
        action: 'order_queue_cancelled',
        entityType: 'order',
        entityId: orderId,
        entityLabel: targetRec?.customer,
        summary: `Batalkan antrean produksi ${orderId}${targetRec ? ` (${targetRec.customer})` : ''}`,
        beforeData: targetRec ? { productionStatus: targetRec.productionStatus, paymentStatus: targetRec.paymentStatus } : null,
        afterData: { productionStatus: 'Dibatalkan dari Antrian' },
      });
    }
  }, [receivables, recordActivityLog]);

  const handleConfirmInventoryCheck = useCallback(async (category?: InventoryCategory | 'Semua') => {
      const nowIso = new Date().toISOString();
      const actor = profile?.name || 'Petugas';
      const nextByCategory = { ...(inventoryCheckStatus.byCategory || {}) };
      if (!category || category === 'Semua') {
          (['Bahan Baku', 'ATK', 'Kebersihan', 'Lain-Lain'] as InventoryCategory[]).forEach(cat => {
              nextByCategory[cat] = { checkedAt: nowIso, checkedBy: actor };
          });
      } else {
          nextByCategory[category] = { checkedAt: nowIso, checkedBy: actor };
      }
      const nextStatus: InventoryCheckStatus = {
          lastCheckedAt: nowIso,
          lastCheckedBy: actor,
          byCategory: nextByCategory,
      };
      setInventoryCheckStatus(nextStatus);
      await saveAppSetting('inventoryCheckStatus', nextStatus);
  }, [inventoryCheckStatus, profile, saveAppSetting]);

  const handleUseStock = useCallback(async (itemId: number, amountUsed: number, usageDate: string) => {
      const item = inventory.find(i => i.id === itemId);
      if (!item) return;
      const prevStock = item.stock;
      const newStock = Math.max(0, Number((item.stock - amountUsed).toFixed(2)));
      const newHistory: StockUsageRecord = { date: usageDate, amountUsed };
      const updatedHistory = [...(item.usageHistory || []), newHistory];
      const { error } = await supabase.from('inventory').update({ stock: newStock, usageHistory: updatedHistory }).eq('id', itemId);
      if (error) {
          alert(`Gagal update stok: ${error.message}`);
          return;
      }
      setInventory(prev => prev.map(i => (i.id === itemId ? { ...i, stock: newStock, usageHistory: updatedHistory } : i)));
      const nowIso = new Date().toISOString();
      const actor = profile?.name || 'Petugas';
      const existingMeta = inventoryMetadata[itemId];
      const category: InventoryCategory = existingMeta?.category || 'Bahan Baku';
      const condition: InventoryCondition = existingMeta?.condition || 'Baik';
      const metaEntry: InventoryItemMeta = {
          category,
          condition,
          notes: existingMeta?.notes,
          updatedAt: nowIso,
          updatedBy: actor,
      };
      const tenantId = tenantIdRef.current;
      const invMetaPayload = {
          ...(tenantId ? { tenant_id: tenantId } : {}),
          inventoryId: itemId,
          category,
          condition,
          notes: existingMeta?.notes ?? null,
          updatedAt: nowIso,
          updatedBy: actor,
      };
      let { error: metaErr } = await supabase
          .from('inventory_metadata')
          .upsert(invMetaPayload, { onConflict: tenantId ? 'tenant_id,inventoryId' : 'inventoryId' });
      if (metaErr && tenantId) {
          const msg = (metaErr.message || '').toLowerCase();
          if (msg.includes('on conflict') || msg.includes('constraint') || metaErr.code === '42P10') {
              const retry = await supabase.from('inventory_metadata').upsert(invMetaPayload, { onConflict: 'inventoryId' });
              metaErr = retry.error;
          }
      }
      if (metaErr) {
          alert(`Stok terupdate, tapi gagal menyimpan metadata inventori: ${metaErr.message}`);
      } else {
          setInventoryMetadata(prev => ({ ...prev, [itemId]: metaEntry }));
      }
      await handleConfirmInventoryCheck(category);
      recordActivityLog({
        category: 'inventory',
        action: 'stock_used',
        entityType: 'inventory',
        entityId: item.sku || String(item.id),
        entityLabel: item.name,
        summary: `Pemakaian stok ${item.name}: -${amountUsed} ${item.unit} (${prevStock} → ${newStock} ${item.unit})`,
        beforeData: { stock: prevStock, unit: item.unit },
        afterData: { stock: newStock, used: amountUsed, unit: item.unit, usageDate },
      });
  }, [inventory, inventoryMetadata, profile, handleConfirmInventoryCheck, recordActivityLog]);

    const genericAddHandler = useCallback(async (table: string, newItem: any) => {
        const { error } = await supabase.from(table).insert(newItem);
        if (error) { alert(`Gagal menambah data: ${error.message}`); }
    }, []);
    
  const handleAddProduct = useCallback(async (p: Omit<ProductData, 'id'>, costPrice?: number, costGroupId?: string) => {
      const { data, error } = await supabase.from('products').insert(p).select().single();
      if (error) {
          alert(`Gagal menambah produk: ${error.message}`);
          return;
      }
      if (data) {
          setProducts(prev => (prev.some(i => i.id === data.id) ? prev : [...prev, data as ProductData]));
          const numericCost = Number(costPrice || 0);
          const cleanGroupId = costGroupId?.trim() || undefined;
          if (cleanGroupId || numericCost > 0) {
              const nowIso = new Date().toISOString();
              const actor = profile?.name || 'Petugas';
              const entry: ProductCostMeta = {
                  costPrice: numericCost,
                  ...(cleanGroupId ? { costGroupId: cleanGroupId } : {}),
                  updatedAt: nowIso,
                  updatedBy: actor,
              };
              const tenantId = tenantIdRef.current;
              const costPayload = {
                  ...(tenantId ? { tenant_id: tenantId } : {}),
                  productId: data.id,
                  costPrice: numericCost,
                  costGroupId: cleanGroupId ?? null,
                  updatedAt: nowIso,
                  updatedBy: actor,
              };
              let { error: metaErr } = await supabase
                  .from('product_cost_metadata')
                  .upsert(costPayload, { onConflict: tenantId ? 'tenant_id,productId' : 'productId' });
              if (metaErr && tenantId) {
                  const msg = (metaErr.message || '').toLowerCase();
                  if (msg.includes('on conflict') || msg.includes('constraint') || metaErr.code === '42P10') {
                      const retry = await supabase.from('product_cost_metadata').upsert(costPayload, { onConflict: 'productId' });
                      metaErr = retry.error;
                  }
              }
              if (metaErr) {
                  alert(`Produk ditambahkan, tapi gagal menyimpan modal bahan: ${metaErr.message}`);
              } else {
                  const nextMeta: Record<number, ProductCostMeta> = {
                      ...productCostMetadataRef.current,
                      [data.id]: entry,
                  };
                  productCostMetadataRef.current = nextMeta;
                  setProductCostMetadata(nextMeta);
              }
          }
      }
  }, [profile]);
  const handleAddCategory = useCallback(async (c: Omit<CategoryData, 'id'>) => {
      const trimmedName = (c.name || '').trim();
      if (!trimmedName) {
          alert('Nama kategori tidak boleh kosong.');
          return;
      }
      const normalizedNew = trimmedName.toLowerCase();
      const duplicate = categories.find(item => (item.name || '').trim().toLowerCase() === normalizedNew);
      if (duplicate) {
          alert(`Kategori "${duplicate.name}" sudah ada di daftar kategori. Gunakan nama lain.`);
          return;
      }
      await genericAddHandler('categories', { name: trimmedName, unitType: c.unitType });
  }, [categories, genericAddHandler]);
  const handleAddFinishing = useCallback(async (f: Omit<FinishingData, 'id'>, costPrice?: number) => {
      const { data, error } = await supabase.from('finishings').insert(f).select().single();
      if (error) {
          alert(`Gagal menambah finishing: ${error.message}`);
          return;
      }
      if (data) {
          setFinishings(prev => (prev.some(i => i.id === data.id) ? prev : [...prev, data as FinishingData]));
          const numericCost = Number(costPrice || 0);
          if (numericCost > 0) {
              const nextMeta: Record<number, FinishingCostMeta> = {
                  ...finishingCostMetadataRef.current,
                  [data.id]: {
                      costPrice: numericCost,
                      updatedAt: new Date().toISOString(),
                      updatedBy: profile?.name || 'Petugas',
                  },
              };
              finishingCostMetadataRef.current = nextMeta;
              setFinishingCostMetadata(nextMeta);
              await saveAppSetting('finishingCostMetadata', nextMeta);
          }
      }
  }, [profile, saveAppSetting]);
  const handleAddWasteRecord = useCallback(async (record: Omit<WasteRecord, 'id' | 'createdAt'>) => {
      const newRecord: WasteRecord = {
          ...record,
          recordedBy: record.recordedBy || profile?.name || 'Petugas',
          id: `WST-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: new Date().toISOString(),
      };
      const next = [newRecord, ...wasteRecords];
      setWasteRecords(next);
      await saveAppSetting('wasteRecords', next);
  }, [profile, wasteRecords, saveAppSetting]);
  const handleDeleteWasteRecord = useCallback(async (id: string) => {
      const next = wasteRecords.filter(r => r.id !== id);
      setWasteRecords(next);
      await saveAppSetting('wasteRecords', next);
  }, [wasteRecords, saveAppSetting]);
  const handleRecordStockOpname = useCallback(async (submission: StockOpnameSubmission) => {
      const entries = Array.isArray(submission.entries) ? submission.entries : [];
      if (entries.length === 0) return;

      const parsedDate = submission.checkedAt ? new Date(submission.checkedAt) : new Date();
      const validDate = isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
      const checkedAtIso = validDate.toISOString();
      const checkedDate = getLocalDateStr(validDate);
      const actor = (submission.checkedBy || '').trim() || profile?.name || 'Petugas';
      const tenantId = tenantIdRef.current;

      const inventoryById = new Map<number, InventoryItem>();
      inventory.forEach(item => inventoryById.set(item.id, item));

      const createdRecords: StockOpnameRecord[] = [];
      const updatedStockById: Record<number, number> = {};
      const nextMetaUpdates: Record<number, InventoryItemMeta> = {};
      const affectedCategories = new Set<InventoryCategory>();
      const adjustmentErrors: string[] = [];

      for (let idx = 0; idx < entries.length; idx++) {
          const entry = entries[idx];
          const item = inventoryById.get(entry.inventoryId);
          if (!item) continue;

          const systemStock = Number(Number(item.stock || 0).toFixed(2));
          const physicalStock = Math.max(0, Number(Number(entry.physicalStock || 0).toFixed(2)));
          const diff = Number((physicalStock - systemStock).toFixed(2));

          const existingMeta = inventoryMetadata[item.id];
          const category: InventoryCategory = existingMeta?.category || 'Bahan Baku';
          const previousCondition: InventoryCondition = existingMeta?.condition || 'Baik';
          const nextCondition: InventoryCondition = entry.condition || previousCondition;
          const cleanNote = (entry.notes || '').trim();
          const finalMetaNotes = cleanNote || existingMeta?.notes;

          let stockAdjusted = false;
          if (submission.applyStockAdjustment && diff !== 0) {
              const { error: stockErr } = await supabase
                  .from('inventory')
                  .update({ stock: physicalStock })
                  .eq('id', item.id);
              if (stockErr) {
                  adjustmentErrors.push(`${item.name}: ${stockErr.message}`);
              } else {
                  stockAdjusted = true;
                  updatedStockById[item.id] = physicalStock;
              }
          }

          const invMetaPayload = {
              ...(tenantId ? { tenant_id: tenantId } : {}),
              inventoryId: item.id,
              category,
              condition: nextCondition,
              notes: finalMetaNotes ?? null,
              updatedAt: checkedAtIso,
              updatedBy: actor,
          };
          let { error: metaErr } = await supabase
              .from('inventory_metadata')
              .upsert(invMetaPayload, { onConflict: tenantId ? 'tenant_id,inventoryId' : 'inventoryId' });
          if (metaErr && tenantId) {
              const msg = (metaErr.message || '').toLowerCase();
              if (msg.includes('on conflict') || msg.includes('constraint') || metaErr.code === '42P10') {
                  const retry = await supabase.from('inventory_metadata').upsert(invMetaPayload, { onConflict: 'inventoryId' });
                  metaErr = retry.error;
              }
          }
          if (!metaErr) {
              nextMetaUpdates[item.id] = {
                  category,
                  condition: nextCondition,
                  ...(finalMetaNotes ? { notes: finalMetaNotes } : {}),
                  updatedAt: checkedAtIso,
                  updatedBy: actor,
              };
          }

          affectedCategories.add(category);
          createdRecords.push({
              id: `OPN-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
              checkedAt: checkedAtIso,
              checkedDate,
              inventoryId: item.id,
              itemName: item.name,
              sku: item.sku,
              category,
              unit: item.unit,
              systemStock,
              physicalStock,
              diff,
              condition: nextCondition,
              previousCondition,
              stockAdjusted,
              checkedBy: actor,
              ...(cleanNote ? { notes: cleanNote } : {}),
          });
      }

      if (createdRecords.length === 0) return;

      if (Object.keys(updatedStockById).length > 0) {
          setInventory(prev =>
              prev.map(i => (updatedStockById[i.id] !== undefined ? { ...i, stock: updatedStockById[i.id] } : i))
          );
      }
      if (Object.keys(nextMetaUpdates).length > 0) {
          setInventoryMetadata(prev => ({ ...prev, ...nextMetaUpdates }));
      }

      const nextLogs = [...createdRecords, ...stockOpnameLogsRef.current].slice(0, MAX_STOCK_OPNAME_LOGS);
      stockOpnameLogsRef.current = nextLogs;
      setStockOpnameLogs(nextLogs);
      await saveAppSetting('stockOpnameLogs', nextLogs);

      if (affectedCategories.size > 0) {
          const nextByCategory = { ...(inventoryCheckStatus.byCategory || {}) };
          affectedCategories.forEach(cat => {
              nextByCategory[cat] = { checkedAt: checkedAtIso, checkedBy: actor };
          });
          const nextStatus: InventoryCheckStatus = {
              lastCheckedAt: checkedAtIso,
              lastCheckedBy: actor,
              byCategory: nextByCategory,
          };
          setInventoryCheckStatus(nextStatus);
          await saveAppSetting('inventoryCheckStatus', nextStatus);
      }

      const diffRecords = createdRecords.filter(r => r.diff !== 0);
      const adjustedCount = createdRecords.filter(r => r.stockAdjusted).length;
      const singleRec = createdRecords.length === 1 ? createdRecords[0] : null;
      recordActivityLog({
        category: 'inventory',
        action: adjustedCount > 0 ? 'stock_opname_adjusted' : 'stock_opname_recorded',
        entityType: 'inventory',
        entityId: singleRec ? (singleRec.sku || String(singleRec.inventoryId)) : `OPNAME-${createdRecords.length}`,
        entityLabel: singleRec ? singleRec.itemName : `${createdRecords.length} barang inventori`,
        summary: singleRec
          ? `Opname ${singleRec.itemName}: sistem ${singleRec.systemStock} → fisik ${singleRec.physicalStock} ${singleRec.unit} (selisih ${singleRec.diff > 0 ? `+${singleRec.diff}` : singleRec.diff})${singleRec.stockAdjusted ? ' [Stok disesuaikan]' : ' [Catat saja]'}`
          : `Opname batch ${createdRecords.length} barang: ${diffRecords.length} berselisih, ${adjustedCount} stok disesuaikan`,
        beforeData: singleRec
          ? { stock: singleRec.systemStock, condition: singleRec.previousCondition }
          : { checkedCount: createdRecords.length },
        afterData: singleRec
          ? { physicalStock: singleRec.physicalStock, diff: singleRec.diff, condition: singleRec.condition, stockAdjusted: singleRec.stockAdjusted }
          : {
              checkedCount: createdRecords.length,
              diffCount: diffRecords.length,
              adjustedCount,
              sampleDiffs: diffRecords.slice(0, 5).map(r => `${r.itemName}: ${r.systemStock}→${r.physicalStock} ${r.unit}`),
            },
      });

      if (adjustmentErrors.length > 0) {
          alert(`Riwayat opname tersimpan, namun sebagian penyesuaian stok gagal:\n${adjustmentErrors.slice(0, 5).join('\n')}`);
      }
  }, [inventory, inventoryMetadata, inventoryCheckStatus, profile, saveAppSetting, recordActivityLog]);
  const handleDeleteStockOpnameRecord = useCallback(async (id: string) => {
      const canDelete =
          isDemoMode ||
          profile?.level === 'Admin' ||
          isOwnerFlag ||
          (Boolean(tenantInfo?.ownerUserId) && tenantInfo?.ownerUserId === profile?.id);
      if (!canDelete) return;
      const next = stockOpnameLogsRef.current.filter(r => r.id !== id);
      stockOpnameLogsRef.current = next;
      setStockOpnameLogs(next);
      await saveAppSetting('stockOpnameLogs', next);
  }, [isDemoMode, isOwnerFlag, profile?.id, profile?.level, tenantInfo?.ownerUserId, saveAppSetting]);
  const handleSaveWasteItemProfile = useCallback(async (inventoryId: number, itemProfile: Omit<WasteItemProfile, 'updatedAt' | 'updatedBy'>) => {
      const nextProfiles: Record<number, WasteItemProfile> = {
          ...wasteItemProfilesRef.current,
          [inventoryId]: {
              wasteGroup: itemProfile.wasteGroup,
              unitCost: Math.max(0, Number(itemProfile.unitCost || 0)),
              ...(itemProfile.conversionPerPurchaseUnit && Number(itemProfile.conversionPerPurchaseUnit) > 0
                  ? { conversionPerPurchaseUnit: Number(itemProfile.conversionPerPurchaseUnit) }
                  : {}),
              ...(itemProfile.costGroupId ? { costGroupId: itemProfile.costGroupId } : {}),
              updatedAt: new Date().toISOString(),
              updatedBy: profile?.name || 'Admin',
          },
      };
      wasteItemProfilesRef.current = nextProfiles;
      setWasteItemProfiles(nextProfiles);
      await saveAppSetting('wasteItemProfiles', nextProfiles);
  }, [profile, saveAppSetting]);
  const handleDeleteWasteItemProfile = useCallback(async (inventoryId: number) => {
      if (!wasteItemProfilesRef.current[inventoryId]) return;
      const nextProfiles = { ...wasteItemProfilesRef.current };
      delete nextProfiles[inventoryId];
      wasteItemProfilesRef.current = nextProfiles;
      setWasteItemProfiles(nextProfiles);
      await saveAppSetting('wasteItemProfiles', nextProfiles);
  }, [saveAppSetting]);
  const handleAddCustomer = (c: Omit<CustomerData, 'id' | 'joinDate'>) => genericAddHandler('customers', { ...c, joinDate: new Date().toISOString() });
  const handleAddSupplier = (s: Omit<SupplierData, 'id'>) => genericAddHandler('suppliers', s);
  const handleAddEmployee = (e: Omit<EmployeeData, 'id' | 'joinDate'>) => genericAddHandler('employees', { ...e, joinDate: new Date().toISOString() });

  const genericUpdateHandler = useCallback(async (table: string, updatedItem: {id: any}) => {
      const { error } = await supabase.from(table).update(updatedItem).eq('id', updatedItem.id);
      if (error) { alert(`Gagal update data: ${error.message}`); }
  }, []);

  const genericDeleteHandler = useCallback(async (table: string, id: number) => {
      const { error } = await supabase.from(table).delete().eq('id', id);
      if (error) { alert(`Gagal hapus data: ${error.message}`); }
  }, []);

  const handleUpdateProduct = useCallback(async (p: ProductData, costPrice?: number, costGroupId?: string) => {
      const prevProduct = products.find(item => item.id === p.id);
      const { error } = await supabase.from('products').update(p).eq('id', p.id);
      if (error) {
          alert(`Gagal update data: ${error.message}`);
          return;
      }
      const categoryMoved = Boolean(prevProduct && prevProduct.category !== p.category);
      recordActivityLog({
        category: 'product',
        action: categoryMoved ? 'product_category_moved' : 'product_updated',
        entityType: 'product',
        entityId: String(p.id),
        entityLabel: p.name,
        summary: categoryMoved
          ? `Pindah kategori produk "${p.name}": ${prevProduct?.category || '-'} → ${p.category}`
          : `Update produk "${p.name}" (kategori: ${p.category})`,
        beforeData: prevProduct ? { name: prevProduct.name, category: prevProduct.category } : null,
        afterData: { name: p.name, category: p.category },
      });
      const cleanGroupId = costGroupId?.trim();
      const nowIso = new Date().toISOString();
      const actor = profile?.name || 'Petugas';
      if (cleanGroupId) {
          const prevEntry = productCostMetadataRef.current[p.id];
          const resolvedCost = costPrice !== undefined ? Math.max(0, Number(costPrice) || 0) : Number(prevEntry?.costPrice || 0);
          const entry: ProductCostMeta = {
              costPrice: resolvedCost,
              costGroupId: cleanGroupId,
              updatedAt: nowIso,
              updatedBy: actor,
          };
          const tenantId = tenantIdRef.current;
          const costPayload = {
              ...(tenantId ? { tenant_id: tenantId } : {}),
              productId: p.id,
              costPrice: resolvedCost,
              costGroupId: cleanGroupId,
              updatedAt: nowIso,
              updatedBy: actor,
          };
          let { error: metaErr } = await supabase
              .from('product_cost_metadata')
              .upsert(costPayload, { onConflict: tenantId ? 'tenant_id,productId' : 'productId' });
          if (metaErr && tenantId) {
              const msg = (metaErr.message || '').toLowerCase();
              if (msg.includes('on conflict') || msg.includes('constraint') || metaErr.code === '42P10') {
                  const retry = await supabase.from('product_cost_metadata').upsert(costPayload, { onConflict: 'productId' });
                  metaErr = retry.error;
              }
          }
          if (metaErr) {
              alert(`Produk terupdate, tapi gagal menyimpan modal bahan: ${metaErr.message}`);
              return;
          }
          const nextMeta: Record<number, ProductCostMeta> = {
              ...productCostMetadataRef.current,
              [p.id]: entry,
          };
          productCostMetadataRef.current = nextMeta;
          setProductCostMetadata(nextMeta);
      } else if (costPrice !== undefined || costGroupId === '') {
          const numericCost = Number(costPrice || 0);
          if (numericCost > 0) {
              const entry: ProductCostMeta = {
                  costPrice: numericCost,
                  updatedAt: nowIso,
                  updatedBy: actor,
              };
              const tenantId = tenantIdRef.current;
              const costPayload = {
                  ...(tenantId ? { tenant_id: tenantId } : {}),
                  productId: p.id,
                  costPrice: numericCost,
                  costGroupId: null,
                  updatedAt: nowIso,
                  updatedBy: actor,
              };
              let { error: metaErr } = await supabase
                  .from('product_cost_metadata')
                  .upsert(costPayload, { onConflict: tenantId ? 'tenant_id,productId' : 'productId' });
              if (metaErr && tenantId) {
                  const msg = (metaErr.message || '').toLowerCase();
                  if (msg.includes('on conflict') || msg.includes('constraint') || metaErr.code === '42P10') {
                      const retry = await supabase.from('product_cost_metadata').upsert(costPayload, { onConflict: 'productId' });
                      metaErr = retry.error;
                  }
              }
              if (metaErr) {
                  alert(`Produk terupdate, tapi gagal menyimpan modal bahan: ${metaErr.message}`);
                  return;
              }
              const nextMeta = { ...productCostMetadataRef.current, [p.id]: entry };
              productCostMetadataRef.current = nextMeta;
              setProductCostMetadata(nextMeta);
          } else if (productCostMetadataRef.current[p.id]) {
              const { error: metaDelErr } = await supabase
                  .from('product_cost_metadata')
                  .delete()
                  .eq('productId', p.id);
              if (metaDelErr) {
                  alert(`Produk terupdate, tapi gagal menghapus modal bahan: ${metaDelErr.message}`);
                  return;
              }
              const nextMeta = { ...productCostMetadataRef.current };
              delete nextMeta[p.id];
              productCostMetadataRef.current = nextMeta;
              setProductCostMetadata(nextMeta);
          }
      }
  }, [profile, products, recordActivityLog]);

  const handleDeleteProduct = useCallback(async (id: number) => {
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) {
          alert(`Gagal hapus data: ${error.message}`);
          return;
      }
      if (productCostMetadataRef.current[id]) {
          const { error: metaDelErr } = await supabase
              .from('product_cost_metadata')
              .delete()
              .eq('productId', id);
          if (metaDelErr) {
              alert(`Produk dihapus, tapi gagal menghapus metadata modal: ${metaDelErr.message}`);
              return;
          }
          const nextMeta = { ...productCostMetadataRef.current };
          delete nextMeta[id];
          productCostMetadataRef.current = nextMeta;
          setProductCostMetadata(nextMeta);
      }
  }, []);

  const handleSaveProductCostGroup = useCallback(async (
      groupInput: Omit<ProductCostGroup, 'id' | 'updatedAt' | 'updatedBy'> & { id?: string }
  ) => {
      const nowIso = new Date().toISOString();
      const actor = profile?.name || 'Petugas';
      const currentGroups = productCostGroupsRef.current;
      let nextGroups: ProductCostGroup[];
      if (groupInput.id) {
          nextGroups = currentGroups.map(g =>
              g.id === groupInput.id
                  ? {
                        ...g,
                        name: groupInput.name.trim(),
                        unitType: groupInput.unitType,
                        costPrice: Math.max(0, Number(groupInput.costPrice) || 0),
                        notes: groupInput.notes?.trim() || undefined,
                        updatedAt: nowIso,
                        updatedBy: actor,
                    }
                  : g
          );
      } else {
          const newGroup: ProductCostGroup = {
              id: `cg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: groupInput.name.trim(),
              unitType: groupInput.unitType,
              costPrice: Math.max(0, Number(groupInput.costPrice) || 0),
              notes: groupInput.notes?.trim() || undefined,
              updatedAt: nowIso,
              updatedBy: actor,
          };
          nextGroups = [...currentGroups, newGroup];
      }
      productCostGroupsRef.current = nextGroups;
      setProductCostGroups(nextGroups);
      await saveAppSetting('productCostGroups', nextGroups);
  }, [profile, saveAppSetting]);

  const handleDeleteProductCostGroup = useCallback(async (groupId: string, keepLastPriceAsManual = true) => {
      const nowIso = new Date().toISOString();
      const actor = profile?.name || 'Petugas';
      const targetGroup = productCostGroupsRef.current.find(g => g.id === groupId);
      const nextGroups = productCostGroupsRef.current.filter(g => g.id !== groupId);
      productCostGroupsRef.current = nextGroups;
      setProductCostGroups(nextGroups);
      await saveAppSetting('productCostGroups', nextGroups);

      const currentMeta = productCostMetadataRef.current;
      let metaChanged = false;
      const nextMeta: Record<number, ProductCostMeta> = { ...currentMeta };
      const upsertRows: Array<{ productId: number; costPrice: number; costGroupId: string | null; updatedAt: string; updatedBy: string }> = [];
      const deleteIds: number[] = [];

      (Object.entries(currentMeta) as Array<[string, ProductCostMeta]>).forEach(([idStr, meta]) => {
          if (meta && meta.costGroupId === groupId) {
              metaChanged = true;
              const pid = Number(idStr);
              const fallbackPrice = keepLastPriceAsManual && targetGroup
                  ? Number(targetGroup.costPrice || meta.costPrice || 0)
                  : Number(meta.costPrice || 0);
              if (fallbackPrice > 0) {
                  nextMeta[pid] = {
                      costPrice: fallbackPrice,
                      updatedAt: nowIso,
                      updatedBy: actor,
                  };
                  upsertRows.push({
                      productId: pid,
                      costPrice: fallbackPrice,
                      costGroupId: null,
                      updatedAt: nowIso,
                      updatedBy: actor,
                  });
              } else {
                  delete nextMeta[pid];
                  deleteIds.push(pid);
              }
          }
      });

      if (metaChanged) {
          const dbOps: Promise<any>[] = [];
          if (upsertRows.length > 0) {
              const tenantId = tenantIdRef.current;
              const rowsWithTenant = tenantId ? upsertRows.map(r => ({ ...r, tenant_id: tenantId })) : upsertRows;
              dbOps.push(
                  Promise.resolve(
                      supabase.from('product_cost_metadata').upsert(rowsWithTenant, { onConflict: tenantId ? 'tenant_id,productId' : 'productId' }).then(async res => {
                          if (res.error && tenantId) {
                              const msg = (res.error.message || '').toLowerCase();
                              if (msg.includes('on conflict') || msg.includes('constraint') || res.error.code === '42P10') {
                                  return await supabase.from('product_cost_metadata').upsert(rowsWithTenant, { onConflict: 'productId' });
                              }
                          }
                          return res;
                      })
                  )
              );
          }
          if (deleteIds.length > 0) {
              dbOps.push(
                  Promise.resolve(
                      supabase.from('product_cost_metadata').delete().in('productId', deleteIds)
                  )
              );
          }
          const results = await Promise.all(dbOps);
          const firstErr = results.find(r => r?.error)?.error;
          if (firstErr) {
              alert(`Grup dihapus, tapi gagal memperbarui modal bahan produk: ${firstErr.message}`);
              return;
          }
          productCostMetadataRef.current = nextMeta;
          setProductCostMetadata(nextMeta);
      }
  }, [profile, saveAppSetting]);

  const handleBulkUpdateProductCosts = useCallback(async (
      updates: Array<{ productId: number; mode: 'group' | 'manual' | 'clear'; costGroupId?: string; costPrice?: number }>
  ) => {
      if (updates.length === 0) return;
      const nowIso = new Date().toISOString();
      const actor = profile?.name || 'Petugas';
      const nextMeta: Record<number, ProductCostMeta> = { ...productCostMetadataRef.current };
      const touchedIds = new Set<number>();

      updates.forEach(u => {
          touchedIds.add(u.productId);
          if (u.mode === 'clear') {
              delete nextMeta[u.productId];
          } else if (u.mode === 'group' && u.costGroupId) {
              const prev = nextMeta[u.productId];
              nextMeta[u.productId] = {
                  costPrice: Number(prev?.costPrice || 0),
                  costGroupId: u.costGroupId,
                  updatedAt: nowIso,
                  updatedBy: actor,
              };
          } else if (u.mode === 'manual') {
              const numericCost = Math.max(0, Number(u.costPrice) || 0);
              if (numericCost > 0) {
                  nextMeta[u.productId] = {
                      costPrice: numericCost,
                      updatedAt: nowIso,
                      updatedBy: actor,
                  };
              } else {
                  delete nextMeta[u.productId];
              }
          }
      });

      const upsertRows: Array<{ productId: number; costPrice: number; costGroupId: string | null; updatedAt: string; updatedBy: string }> = [];
      const deleteIds: number[] = [];

      touchedIds.forEach(pid => {
          const entry = nextMeta[pid];
          if (entry) {
              upsertRows.push({
                  productId: pid,
                  costPrice: Number(entry.costPrice || 0),
                  costGroupId: entry.costGroupId ?? null,
                  updatedAt: entry.updatedAt || nowIso,
                  updatedBy: entry.updatedBy || actor,
              });
          } else {
              deleteIds.push(pid);
          }
      });

      const dbOps: Promise<any>[] = [];
      if (upsertRows.length > 0) {
          const tenantId = tenantIdRef.current;
          const rowsWithTenant = tenantId ? upsertRows.map(r => ({ ...r, tenant_id: tenantId })) : upsertRows;
          dbOps.push(
              Promise.resolve(
                  supabase.from('product_cost_metadata').upsert(rowsWithTenant, { onConflict: tenantId ? 'tenant_id,productId' : 'productId' }).then(async res => {
                      if (res.error && tenantId) {
                          const msg = (res.error.message || '').toLowerCase();
                          if (msg.includes('on conflict') || msg.includes('constraint') || res.error.code === '42P10') {
                              return await supabase.from('product_cost_metadata').upsert(rowsWithTenant, { onConflict: 'productId' });
                          }
                      }
                      return res;
                  })
              )
          );
      }
      if (deleteIds.length > 0) {
          dbOps.push(
              Promise.resolve(
                  supabase.from('product_cost_metadata').delete().in('productId', deleteIds)
              )
          );
      }

      const results = await Promise.all(dbOps);
      const firstErr = results.find(r => r?.error)?.error;
      if (firstErr) {
          alert(`Gagal menyimpan pembaruan massal modal produk: ${firstErr.message}`);
          return;
      }

      productCostMetadataRef.current = nextMeta;
      setProductCostMetadata(nextMeta);
  }, [profile]);

  const handleAddInventoryItem = useCallback(async (
      newItem: Omit<InventoryItem, 'id'>,
      meta?: Partial<InventoryItemMeta>
  ) => {
      const { data, error } = await supabase.from('inventory').insert(newItem).select().single();
      if (error) {
          alert(`Gagal menambah barang inventori: ${error.message}`);
          return;
      }
      const nowIso = new Date().toISOString();
      const actor = profile?.name || 'Petugas';
      const category: InventoryCategory = meta?.category || 'Bahan Baku';
      const condition: InventoryCondition = meta?.condition || 'Baik';
      const cleanNotes = meta?.notes || undefined;
      if (data) {
          setInventory(prev => (prev.some(i => i.id === data.id) ? prev : [...prev, data as InventoryItem]));
          const entry: InventoryItemMeta = {
              category,
              condition,
              notes: cleanNotes,
              updatedAt: nowIso,
              updatedBy: actor,
          };
          const tenantId = tenantIdRef.current;
          const invMetaPayload = {
              ...(tenantId ? { tenant_id: tenantId } : {}),
              inventoryId: data.id,
              category,
              condition,
              notes: cleanNotes ?? null,
              updatedAt: nowIso,
              updatedBy: actor,
          };
          let { error: metaErr } = await supabase
              .from('inventory_metadata')
              .upsert(invMetaPayload, { onConflict: tenantId ? 'tenant_id,inventoryId' : 'inventoryId' });
          if (metaErr && tenantId) {
              const msg = (metaErr.message || '').toLowerCase();
              if (msg.includes('on conflict') || msg.includes('constraint') || metaErr.code === '42P10') {
                  const retry = await supabase.from('inventory_metadata').upsert(invMetaPayload, { onConflict: 'inventoryId' });
                  metaErr = retry.error;
              }
          }
          if (metaErr) {
              alert(`Barang inventori ditambahkan, tapi gagal menyimpan metadata: ${metaErr.message}`);
          } else {
              setInventoryMetadata(prev => ({ ...prev, [data.id]: entry }));
          }
      }
      await handleConfirmInventoryCheck(category);
  }, [profile, handleConfirmInventoryCheck]);

  const handleUpdateInventoryItem = useCallback(async (
      updatedItem: InventoryItem,
      meta?: Partial<InventoryItemMeta>
  ) => {
      const prevItem = inventory.find(i => i.id === updatedItem.id);
      const { error } = await supabase
          .from('inventory')
          .update({
              name: updatedItem.name,
              sku: updatedItem.sku,
              stock: updatedItem.stock,
              unit: updatedItem.unit,
              type: updatedItem.type,
              usageHistory: updatedItem.usageHistory,
          })
          .eq('id', updatedItem.id);
      if (error) {
          alert(`Gagal update barang inventori: ${error.message}`);
          return;
      }
      setInventory(prev => prev.map(i => (i.id === updatedItem.id ? { ...i, ...updatedItem } : i)));
      const nowIso = new Date().toISOString();
      const actor = profile?.name || 'Petugas';
      const existingMeta = inventoryMetadata[updatedItem.id];
      const category: InventoryCategory = meta?.category || existingMeta?.category || 'Bahan Baku';
      const condition: InventoryCondition = meta?.condition ?? existingMeta?.condition ?? 'Baik';
      const nextNotes = meta !== undefined && 'notes' in meta ? (meta.notes || undefined) : existingMeta?.notes;
      const entry: InventoryItemMeta = {
          category,
          condition,
          notes: nextNotes,
          updatedAt: nowIso,
          updatedBy: actor,
      };
      const tenantId = tenantIdRef.current;
      const invMetaPayload = {
          ...(tenantId ? { tenant_id: tenantId } : {}),
          inventoryId: updatedItem.id,
          category,
          condition,
          notes: nextNotes ?? null,
          updatedAt: nowIso,
          updatedBy: actor,
      };
      let { error: metaErr } = await supabase
          .from('inventory_metadata')
          .upsert(invMetaPayload, { onConflict: tenantId ? 'tenant_id,inventoryId' : 'inventoryId' });
      if (metaErr && tenantId) {
          const msg = (metaErr.message || '').toLowerCase();
          if (msg.includes('on conflict') || msg.includes('constraint') || metaErr.code === '42P10') {
              const retry = await supabase.from('inventory_metadata').upsert(invMetaPayload, { onConflict: 'inventoryId' });
              metaErr = retry.error;
          }
      }
      if (metaErr) {
          alert(`Barang inventori diperbarui, tapi gagal menyimpan metadata: ${metaErr.message}`);
      } else {
          setInventoryMetadata(prev => ({ ...prev, [updatedItem.id]: entry }));
      }
      await handleConfirmInventoryCheck(category);
      recordActivityLog({
        category: 'inventory',
        action: prevItem && prevItem.stock !== updatedItem.stock ? 'stock_adjusted' : 'inventory_updated',
        entityType: 'inventory',
        entityId: updatedItem.sku || String(updatedItem.id),
        entityLabel: updatedItem.name,
        summary: prevItem && prevItem.stock !== updatedItem.stock
          ? `Penyesuaian stok ${updatedItem.name}: ${prevItem.stock} → ${updatedItem.stock} ${updatedItem.unit} (kondisi: ${condition})`
          : `Update data inventori ${updatedItem.name} (stok: ${updatedItem.stock} ${updatedItem.unit}, kondisi: ${condition})`,
        beforeData: prevItem ? { stock: prevItem.stock, condition: existingMeta?.condition || 'Baik', category: existingMeta?.category || 'Bahan Baku' } : null,
        afterData: { stock: updatedItem.stock, condition, category },
      });
  }, [inventory, inventoryMetadata, profile, handleConfirmInventoryCheck, recordActivityLog]);

  const handleDeleteInventoryItem = useCallback(async (id: number) => {
      const { error } = await supabase.from('inventory').delete().eq('id', id);
      if (error) {
          alert(`Gagal menghapus barang inventori: ${error.message}`);
          return;
      }
      setInventory(prev => prev.filter(i => i.id !== id));
      if (inventoryMetadata[id]) {
          const { error: metaDelErr } = await supabase
              .from('inventory_metadata')
              .delete()
              .eq('inventoryId', id);
          if (metaDelErr) {
              alert(`Barang dihapus, tapi gagal menghapus metadata inventori: ${metaDelErr.message}`);
              return;
          }
          setInventoryMetadata(prev => {
              if (!(id in prev)) return prev;
              const next = { ...prev };
              delete next[id];
              return next;
          });
      }
  }, [inventoryMetadata]);
  const handleUpdateCategory = useCallback(async (c: CategoryData): Promise<{ ok: boolean; error?: string; syncedProductsCount?: number }> => {
      const trimmedName = (c.name || '').trim();
      if (!trimmedName) {
          const msg = 'Nama kategori tidak boleh kosong.';
          alert(msg);
          return { ok: false, error: msg };
      }
      const normalizedNew = trimmedName.toLowerCase();
      const duplicate = categories.find(
          item => item.id !== c.id && (item.name || '').trim().toLowerCase() === normalizedNew
      );
      if (duplicate) {
          const msg = `Nama kategori "${duplicate.name}" sudah digunakan. Gunakan nama kategori lain.`;
          alert(msg);
          return { ok: false, error: msg };
      }

      const prevCategory = categories.find(item => item.id === c.id);
      const oldName = prevCategory?.name;
      const updatedPayload = { name: trimmedName, unitType: c.unitType };

      const { error } = await supabase
          .from('categories')
          .update(updatedPayload)
          .eq('id', c.id);
      if (error) {
          alert(`Gagal memperbarui kategori: ${error.message}`);
          return { ok: false, error: error.message };
      }

      setCategories(prev => prev.map(item => (
          item.id === c.id ? { ...item, ...updatedPayload } : item
      )));

      let syncedProductsCount = 0;
      if (oldName !== undefined && oldName !== trimmedName) {
          const effectiveBranchId = isDemoMode ? null : activeBranchIdRef.current;
          const runProductSync = async (useBranchFilter: boolean) => {
              let query = supabase
                  .from('products')
                  .update({ category: trimmedName })
                  .eq('category', oldName);
              if (useBranchFilter && effectiveBranchId) {
                  query = query.eq('branch_id', effectiveBranchId);
              }
              return await query;
          };

          let { error: syncError } = await runProductSync(Boolean(effectiveBranchId));
          if (syncError && effectiveBranchId && String(syncError.message || '').toLowerCase().includes('branch_id')) {
              const retry = await runProductSync(false);
              syncError = retry.error;
          }

          if (syncError) {
              alert(`Nama kategori berhasil diperbarui, tetapi penyelarasan otomatis pada daftar produk gagal: ${syncError.message}`);
              return { ok: false, error: syncError.message };
          }

          syncedProductsCount = products.filter(p => p.category === oldName).length;
          setProducts(prev => prev.map(item => (
              item.category === oldName ? { ...item, category: trimmedName } : item
          )));
      }

      recordActivityLog({
        category: 'product',
        action: 'category_updated',
        entityType: 'category',
        entityId: String(c.id),
        entityLabel: trimmedName,
        summary: oldName && oldName !== trimmedName
          ? `Ubah kategori "${oldName}" → "${trimmedName}" (${syncedProductsCount} produk tersinkron)`
          : `Update kategori "${trimmedName}" (satuan: ${c.unitType})`,
        beforeData: prevCategory ? { name: prevCategory.name, unitType: prevCategory.unitType } : null,
        afterData: { name: trimmedName, unitType: c.unitType, syncedProductsCount },
      });

      return { ok: true, syncedProductsCount };
  }, [categories, products, isDemoMode, recordActivityLog]);

  const handleBulkUpdateProductCategory = useCallback(async (
      productIds: number[],
      targetCategoryName: string
  ): Promise<{ ok: boolean; updatedCount: number; error?: string }> => {
      const uniqueIds = Array.from(new Set(productIds.filter(id => Number.isFinite(id))));
      if (uniqueIds.length === 0) {
          return { ok: false, updatedCount: 0, error: 'Pilih minimal satu produk terlebih dahulu.' };
      }

      const trimmedTarget = (targetCategoryName || '').trim();
      const targetCategory = categories.find(c => c.name === trimmedTarget);
      if (!targetCategory) {
          return { ok: false, updatedCount: 0, error: 'Kategori tujuan tidak ditemukan pada daftar kategori aktif.' };
      }

      const effectiveBranchId = isDemoMode ? null : activeBranchIdRef.current;
      const runBulkUpdate = async (useBranchFilter: boolean) => {
          let query = supabase
              .from('products')
              .update({ category: targetCategory.name })
              .in('id', uniqueIds);
          if (useBranchFilter && effectiveBranchId) {
              query = query.eq('branch_id', effectiveBranchId);
          }
          return await query;
      };

      let { error } = await runBulkUpdate(Boolean(effectiveBranchId));
      if (error && effectiveBranchId && String(error.message || '').toLowerCase().includes('branch_id')) {
          const retry = await runBulkUpdate(false);
          error = retry.error;
      }

      if (error) {
          return { ok: false, updatedCount: 0, error: error.message };
      }

      const idSet = new Set(uniqueIds);
      const sampleNames = products.filter(item => idSet.has(item.id)).slice(0, 4).map(item => item.name);
      setProducts(prev => prev.map(item => (
          idSet.has(item.id) ? { ...item, category: targetCategory.name } : item
      )));

      recordActivityLog({
        category: 'product',
        action: 'product_category_bulk_moved',
        entityType: 'category',
        entityId: targetCategory.name,
        entityLabel: `${uniqueIds.length} produk`,
        summary: `Pindah massal ${uniqueIds.length} produk ke kategori "${targetCategory.name}"`,
        beforeData: { movedCount: uniqueIds.length, sampleProducts: sampleNames },
        afterData: { targetCategory: targetCategory.name, movedCount: uniqueIds.length },
      });

      return { ok: true, updatedCount: uniqueIds.length };
  }, [categories, products, isDemoMode, recordActivityLog]);

  const handleDeleteCategory = (id: number) => genericDeleteHandler('categories', id);
  const handleUpdateFinishing = useCallback(async (f: FinishingData, costPrice?: number) => {
      const { error } = await supabase.from('finishings').update(f).eq('id', f.id);
      if (error) {
          alert(`Gagal update data: ${error.message}`);
          return;
      }
      setFinishings(prev => prev.map(item => (item.id === f.id ? f : item)));
      if (costPrice !== undefined) {
          const numericCost = Number(costPrice || 0);
          const nextMeta = { ...finishingCostMetadataRef.current };
          if (numericCost > 0) {
              nextMeta[f.id] = {
                  costPrice: numericCost,
                  updatedAt: new Date().toISOString(),
                  updatedBy: profile?.name || 'Petugas',
              };
          } else {
              delete nextMeta[f.id];
          }
          finishingCostMetadataRef.current = nextMeta;
          setFinishingCostMetadata(nextMeta);
          await saveAppSetting('finishingCostMetadata', nextMeta);
      }
  }, [profile, saveAppSetting]);
  const handleDeleteFinishing = useCallback(async (id: number) => {
      const { error } = await supabase.from('finishings').delete().eq('id', id);
      if (error) {
          alert(`Gagal hapus data: ${error.message}`);
          return;
      }
      if (finishingCostMetadataRef.current[id]) {
          const nextMeta = { ...finishingCostMetadataRef.current };
          delete nextMeta[id];
          finishingCostMetadataRef.current = nextMeta;
          setFinishingCostMetadata(nextMeta);
          await saveAppSetting('finishingCostMetadata', nextMeta);
      }
  }, [saveAppSetting]);
  const handleUpdateCustomer = (c: CustomerData) => genericUpdateHandler('customers', c);
  const handleDeleteCustomer = (id: number) => genericDeleteHandler('customers', id);
  const handleBulkImportCustomers = useCallback(async (
    payload: {
      updates: CustomerBulkUpdateInput[];
      inserts: CustomerBulkInsertInput[];
    },
    options?: {
      batchSize?: number;
      onProgress?: (progress: CustomerBulkImportProgress) => void;
    }
  ): Promise<CustomerBulkImportResult> => {
    const updates = Array.isArray(payload.updates) ? payload.updates : [];
    const inserts = Array.isArray(payload.inserts) ? payload.inserts : [];
    const total = updates.length + inserts.length;
    if (total === 0) {
      return { insertedCount: 0, updatedCount: 0, failedUpdates: [], failedInserts: [] };
    }

    const batchSize = Math.max(10, Math.min(50, Math.floor(options?.batchSize ?? 30)));
    const effectiveBranchId = isDemoMode ? null : (activeBranchIdRef.current ?? null);
    const activeTenantId = isDemoMode ? null : (tenantIdRef.current ?? null);
    const totalUpdateBatches = Math.ceil(updates.length / batchSize);
    const totalInsertBatches = Math.ceil(inserts.length / batchSize);
    const totalBatches = Math.max(1, totalUpdateBatches + totalInsertBatches);

    const updatedRows: CustomerData[] = [];
    const insertedRows: CustomerData[] = [];
    const failedUpdates: Array<{ id: number; name: string; reason: string }> = [];
    const failedInserts: Array<{ name: string; reason: string }> = [];

    let processed = 0;
    let completedBatches = 0;
    const pauseMs = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

    const updateSingleCustomer = async (item: CustomerBulkUpdateInput) => {
      // Hanya kirim kolom name, contact, level — tidak menyentuh id, joinDate, tenant_id, branch_id
      const patch = {
        name: item.name,
        contact: item.contact,
        level: item.level,
      };
      const runUpdate = async (withBranchFilter: boolean) => {
        let query: any = supabase.from('customers').update(patch).eq('id', item.id);
        if (withBranchFilter && effectiveBranchId) {
          query = query.eq('branch_id', effectiveBranchId);
        }
        if (!isDemoMode && activeTenantId) {
          query = query.eq('tenant_id', activeTenantId);
        }
        return await query.select();
      };

      let res = await runUpdate(!isDemoMode && Boolean(effectiveBranchId));
      if (
        res.error &&
        !isDemoMode &&
        effectiveBranchId &&
        String(res.error.message || '').toLowerCase().includes('branch_id')
      ) {
        res = await runUpdate(false);
      }

      if (res.error) {
        failedUpdates.push({
          id: item.id,
          name: item.name,
          reason: res.error.message || 'Gagal memperbarui data pelanggan.',
        });
        return;
      }

      const matchedRows = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
      if (matchedRows.length === 0) {
        failedUpdates.push({
          id: item.id,
          name: item.name,
          reason: 'ID tidak ditemukan di cakupan cabang/tenant aktif (dilewati).',
        });
        return;
      }

      updatedRows.push(matchedRows[0] as CustomerData);
    };

    // Fase 1: Eksekusi pembaruan pelanggan secara bertahap (micro-chunk paralel agar aman dari rate-limit)
    const UPDATE_CONCURRENCY = 5;
    for (let i = 0; i < updates.length; i += batchSize) {
      const wave = updates.slice(i, i + batchSize);
      completedBatches += 1;
      options?.onProgress?.({
        processed,
        total,
        phase: 'update',
        batchIndex: completedBatches,
        totalBatches,
      });

      for (let j = 0; j < wave.length; j += UPDATE_CONCURRENCY) {
        const slice = wave.slice(j, j + UPDATE_CONCURRENCY);
        await Promise.all(slice.map((item) => updateSingleCustomer(item)));
        processed += slice.length;
        options?.onProgress?.({
          processed,
          total,
          phase: 'update',
          batchIndex: completedBatches,
          totalBatches,
        });
      }

      await yieldToMainThread();
      if (!isDemoMode && i + batchSize < updates.length) {
        await pauseMs(60);
      }
    }

    // Fase 2: Eksekusi penambahan pelanggan baru per batch (tanpa id; branch_id disuntik otomatis oleh proxy di mode produksi)
    for (let i = 0; i < inserts.length; i += batchSize) {
      const wave = inserts.slice(i, i + batchSize);
      completedBatches += 1;
      options?.onProgress?.({
        processed,
        total,
        phase: 'insert',
        batchIndex: completedBatches,
        totalBatches,
      });

      const nowIso = new Date().toISOString();
      const rowsToInsert = wave.map((item) => ({
        name: item.name,
        contact: item.contact,
        level: item.level,
        joinDate: nowIso,
      }));

      const { data, error } = await supabase.from('customers').insert(rowsToInsert).select();
      if (!error && Array.isArray(data)) {
        data.forEach((row: any) => insertedRows.push(row as CustomerData));
      } else {
        // Fallback per baris jika 1 batch gagal agar baris valid tetap tersimpan dan baris bermasalah tercatat jelas
        for (const item of wave) {
          const singleRes = await supabase
            .from('customers')
            .insert({
              name: item.name,
              contact: item.contact,
              level: item.level,
              joinDate: nowIso,
            })
            .select()
            .single();
          if (singleRes.error || !singleRes.data) {
            failedInserts.push({
              name: item.name,
              reason: singleRes.error?.message || error?.message || 'Gagal menambah pelanggan baru.',
            });
          } else {
            insertedRows.push(singleRes.data as CustomerData);
          }
        }
      }

      processed += wave.length;
      options?.onProgress?.({
        processed,
        total,
        phase: 'insert',
        batchIndex: completedBatches,
        totalBatches,
      });

      await yieldToMainThread();
      if (!isDemoMode && i + batchSize < inserts.length) {
        await pauseMs(60);
      }
    }

    if (updatedRows.length > 0 || insertedRows.length > 0) {
      setCustomers((prev) => mergeUniqueRecordsById<CustomerData>(prev, updatedRows, insertedRows));
      if (!isDemoMode) {
        invalidateWorkspaceBranchCache(activeTenantId, effectiveBranchId);
      }
    }

    options?.onProgress?.({
      processed: total,
      total,
      phase: 'done',
      batchIndex: totalBatches,
      totalBatches,
    });

    return {
      insertedCount: insertedRows.length,
      updatedCount: updatedRows.length,
      failedUpdates,
      failedInserts,
    };
  }, [isDemoMode]);
  const handleUpdateSupplier = (s: SupplierData) => genericUpdateHandler('suppliers', s);
  const handleDeleteSupplier = (id: number) => genericDeleteHandler('suppliers', id);
  const handleUpdateExpense = useCallback(async (
    e: ExpenseItem,
    metadata?: ExpenseMetadata,
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ): Promise<boolean> => {
    const isOwnerAccount = Boolean(
      profile && (tenantInfo?.ownerUserId ? tenantInfo.ownerUserId === profile.id : (isOwnerFlag || profile.level === 'Admin'))
    );
    const canEditFinance = Boolean(
      isDemoMode || isOwnerAccount || profile?.level === 'Admin' || profile?.level === 'Office' || profile?.level === 'Kasir'
    );
    if (!canEditFinance) {
      alert('Anda tidak memiliki izin untuk mengoreksi pengeluaran.');
      return false;
    }

    const existingExp = expenses.find(item => item.id === e.id);
    const existingMeta = expenseMetadata[e.id];
    const isPurchaseLinked = Boolean(existingMeta?.purchaseId);
    const isPayrollLinked = Object.keys(payrollExpenseLinks).some(
      (key) => payrollExpenseLinks[key]?.expenseId === e.id
    );
    const isOwnerLinked = Boolean(existingMeta?.ownerTxId);
    const isCapexExpense = Boolean(existingExp && existingExp.category === CAPEX_EXPENSE_CATEGORY);
    const isModuleLocked = isPurchaseLinked || isPayrollLinked || isOwnerLinked || isCapexExpense;
    const safeExpense: ExpenseItem = existingExp
      ? {
          ...e,
          amount: isModuleLocked ? existingExp.amount : e.amount,
          category: isModuleLocked ? existingExp.category : e.category,
          date: isPurchaseLinked ? existingExp.date : e.date,
        }
      : e;

    const effectiveFundingSource: ExpenseFundingSource =
      metadata?.fundingSource || existingMeta?.fundingSource || 'Kas Laci';
    const effectiveFundingAccountId = metadata
      ? effectiveFundingSource === 'Kas Dipegang Owner'
        ? OWNER_HOLD_ACCOUNT_ID
        : effectiveFundingSource === 'Kas Laci'
        ? undefined
        : metadata.fundingAccountId
      : existingMeta?.fundingAccountId;
    const effectiveFundingAccountName = metadata
      ? effectiveFundingSource === 'Kas Dipegang Owner'
        ? OWNER_HOLD_ACCOUNT_NAME
        : effectiveFundingSource === 'Kas Laci'
        ? 'Kas Laci'
        : metadata.fundingAccountName || 'Rekening Usaha'
      : existingMeta?.fundingAccountName;

    const allowed = await ensureCashOutAllowed({
      fundingSource: effectiveFundingSource,
      fundingAccountId: effectiveFundingAccountId,
      fundingAccountName: effectiveFundingAccountName,
      amount: Number(safeExpense.amount || 0),
      txDate: safeExpense.date,
      previousDate: existingExp?.date,
      previousOutflow: existingExp
        ? {
            fundingSource: existingMeta?.fundingSource || 'Kas Laci',
            fundingAccountId: existingMeta?.fundingAccountId,
            amount: existingExp.amount,
          }
        : undefined,
      hideBalanceAmounts: true,
    });
    if (!allowed) return false;

    const { error } = await supabase.from('expenses').update(safeExpense).eq('id', safeExpense.id);
    if (error) {
      alert(`Gagal update pengeluaran: ${error.message}`);
      return false;
    }
    setExpenses(prev => prev.map(item => (item.id === safeExpense.id ? safeExpense : item)));

    if (metadata) {
      const mergedMeta: ExpenseMetadata = {
        ...existingMeta,
        ...metadata,
        fundingSource: effectiveFundingSource,
        fundingAccountId: effectiveFundingAccountId,
        fundingAccountName: effectiveFundingAccountName,
        purchaseId: existingMeta?.purchaseId,
        ownerTxId: existingMeta?.ownerTxId,
        createdBy: existingMeta?.createdBy || profile?.name,
      };
      await upsertExpenseMetadataRow(safeExpense.id, mergedMeta);

      if (existingMeta?.purchaseId) {
        const mappedAccId =
          effectiveFundingSource === 'Transfer Bank' ? (effectiveFundingAccountId || null) : null;
        const mappedAccName =
          effectiveFundingSource === 'Transfer Bank'
            ? (effectiveFundingAccountName || null)
            : effectiveFundingSource === 'Kas Dipegang Owner'
            ? OWNER_HOLD_ACCOUNT_NAME
            : null;
        const { error: purchaseSyncErr } = await supabase
          .from('purchases')
          .update({
            fundingSource: effectiveFundingSource,
            fundingAccountId: mappedAccId,
            fundingAccountName: mappedAccName,
          })
          .eq('id', existingMeta.purchaseId);
        if (!purchaseSyncErr) {
          setPurchases(prev =>
            prev.map(p =>
              p.id === existingMeta.purchaseId
                ? {
                    ...p,
                    fundingSource: effectiveFundingSource,
                    fundingAccountId: mappedAccId || undefined,
                    fundingAccountName: mappedAccName || undefined,
                  }
                : p
            )
          );
        }
      }

      if (existingMeta?.ownerTxId) {
        const { error: txErr } = await supabase
          .from('owner_transactions')
          .update({
            amount: safeExpense.amount,
            date: safeExpense.date,
            fundingSource: effectiveFundingSource,
            fundingAccountId: effectiveFundingAccountId || null,
            fundingAccountName: effectiveFundingAccountName || null,
            notes: metadata.notes || null,
          })
          .eq('id', existingMeta.ownerTxId);
        if (txErr) {
          alert(`Pengeluaran terupdate, tapi gagal menyinkronkan transaksi owner: ${txErr.message}`);
        } else {
          setOwnerTransactions(prev =>
            prev.map(tx =>
              tx.id === existingMeta.ownerTxId
                ? {
                    ...tx,
                    amount: safeExpense.amount,
                    date: safeExpense.date,
                    fundingSource: effectiveFundingSource,
                    fundingAccountId: effectiveFundingAccountId,
                    fundingAccountName: effectiveFundingAccountName,
                    notes: metadata.notes,
                  }
                : tx
            )
          );
        }
      }
    } else if (existingMeta?.ownerTxId) {
      const linkedTxId = existingMeta.ownerTxId;
      const { error: txErr } = await supabase
        .from('owner_transactions')
        .update({ amount: safeExpense.amount, date: safeExpense.date })
        .eq('id', linkedTxId);
      if (txErr) {
        alert(`Pengeluaran terupdate, tapi gagal menyinkronkan transaksi owner: ${txErr.message}`);
      } else {
        setOwnerTransactions(prev =>
          prev.map(tx => (tx.id === linkedTxId ? { ...tx, amount: safeExpense.amount, date: safeExpense.date } : tx))
        );
      }
    }

    const linkedPayrollKeys = Object.keys(payrollExpenseLinks).filter(
      (key) => payrollExpenseLinks[key]?.expenseId === safeExpense.id
    );
    if (linkedPayrollKeys.length > 0) {
      const usedAccountId =
        effectiveFundingSource === 'Kas Dipegang Owner'
          ? OWNER_HOLD_ACCOUNT_ID
          : effectiveFundingSource === 'Kas Laci'
          ? undefined
          : effectiveFundingAccountId || undefined;
      const usedAccountName =
        effectiveFundingSource === 'Kas Dipegang Owner'
          ? OWNER_HOLD_ACCOUNT_NAME
          : effectiveFundingSource === 'Kas Laci'
          ? 'Kas Laci'
          : effectiveFundingAccountName || 'Rekening Usaha';
      const nextLinks = { ...payrollExpenseLinks };
      linkedPayrollKeys.forEach((key) => {
        nextLinks[key] = {
          ...nextLinks[key],
          paidDate: safeExpense.date,
          fundingSource: effectiveFundingSource,
          fundingAccountId: usedAccountId,
          fundingAccountName: usedAccountName,
        };
      });
      setPayrollExpenseLinks(nextLinks);
      await saveAppSetting('payrollExpenseLinks', nextLinks);
    }

    if (existingExp) {
      const oldFundingSource = existingMeta?.fundingSource || 'Kas Laci';
      const oldFundingLabel = `${oldFundingSource}${existingMeta?.fundingAccountName ? ` (${existingMeta.fundingAccountName})` : ''}`;
      const newFundingLabel = `${effectiveFundingSource}${effectiveFundingAccountName ? ` (${effectiveFundingAccountName})` : ''}`;
      const cleanReason = (auditMeta?.reason || '').trim();
      const acknowledgedWarnings = (auditMeta?.warningAcknowledged || []).filter(Boolean);

      recordActivityLog({
        category: 'payment',
        action: 'expense_edited',
        entityType: 'expense',
        entityId: String(safeExpense.id),
        entityLabel: safeExpense.name,
        summary:
          `Koreksi pengeluaran "${safeExpense.name}" (${formatAuditRp(safeExpense.amount)}): ${oldFundingLabel} [${existingExp.date}] → ${newFundingLabel} [${safeExpense.date}]` +
          (cleanReason ? ` · Alasan: ${cleanReason}` : '') +
          (acknowledgedWarnings.length > 0 ? ' · [Konfirmasi Periode]' : ''),
        beforeData: {
          amount: existingExp.amount,
          date: existingExp.date,
          fundingSource: oldFundingSource,
          fundingAccountName: existingMeta?.fundingAccountName || null,
        },
        afterData: {
          amount: safeExpense.amount,
          date: safeExpense.date,
          fundingSource: effectiveFundingSource,
          fundingAccountName: effectiveFundingAccountName || null,
          ...(cleanReason ? { reason: cleanReason } : {}),
          ...(acknowledgedWarnings.length > 0 ? { periodWarning: acknowledgedWarnings.join(' | ') } : {}),
        },
      });
    }

    if (!isDemoMode) {
      void fetchServerCashBalances();
      void fetchServerOwnerMonthlySummary(true);
    }
    return true;
  }, [
    isDemoMode,
    isOwnerFlag,
    profile,
    tenantInfo?.ownerUserId,
    expenses,
    expenseMetadata,
    payrollExpenseLinks,
    upsertExpenseMetadataRow,
    saveAppSetting,
    ensureCashOutAllowed,
    recordActivityLog,
    fetchServerCashBalances,
    fetchServerOwnerMonthlySummary,
  ]);

  const handleDeleteExpense = useCallback(async (id: number) => {
    const { error } = await supabase.from('expenses').delete().eq('id', id);
    if (error) {
      alert(`Gagal hapus data: ${error.message}`);
      return;
    }
    setExpenses(prev => prev.filter(item => item.id !== id));
    const existingMeta = expenseMetadata[id];
    if (existingMeta) {
      await deleteExpenseMetadataRow(id);

      if (existingMeta.ownerTxId) {
        const { error: txDelErr } = await supabase
          .from('owner_transactions')
          .delete()
          .eq('id', existingMeta.ownerTxId);
        if (txDelErr) {
          alert(`Pengeluaran dihapus, tapi gagal menghapus transaksi owner terkait: ${txDelErr.message}`);
          return;
        }
        setOwnerTransactions(prev => prev.filter(tx => tx.id !== existingMeta.ownerTxId));
      }
    }
    const affectedPayrollKeys = Object.keys(payrollExpenseLinks).filter(
      (key) => payrollExpenseLinks[key]?.expenseId === id
    );
    if (affectedPayrollKeys.length > 0) {
      const nextLinks = { ...payrollExpenseLinks };
      affectedPayrollKeys.forEach((key) => {
        delete nextLinks[key];
      });
      setPayrollExpenseLinks(nextLinks);
      await saveAppSetting('payrollExpenseLinks', nextLinks);
    }
    void fetchServerCashBalances();
    void fetchServerOwnerMonthlySummary(true);
  }, [expenseMetadata, deleteExpenseMetadataRow, payrollExpenseLinks, saveAppSetting, fetchServerCashBalances, fetchServerOwnerMonthlySummary]);
  const handleUpdateEmployee = (e: EmployeeData) => genericUpdateHandler('employees', e);
  const handleDeleteEmployeesBatch = useCallback(async (
    ids: number[],
    options?: { cleanupRelatedPayroll?: boolean }
  ): Promise<{ ok: boolean; error?: string }> => {
    const uniqueIds = Array.from(new Set(ids.filter((id) => Number.isFinite(id))));
    if (uniqueIds.length === 0) return { ok: true };

    if (options?.cleanupRelatedPayroll) {
      const idSet = new Set(uniqueIds);
      const relatedSalaryIds = salaries.filter(s => idSet.has(s.employeeId)).map(s => s.id);
      const relatedPayrollAttendanceIds = payrollRecords
        .filter(r => idSet.has(r.employeeId))
        .flatMap(r => (Array.isArray(r.processedAttendance) ? r.processedAttendance.map(a => a.id) : []));
      const relatedAttendanceIds = Array.from(new Set([
        ...attendance.filter(a => relatedSalaryIds.includes(a.salaryId)).map(a => a.id),
        ...relatedPayrollAttendanceIds,
      ]));

      if (relatedSalaryIds.length > 0) {
        const { error: attBySalaryErr } = await supabase.from('attendance').delete().in('salaryId', relatedSalaryIds);
        if (attBySalaryErr) return { ok: false, error: `Gagal menghapus absensi terkait: ${attBySalaryErr.message}` };
      }

      if (relatedAttendanceIds.length > 0) {
        const { error: attErr } = await supabase.from('attendance').delete().in('id', relatedAttendanceIds);
        if (attErr) return { ok: false, error: `Gagal menghapus absensi terkait: ${attErr.message}` };
      }

      const { error: payrollErr } = await supabase.from('payroll_records').delete().in('employeeId', uniqueIds);
      if (payrollErr) return { ok: false, error: `Gagal menghapus ringkasan gaji terkait: ${payrollErr.message}` };

      if (relatedSalaryIds.length > 0) {
        const { error: salErr } = await supabase.from('salaries').delete().in('id', relatedSalaryIds);
        if (salErr) return { ok: false, error: `Gagal menghapus tarif gaji terkait: ${salErr.message}` };
      }
    }

    const { error: empErr } = await supabase.from('employees').delete().in('id', uniqueIds);
    if (empErr) {
      return { ok: false, error: `Gagal menghapus data karyawan: ${empErr.message}` };
    }
    return { ok: true };
  }, [salaries, attendance, payrollRecords]);

  const handleDeleteEmployee = useCallback(async (id: number) => {
    const res = await handleDeleteEmployeesBatch([id], { cleanupRelatedPayroll: false });
    if (!res.ok && res.error) {
      alert(res.error);
    }
  }, [handleDeleteEmployeesBatch]);
  const handleAddSalary = (s: Omit<SalaryData, 'id'>) => genericAddHandler('salaries', s);
  const handleUpdateSalary = (s: SalaryData) => genericUpdateHandler('salaries', s);
  const handleDeleteSalary = (id: number) => genericDeleteHandler('salaries', id);

  const handleAddAttendance = (a: Omit<AttendanceData, 'id'>) => genericAddHandler('attendance', a);
  const handleUpdateAttendance = (a: AttendanceData) => genericUpdateHandler('attendance', a);
  const handleDeleteAttendance = (id: number) => genericDeleteHandler('attendance', id);
  const handleBulkDeleteAttendance = useCallback(async (ids: number[]) => {
      if (ids.length === 0) return;
      const { error } = await supabase.from('attendance').delete().in('id', ids);
      if (error) { alert(`Gagal mereset absensi: ${error.message}`); }
  }, []);

  const handleProcessPayroll = useCallback(async (employeeId: number, startDate: string, endDate: string, baseSalary: number, overtimePay: number, bonuses: Bonus[], deductions: Deduction[], processedAttendance: AttendanceData[]) => {
      const totalSalary = baseSalary + overtimePay + bonuses.reduce((s, b) => s + b.amount, 0) - deductions.reduce((s, d) => s + d.amount, 0);
      const newRecord: Omit<PayrollRecord, 'id'> = { employeeId, startDate, endDate, baseSalary, overtimePay, bonuses, deductions, totalSalary, processedAttendance };
      const { error } = await supabase.from('payroll_records').insert(newRecord);
      if (error) { alert(`Gagal proses gaji: ${error?.message}`); }
  }, []);
  
  const handleUpdatePayroll = (p: PayrollRecord) => genericUpdateHandler('payroll_records', p);
  const handleRevertPayroll = (id: number) => genericDeleteHandler('payroll_records', id);
  const handleBulkDeletePayrollPermanently = useCallback(async (records: PayrollRecord[]): Promise<{ ok: boolean; error?: string }> => {
    if (!records || records.length === 0) return { ok: true };

    const attendanceIds = Array.from(new Set(
      records.flatMap(r => (Array.isArray(r.processedAttendance) ? r.processedAttendance.map(a => a.id) : []))
    ));
    const payrollIds = Array.from(new Set(records.map(r => r.id)));

    if (attendanceIds.length > 0) {
      const { error: attError } = await supabase.from('attendance').delete().in('id', attendanceIds);
      if (attError) {
        return { ok: false, error: `Gagal menghapus data absensi terkait: ${attError.message}` };
      }
    }

    const { error: payrollError } = await supabase.from('payroll_records').delete().in('id', payrollIds);
    if (payrollError) {
      return { ok: false, error: `Gagal menghapus riwayat gaji: ${payrollError.message}` };
    }

    return { ok: true };
  }, []);

  const handleDeletePayrollPermanently = useCallback(async (record: PayrollRecord) => {
    const res = await handleBulkDeletePayrollPermanently([record]);
    if (!res.ok && res.error) {
      alert(res.error);
    }
  }, [handleBulkDeletePayrollPermanently]);

  const handleAddLegacyMonthlyIncome = (i: Omit<LegacyMonthlyIncome, 'id'>) => genericAddHandler('legacy_data', i);
  const handleUpdateLegacyMonthlyIncome = (i: LegacyMonthlyIncome) => genericUpdateHandler('legacy_data', i);
  const handleDeleteLegacyMonthlyIncome = (id: number) => genericDeleteHandler('legacy_data', id);
  
  const handleAddLegacyMonthlyExpense = (e: Omit<LegacyMonthlyExpense, 'id'>) => genericAddHandler('legacy_expense', e);
  const handleUpdateLegacyMonthlyExpense = (e: LegacyMonthlyExpense) => genericUpdateHandler('legacy_expense', e);
  const handleDeleteLegacyMonthlyExpense = (id: number) => genericDeleteHandler('legacy_expense', id);

  const handleAddLegacyReceivable = (r: Omit<LegacyReceivable, 'id'>) => genericAddHandler('legacy_receivables', r);
  const handleUpdateLegacyReceivable = (r: LegacyReceivable) => genericUpdateHandler('legacy_receivables', r);
  const handleDeleteLegacyReceivable = (id: number) => genericDeleteHandler('legacy_receivables', id);

  const handlePayLegacyReceivable = useCallback(async (legacyItem: LegacyReceivable, paymentDetails: Payment, newDiscount: number) => {
    // 1. Create a corresponding new order with a custom "Nota-XXXXX" ID
    const notaNumber = legacyItem.nota_id.toString().padStart(5, '0');
    const newNotaId = `Nota-${notaNumber}`;

    const newOrder: SavedOrder = {
        id: newNotaId, customer: legacyItem.customer, orderDate: legacyItem.order_date,
        orderItems: [{
            id: Date.now(), productId: null, finishing: 'Tanpa Finishing',
            description: legacyItem.description,
            length: legacyItem.length ? legacyItem.length.toString() : '0',
            width: legacyItem.width ? legacyItem.width.toString() : '0',
            qty: legacyItem.qty,
        }],
        details: legacyItem.description, totalPrice: legacyItem.amount,
    };
    
    const { error: orderError } = await supabase.from('orders').insert(newOrder);
    if (orderError) { alert(`Gagal membuat order baru dari data lama: ${orderError?.message}`); return; }
    
    // 2. Create a new receivable with payment info
    const totalPaid = paymentDetails.amount;
    let newPaymentStatus: PaymentStatus = totalPaid + newDiscount >= legacyItem.amount ? 'Lunas' : 'Belum Lunas';

    const dueDate = new Date(legacyItem.order_date);
    dueDate.setDate(dueDate.getDate() + notificationSettings.defaultDueDateDays);

    const newReceivable: ReceivableItem = {
        id: newOrder.id, customer: newOrder.customer, amount: newOrder.totalPrice,
        due: dueDate.toISOString().substring(0, 10),
        paymentStatus: newPaymentStatus,
        productionStatus: 'Telah Dikirim', // Set as delivered since it's legacy data
        payments: [paymentDetails],
        discount: newDiscount,
    };

    const { error: receivableError } = await supabase.from('receivables').insert(newReceivable);
    if (receivableError) { alert(`Order baru dibuat, tapi gagal membuat data pembayaran: ${receivableError.message}`); return; }

    // 3. Delete the legacy receivable
    const { error: deleteError } = await supabase.from('legacy_receivables').delete().eq('id', legacyItem.id);
    if (deleteError) { alert(`Pembayaran berhasil, tapi gagal menghapus data piutang lama: ${deleteError.message}`); }

  }, [notificationSettings]);

  const handleAddAsset = (a: Omit<AssetItem, 'id'>) => genericAddHandler('assets', a);
  const handleUpdateAsset = (a: AssetItem) => genericUpdateHandler('assets', a);
  const handleDeleteAsset = (id: number) => genericDeleteHandler('assets', id);
  const handleAddDebt = (d: Omit<DebtItem, 'id'>) => genericAddHandler('debts', d);
  const handleUpdateDebt = (d: DebtItem) => genericUpdateHandler('debts', d);
  const handleDeleteDebt = (id: number) => genericDeleteHandler('debts', id);
  
  useEffect(() => {
    isSwitchingBranchRef.current = isSwitchingBranch;
  }, [isSwitchingBranch]);

  const commitTenantAddonsSnapshot = useCallback(
    (next: TenantAddonsSnapshotState | null) => {
      tenantAddonsSnapshotRef.current = next;
      setTenantAddonsSnapshot(next);
      if (!next) {
        setIsOnlineStoreAddonActive(false);
        setOnlineStoreAttentionCount(0);
        return;
      }
      const cacheKey = buildWorkspaceCacheKey(next.tenantId, 'global', 'addons:status', 'default');
      setWorkspaceSessionCache(
        cacheKey,
        {
          addons: next.addons,
          version: next.version,
          etag: next.etag,
          fetchedAt: next.fetchedAt,
        },
        { ttlMs: 3 * 60 * 1000 }
      );
      const onlineStoreAccess = next.addons.online_store;
      if (onlineStoreAccess !== undefined) {
        const canAccess = Boolean(onlineStoreAccess?.canAccess);
        setIsOnlineStoreAddonActive(canAccess);
        if (!canAccess) {
          setOnlineStoreAttentionCount(0);
          // Hanya arahkan keluar jika user sedang membuka halaman Online Store (jangan tendang dari Pengaturan/Add-on)
          if (activeMenuRef.current === 'onlineStore') {
            setActiveMenu('dashboard');
          }
        }
      }
    },
    []
  );

  // Lapis 1: Snapshot entitlement Add-on tingkat tenant (1x saat login/masuk tenant + ETag/304 + invalidasi event)
  const hasAuthenticatedSession = Boolean(session);
  const tenantSubscriptionKey = [
    tenantInfo?.id || '',
    tenantInfo?.plan || '',
    tenantInfo?.status || '',
    tenantInfo?.trialEndsAt || '',
    tenantInfo?.currentPeriodEnd || '',
  ].join('|');
  const lastTenantSubscriptionKeyRef = React.useRef<string>('');

  const refreshTenantAddonsSnapshot = useCallback(
    async (options?: { forceFresh?: boolean }) => {
      const forceFresh = Boolean(options?.forceFresh);
      const currentTenantId = tenantInfo?.id || null;
      if (isDemoMode || !hasAuthenticatedSession || !currentTenantId) {
        if (tenantAddonsSnapshotRef.current !== null) {
          commitTenantAddonsSnapshot(null);
        }
        return;
      }

      // Hidrasi instan dari cache sesi jika snapshot ref belum terisi untuk tenant ini
      let currentSnapshot = tenantAddonsSnapshotRef.current;
      if (!currentSnapshot || currentSnapshot.tenantId !== currentTenantId) {
        const cacheKey = buildWorkspaceCacheKey(currentTenantId, 'global', 'addons:status', 'default');
        const cached = getWorkspaceSessionCache<{
          addons?: Partial<Record<AddonCode, EffectiveAddonAccess>>;
          version?: string | null;
          etag?: string | null;
          fetchedAt?: number;
        }>(cacheKey);
        if (cached?.addons && Object.keys(cached.addons).length > 0) {
          currentSnapshot = {
            tenantId: currentTenantId,
            addons: cached.addons,
            version: cached.version ?? null,
            etag: cached.etag ?? null,
            fetchedAt: Number(cached.fetchedAt || 0),
            isDirty: false,
          };
          commitTenantAddonsSnapshot(currentSnapshot);
        } else {
          currentSnapshot = null;
        }
      }

      // Freshness gate 60 detik: skip auto-fetch jika masih fresh & tidak dirty
      if (!forceFresh && isAddonsSnapshotFresh(currentSnapshot, currentTenantId)) {
        return;
      }

      if (addonsSnapshotInFlightRef.current && !forceFresh) {
        return addonsSnapshotInFlightRef.current;
      }

      const task = (async () => {
        try {
          const token = await getAccessToken();
          if (!token) {
            return;
          }
          const headers: Record<string, string> = {
            Authorization: `Bearer ${token}`,
          };
          if (
            !forceFresh &&
            currentSnapshot &&
            currentSnapshot.tenantId === currentTenantId &&
            currentSnapshot.etag
          ) {
            headers['If-None-Match'] = currentSnapshot.etag;
          }
          const endpoint = forceFresh
            ? '/api/tenant/addons/status?fresh=1'
            : '/api/tenant/addons/status';
          const res = await fetch(endpoint, {
            headers,
            cache: 'no-store',
          });

          if (res.status === 304 && currentSnapshot && currentSnapshot.tenantId === currentTenantId) {
            commitTenantAddonsSnapshot({
              ...currentSnapshot,
              etag: res.headers.get('ETag') || currentSnapshot.etag,
              fetchedAt: Date.now(),
              isDirty: false,
            });
            return;
          }

          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data?.ok || !data?.addons) {
            // Non-blocking: pertahankan snapshot terakhir bila jaringan sementara bermasalah
            return;
          }

          commitTenantAddonsSnapshot({
            tenantId: currentTenantId,
            addons: data.addons as Partial<Record<AddonCode, EffectiveAddonAccess>>,
            version: typeof data.version === 'string' ? data.version : null,
            etag: res.headers.get('ETag') || (typeof data.etag === 'string' ? data.etag : null),
            fetchedAt: Date.now(),
            isDirty: false,
          });
        } catch {
          // Non-blocking: pertahankan snapshot terakhir bila jaringan sementara gangguan
        } finally {
          if (addonsSnapshotInFlightRef.current === task) {
            addonsSnapshotInFlightRef.current = null;
          }
        }
      })();

      addonsSnapshotInFlightRef.current = task;
      return task;
    },
    [commitTenantAddonsSnapshot, getAccessToken, hasAuthenticatedSession, isDemoMode, tenantInfo?.id]
  );

  // Trigger Lapis 1 hanya saat sesi/tenant/jendela langganan berubah (TIDAK bergantung activeBranchId)
  useEffect(() => {
    const prevKey = lastTenantSubscriptionKeyRef.current;
    const tenantIdNow = tenantInfo?.id || '';
    if (prevKey && prevKey !== tenantSubscriptionKey && tenantIdNow) {
      const prevTenantId = prevKey.split('|')[0];
      if (prevTenantId === tenantIdNow && tenantAddonsSnapshotRef.current?.tenantId === tenantIdNow) {
        tenantAddonsSnapshotRef.current = {
          ...tenantAddonsSnapshotRef.current,
          isDirty: true,
        };
      }
    }
    lastTenantSubscriptionKeyRef.current = tenantSubscriptionKey;
    void refreshTenantAddonsSnapshot({ forceFresh: false });
  }, [hasAuthenticatedSession, isDemoMode, refreshTenantAddonsSnapshot, tenantInfo?.id, tenantSubscriptionKey]);

  // Badge perhatian Online Store: HANYA jalan jika add-on online_store aktif & tidak sedang pindah cabang
  const refreshOnlineStoreAttentionBadge = useCallback(
    async (options?: { backgroundOnly?: boolean; fresh?: boolean }) => {
      const backgroundOnly = Boolean(options?.backgroundOnly);
      const forceFresh = Boolean(options?.fresh);
      const currentTenantId = tenantInfo?.id || null;
      if (
        isDemoMode ||
        !hasAuthenticatedSession ||
        !currentTenantId ||
        !isOnlineStoreAddonActive ||
        isSwitchingBranchRef.current
      ) {
        if (!isOnlineStoreAddonActive && !backgroundOnly) {
          setOnlineStoreAttentionCount(0);
        }
        return;
      }

      // Hidrasi instan angka badge dari cache sesi cabang agar tidak berkedip ke 0
      const summaryCacheKey = buildWorkspaceCacheKey(
        currentTenantId,
        activeBranchId,
        'onlineStore:summary',
        'default'
      );
      if (!forceFresh) {
        const cachedSummary = getWorkspaceSessionCache<{
          pendingOrdersCount?: number;
          pendingCustomerAccountsCount?: number;
        }>(summaryCacheKey);
        if (cachedSummary) {
          const cachedTotal =
            Math.max(0, Number(cachedSummary.pendingOrdersCount || 0)) +
            Math.max(0, Number(cachedSummary.pendingCustomerAccountsCount || 0));
          setOnlineStoreAttentionCount(cachedTotal);
        }
      }

      try {
        const token = await getAccessToken();
        if (!token || isSwitchingBranchRef.current) {
          return;
        }
        const summaryParams = new URLSearchParams();
        if (activeBranchId) summaryParams.set('branchId', activeBranchId);
        if (forceFresh) summaryParams.set('fresh', '1');
        const query = summaryParams.toString() ? `?${summaryParams.toString()}` : '';
        const res = await fetch(`/api/tenant/online-store/summary${query}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          return;
        }
        const canAccess = Boolean(data?.addonAccess?.canAccess);
        const pendingOrdersCount = Math.max(0, Number(data?.pendingOrdersCount || 0));
        const pendingCustomerAccountsCount = Math.max(
          0,
          Number(data?.pendingCustomerAccountsCount || 0)
        );
        const totalAttention = pendingOrdersCount + pendingCustomerAccountsCount;

        setWorkspaceSessionCache(summaryCacheKey, {
          store: data.store || null,
          publishedProductCount: Number(data.publishedProductCount || 0),
          pendingCustomerAccountsCount,
          pendingOrdersCount,
          paidUnconfirmedCount: Math.max(0, Number(data?.paidUnconfirmedCount || 0)),
          schemaNotReady: Boolean(data.schemaNotReady),
        });

        if (canAccess) {
          setOnlineStoreAttentionCount(totalAttention);
        } else if (data?.addonAccess && !backgroundOnly) {
          // Sinkronkan snapshot jika akses ternyata baru saja berubah di server
          if (tenantAddonsSnapshotRef.current?.tenantId === currentTenantId) {
            tenantAddonsSnapshotRef.current = {
              ...tenantAddonsSnapshotRef.current,
              isDirty: true,
            };
          }
          void refreshTenantAddonsSnapshot({ forceFresh: false });
        }
      } catch {
        // Non-blocking: pertahankan angka badge terakhir bila jaringan sementara gangguan
      }
    },
    [
      activeBranchId,
      getAccessToken,
      hasAuthenticatedSession,
      isDemoMode,
      isOnlineStoreAddonActive,
      refreshTenantAddonsSnapshot,
      tenantInfo?.id,
    ]
  );

  // Muat badge Online Store hanya bila add-on aktif & perpindahan cabang sudah selesai
  useEffect(() => {
    if (!isOnlineStoreAddonActive || isSwitchingBranch) {
      if (!isOnlineStoreAddonActive) {
        setOnlineStoreAttentionCount(0);
      }
      return;
    }
    void refreshOnlineStoreAttentionBadge({ backgroundOnly: false });
  }, [isOnlineStoreAddonActive, isSwitchingBranch, refreshOnlineStoreAttentionBadge]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let attentionDebounceTimer: number | null = null;
    let addonsDebounceTimer: number | null = null;

    const handleTenantAddonsChanged = () => {
      if (addonsDebounceTimer !== null) {
        window.clearTimeout(addonsDebounceTimer);
      }
      addonsDebounceTimer = window.setTimeout(() => {
        addonsDebounceTimer = null;
        void refreshTenantAddonsSnapshot({ forceFresh: false });
      }, 250);
    };

    const handleLegacyOnlineStoreAddonEvent = () => {
      void refreshTenantAddonsSnapshot({ forceFresh: true });
    };

    const handleBackgroundAttentionEvent = () => {
      // Saat halaman Online Store sedang aktif, OnlineStoreWorkspace sudah memperbarui
      // badge gabungan via onAttentionCountChanged sehingga tidak perlu double-fetch /summary di App.
      if (activeMenuRef.current === 'onlineStore' || !isOnlineStoreAddonActive) {
        return;
      }
      if (attentionDebounceTimer !== null) {
        window.clearTimeout(attentionDebounceTimer);
      }
      attentionDebounceTimer = window.setTimeout(() => {
        attentionDebounceTimer = null;
        void refreshOnlineStoreAttentionBadge({ backgroundOnly: true });
      }, 350);
    };

    window.addEventListener('nalamedia:tenant-addons-changed', handleTenantAddonsChanged);
    window.addEventListener('nalamedia:online-store-addon-changed', handleLegacyOnlineStoreAddonEvent);
    window.addEventListener('nalamedia:online-store-orders-changed', handleBackgroundAttentionEvent);
    window.addEventListener('nalamedia:online-store-customers-changed', handleBackgroundAttentionEvent);
    return () => {
      if (attentionDebounceTimer !== null) {
        window.clearTimeout(attentionDebounceTimer);
      }
      if (addonsDebounceTimer !== null) {
        window.clearTimeout(addonsDebounceTimer);
      }
      window.removeEventListener('nalamedia:tenant-addons-changed', handleTenantAddonsChanged);
      window.removeEventListener('nalamedia:online-store-addon-changed', handleLegacyOnlineStoreAddonEvent);
      window.removeEventListener('nalamedia:online-store-orders-changed', handleBackgroundAttentionEvent);
      window.removeEventListener('nalamedia:online-store-customers-changed', handleBackgroundAttentionEvent);
    };
  }, [isOnlineStoreAddonActive, refreshOnlineStoreAttentionBadge, refreshTenantAddonsSnapshot]);

  const handleToggleSidebar = () => setSidebarOpen(prev => !prev);
  const handleMenuClick = (menu: MenuKey) => {
    const accessCtx = {
      isDemoMode,
      plan: tenantInfo?.plan,
      menuOverrides: tenantInfo?.menuOverrides,
    };
    if (!isMenuAllowed(menu, accessCtx)) {
      return;
    }
    if (menu === 'allBranchesReport' && (isDemoMode || !isTenantOwner)) {
      return;
    }
    if (menu === 'ownerFinance' && !isDemoMode && !isTenantOwner) {
      return;
    }
    if (menu === 'onlineStore') {
      if (isDemoMode || !isOnlineStoreAddonActive) {
        return;
      }
      if (profile && !isTenantOwner) {
        const userPerms = menuPermissions[profile.level] || [];
        if (!userPerms.includes('onlineStore') && !userPerms.includes('sales')) {
          return;
        }
      }
    } else if (!isDemoMode && profile && menu !== 'allBranchesReport') {
      const userPerms = menuPermissions[profile.level] || [];
      if (!userPerms.includes(menu)) {
        return;
      }
    }
    setShowSuspendedExport(false);
    if (menu !== 'settings') {
      setSettingsInitialTab(undefined);
    }
    if (menu === 'production') {
      setProductionSearchPreset(null);
    }
    setActiveMenu(menu);
  };
  const handleLogout = async () => {
    void clearAppBadge();
    clearWorkspaceSessionCache();
    setAuthSessionNotice(null);
    setMyAccountModalState({ isOpen: false, tab: 'profile' });
    if (isDemoMode) {
      handleExitDemoMode();
      return;
    }
    try {
      const currentToken = session?.access_token || (await getAccessToken().catch(() => null));
      await Promise.allSettled([
        unsubscribeWebPush({
          branchId: activeBranchId,
          isDemoMode: false,
          timeoutMs: 2000,
        }),
        revokeCurrentDeviceSession(currentToken),
      ]);
      clearDeviceAuthSession();
      // Gunakan scope: 'local' agar keluar di 1 perangkat tidak memutus perangkat tertaut lain milik user
      await prodSupabase.auth.signOut({ scope: 'local' });
    } finally {
      clearDeviceAuthSession();
      clearWorkspaceSessionCache();
      commitTenantAddonsSnapshot(null);
      setWorkspaceLoadError(null);
      setHasLoadedInitialData(false);
      setIsInitializingWorkspace(false);
      setIsLoadingInitialData(false);
      setIsSyncingWorkspace(false);
    }
  };

  const isTenantOwner = React.useMemo(() => {
    if (isDemoMode) return true;
    if (!profile) return false;
    if (tenantInfo?.ownerUserId) return tenantInfo.ownerUserId === profile.id;
    return isOwnerFlag || profile.level === 'Admin';
  }, [isDemoMode, profile, tenantInfo?.ownerUserId, isOwnerFlag]);

  const activeBranch = React.useMemo<BranchItem | null>(() => {
    if (branches.length === 0) return null;
    if (activeBranchId) {
      const found = branches.find((b) => b.id === activeBranchId);
      if (found) return found;
    }
    return branches.find((b) => b.isDefault) || branches[0] || null;
  }, [branches, activeBranchId]);

  const displayStoreInfo: StoreInfo = React.useMemo(() => {
    const resolved = resolveStoreBranding(
      {
        ...storeInfo,
        logoUrl: resolvedLogoUrl || (storeInfo.logoUrl && !storeInfo.logoUrl.startsWith('storage:') ? storeInfo.logoUrl : ''),
      },
      tenantInfo?.name
    );
    // Nama Toko & Logo tetap dari Toko Pusat (global), sedangkan Alamat & No. WA/Telepon mengikuti cabang aktif
    const branchAddress = activeBranch
      ? (activeBranch.isDefault
          ? (activeBranch.address?.trim() || storeInfo.address)
          : (activeBranch.address?.trim() || ''))
      : storeInfo.address;
    const branchPhone = activeBranch
      ? (activeBranch.isDefault
          ? (activeBranch.phone?.trim() || storeInfo.phone)
          : (activeBranch.phone?.trim() || ''))
      : storeInfo.phone;
    return {
      ...storeInfo,
      name: resolved.displayName,
      shortTitle: resolved.displayShortTitle,
      slogan: resolved.slogan,
      logoUrl: resolved.logoUrl,
      address: branchAddress,
      phone: branchPhone,
    };
  }, [storeInfo, resolvedLogoUrl, tenantInfo?.name, activeBranch]);

  const handleUpdateBranchContact = useCallback(async (branchId: string, contact: { address: string; phone: string }): Promise<{ ok: boolean; error?: string }> => {
    if (isDemoMode) {
      return { ok: true };
    }
    try {
      const token = await getAccessToken();
      if (!token) return { ok: false, error: 'Sesi login tidak ditemukan. Silakan masuk ulang.' };
      const res = await fetch(`/api/branches/${branchId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          address: contact.address,
          phone: contact.phone,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: body?.error || 'Gagal menyimpan alamat & WhatsApp cabang.' };
      }
      await fetchBranches(token);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server untuk menyimpan informasi cabang.' };
    }
  }, [fetchBranches, getAccessToken, isDemoMode]);

  const handlePlatformBrandingUpdated = useCallback((nextBranding: PlatformBranding) => {
    const sanitizedAssets = sanitizePlatformBrandingAssets(nextBranding?.assets);
    const sanitizedDomains = sanitizePlatformDomainConfig(nextBranding?.domains);
    const sanitizedLoginTopbar = sanitizeLoginTopbarConfig(nextBranding?.loginTopbar);
    const merged: PlatformBranding = {
      ...DEFAULT_PLATFORM_BRANDING,
      ...nextBranding,
      assets: sanitizedAssets,
      domains: sanitizedDomains,
      loginTopbar: sanitizedLoginTopbar,
      platformLogoUrl: sanitizedAssets.logoFull?.url || nextBranding?.platformLogoUrl || '',
      visibility: {
        ...DEFAULT_PLATFORM_BRANDING.visibility!,
        ...(nextBranding?.visibility || {}),
      },
    };
    setRuntimePlatformDomains(sanitizedDomains);
    setPlatformBranding(merged);
  }, []);

  const resolveFirstAccessibleMenu = useCallback((): MenuKey | null => {
    if (!profile) return null;
    const accessCtx = {
      isDemoMode,
      plan: tenantInfo?.plan,
      menuOverrides: tenantInfo?.menuOverrides,
    };
    const userPerms = menuPermissions[profile.level] || [];

    const firstMain = MENU_ITEMS.find(
      item =>
        (item.key !== 'ownerFinance' || isDemoMode || isTenantOwner) &&
        isMenuAllowed(item.key, accessCtx) &&
        (isDemoMode || userPerms.includes(item.key))
    );
    if (firstMain) return firstMain.key;

    if (
      !isDemoMode &&
      isTenantOwner &&
      !isMenuHiddenByDeveloper('allBranchesReport', accessCtx) &&
      isMenuAllowed('allBranchesReport', accessCtx)
    ) {
      return 'allBranchesReport';
    }

    if (isMenuAllowed('settings', accessCtx) && (isDemoMode || userPerms.includes('settings'))) {
      return 'settings';
    }

    return null;
  }, [isDemoMode, isTenantOwner, menuPermissions, profile, tenantInfo?.menuOverrides, tenantInfo?.plan]);

  const isMenuAccessibleForCurrentUser = useCallback(
    (menu: MenuKey): boolean => {
      if (!profile) return false;
      const accessCtx = {
        isDemoMode,
        plan: tenantInfo?.plan,
        menuOverrides: tenantInfo?.menuOverrides,
      };
      if (menu === 'allBranchesReport') {
        return (
          !isDemoMode &&
          isTenantOwner &&
          !isMenuHiddenByDeveloper('allBranchesReport', accessCtx) &&
          isMenuAllowed('allBranchesReport', accessCtx)
        );
      }
      if (menu === 'ownerFinance' && !isDemoMode && !isTenantOwner) {
        return false;
      }
      const userPerms = menuPermissions[profile.level] || [];
      return isMenuAllowed(menu, accessCtx) && (isDemoMode || userPerms.includes(menu));
    },
    [isDemoMode, isTenantOwner, menuPermissions, profile, tenantInfo?.menuOverrides, tenantInfo?.plan]
  );

  useEffect(() => {
    if (!profile) return;
    if (isMenuAccessibleForCurrentUser(activeMenu)) return;
    const fallbackMenu = resolveFirstAccessibleMenu();
    if (fallbackMenu && fallbackMenu !== activeMenu) {
      setActiveMenu(fallbackMenu);
    }
  }, [activeMenu, isMenuAccessibleForCurrentUser, profile, resolveFirstAccessibleMenu]);

  const renderContent = () => {
    if (!isMenuAccessibleForCurrentUser(activeMenu)) {
      const fallbackMenu = resolveFirstAccessibleMenu();
      if (fallbackMenu && fallbackMenu !== activeMenu) {
        return <div>Mengalihkan...</div>;
      }
      return (
        <div className="max-w-lg mx-auto my-12 bg-white border border-gray-200 rounded-xl shadow-sm p-6 text-center space-y-3">
          <h2 className="text-lg font-bold text-gray-900">Belum Ada Modul Aktif</h2>
          <p className="text-sm text-gray-600">
            Seluruh menu untuk akun atau workspace Anda sedang dinonaktifkan sementara. Silakan hubungi Admin/Owner toko atau layanan dukungan platform.
          </p>
        </div>
      );
    }

    if (activeMenu === 'allBranchesReport') {
      return (
        <AllBranchesReport
          getAccessToken={getAccessToken}
          activeBranchId={activeBranch?.id || activeBranchId}
          onSwitchBranch={handleSwitchBranch}
          isSwitchingBranch={isSwitchingBranch}
          isDemoMode={isDemoMode}
        />
      );
    }

    const userPermissions = profile ? menuPermissions[profile.level] : [];
    const requiredLazyGroups = MENU_LAZY_MODULES[activeMenu] || [];
    const pendingLazyGroups = requiredLazyGroups.filter((group) => !loadedLazyModules.includes(group));
    if (pendingLazyGroups.length > 0) {
      const currentMenuLabel =
        MENU_ITEMS.find((item) => item.key === activeMenu)?.label || 'Modul';
      const pendingDetails = `Menyiapkan ${pendingLazyGroups.map((group) => LAZY_GROUP_LABELS[group]).join(', ')}.`;
      return (
        <ModuleLazyLoadingCard
          moduleName={currentMenuLabel}
          details={pendingDetails}
          errorMessage={lazyModuleError}
          onRetry={() => {
            setLazyModuleError(null);
            void loadLazyModules(pendingLazyGroups, { forceReload: true });
          }}
        />
      );
    }

    const handleOpenReceivableSearch = (query: string) => {
      const cleaned = query.trim();
      if (cleaned) {
        setReceivablesSearchPreset({ query: cleaned, nonce: Date.now() });
      }
      handleMenuClick('receivables');
    };

    const dashboardElement = (
      <Dashboard
        onNavigate={handleMenuClick}
        onOpenReceivableSearch={handleOpenReceivableSearch}
        allOrders={allOrders}
        unprocessedOrders={unprocessedOrders}
        boardData={boardData}
        menuPermissions={userPermissions}
        expenses={expenses}
        expenseMetadata={expenseMetadata}
        purchases={purchases}
        receivables={receivables}
        products={products}
        legacyReceivables={legacyReceivables}
        paymentMethods={paymentMethods}
        wasteRecords={wasteRecords}
        wasteItemProfiles={wasteItemProfiles}
        inventory={inventory}
        inventoryMetadata={inventoryMetadata}
        storeInfo={displayStoreInfo}
        branchName={activeBranch?.name}
        isDemoMode={isDemoMode}
        isFullHistoryLoaded={isFullHistoryLoaded}
        loadedCutoffYmd={coreLoadedCutoffYmd}
        loadedHistoryRanges={loadedHistoryRanges}
        onLoadHistoryPeriod={handleLoadHistoryPeriod}
      />
    );

    switch (activeMenu) {
      case 'dashboard': return dashboardElement;
      case 'cashFlow': return <CashFlow allOrders={allOrders} unprocessedOrders={unprocessedOrders} receivables={receivables} expenses={expenses} expenseMetadata={expenseMetadata} supplierBills={supplierBills} bankInstallments={bankInstallments} privateExpenses={privateExpenses} paymentMethods={paymentMethods} cashDrawerState={cashDrawerState} cashDrawerLogs={cashDrawerLogs} cashTransfers={cashTransfers} accountBalancesMeta={accountBalancesMeta} serverCashBalances={serverCashBalances} legacyMonthlyIncomes={legacyMonthlyIncomes} legacyMonthlyExpenses={legacyMonthlyExpenses} storeInfo={displayStoreInfo} ownerMonthlyClosings={ownerMonthlyClosings} userLevel={profile?.level} isTenantOwner={isTenantOwner} onAddCashTransfer={handleAddCashTransfer} onUpdateCashTransfer={handleUpdateCashTransfer} onDeleteCashTransfer={handleDeleteCashTransfer} onSaveAccountBalanceMeta={handleSaveAccountBalanceMeta} isDemoMode={isDemoMode} isFullHistoryLoaded={isFullHistoryLoaded} loadedCutoffYmd={coreLoadedCutoffYmd} loadedHistoryRanges={loadedHistoryRanges} onLoadHistoryPeriod={handleLoadHistoryPeriod} onLoadFullHistory={handleLoadFullHistoryOnDemand} />;
      case 'ownerFinance': return <OwnerFinance config={ownerFinanceConfig} transactions={ownerTransactions} monthlyClosings={ownerMonthlyClosings} allOrders={allOrders} receivables={receivables} expenses={expenses} expenseMetadata={expenseMetadata} purchases={purchases} supplierBills={supplierBills} bankInstallments={bankInstallments} privateExpenses={privateExpenses} paymentMethods={paymentMethods} cashDrawerState={cashDrawerState} cashDrawerLogs={cashDrawerLogs} cashTransfers={cashTransfers} accountBalancesMeta={accountBalancesMeta} userLevel={profile?.level} isTenantOwner={isTenantOwner} activeBranchId={activeBranch?.id || activeBranchId} activeBranchName={activeBranch?.name} getAccessToken={getAccessToken} serverCashBalances={serverCashBalances} serverMonthlySummary={serverOwnerMonthlySummary} isLoadingServerMonthlySummary={isLoadingServerOwnerMonthlySummary} onRefreshServerMonthlySummary={() => void fetchServerOwnerMonthlySummary(true)} isDemoMode={isDemoMode} isFullHistoryLoaded={isFullHistoryLoaded} loadedCutoffYmd={coreLoadedCutoffYmd} onLoadHistoryPeriod={handleLoadHistoryPeriod} onLoadFullHistory={handleLoadFullHistoryOnDemand} onNavigateMenu={handleMenuClick} payrollRecords={payrollRecords} assets={assets} debts={debts} suppliers={suppliers} legacyReceivables={legacyReceivables} products={products} categories={categories} finishings={finishings} customers={customers} productCostMetadata={productCostMetadata} productCostGroups={productCostGroups} finishingCostMetadata={finishingCostMetadata} wasteRecords={wasteRecords} legacyMonthlyIncomes={legacyMonthlyIncomes} legacyMonthlyExpenses={legacyMonthlyExpenses} unprocessedOrders={unprocessedOrders} inventory={inventory} menuPermissions={userPermissions} storeInfo={displayStoreInfo} onSaveConfig={handleSaveOwnerFinanceConfig} onPaySalary={handlePayOwnerSalary} onAccrueSalary={handleAccrueOwnerSalary} onCloseMonth={handleCloseOwnerMonth} onDeleteMonthlyClosing={handleDeleteOwnerMonthlyClosing} onPayoutBonus={handlePayoutOwnerBonus} onWithdrawPrive={handleWithdrawOwnerPrive} onUseAllocationBucket={handleUseOwnerAllocationBucket} onUpdateTransaction={handleUpdateOwnerTransaction} onDeleteTransaction={handleDeleteOwnerTransaction} onAddCashTransfer={handleAddCashTransfer} onAddAsset={handleAddAsset} onUpdateAsset={handleUpdateAsset} onDeleteAsset={handleDeleteAsset} onAddDebt={handleAddDebt} onUpdateDebt={handleUpdateDebt} onDeleteDebt={handleDeleteDebt} />;
      case 'sales': return <Sales unprocessedOrders={unprocessedOrders} onSaveOrder={handleSaveOrder} onUpdateOrder={handleUpdateOrder} onProcessOrder={handleProcessOrder} onDeleteOrder={handleDeleteOrder} products={products} categories={categories} finishings={finishings} customers={customers} onAddCustomer={handleAddCustomer} allOrders={allOrders} boardData={boardData} noteCounter={noteCounter} notePrefix={notePrefix} onUpdateNoteSettings={handleUpdateNoteSettings} receivables={receivables} profile={profile} onSaveLegacyOrder={handleSaveLegacyOrder} productCostMetadata={productCostMetadata} productCostGroups={productCostGroups} finishingCostMetadata={finishingCostMetadata} storeInfo={displayStoreInfo} paymentMethods={paymentMethods} isTenantOwner={isTenantOwner} isDemoMode={isDemoMode} tenantPlan={tenantInfo?.plan} activeBranchId={activeBranch?.id || activeBranchId} getAccessToken={getAccessToken} isFullHistoryLoaded={isFullHistoryLoaded} tenantAiSettings={tenantAiSettings} pendingOnlineStoreOrderForPos={pendingOnlineStoreOrderForPos} onClearPendingOnlineStoreOrderForPos={() => setPendingOnlineStoreOrderForPos(null)} onOpenOnlineStoreOrder={(preset) => { setOnlineStoreFocusPreset({ query: preset?.query, subFilter: preset?.subFilter || 'paid_unconfirmed', nonce: Date.now() }); handleMenuClick('onlineStore'); }} />;
      case 'onlineStore': return <OnlineStoreWorkspace tenantId={tenantInfo?.id || profile?.tenantId || null} activeBranchId={activeBranch?.id || activeBranchId} activeBranchName={activeBranch?.name} storeName={displayStoreInfo.name} isTenantOwner={isTenantOwner} isDemoMode={isDemoMode} getAccessToken={getAccessToken} products={products} categories={categories} finishings={finishings} customers={customers} productCostMetadata={productCostMetadata} productCostGroups={productCostGroups} finishingCostMetadata={finishingCostMetadata} onAddCustomer={handleAddCustomer} onSaveOrderToPos={handleSaveOnlineStoreOrderToPos} onSendOrderToPos={(order) => { setPendingOnlineStoreOrderForPos(order); handleMenuClick('sales'); }} onOpenOnlineStoreSettings={() => { setSettingsInitialTab('addons'); setActiveMenu('settings'); }} onOpenReceivableByNota={handleOpenReceivableSearch} onPosDataChanged={() => void handleManualSyncWorkspace('Menyinkronkan order POS Online Store...')} onPosCustomerCreated={(created) => { setCustomers((prev) => prev.some((c) => c.id === created.id) ? prev : [...prev, { id: created.id, name: created.name, contact: created.contact, level: created.level, joinDate: created.joinDate }]); }} focusPreset={onlineStoreFocusPreset} onClearFocusPreset={() => setOnlineStoreFocusPreset(null)} onAttentionCountChanged={(nextCount) => setOnlineStoreAttentionCount(Math.max(0, nextCount))} />;
      case 'receivables': return <Receivables receivables={receivables} unprocessedOrders={unprocessedOrders} legacyReceivables={legacyReceivables} allOrders={allOrders} boardData={boardData} products={products} finishings={finishings} customers={customers} categories={categories} onProcessPayment={handleProcessPayment} onPayUnprocessedOrder={handlePayUnprocessedOrder} onPayLegacyReceivable={handlePayLegacyReceivable} onBulkProcessPayment={handleBulkProcessPayment} onUpdatePaidPayments={handleUpdateReceivablePayments} onRefreshReceivable={handleRefreshSingleReceivable} getAccessToken={getAccessToken} expenses={expenses} expenseMetadata={expenseMetadata} supplierBills={supplierBills} bankInstallments={bankInstallments} privateExpenses={privateExpenses} initialCash={initialCash} cashDrawerState={cashDrawerState} cashDrawerLogs={cashDrawerLogs} cashTransfers={cashTransfers} accountBalancesMeta={accountBalancesMeta} ownerMonthlyClosings={ownerMonthlyClosings} storeCashSnapshot={liveStoreCashSnapshot} currentUserName={profile?.name} userLevel={profile?.level} isTenantOwner={isTenantOwner} onUpdateInitialCash={handleUpdateInitialCash} onUpdateCashDrawerInitial={handleUpdateCashDrawerInitial} onSetorCash={handleSetorCash} onUpdateCashDrawerLog={handleUpdateCashDrawerLog} onDeleteCashDrawerLog={handleDeleteCashDrawerLog} paymentMethods={paymentMethods} storeInfo={displayStoreInfo} platformBranding={platformBranding} tenantPublicSlug={isDemoMode ? null : tenantInfo?.publicSlug} onUpdateDueDate={handleUpdateReceivableDueDate} onBulkUpdateDueDate={handleBulkUpdateReceivableDueDate} notificationSettings={notificationSettings} isDemoMode={isDemoMode} isFullHistoryLoaded={isFullHistoryLoaded} externalSearchPreset={receivablesSearchPreset} onSearchHistory={handleSearchReceivablesHistory} onOpenQRScanner={handleOpenQRScannerFromReceivables} />;
      case 'expenses': return <Expenses expenses={expenses} expenseMetadata={expenseMetadata} suppliers={suppliers} supplierBills={supplierBills} debts={debts} bankInstallments={bankInstallments} privateExpenses={privateExpenses} paymentMethods={paymentMethods} storeCashSnapshot={liveStoreCashSnapshot} cashDrawerState={cashDrawerState} cashDrawerLogs={cashDrawerLogs} accountBalancesMeta={accountBalancesMeta} ownerMonthlyClosings={ownerMonthlyClosings} storeInfo={displayStoreInfo} menuPermissions={userPermissions} userLevel={profile?.level} isTenantOwner={isTenantOwner} isDemoMode={isDemoMode} isFullHistoryLoaded={isFullHistoryLoaded} onSearchExpensesHistory={handleSearchExpensesHistory} plan={tenantInfo?.plan} menuOverrides={tenantInfo?.menuOverrides} onAddExpense={handleAddExpense} onUpdateExpense={handleUpdateExpense} onDeleteExpense={handleDeleteExpense} onAddSupplierBill={handleAddSupplierBill} onAddSupplierBillsBatch={handleAddSupplierBillsBatch} onUpdateSupplierBill={handleUpdateSupplierBill} onPaySupplierBill={handlePaySupplierBill} onBulkPaySupplierBills={handleBulkPaySupplierBills} onUpdateSupplierBillPayment={handleUpdateSupplierBillPayment} onDeleteSupplierBillPayment={handleDeleteSupplierBillPayment} onDeleteSupplierBill={handleDeleteSupplierBill} onAddBankInstallment={handleAddBankInstallment} onUpdateBankInstallment={handleUpdateBankInstallment} onPayBankInstallment={handlePayBankInstallment} onUpdateBankInstallmentPayment={handleUpdateBankInstallmentPayment} onDeleteBankInstallmentPayment={handleDeleteBankInstallmentPayment} onDeleteBankInstallment={handleDeleteBankInstallment} onAddPrivateExpense={handleAddPrivateExpense} onUpdatePrivateExpense={handleUpdatePrivateExpense} onToggleReimbursePrivateExpense={handleToggleReimbursePrivateExpense} onDeletePrivateExpense={handleDeletePrivateExpense} />;
      case 'purchases': return <Purchases purchases={purchases} suppliers={suppliers} supplierBills={supplierBills} expenseMetadata={expenseMetadata} inventory={inventory} inventoryMetadata={inventoryMetadata} paymentMethods={paymentMethods} storeCashSnapshot={liveStoreCashSnapshot} cashDrawerState={cashDrawerState} cashDrawerLogs={cashDrawerLogs} accountBalancesMeta={accountBalancesMeta} ownerMonthlyClosings={ownerMonthlyClosings} currentUserName={profile?.name} userLevel={profile?.level} isTenantOwner={isTenantOwner} onAddPurchase={handleAddPurchase} onUpdatePurchasePayment={handleUpdatePurchasePayment} onDeletePurchase={handleDeletePurchase} onAddInventoryItem={handleAddInventoryItem} isDemoMode={isDemoMode} isFullPurchasesLoaded={isFullPurchasesLoaded} loadedCutoffYmd={purchasesLoadedCutoffYmd} loadedPurchaseRanges={loadedPurchaseRanges} onLoadPurchasesPeriod={handleLoadPurchasesPeriod} />;
      case 'inventory': return <Inventory inventory={inventory} purchases={purchases} inventoryMetadata={inventoryMetadata} inventoryCheckStatus={inventoryCheckStatus} stockOpnameLogs={stockOpnameLogs} wasteRecords={wasteRecords} wasteItemProfiles={wasteItemProfiles} productCostGroups={productCostGroups} currentUserName={profile?.name} userLevel={profile?.level} isTenantOwner={isTenantOwner} onRecordStockOpname={handleRecordStockOpname} onDeleteStockOpnameRecord={isTenantOwner || profile?.level === 'Admin' ? handleDeleteStockOpnameRecord : undefined} onAddWasteRecord={handleAddWasteRecord} onDeleteWasteRecord={handleDeleteWasteRecord} onSaveWasteItemProfile={handleSaveWasteItemProfile} onDeleteWasteItemProfile={handleDeleteWasteItemProfile} onUseStock={handleUseStock} onAddInventoryItem={handleAddInventoryItem} onUpdateInventoryItem={handleUpdateInventoryItem} onDeleteInventoryItem={handleDeleteInventoryItem} onConfirmInventoryCheck={handleConfirmInventoryCheck} notificationSettings={notificationSettings} />;
      case 'production': return <Production boardData={boardData} allOrders={allOrders} unprocessedOrders={unprocessedOrders} receivables={receivables} products={products} categories={categories} onProductionMove={handleProductionMove} onDeliverOrder={handleDeliverOrder} onCancelQueue={handleCancelQueue} isDemoMode={isDemoMode} isFullHistoryLoaded={isFullHistoryLoaded} notificationSettings={notificationSettings} userLevel={profile?.level} isTenantOwner={isTenantOwner} externalSearchPreset={productionSearchPreset} onSearchDeliveredHistory={handleSearchProductionDeliveredHistory} />;
      case 'printLayout': return <PrintLayout allOrders={allOrders} unprocessedOrders={unprocessedOrders} receivables={receivables} products={products} categories={categories} finishings={finishings} storeInfo={displayStoreInfo} finishingSpaceRules={finishingSpaceRules} onSaveFinishingSpaceRules={handleSaveFinishingSpaceRules} />;
      case 'payroll': return <Payroll salaries={salaries} employees={employees} attendance={attendance} payrollRecords={payrollRecords} payrollExpenseLinks={payrollExpenseLinks} expenses={expenses} expenseMetadata={expenseMetadata} paymentMethods={paymentMethods} storeCashSnapshot={liveStoreCashSnapshot} cashDrawerState={cashDrawerState} cashDrawerLogs={cashDrawerLogs} accountBalancesMeta={accountBalancesMeta} ownerMonthlyClosings={ownerMonthlyClosings} menuPermissions={userPermissions} userLevel={profile?.level} isTenantOwner={isTenantOwner} storeInfo={displayStoreInfo} onAddAttendance={handleAddAttendance} onUpdateAttendance={handleUpdateAttendance} onDeleteAttendance={handleDeleteAttendance} onBulkDeleteAttendance={handleBulkDeleteAttendance} onProcessPayroll={handleProcessPayroll} onUpdatePayroll={handleUpdatePayroll} onRevertPayroll={handleRevertPayroll} onDeletePayrollPermanently={handleDeletePayrollPermanently} onBulkDeletePayrollPermanently={handleBulkDeletePayrollPermanently} onPayPayrollToExpense={handlePayPayrollToExpense} onUpdatePayrollPayment={handleUpdatePayrollPayment} isDemoMode={isDemoMode} isFullPayrollLoaded={isFullPayrollLoaded} loadedCutoffYmd={payrollLoadedCutoffYmd} loadedPayrollRanges={loadedPayrollRanges} onLoadPayrollPeriod={handleLoadPayrollPeriod} />;
      case 'masterData': return <MasterData products={products} productCostMetadata={productCostMetadata} productCostGroups={productCostGroups} finishingCostMetadata={finishingCostMetadata} categories={categories} finishings={finishings} customers={customers} suppliers={suppliers} employees={employees} salaries={salaries} attendance={attendance} payrollRecords={payrollRecords} menuPermissions={userPermissions} userLevel={profile?.level} storeInfo={displayStoreInfo} isDemoMode={isDemoMode} onSearchMasterData={handleSearchMasterData} onAddProduct={handleAddProduct} onUpdateProduct={handleUpdateProduct} onDeleteProduct={handleDeleteProduct} onSaveProductCostGroup={handleSaveProductCostGroup} onDeleteProductCostGroup={handleDeleteProductCostGroup} onBulkUpdateProductCosts={handleBulkUpdateProductCosts} onBulkUpdateProductCategory={handleBulkUpdateProductCategory} onAddCategory={handleAddCategory} onUpdateCategory={handleUpdateCategory} onDeleteCategory={handleDeleteCategory} onAddFinishing={handleAddFinishing} onUpdateFinishing={handleUpdateFinishing} onDeleteFinishing={handleDeleteFinishing} onAddCustomer={handleAddCustomer} onUpdateCustomer={handleUpdateCustomer} onDeleteCustomer={handleDeleteCustomer} onBulkImportCustomers={handleBulkImportCustomers} onAddSupplier={handleAddSupplier} onUpdateSupplier={handleUpdateSupplier} onDeleteSupplier={handleDeleteSupplier} onAddEmployee={handleAddEmployee} onUpdateEmployee={handleUpdateEmployee} onDeleteEmployee={handleDeleteEmployee} onDeleteEmployeesBatch={handleDeleteEmployeesBatch} />;
      case 'managementData': return <Management allOrders={allOrders} products={products} productCostMetadata={productCostMetadata} productCostGroups={productCostGroups} finishings={finishings} customers={customers} categories={categories} inventory={inventory} inventoryMetadata={inventoryMetadata} suppliers={suppliers} expenses={expenses} expenseMetadata={expenseMetadata} payrollExpenseLinks={payrollExpenseLinks} paymentMethods={paymentMethods} storeCashSnapshot={liveStoreCashSnapshot} cashDrawerState={cashDrawerState} cashDrawerLogs={cashDrawerLogs} accountBalancesMeta={accountBalancesMeta} ownerMonthlyClosings={ownerMonthlyClosings} employees={employees} salaries={salaries} attendance={attendance} payrollRecords={payrollRecords} menuPermissions={userPermissions} userLevel={profile?.level} isTenantOwner={isTenantOwner} onUpdateOrder={handleUpdateOrder} onDeleteOrder={handleDeleteOrder} onUpdateProduct={handleUpdateProduct} onDeleteProduct={handleDeleteProduct} onUpdateCategory={handleUpdateCategory} onDeleteCategory={handleDeleteCategory} onUpdateFinishing={handleUpdateFinishing} onDeleteFinishing={handleDeleteFinishing} onUpdateCustomer={handleUpdateCustomer} onDeleteCustomer={handleDeleteCustomer} onUpdateSupplier={handleUpdateSupplier} onDeleteSupplier={handleDeleteSupplier} onUpdateExpense={handleUpdateExpense} onDeleteExpense={handleDeleteExpense} onUpdateEmployee={handleUpdateEmployee} onDeleteEmployee={handleDeleteEmployee} onDeleteEmployeesBatch={handleDeleteEmployeesBatch} onAddSalary={handleAddSalary} onUpdateSalary={handleUpdateSalary} onDeleteSalary={handleDeleteSalary} onAddInventoryItem={handleAddInventoryItem} onUpdateInventoryItem={handleUpdateInventoryItem} onDeleteInventoryItem={handleDeleteInventoryItem} isDemoMode={isDemoMode} isFullHistoryLoaded={isFullHistoryLoaded} loadedCutoffYmd={coreLoadedCutoffYmd} loadedHistoryRanges={loadedHistoryRanges} onLoadHistoryPeriod={handleLoadHistoryPeriod} onSearchOrdersHistory={handleSearchReceivablesHistory} onSearchExpensesHistory={handleSearchExpensesHistory} onSearchMasterData={handleSearchMasterData} />;
      case 'reports': return <Reports allOrders={allOrders} unprocessedOrders={unprocessedOrders} expenses={expenses} expenseMetadata={expenseMetadata} purchases={purchases} inventoryMetadata={inventoryMetadata} inventoryCheckStatus={inventoryCheckStatus} productCostMetadata={productCostMetadata} productCostGroups={productCostGroups} finishingCostMetadata={finishingCostMetadata} supplierBills={supplierBills} bankInstallments={bankInstallments} privateExpenses={privateExpenses} cashDrawerState={cashDrawerState} cashDrawerLogs={cashDrawerLogs} cashTransfers={cashTransfers} accountBalancesMeta={accountBalancesMeta} serverCashBalances={serverCashBalances} ownerFinanceConfig={ownerFinanceConfig} ownerTransactions={ownerTransactions} ownerMonthlyClosings={ownerMonthlyClosings} receivables={receivables} products={products} customers={customers} suppliers={suppliers} paymentMethods={paymentMethods} inventory={inventory} categories={categories} finishings={finishings} menuPermissions={userPermissions} legacyMonthlyIncomes={legacyMonthlyIncomes} legacyMonthlyExpenses={legacyMonthlyExpenses} legacyReceivables={legacyReceivables} assets={assets} debts={debts} notificationSettings={notificationSettings} storeInfo={displayStoreInfo} isDemoMode={isDemoMode} plan={tenantInfo?.plan} menuOverrides={tenantInfo?.menuOverrides} isFullHistoryLoaded={isFullHistoryLoaded} loadedCutoffYmd={coreLoadedCutoffYmd} loadedHistoryRanges={loadedHistoryRanges} onLoadHistoryPeriod={handleLoadHistoryPeriod} onLoadFullHistory={handleLoadFullHistoryOnDemand} onAddLegacyMonthlyIncome={handleAddLegacyMonthlyIncome} onUpdateLegacyMonthlyIncome={handleUpdateLegacyMonthlyIncome} onDeleteLegacyMonthlyIncome={handleDeleteLegacyMonthlyIncome} onAddLegacyMonthlyExpense={handleAddLegacyMonthlyExpense} onUpdateLegacyMonthlyExpense={handleUpdateLegacyMonthlyExpense} onDeleteLegacyMonthlyExpense={handleDeleteLegacyMonthlyExpense} onAddLegacyReceivable={handleAddLegacyReceivable} onUpdateLegacyReceivable={handleUpdateLegacyReceivable} onDeleteLegacyReceivable={handleDeleteLegacyReceivable} />;
      case 'settings': return <Settings users={users} branches={branches} activeBranch={activeBranch} isTenantOwner={isTenantOwner} menuPermissions={menuPermissions} currentUser={profile} currentUserLevel={profile!.level} notificationSettings={notificationSettings} tenantAiSettings={tenantAiSettings} onTenantAiSettingsUpdated={(next) => { setTenantAiSettings(next); setCachedTenantAiSettings(next); }} tenantAddonsSnapshot={tenantAddonsSnapshot} onTenantAddonsSnapshotUpdated={commitTenantAddonsSnapshot} storeInfo={storeInfo} displayStoreInfo={displayStoreInfo} resolvedLogoUrl={resolvedLogoUrl} themeSettings={themeSettings} tenantInfo={tenantInfo} platformBranding={platformBranding} paymentMethods={paymentMethods} initialTab={settingsInitialTab} isDemoMode={isDemoMode} getAccessToken={getAccessToken} onBranchesChanged={fetchBranches} onRefreshTenant={refreshTenantInfo} onImportCompleted={() => handleManualSyncWorkspace('Memuat ulang data hasil impor...')} onOpenSuspendedExport={() => { setShowSuspendedExport(true); setActiveMenu('dashboard'); }} onForceLocalLogout={() => { void handleLogout(); }} onCreateTeamMember={handleCreateTeamMember} onResetTeamPassword={handleResetTeamPassword} onDeleteTeamMember={handleDeleteTeamMember} onUpdateUser={handleUpdateUser} onUpdateMenuPermissions={handleUpdateMenuPermissions} onUpdateNotificationSettings={handleUpdateNotificationSettings} onUpdateStoreInfo={handleUpdateStoreInfo} onUpdateBranchContact={handleUpdateBranchContact} onUploadStoreLogo={handleUploadStoreLogo} onUpdateThemeSettings={handleUpdateThemeSettings} onUpdatePaymentMethods={handleUpdatePaymentMethods} onFetchActivityLogs={fetchActivityLogs} onRecordActivityLog={recordActivityLog} />;
      default: return dashboardElement;
    }
  };

  if (isOnlineStoreRoute) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-stone-50 flex items-center justify-center p-6">
            <div className="text-center space-y-3">
              <div className="w-8 h-8 rounded-full border-2 border-stone-300 border-t-slate-800 animate-spin mx-auto" />
              <p className="text-xs font-medium text-slate-500">Memuat etalase toko...</p>
            </div>
          </div>
        }
      >
        <PublicOnlineStoreApp platformBranding={platformBranding} />
      </Suspense>
    );
  }

  if (isCekOrderRoute) {
    return <PublicOrderTrackingView loginBackground={platformBranding?.loginBackground} />;
  }

  if (isDevRoute) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center p-4">
            <div className="text-center space-y-3">
              <div className="w-10 h-10 rounded-full border-2 border-slate-700 border-t-pink-500 animate-spin mx-auto" />
              <p className="text-sm text-slate-400">Memuat Portal Developer...</p>
            </div>
          </div>
        }
      >
        <DeveloperPortal
          platformBranding={platformBranding}
          onPlatformBrandingUpdated={handlePlatformBrandingUpdated}
          onPreviewAccentColorChange={setDevAccentPreviewHex}
          currentTenantId={isDemoMode ? null : tenantInfo?.id}
          onCurrentTenantUpdated={(updated) => {
            if (!isDemoMode && updated?.id && updated.id === tenantIdRef.current) {
              setTenantInfo(updated);
            }
          }}
        />
      </Suspense>
    );
  }

  if (isRegisterRoute) {
    return <RegisterPage platformBranding={platformBranding} onEnterDemoMode={handleEnterDemoMode} />;
  }

  if (isDemoExpiredModalOpen) {
    return (
      <div className="min-h-screen bg-slate-900/80 flex items-center justify-center p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="demo-expired-title"
          className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 sm:p-8 text-center space-y-5 border border-slate-200"
        >
          <div className="w-14 h-14 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
            <ExclamationTriangleIcon className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <h1 id="demo-expired-title" className="text-xl font-extrabold text-slate-900">
              Waktu Demo 1 Jam Telah Habis
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sesi <strong>Uji Cepat Demo 1 Jam</strong> Anda telah berakhir. Seluruh data simulasi dan kredensial lokal di browser telah dihapus secara otomatis.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={handleRestartDemo}
              className="flex-1 py-2.5 px-4 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-bold shadow-sm transition-colors"
            >
              Mulai Ulang Demo
            </button>
            <button
              type="button"
              onClick={() => {
                setIsDemoExpiredModalOpen(false);
                if (typeof window !== 'undefined') {
                  window.history.replaceState({}, '', '/');
                  setCurrentPathname('/');
                }
              }}
              className="flex-1 py-2.5 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold transition-colors"
            >
              Ke Halaman Masuk
            </button>
          </div>
        </div>
      </div>
    );
  }

  const shouldShowWorkspaceInitOverlay =
    isInitializingWorkspace ||
    (Boolean(session) && !unprovisionedNotice && (isLoadingInitialData || !hasLoadedInitialData || Boolean(workspaceLoadError)));

  if (shouldShowWorkspaceInitOverlay) {
    const overlayStoreName =
      tenantInfo?.name ||
      selectedTenant?.name ||
      (storeInfo.name !== DEFAULT_STORE_FULL_NAME ? storeInfo.name : undefined);
    const overlayLogoUrl =
      resolvedLogoUrl ||
      selectedTenant?.logo_url ||
      resolvePlatformAssetUrl(platformBranding, 'logoSquare');

    return (
      <WorkspaceInitOverlay
        logoUrl={overlayLogoUrl}
        storeName={overlayStoreName}
        branchName={activeBranch?.name || null}
        progress={workspaceLoadProgress}
        errorMessage={workspaceLoadError}
        isDemoMode={isDemoMode}
        onRetry={() => {
          setWorkspaceLoadError(null);
          void initializeSessionRef.current?.();
        }}
        onLogout={handleLogout}
      />
    );
  }

  if (!isDemoMode && !isSupabaseConfigured) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-xl shadow-lg max-w-lg w-full p-6 sm:p-8 space-y-4 text-center">
          {platformBranding.visibility?.showPlatformLogo !== false && (
            <div className="flex justify-center">
              <img
                src={resolvePlatformAssetUrl(platformBranding, 'logoFull')}
                alt={`${platformBranding.platformName} Logo`}
                className="h-14 w-auto"
              />
            </div>
          )}
          <h1 className="text-xl font-bold text-gray-800">
            Layanan Aplikasi Belum Siap
          </h1>
          <p className="text-sm text-gray-600">
            Koneksi layanan server belum terhubung dengan lengkap. Silakan hubungi tim pengelola sistem untuk memeriksa konfigurasi aplikasi.
          </p>
        </div>
      </div>
    );
  }

  if (!session) {
    if (currentPathname === '/login' && selectedTenant) {
      return (
        <Login
          selectedTenant={selectedTenant}
          platformBranding={platformBranding}
          sessionNotice={authSessionNotice}
          onChangeTenant={handleChangeTenant}
          onSignInStart={handleSignInStart}
          onSignInComplete={handleSignInComplete}
        />
      );
    }
    return (
      <>
        {authSessionNotice && (
          <div className="fixed top-3 inset-x-0 z-50 px-4 flex justify-center pointer-events-none">
            <div className="pointer-events-auto max-w-lg w-full bg-amber-50 border border-amber-300 text-amber-900 rounded-lg shadow-md px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs leading-relaxed">
              <span>{authSessionNotice}</span>
              <button
                type="button"
                onClick={() => setAuthSessionNotice(null)}
                className="text-amber-700 hover:text-amber-950 font-bold flex-shrink-0"
                aria-label="Tutup pemberitahuan"
              >
                &times;
              </button>
            </div>
          </div>
        )}
        <TenantSelector
          platformBranding={platformBranding}
          onTenantSelected={handleTenantSelected}
          onNavigateToRegister={handleNavigateToRegister}
        />
      </>
    );
  }

  if (unprovisionedNotice) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-xl shadow-lg max-w-md w-full p-6 sm:p-8 text-center space-y-4 border border-gray-200">
          <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
            <ExclamationTriangleIcon className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-gray-900">Akses Workspace Tidak Tersedia</h1>
          <p className="text-sm text-gray-600">{unprovisionedNotice}</p>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-2.5 px-4 rounded-lg bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800"
          >
            Keluar Akun
          </button>
        </div>
      </div>
    );
  }

  if (tenantInfo?.status === 'suspended' && profile && profile.level !== 'Admin') {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-xl shadow-lg max-w-md w-full p-6 sm:p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
            <ExclamationTriangleIcon className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-gray-900">Workspace Dinonaktifkan</h1>
          <p className="text-sm text-gray-600">
            Akses operasional untuk <strong>{displayStoreInfo.name}</strong> sedang ditangguhkan sementara.
            Silakan hubungi Pemilik Toko / Admin untuk informasi lebih lanjut.
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-2.5 px-4 rounded-lg bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800"
          >
            Keluar Akun
          </button>
        </div>
      </div>
    );
  }

  const mustChangeOwnerPassword =
    !isDemoMode &&
    Boolean(session) &&
    profile?.level === 'Admin' &&
    Boolean(session?.user?.user_metadata?.must_change_password);

  if (mustChangeOwnerPassword) {
    const handleSubmitForcedPasswordChange = async (e: React.FormEvent) => {
      e.preventDefault();
      setForcedPasswordError('');
      if (forcedNewPassword.length < 6) {
        setForcedPasswordError('Password baru minimal 6 karakter.');
        return;
      }
      if (forcedNewPassword !== forcedConfirmPassword) {
        setForcedPasswordError('Konfirmasi password baru tidak cocok.');
        return;
      }
      setIsSubmittingForcedPassword(true);
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');
        const res = await fetch('/api/account/change-password-once', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            ...getCurrentDeviceSessionHeader(),
          },
          body: JSON.stringify({
            newPassword: forcedNewPassword,
            confirmPassword: forcedConfirmPassword,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memperbarui password (HTTP ${res.status}).`);
        }

        // Refresh sesi agar flag must_change_password di JWT/user_metadata langsung bersih
        if (prodSupabase) {
          const refreshed = await prodSupabase.auth.refreshSession();
          if (refreshed.data?.session) {
            setSession(refreshed.data.session);
          } else {
            setSession((prev: any) =>
              prev
                ? {
                    ...prev,
                    user: {
                      ...prev.user,
                      user_metadata: {
                        ...(prev.user?.user_metadata || {}),
                        must_change_password: false,
                      },
                    },
                  }
                : prev
            );
          }
        }
        setForcedNewPassword('');
        setForcedConfirmPassword('');
      } catch (err: unknown) {
        setForcedPasswordError(err instanceof Error ? err.message : 'Gagal memperbarui password.');
      } finally {
        setIsSubmittingForcedPassword(false);
      }
    };

    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="forced-password-title"
          className="bg-white rounded-2xl shadow-xl border border-gray-200 max-w-md w-full p-6 sm:p-8 space-y-5"
        >
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
              <KeyIcon className="h-6 w-6" />
            </div>
            <h1 id="forced-password-title" className="text-xl font-bold text-gray-900">
              Wajib Ganti Password Baru
            </h1>
            <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
              Anda masuk menggunakan <strong>password sementara acak</strong> dari Tim Developer. Demi keamanan akun Admin/Owner <strong>{displayStoreInfo.name}</strong>, silakan buat password baru Anda sendiri sekarang.
            </p>
          </div>

          <form onSubmit={handleSubmitForcedPasswordChange} className="space-y-4">
            <div>
              <label htmlFor="forced-new-password" className="block text-sm font-medium text-gray-700 mb-1">
                Password Baru
              </label>
              <div className="relative">
                <input
                  id="forced-new-password"
                  type={showForcedNewPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Minimal 6 karakter"
                  value={forcedNewPassword}
                  onChange={(e) => setForcedNewPassword(e.target.value)}
                  className="w-full px-3 py-2 pr-10 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-pink-500 focus:border-pink-500"
                />
                <button
                  type="button"
                  onClick={() => setShowForcedNewPassword((prev) => !prev)}
                  className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600"
                  aria-label={showForcedNewPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  {showForcedNewPassword ? <EyeSlashIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="forced-confirm-password" className="block text-sm font-medium text-gray-700 mb-1">
                Konfirmasi Password Baru
              </label>
              <div className="relative">
                <input
                  id="forced-confirm-password"
                  type={showForcedConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Ulangi password baru"
                  value={forcedConfirmPassword}
                  onChange={(e) => setForcedConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 pr-10 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-pink-500 focus:border-pink-500"
                />
                <button
                  type="button"
                  onClick={() => setShowForcedConfirmPassword((prev) => !prev)}
                  className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600"
                  aria-label={showForcedConfirmPassword ? 'Sembunyikan konfirmasi password' : 'Tampilkan konfirmasi password'}
                >
                  {showForcedConfirmPassword ? <EyeSlashIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
                </button>
              </div>
            </div>

            {forcedPasswordError && (
              <div className="text-xs sm:text-sm bg-red-50 border border-red-200 text-red-700 rounded-lg p-3">
                {forcedPasswordError}
              </div>
            )}

            <div className="space-y-2 pt-1">
              <button
                type="submit"
                disabled={isSubmittingForcedPassword}
                className="w-full py-2.5 px-4 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold disabled:opacity-50 transition-colors"
              >
                {isSubmittingForcedPassword ? 'Menyimpan Password...' : 'Simpan Password Baru & Masuk'}
              </button>
              <button
                type="button"
                disabled={isSubmittingForcedPassword}
                onClick={handleLogout}
                className="w-full py-2 px-4 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 text-xs font-semibold"
              >
                Keluar Akun
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const activeMenuItem = [
    ...MENU_ITEMS,
    ALL_BRANCHES_REPORT_MENU_ITEM,
    { key: 'settings', label: 'Pengaturan' },
  ].find(item => item.key === activeMenu) || { label: 'Dashboard' };

  const subscriptionWarning = (() => {
    if (isDemoMode || !isTenantOwner || !tenantInfo || isExpiryBannerDismissed) return null;
    const statusKey = (tenantInfo.status || '').toLowerCase();
    const targetEnd = statusKey === 'trial'
      ? (tenantInfo.trialEndsAt || tenantInfo.currentPeriodEnd)
      : (tenantInfo.currentPeriodEnd || tenantInfo.trialEndsAt);
    const remainingDays = targetEnd
      ? Math.ceil((new Date(targetEnd).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
      : null;

    if (statusKey === 'suspended') {
      return {
        tone: 'bg-red-50 border-b border-red-200 text-red-800',
        text: 'Workspace Anda sedang dinonaktifkan. Hubungi layanan dukungan untuk aktivasi kembali.',
      };
    }
    if (statusKey === 'past_due') {
      return {
        tone: 'bg-amber-50 border-b border-amber-200 text-amber-800',
        text: 'Masa berlangganan workspace menunggu perpanjangan. Cek detail paket Anda di menu Pengaturan.',
      };
    }
    if (remainingDays !== null && remainingDays <= 7) {
      return {
        tone: 'bg-amber-50 border-b border-amber-200 text-amber-900',
        text: remainingDays <= 0
          ? `Masa ${statusKey === 'trial' ? 'uji coba' : 'berlangganan'} workspace Anda telah berakhir.`
          : `Masa ${statusKey === 'trial' ? 'uji coba' : 'berlangganan'} tersisa ${remainingDays} hari lagi.`,
      };
    }
    return null;
  })();

  return (
    <div className="flex h-[100dvh] w-full overflow-x-hidden bg-gray-100 font-sans">
      <Sidebar 
        activeMenu={activeMenu}
        onMenuClick={handleMenuClick}
        isOpen={isSidebarOpen}
        currentUser={profile}
        onLogout={handleLogout}
        menuPermissions={menuPermissions}
        storeInfo={displayStoreInfo}
        resolvedLogoUrl={resolvedLogoUrl}
        isDemoMode={isDemoMode}
        plan={tenantInfo?.plan}
        menuOverrides={tenantInfo?.menuOverrides}
        isTenantOwner={isTenantOwner}
        activeBranch={activeBranch}
        branchesCount={branches.length}
        isOnlineStoreAddonActive={isOnlineStoreAddonActive}
        onlineStoreAttentionCount={onlineStoreAttentionCount}
      />
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {isDemoMode && (
          <div className="no-print bg-amber-500 text-slate-950 px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 shadow-sm z-30">
            <div className="flex items-center gap-2 min-w-0">
              <ExclamationTriangleIcon className="h-4 w-4 flex-shrink-0 text-slate-900" />
              <span className="text-xs sm:text-sm font-extrabold tracking-tight">
                AKUN DEMO UJI CEPAT HANYA BERLAKU 1 JAM
              </span>
            </div>
            <div className="flex items-center gap-2.5 flex-shrink-0">
              <span className="inline-flex items-center gap-1.5 bg-slate-950 text-amber-300 font-mono text-xs sm:text-sm font-bold px-2.5 py-1 rounded-md tabular-nums">
                <span>Sisa Waktu:</span>
                <span>{formatDemoRemainingTime(demoRemainingMs)}</span>
              </span>
              <button
                type="button"
                onClick={() => handleExitDemoMode()}
                className="px-3 py-1 rounded-md bg-white/95 hover:bg-white text-slate-900 text-xs font-bold shadow-sm transition-colors"
              >
                Keluar Demo
              </button>
            </div>
          </div>
        )}
        <Header 
          title={activeMenuItem.label}
          onToggleSidebar={handleToggleSidebar}
          currentUser={profile}
          onLogout={handleLogout}
          onNavigateToSettings={(tab?: string) => {
            if (!isMenuAllowed('settings', { isDemoMode, plan: tenantInfo?.plan, menuOverrides: tenantInfo?.menuOverrides })) {
              return;
            }
            setShowSuspendedExport(false);
            setSettingsInitialTab(tab);
            setActiveMenu('settings');
          }}
          onOpenMyAccount={(tab) => {
            setMyAccountModalState({ isOpen: true, tab });
          }}
          onNavigateToPage={handleMenuClick}
          allOrders={allOrders}
          customers={customers}
          products={products}
          expenses={expenses}
          employees={employees}
          suppliers={suppliers}
          inventory={inventory}
          onEnsureSearchDataLoaded={handleEnsureGlobalSearchDataLoaded}
          onSearchGlobalArchive={handleSearchGlobalArchive}
          onSelectOrderFromSearch={handleSelectOrderFromGlobalSearch}
          isSearchDataLoading={isGlobalSearchDataLoading}
          menuPermissions={
            profile
              ? (menuPermissions[profile.level] || []).filter(perm => {
                  const mainKey = perm.split('/')[0];
                  if (mainKey === 'ownerFinance' && !isDemoMode && !isTenantOwner) return false;
                  return isMenuAllowed(mainKey, {
                    isDemoMode,
                    plan: tenantInfo?.plan,
                    menuOverrides: tenantInfo?.menuOverrides,
                  });
                })
              : []
          }
          notifications={notifications}
          onDismissNotification={handleDismissNotification}
          storeInfo={displayStoreInfo}
          resolvedLogoUrl={resolvedLogoUrl}
          branches={branches}
          activeBranch={activeBranch}
          isTenantOwner={isTenantOwner}
          isSwitchingBranch={isSwitchingBranch}
          isSyncingWorkspace={isSyncingWorkspace}
          onSwitchBranch={handleSwitchBranch}
          onSyncWorkspace={() => void handleManualSyncWorkspace()}
          isDemoMode={isDemoMode}
          onOpenQRScanner={handleOpenQRScannerGlobal}
          activeMenu={activeMenu}
          plan={tenantInfo?.plan}
          menuOverrides={tenantInfo?.menuOverrides}
          canSeeSettings={
            isDemoMode
              ? true
              : profile
                ? (menuPermissions[profile.level] || []).includes('settings')
                : false
          }
          isTenantSuspended={tenantInfo?.status === 'suspended'}
        />
        {subscriptionWarning && (
          <div className={`px-3 sm:px-4 py-2 text-xs font-medium flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3 ${subscriptionWarning.tone}`}>
            <span className="min-w-0 flex-1">{subscriptionWarning.text}</span>
            <div className="flex items-center gap-3 flex-shrink-0">
              {isTabAllowed('settings/subscription', {
                isDemoMode,
                plan: tenantInfo?.plan,
                menuOverrides: tenantInfo?.menuOverrides,
                isSuspended: (tenantInfo?.status || '').toLowerCase() === 'suspended',
              }) && (
                <button
                  type="button"
                  onClick={() => {
                    setShowSuspendedExport(false);
                    setSettingsInitialTab('subscription');
                    setActiveMenu('settings');
                  }}
                  className="underline font-bold hover:opacity-80 min-h-[32px] inline-flex items-center"
                >
                  Lihat Paket
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsExpiryBannerDismissed(true)}
                className="opacity-70 hover:opacity-100 font-bold min-h-[32px] min-w-[32px] inline-flex items-center justify-center"
                aria-label="Tutup pemberitahuan"
              >
                &times;
              </button>
            </div>
          </div>
        )}
        <main className="flex-1 min-w-0 overflow-x-hidden overflow-y-auto bg-gray-100 p-3 sm:p-6 lg:p-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-8">
          {isSwitchingBranch || isSyncingWorkspace ? (
            <WorkspaceSyncCard
              title={
                isSwitchingBranch
                  ? `Memuat data ${activeBranch?.name || 'cabang'}...`
                  : workspaceLoadProgress.title || 'Menyinkronkan data toko...'
              }
              subtitle={
                isSwitchingBranch
                  ? 'Seluruh data order, produk, keuangan, dan laporan sedang disinkronkan khusus untuk cabang ini.'
                  : workspaceLoadProgress.subtitle || 'Memperbarui seluruh data operasional dan ringkasan toko.'
              }
              branchName={!isDemoMode ? activeBranch?.name || null : null}
              progress={workspaceLoadProgress}
            />
          ) : tenantInfo?.status === 'suspended' && activeMenu !== 'settings' ? (
            showSuspendedExport ? (
              ALL_LAZY_MODULE_GROUPS.some((group) => !loadedLazyModules.includes(group)) ? (
                <ModuleLazyLoadingCard
                  moduleName="Ekspor Seluruh Data Toko"
                  details="Menyiapkan seluruh modul riwayat, stok, SDM, dan keuangan sebelum ekspor."
                  errorMessage={lazyModuleError}
                  onRetry={() => {
                    setLazyModuleError(null);
                    void loadLazyModules(ALL_LAZY_MODULE_GROUPS, { forceReload: true });
                  }}
                />
              ) : (
                <SuspendedDataExportPanel
                  storeInfo={displayStoreInfo}
                  allOrders={allOrders}
                  receivables={receivables}
                  expenses={expenses}
                  purchases={purchases}
                  supplierBills={supplierBills}
                  bankInstallments={bankInstallments}
                  privateExpenses={privateExpenses}
                  customers={customers}
                  suppliers={suppliers}
                  products={products}
                  categories={categories}
                  finishings={finishings}
                  inventory={inventory}
                  employees={employees}
                  payrollRecords={payrollRecords}
                  assets={assets}
                  debts={debts}
                  legacyMonthlyIncomes={legacyMonthlyIncomes}
                  legacyMonthlyExpenses={legacyMonthlyExpenses}
                  legacyReceivables={legacyReceivables}
                  onOpenBilling={() => {
                    setShowSuspendedExport(false);
                    setSettingsInitialTab('subscription');
                    setActiveMenu('settings');
                  }}
                />
              )
            ) : (
              <div className="max-w-xl mx-auto mt-10 bg-white rounded-xl shadow-md border border-red-200 p-6 sm:p-8 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
                  <ExclamationTriangleIcon className="h-6 w-6" />
                </div>
                <h2 className="text-xl font-bold text-gray-900">Mode Terkunci — Workspace Dinonaktifkan</h2>
                <p className="text-sm text-gray-600">
                  Transaksi dan perubahan data pada <strong>{displayStoreInfo.name}</strong> dikunci sementara karena status langganan sedang ditangguhkan. Anda tetap dapat mengelola billing dan mengekspor seluruh data toko Anda.
                </p>
                <div className="flex flex-wrap justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSuspendedExport(false);
                      setSettingsInitialTab('subscription');
                      setActiveMenu('settings');
                    }}
                    className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-semibold hover:bg-pink-700"
                  >
                    Buka Billing & Aktifkan Paket
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSuspendedExport(true)}
                    className="px-4 py-2 rounded-lg border border-emerald-600 bg-emerald-50 text-emerald-800 text-sm font-semibold hover:bg-emerald-100"
                  >
                    Ekspor Data Toko (Excel / JSON)
                  </button>
                </div>
              </div>
            )
          ) : (
            profile && renderContent()
          )}
        </main>
      </div>
      <MobileNav
        activeMenu={activeMenu}
        onMenuClick={handleMenuClick}
        currentUser={profile}
        onLogout={handleLogout}
        menuPermissions={menuPermissions}
        storeInfo={displayStoreInfo}
        resolvedLogoUrl={resolvedLogoUrl}
        isDemoMode={isDemoMode}
        plan={tenantInfo?.plan}
        menuOverrides={tenantInfo?.menuOverrides}
        isTenantOwner={isTenantOwner}
        branches={branches}
        activeBranch={activeBranch}
        isSwitchingBranch={isSwitchingBranch}
        isSyncingWorkspace={isSyncingWorkspace}
        onSwitchBranch={handleSwitchBranch}
        onSyncWorkspace={() => void handleManualSyncWorkspace()}
        onOpenQRScanner={handleOpenQRScannerGlobal}
        isWakeLockSupported={screenWakeLock.isSupported}
        isWakeLockActive={screenWakeLock.isActive || screenWakeLock.isDesired}
        onToggleWakeLock={() => void screenWakeLock.toggle()}
        isOnlineStoreAddonActive={isOnlineStoreAddonActive}
        onlineStoreAttentionCount={onlineStoreAttentionCount}
      />
      {profile && (
        <QRScannerModal
          isOpen={isQRScannerOpen}
          onClose={() => setQRScannerOpen(false)}
          mode={qrScannerContext}
          isDemoMode={isDemoMode}
          activeBranchName={isDemoMode ? 'Mode Demo' : activeBranch?.name || displayStoreInfo.name}
          allOrders={allOrders}
          unprocessedOrders={unprocessedOrders}
          receivables={receivables}
          kanbanData={boardData}
          inventory={inventory}
          products={products}
          canViewBillingInfo={Boolean((!isDemoMode && isTenantOwner) || profile.level === 'Admin' || profile.level === 'Kasir')}
          allowedMenus={(menuPermissions[profile.level] || [])
            .map((perm) => perm.split('/')[0])
            .filter((mainKey) => {
              if (mainKey === 'ownerFinance' && !isDemoMode && !isTenantOwner) return false;
              return isMenuAllowed(mainKey, {
                isDemoMode,
                plan: tenantInfo?.plan,
                menuOverrides: tenantInfo?.menuOverrides,
              });
            })}
          onSelectOrderInReceivables={handleSelectOrderFromGlobalSearch}
          onSelectOrderInProduction={handleSelectOrderInProduction}
          onSearchArchiveOrder={isDemoMode ? undefined : handleSearchArchiveOrderForQR}
          onNavigateMenu={handleMenuClick}
        />
      )}
      {profile && (
        <MyAccountModal
          isOpen={myAccountModalState.isOpen}
          initialTab={myAccountModalState.tab}
          onClose={() => setMyAccountModalState((prev) => ({ ...prev, isOpen: false }))}
          currentUser={profile}
          activeBranch={activeBranch}
          storeName={displayStoreInfo.name}
          isTenantOwner={isTenantOwner}
          isDemoMode={isDemoMode}
          getAccessToken={getAccessToken}
          onForceLocalLogout={() => {
            void handleLogout();
          }}
        />
      )}
    </div>
  );
};

export default App;