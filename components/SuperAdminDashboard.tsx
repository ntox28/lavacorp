import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  type AdminAuditLogItem,
  type BillingAccountsConfig,
  type BillingBankAccount,
  type BillingEnforcementConfig,
  type DeveloperPermissions,
  type DeveloperRole,
  type PaymentTransactionItem,
  type PlatformBranding,
  type PlatformBrandingVisibility,
  type SubscriptionInvoiceItem,
  type SubscriptionPlanItem,
  type SubscriptionShadowLogItem,
  type SuperAdminStats,
  type SuperAdminTenantItem,
  type TenantInfo,
  type TenantMenuOverrides,
  type MenuKey,
} from '../types';
import {
  MagnifyingGlassIcon,
  PencilIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  PhotoIcon,
  SparklesIcon,
  CreditCardIcon,
  PlusCircleIcon,
  TrashIcon,
  BriefcaseIcon,
  ChartBarIcon,
  KeyIcon,
  LockClosedIcon,
} from './Icons';
import { isSafeImageUrl } from './storeBrandingUtils';
import DevMemberAuditTab from './DevMemberAuditTab';
import DevTeamTab from './DevTeamTab';
import DevAiControlTab from './DevAiControlTab';
import DevActivityRetentionTab from './DevActivityRetentionTab';
import DevConfirmDialog, {
  type DevConfirmDetailItem,
  type DevConfirmTone,
} from './DevConfirmDialog';
import DevPortalNav, { type DeveloperPortalTab } from './DevPortalNav';
import Pagination from './Pagination';
import {
  isMenuAllowedByPlanDefault,
  normalizePlanCode,
  type SubscriptionPlanCode,
} from '../src/utils/planAccess';
import {
  ALL_BRANCHES_REPORT_MENU_ITEM,
  MENU_ITEMS,
  SETTINGS_MENU_ITEM,
} from '../constants';
import {
  PROTECTED_TENANT_MENU_KEY_SET,
  sanitizeTenantMenuOverrides,
} from '../shared/menuPermissionKeys';
import {
  DEFAULT_LOGIN_OVERLAY_COLOR,
  DEFAULT_LOGIN_OVERLAY_OPACITY,
  DEFAULT_PLATFORM_ACCENT_COLOR,
  LOGIN_BACKGROUND_MAX_ITEMS,
  LOGIN_OVERLAY_OPACITY_MAX,
  LOGIN_OVERLAY_OPACITY_MIN,
  NALA_ORANGE_ACCENT_COLOR,
  buildLoginOverlayGradient,
  isSafeLoginBackgroundUrl,
  isValidLoginHexColor,
  normalizeLoginHexColor,
  normalizeLoginOverlayOpacity,
  sanitizeLoginBackgroundConfig,
  type LoginBackgroundConfig,
  type LoginBackgroundItem,
  type LoginBackgroundMode,
} from '../shared/loginBackgroundConfig';
import {
  THEME_PRESETS,
  generatePaletteTriplets,
  isColorLight,
} from './themeUtils';
import {
  formatFileSizeShort,
  processLoginBackgroundFile,
} from '../src/utils/loginBackgroundImage';
import {
  DEFAULT_PLATFORM_APP_NAME,
  DEFAULT_PLATFORM_SHORT_NAME,
  DEFAULT_PLATFORM_SLOGAN,
  PLATFORM_BRANDING_ASSET_MAX_BINARY_BYTES,
  PLATFORM_BRANDING_ASSET_MAX_SVG_BYTES,
  PLATFORM_BRANDING_ASSET_SPECS,
  PLATFORM_BRANDING_ASSET_SPEC_MAP,
  isSafePlatformBrandingAssetUrl,
  isSafePlatformBrandingStoragePath,
  resolvePlatformAppName,
  resolvePlatformAssetUrl,
  LOGIN_TOPBAR_LABEL_MAX_LENGTH,
  LOGIN_TOPBAR_URL_MAX_LENGTH,
  resolveLoginTopbarRegisterTarget,
  resolvePlatformLoginLogoUrl,
  resolvePlatformPageTitle,
  resolvePlatformShortName,
  resolvePlatformTopbarLogoUrl,
  sanitizeLoginTopbarConfig,
  sanitizePlatformBrandingAssets,
  validateLoginTopbarConfigPayload,
  type LoginTopbarConfig,
  type PlatformBrandingAssetKey,
  type PlatformBrandingAssets,
} from '../shared/platformBrandingConfig';
import {
  DEFAULT_PLATFORM_APP_URL,
  DEFAULT_PLATFORM_MARKETING_URL,
  DEFAULT_PLATFORM_ORDER_URL,
  buildPlatformLoginUrl,
  getPlatformDefaultReceiptSubtitle,
  getPlatformMarketingDomain,
  getPlatformMarketingOrigin,
  getPlatformOrderDomain,
  getPlatformPromptGeneratorUrl,
  getPlatformTrackingBaseUrl,
  sanitizePlatformDomainConfig,
  validatePlatformDomainConfigPayload,
  type PlatformDomainConfig,
} from '../shared/platformDomainConfig';

const mergeLegacyLogoIntoBrandingAssets = (
  branding?: Partial<PlatformBranding> | null
): PlatformBrandingAssets => {
  const sanitized = sanitizePlatformBrandingAssets(branding?.assets);
  const legacyUrl = typeof branding?.platformLogoUrl === 'string' ? branding.platformLogoUrl.trim() : '';
  if (!sanitized.logoFull && legacyUrl && isSafePlatformBrandingAssetUrl(legacyUrl)) {
    sanitized.logoFull = { url: legacyUrl };
  }
  return sanitized;
};

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca file aset.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file aset.'));
    reader.readAsDataURL(file);
  });

const LOGIN_COLOUR_VIEWER_SWATCHES: string[][] = [
  ['#be185d', '#db2777', '#ec4899', '#f472b6', '#fbcfe8'],
  ['#b91c1c', '#dc2626', '#ef4444', '#f87171', '#fecaca'],
  ['#c2410c', '#ea580c', NALA_ORANGE_ACCENT_COLOR, '#fb923c', '#fed7aa'],
  ['#b45309', '#d97706', '#f59e0b', '#fbbf24', '#fde68a'],
  ['#047857', '#059669', '#10b981', '#34d399', '#a7f3d0'],
  ['#0f766e', '#0d9488', '#14b8a6', '#2dd4bf', '#99f6e4'],
  ['#0369a1', '#0284c7', '#0ea5e9', '#38bdf8', '#bae6fd'],
  ['#1d4ed8', '#2563eb', '#3b82f6', '#60a5fa', '#bfdbfe'],
  ['#4338ca', '#4f46e5', '#6366f1', '#818cf8', '#c7d2fe'],
  ['#6d28d9', '#7c3aed', '#8b5cf6', '#a78bfa', '#ddd6fe'],
  [DEFAULT_PLATFORM_ACCENT_COLOR, '#1e293b', '#334155', '#64748b', '#cbd5e1'],
];

const DEVELOPER_THEME_PRESETS = [
  { id: 'nala-navy', name: 'NALA Navy (Bawaan)', category: 'Logo', hex: DEFAULT_PLATFORM_ACCENT_COLOR },
  { id: 'nala-orange', name: 'NALA Orange', category: 'Logo', hex: NALA_ORANGE_ACCENT_COLOR },
  ...THEME_PRESETS,
];

const LOGIN_SHADOW_PRESETS: Array<{
  id: string;
  label: string;
  color: string;
  opacity: number;
}> = [
  { id: 'clear', label: 'Tanpa Shadow (0%)', color: DEFAULT_LOGIN_OVERLAY_COLOR, opacity: 0 },
  { id: 'soft_dark', label: 'Tipis (15%)', color: DEFAULT_LOGIN_OVERLAY_COLOR, opacity: 15 },
  { id: 'default_dark', label: 'Bawaan (35%)', color: DEFAULT_LOGIN_OVERLAY_COLOR, opacity: DEFAULT_LOGIN_OVERLAY_OPACITY },
  { id: 'deep_dark', label: 'Gelap Kontras (55%)', color: DEFAULT_LOGIN_OVERLAY_COLOR, opacity: 55 },
  { id: 'soft_light', label: 'Kabut Cerah (20%)', color: '#ffffff', opacity: 20 },
  { id: 'warm_dusk', label: 'Hangat Senja (25%)', color: '#451a03', opacity: 25 },
  { id: 'cool_navy', label: 'Biru Malam (28%)', color: '#0f172a', opacity: 28 },
];

const CONTROLLABLE_TENANT_MENUS: Array<{ key: MenuKey; label: string; hint?: string }> = [
  ...MENU_ITEMS.map((item) => ({
    key: item.key,
    label: item.label,
    hint: item.key === 'ownerFinance' ? 'Khusus Owner tenant' : undefined,
  })),
  {
    key: ALL_BRANCHES_REPORT_MENU_ITEM.key,
    label: ALL_BRANCHES_REPORT_MENU_ITEM.label,
    hint: 'Khusus Owner tenant (multi-cabang)',
  },
  {
    key: SETTINGS_MENU_ITEM.key,
    label: SETTINGS_MENU_ITEM.label,
    hint: 'Dilindungi — tidak dapat dinonaktifkan agar profil & billing tetap terbuka',
  },
];

const canShowExtendTrialButton = (tenant: SuperAdminTenantItem): boolean => {
  const plan = (tenant.plan || '').trim().toLowerCase();
  const status = (tenant.status || '').trim().toLowerCase();
  if (plan === 'trial' || status === 'trial' || status === 'past_due') {
    return true;
  }
  const periodEndMs = tenant.currentPeriodEnd ? new Date(tenant.currentPeriodEnd).getTime() : NaN;
  if (Number.isFinite(periodEndMs) && periodEndMs < Date.now()) {
    return true;
  }
  return false;
};

const TENANTS_PAGE_SIZE = 10;
const AUDIT_LOGS_PAGE_SIZE = 10;
const INVOICES_PAGE_SIZE = 10;
const TRANSACTIONS_PAGE_SIZE = 10;
const SHADOW_LOGS_PAGE_SIZE = 10;
const PASSWORD_REQUESTS_PAGE_SIZE = 10;

interface SuperAdminDashboardProps {
  getAccessToken: () => Promise<string | null>;
  currentTenantId?: string | null;
  platformBranding: PlatformBranding;
  onPlatformBrandingUpdated: (branding: PlatformBranding) => void;
  onPreviewAccentColorChange?: (hex: string | null | undefined) => void;
  onCurrentTenantUpdated?: (tenant: TenantInfo) => void;
  developerRole?: DeveloperRole;
  developerFullName?: string;
  developerPermissions?: DeveloperPermissions;
  sessionEmail?: string;
  onLogout?: () => void;
}

type SuperAdminTab = DeveloperPortalTab;

interface PasswordChangeRequestItem {
  id: string;
  tenant_id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  tenant_name: string;
  reason?: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'used' | 'expired';
  reviewed_by_email?: string | null;
  review_notes?: string | null;
  approved_at?: string | null;
  expires_at?: string | null;
  used_at?: string | null;
  created_at: string;
}

const DEFAULT_SUPPORT_PERMISSIONS: DeveloperPermissions = {
  isOwnerSuperAdmin: false,
  canManageTeam: false,
  canManagePlansAndAccounts: false,
  canManageBranding: false,
  canRunShadowMode: false,
  canManageTenants: false,
  canAuditMemberData: false,
  canVerifyPayments: true,
  canCreateTrial: false,
  canExtendTrial: false,
  canReadAuditLogs: true,
};

const PLAN_LABELS: Record<string, { label: string; tone: string }> = {
  trial: { label: 'Trial', tone: 'text-sky-700' },
  basic: { label: 'Basic', tone: 'text-gray-800' },
  pro: { label: 'Pro', tone: 'text-purple-700' },
  enterprise: { label: 'Enterprise', tone: 'text-indigo-700' },
};

const TEST_PLAN_OPTIONS: Array<{
  code: SubscriptionPlanCode;
  label: string;
  defaultStatus: 'trial' | 'active';
  defaultDurationDays: string;
  activeClass: string;
  accessSummary: string;
}> = [
  {
    code: 'trial',
    label: 'Trial',
    defaultStatus: 'trial',
    defaultDurationDays: '1',
    activeClass: 'bg-sky-600 text-white border-sky-600',
    accessSummary:
      'Aktif: Dashboard, Order, Produksi, Pembayaran, Pengeluaran (Operasional), Master Data, Pengaturan (Info Toko & Metode Bayar). Lainnya terkunci (Basic / Pro).',
  },
  {
    code: 'basic',
    label: 'Basic',
    defaultStatus: 'active',
    defaultDurationDays: '30',
    activeClass: 'bg-gray-800 text-white border-gray-800',
    accessSummary:
      'Aktif: Semua fitur Trial + Pengeluaran Cicilan, Inventori, dan semua tab Pengaturan. Lainnya terkunci (Pro).',
  },
  {
    code: 'pro',
    label: 'Pro',
    defaultStatus: 'active',
    defaultDurationDays: '30',
    activeClass: 'bg-purple-600 text-white border-purple-600',
    accessSummary:
      'Aktif: Semua menu & sub-tab KECUALI Keuangan Owner dan Manajemen Data yang terkunci (Enterprise).',
  },
  {
    code: 'enterprise',
    label: 'Enterprise',
    defaultStatus: 'active',
    defaultDurationDays: '30',
    activeClass: 'bg-indigo-600 text-white border-indigo-600',
    accessSummary: 'Aktif: 100% seluruh menu & sub-tab terbuka penuh tanpa pembatasan paket.',
  },
];

const getTestPlanMeta = (planCode?: string | null) => {
  const normalized = normalizePlanCode(planCode);
  return TEST_PLAN_OPTIONS.find((item) => item.code === normalized) || TEST_PLAN_OPTIONS[0];
};

const STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  active: { label: 'Aktif', tone: 'text-emerald-700' },
  trial: { label: 'Uji Coba', tone: 'text-blue-700' },
  past_due: { label: 'Menunggu Bayar', tone: 'text-amber-700' },
  suspended: { label: 'Ditangguhkan', tone: 'text-red-700' },
};

const INVOICE_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  pending: { label: 'Pending', tone: 'text-amber-700' },
  waiting_verification: { label: 'Menunggu Verifikasi', tone: 'text-blue-700 font-bold' },
  paid: { label: 'Lunas', tone: 'text-emerald-700' },
  rejected: { label: 'Ditolak', tone: 'text-red-700' },
  expired: { label: 'Kedaluwarsa', tone: 'text-gray-500' },
  cancelled: { label: 'Dibatalkan', tone: 'text-gray-500' },
};

const formatIdr = (amount: number): string =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(Math.round(amount || 0));

const formatDateId = (iso?: string | null): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const formatDateTimeId = (iso?: string | null): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const toDateInputValue = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};

const addDaysToDateString = (baseIso: string | null | undefined, days: number): string => {
  const nowMs = Date.now();
  const baseMs = baseIso ? new Date(baseIso).getTime() : 0;
  const startMs = Number.isFinite(baseMs) && baseMs > nowMs ? baseMs : nowMs;
  const target = new Date(startMs + days * 24 * 60 * 60 * 1000);
  return target.toISOString().slice(0, 10);
};

const normalizeBrandingVisibility = (
  raw?: Partial<PlatformBrandingVisibility> | null
): PlatformBrandingVisibility => ({
  showPlatformName: raw?.showPlatformName !== false,
  showSupportContact: raw?.showSupportContact !== false,
  showPlatformSlogan: raw?.showPlatformSlogan !== false,
  showPlatformLogo: raw?.showPlatformLogo !== false,
});

const compressImageFile = async (file: File, maxDim = 256): Promise<string> => {
  if (file.type === 'image/svg+xml') {
    if (file.size > 200 * 1024) {
      throw new Error('File SVG maksimal 200 KB.');
    }
    const svgText = await file.text();
    if (/<script\b|\son[a-z]+\s*=|javascript:/i.test(svgText)) {
      throw new Error('File SVG mengandung skrip yang tidak diperbolehkan.');
    }
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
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

  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/png');
};

const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  getAccessToken,
  currentTenantId,
  platformBranding,
  onPlatformBrandingUpdated,
  onPreviewAccentColorChange,
  onCurrentTenantUpdated,
  developerRole: propRole,
  developerFullName: propFullName,
  developerPermissions: propPermissions,
  sessionEmail,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<SuperAdminTab>('tenants');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [callerEmail, setCallerEmail] = useState<string>(sessionEmail || '');
  const [callerRole, setCallerRole] = useState<DeveloperRole>(propRole || 'support_admin');
  const [callerFullName, setCallerFullName] = useState<string>(propFullName || '');
  const [permissions, setPermissions] = useState<DeveloperPermissions>(
    propPermissions || DEFAULT_SUPPORT_PERMISSIONS
  );
  const [stats, setStats] = useState<SuperAdminStats>({
    totalTenants: 0,
    activeTenants: 0,
    trialTenants: 0,
    pastDueTenants: 0,
    suspendedTenants: 0,
    totalUsers: 0,
    totalOrders: 0,
  });
  const [tenants, setTenants] = useState<SuperAdminTenantItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [busyTenantId, setBusyTenantId] = useState<string | null>(null);

  // Stage 3 Billing State
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([]);
  const [billingAccounts, setBillingAccounts] = useState<BillingAccountsConfig>({
    accounts: [],
    qrisImageUrl: '',
    instructions: '',
  });
  const [enforcement, setEnforcement] = useState<BillingEnforcementConfig>({
    mode: 'shadow',
    trialDays: 1,
    gracePeriodDays: 1,
    activeProvider: 'manual_transfer',
  });
  const [invoices, setInvoices] = useState<SubscriptionInvoiceItem[]>([]);
  const [invoicesPage, setInvoicesPage] = useState<number>(1);
  const [invoicesTotal, setInvoicesTotal] = useState<number>(0);
  const [invoicesAllCount, setInvoicesAllCount] = useState<number>(0);
  const [waitingVerificationCount, setWaitingVerificationCount] = useState<number>(0);
  const [isLoadingInvoices, setIsLoadingInvoices] = useState<boolean>(false);

  const [transactions, setTransactions] = useState<PaymentTransactionItem[]>([]);
  const [transactionsPage, setTransactionsPage] = useState<number>(1);
  const [transactionsTotal, setTransactionsTotal] = useState<number>(0);
  const [isLoadingTransactions, setIsLoadingTransactions] = useState<boolean>(false);

  const [shadowLogs, setShadowLogs] = useState<SubscriptionShadowLogItem[]>([]);
  const [shadowLogsPage, setShadowLogsPage] = useState<number>(1);
  const [shadowLogsTotal, setShadowLogsTotal] = useState<number>(0);
  const [isLoadingShadowLogs, setIsLoadingShadowLogs] = useState<boolean>(false);

  const [auditLogs, setAuditLogs] = useState<AdminAuditLogItem[]>([]);
  const [auditLogsPage, setAuditLogsPage] = useState<number>(1);
  const [auditLogsTotal, setAuditLogsTotal] = useState<number>(0);
  const [isLoadingAuditLogs, setIsLoadingAuditLogs] = useState<boolean>(false);
  const [isPruningAuditLogs, setIsPruningAuditLogs] = useState<boolean>(false);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    details: DevConfirmDetailItem[];
    tone: DevConfirmTone;
    confirmLabel: string;
    requireDoubleConfirm?: boolean;
    doubleConfirmLabel?: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [isConfirmDialogBusy, setIsConfirmDialogBusy] = useState<boolean>(false);
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<string>('all');
  const [busyInvoiceId, setBusyInvoiceId] = useState<string | null>(null);
  const [rejectModalInvoice, setRejectModalInvoice] = useState<SubscriptionInvoiceItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isSavingBillingConfig, setIsSavingBillingConfig] = useState(false);
  const [editingPlanCode, setEditingPlanCode] = useState<string | null>(null);
  const [planDrafts, setPlanDrafts] = useState<Record<string, SubscriptionPlanItem>>({});
  const [isRunningShadow, setIsRunningShadow] = useState(false);
  const [copiedAccountId, setCopiedAccountId] = useState<string | null>(null);

  // Tenant Filters & Server-Side Pagination (default 10 toko terakhir)
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [planFilter, setPlanFilter] = useState<string>('all');
  const [tenantsPage, setTenantsPage] = useState<number>(1);
  const [tenantsTotal, setTenantsTotal] = useState<number>(0);
  const [isLoadingTenants, setIsLoadingTenants] = useState<boolean>(false);

  // Admin/Owner Password Requests Pagination State
  const [passwordRequestsPage, setPasswordRequestsPage] = useState<number>(1);
  const [passwordRequestsTotal, setPasswordRequestsTotal] = useState<number>(0);
  const [pendingPasswordRequestsCount, setPendingPasswordRequestsCount] = useState<number>(0);
  const [isLoadingPasswordRequests, setIsLoadingPasswordRequests] = useState<boolean>(false);

  const TAB_SWR_TTL_MS = 30_000;
  const [visitedTabs, setVisitedTabs] = useState<Set<SuperAdminTab>>(() => new Set(['tenants']));
  const [childRefreshSignal, setChildRefreshSignal] = useState(0);

  const hasMountedTenantsEffectRef = useRef(false);
  const tenantsReqSeqRef = useRef(0);
  const auditReqSeqRef = useRef(0);
  const invoicesReqSeqRef = useRef(0);
  const transactionsReqSeqRef = useRef(0);
  const shadowReqSeqRef = useRef(0);
  const passwordReqSeqRef = useRef(0);
  const tabCacheRef = useRef<{
    invoices?: { key: string; fetchedAt: number };
    transactions?: { key: string; fetchedAt: number };
    shadow?: { key: string; fetchedAt: number };
    audit?: { key: string; fetchedAt: number };
    password_requests?: { key: string; fetchedAt: number };
  }>({});
  const latestQueryRef = useRef({
    activeTab: 'tenants' as SuperAdminTab,
    tenantsPage: 1,
    debouncedSearchQuery: '',
    statusFilter: 'all',
    planFilter: 'all',
    auditLogsPage: 1,
    invoicesPage: 1,
    invoiceStatusFilter: 'all',
    transactionsPage: 1,
    shadowLogsPage: 1,
    passwordRequestsPage: 1,
  });
  latestQueryRef.current = {
    activeTab,
    tenantsPage,
    debouncedSearchQuery,
    statusFilter,
    planFilter,
    auditLogsPage,
    invoicesPage,
    invoiceStatusFilter,
    transactionsPage,
    shadowLogsPage,
    passwordRequestsPage,
  };

  // Edit Tenant Modal
  const [editingTenant, setEditingTenant] = useState<SuperAdminTenantItem | null>(null);
  const [editModalTab, setEditModalTab] = useState<'profile' | 'menus'>('profile');
  const [editForm, setEditForm] = useState<{
    name: string;
    plan: string;
    status: string;
    maxUsers: string;
    maxBranches: string;
    trialEndsAt: string;
    currentPeriodEnd: string;
    reason: string;
    menuOverrides: TenantMenuOverrides;
  }>({
    name: '',
    plan: 'trial',
    status: 'trial',
    maxUsers: '4',
    maxBranches: '1',
    trialEndsAt: '',
    currentPeriodEnd: '',
    reason: '',
    menuOverrides: {},
  });
  const [isSavingTenant, setIsSavingTenant] = useState(false);

  // Create Tenant / Akun Trial Modal
  const [showCreateTenantModal, setShowCreateTenantModal] = useState(false);
  const [createTenantForm, setCreateTenantForm] = useState({
    storeName: '',
    ownerName: '',
    ownerEmail: '',
    ownerPassword: '',
    plan: 'trial',
    status: 'trial',
    durationDays: '1',
    reason: 'Akun demo / trial dibuat pasca-permintaan WhatsApp',
  });
  const [isCreatingTenant, setIsCreatingTenant] = useState(false);
  const [createdCredentialBanner, setCreatedCredentialBanner] = useState<{
    storeName: string;
    ownerName: string;
    email: string;
    password: string;
    plan: string;
    durationDays: number;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Admin/Owner Password Reset (Random Temp Password) & 1x Change Approval Requests
  const [passwordRequests, setPasswordRequests] = useState<PasswordChangeRequestItem[]>([]);
  const [passwordRequestsMigrationMissing, setPasswordRequestsMigrationMissing] = useState(false);
  const [busyPasswordReqId, setBusyPasswordReqId] = useState<string | null>(null);
  const [resetOwnerConfirmTenant, setResetOwnerConfirmTenant] = useState<SuperAdminTenantItem | null>(null);
  const [isResettingOwnerPassword, setIsResettingOwnerPassword] = useState(false);
  const [resetOwnerResultBanner, setResetOwnerResultBanner] = useState<{
    tenantName: string;
    ownerName: string;
    ownerEmail: string;
    temporaryPassword: string;
  } | null>(null);
  const [copiedResetOwnerPw, setCopiedResetOwnerPw] = useState(false);
  const [rejectPasswordReqModal, setRejectPasswordReqModal] = useState<PasswordChangeRequestItem | null>(null);
  const [rejectPasswordReqNotes, setRejectPasswordReqNotes] = useState('');

  // Platform Branding Form
  const [brandingForm, setBrandingForm] = useState<PlatformBranding>({
    platformName: platformBranding.platformName || DEFAULT_PLATFORM_APP_NAME,
    platformSlogan: platformBranding.platformSlogan || '',
    platformLogoUrl: platformBranding.platformLogoUrl || '',
    pageTitle: platformBranding.pageTitle || '',
    appName: platformBranding.appName || '',
    shortName: platformBranding.shortName || '',
    assets: mergeLegacyLogoIntoBrandingAssets(platformBranding),
    supportContact: platformBranding.supportContact || '',
    visibility: normalizeBrandingVisibility(platformBranding.visibility),
    loginBackground: sanitizeLoginBackgroundConfig(platformBranding.loginBackground),
  });
  const [isSavingBranding, setIsSavingBranding] = useState(false);

  // 8 Aset Branding Global (dikelola terpusat di tab Brand Platform)
  const [brandingAssetsForm, setBrandingAssetsForm] = useState<PlatformBrandingAssets>(() =>
    mergeLegacyLogoIntoBrandingAssets(platformBranding)
  );
  const [uploadingAssetSlot, setUploadingAssetSlot] = useState<PlatformBrandingAssetKey | null>(null);
  const [expandedAssetUrlSlot, setExpandedAssetUrlSlot] = useState<PlatformBrandingAssetKey | null>(null);
  const [assetUrlDrafts, setAssetUrlDrafts] = useState<Partial<Record<PlatformBrandingAssetKey, string>>>({});
  const [assetPreviewBgMode, setAssetPreviewBgMode] = useState<
    Partial<Record<PlatformBrandingAssetKey, 'light' | 'dark' | 'checker'>>
  >({});
  const [discardedBrandingAssetPaths, setDiscardedBrandingAssetPaths] = useState<string[]>([]);
  const [isSavingBrandingAssets, setIsSavingBrandingAssets] = useState(false);
  const [brandingAssetsHasUnsavedChanges, setBrandingAssetsHasUnsavedChanges] = useState(false);

  // Domain & Tautan Platform Global (runtime overrides di platform_settings['branding'].domains)
  const [domainsForm, setDomainsForm] = useState<PlatformDomainConfig>(() =>
    sanitizePlatformDomainConfig(platformBranding.domains)
  );
  const [isSavingDomains, setIsSavingDomains] = useState(false);
  const [domainsHasUnsavedChanges, setDomainsHasUnsavedChanges] = useState(false);

  // Global Login Background Form (dikelola di dalam tab Brand Platform)
  const [loginBgForm, setLoginBgForm] = useState<LoginBackgroundConfig>(() =>
    sanitizeLoginBackgroundConfig(platformBranding.loginBackground)
  );
  const [loginAccentHexInput, setLoginAccentHexInput] = useState<string>(
    () => sanitizeLoginBackgroundConfig(platformBranding.loginBackground).accentColor || ''
  );
  const [loginOverlayHexInput, setLoginOverlayHexInput] = useState<string>(
    () =>
      sanitizeLoginBackgroundConfig(platformBranding.loginBackground).overlayColor ||
      DEFAULT_LOGIN_OVERLAY_COLOR
  );
  const [loginBgUrlInput, setLoginBgUrlInput] = useState('');
  const [loginBgLabelInput, setLoginBgLabelInput] = useState('');
  const [isUploadingLoginBg, setIsUploadingLoginBg] = useState(false);
  const [loginBgUploadNotice, setLoginBgUploadNotice] = useState('');
  const [isSavingLoginBg, setIsSavingLoginBg] = useState(false);
  const [discardedLoginBgPaths, setDiscardedLoginBgPaths] = useState<string[]>([]);
  const [loginBgPreviewIndex, setLoginBgPreviewIndex] = useState(0);
  const [loginBgHasUnsavedChanges, setLoginBgHasUnsavedChanges] = useState(false);

  // Logo Khusus Layar Login / Latar Gelap (opsional, fallback otomatis ke Logo Full)
  const [loginLogoUrlForm, setLoginLogoUrlForm] = useState<string>(
    () => (platformBranding.loginLogoUrl || '').trim()
  );
  const [loginLogoStoragePathForm, setLoginLogoStoragePathForm] = useState<string>(
    () =>
      isSafePlatformBrandingStoragePath(platformBranding.loginLogoStoragePath)
        ? platformBranding.loginLogoStoragePath.trim()
        : ''
  );
  const [isUploadingLoginLogo, setIsUploadingLoginLogo] = useState(false);
  const [isLoginLogoUrlEditorOpen, setIsLoginLogoUrlEditorOpen] = useState(false);
  const [loginLogoUrlDraft, setLoginLogoUrlDraft] = useState('');
  const [discardedLoginLogoPaths, setDiscardedLoginLogoPaths] = useState<string[]>([]);

  // Pengaturan Topbar Halaman Masuk Toko (logo topbar + visibilitas/label tautan marketing & Daftar)
  const [loginTopbarForm, setLoginTopbarForm] = useState<LoginTopbarConfig>(() =>
    sanitizeLoginTopbarConfig(platformBranding.loginTopbar)
  );
  const [isUploadingTopbarLogo, setIsUploadingTopbarLogo] = useState(false);
  const [isTopbarLogoUrlEditorOpen, setIsTopbarLogoUrlEditorOpen] = useState(false);
  const [topbarLogoUrlDraft, setTopbarLogoUrlDraft] = useState('');
  const [discardedTopbarLogoPaths, setDiscardedTopbarLogoPaths] = useState<string[]>([]);
  const [isSavingTopbar, setIsSavingTopbar] = useState(false);
  const [topbarHasUnsavedChanges, setTopbarHasUnsavedChanges] = useState(false);

  useEffect(() => {
    const nextLoginBg = sanitizeLoginBackgroundConfig(platformBranding.loginBackground);
    const nextAssets = mergeLegacyLogoIntoBrandingAssets(platformBranding);
    const nextDomains = sanitizePlatformDomainConfig(platformBranding.domains);
    const nextLoginTopbar = sanitizeLoginTopbarConfig(platformBranding.loginTopbar);
    const nextLoginLogoUrl = (platformBranding.loginLogoUrl || '').trim();
    const nextLoginLogoStoragePath = isSafePlatformBrandingStoragePath(
      platformBranding.loginLogoStoragePath
    )
      ? platformBranding.loginLogoStoragePath.trim()
      : '';
    setBrandingForm({
      platformName: platformBranding.platformName || DEFAULT_PLATFORM_APP_NAME,
      platformSlogan: platformBranding.platformSlogan || '',
      platformLogoUrl: nextAssets.logoFull?.url || platformBranding.platformLogoUrl || '',
      loginLogoUrl: nextLoginLogoUrl,
      loginLogoStoragePath: nextLoginLogoStoragePath || undefined,
      loginTopbar: nextLoginTopbar,
      pageTitle: platformBranding.pageTitle || '',
      appName: platformBranding.appName || '',
      shortName: platformBranding.shortName || '',
      assets: nextAssets,
      domains: nextDomains,
      supportContact: platformBranding.supportContact || '',
      visibility: normalizeBrandingVisibility(platformBranding.visibility),
      loginBackground: nextLoginBg,
    });
    setBrandingAssetsForm(nextAssets);
    setDiscardedBrandingAssetPaths([]);
    setBrandingAssetsHasUnsavedChanges(false);
    setDomainsForm(nextDomains);
    setDomainsHasUnsavedChanges(false);
    setLoginLogoUrlForm(nextLoginLogoUrl);
    setLoginLogoStoragePathForm(nextLoginLogoStoragePath);
    setDiscardedLoginLogoPaths([]);
    setIsLoginLogoUrlEditorOpen(false);
    setLoginTopbarForm(nextLoginTopbar);
    setDiscardedTopbarLogoPaths([]);
    setIsTopbarLogoUrlEditorOpen(false);
    setTopbarHasUnsavedChanges(false);
    setLoginBgForm(nextLoginBg);
    setLoginAccentHexInput(nextLoginBg.accentColor || '');
    setLoginOverlayHexInput(nextLoginBg.overlayColor || DEFAULT_LOGIN_OVERLAY_COLOR);
    setLoginBgHasUnsavedChanges(false);
  }, [platformBranding]);

  useEffect(() => {
    if (!onPreviewAccentColorChange) return;
    if (loginBgHasUnsavedChanges) {
      onPreviewAccentColorChange(loginBgForm.accentColor ?? null);
    } else {
      onPreviewAccentColorChange(undefined);
    }
  }, [loginBgHasUnsavedChanges, loginBgForm.accentColor, onPreviewAccentColorChange]);

  useEffect(() => {
    return () => {
      onPreviewAccentColorChange?.(undefined);
    };
  }, [onPreviewAccentColorChange]);

  const buildOverviewUrl = useCallback(
    (page: number, search: string, status: string, plan: string) => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(TENANTS_PAGE_SIZE),
      });
      if (search.trim()) params.set('search', search.trim());
      if (status && status !== 'all') params.set('status', status);
      if (plan && plan !== 'all') params.set('plan', plan);
      return `/api/super-admin/overview?${params.toString()}`;
    },
    []
  );

  const applyOverviewPayload = useCallback((overviewJson: Record<string, any>) => {
    setCallerEmail(overviewJson.callerEmail || '');
    if (overviewJson.callerRole === 'super_admin' || overviewJson.callerRole === 'support_admin') {
      setCallerRole(overviewJson.callerRole);
    }
    if (typeof overviewJson.callerFullName === 'string') {
      setCallerFullName(overviewJson.callerFullName);
    }
    if (overviewJson.permissions && typeof overviewJson.permissions === 'object') {
      setPermissions(overviewJson.permissions as DeveloperPermissions);
    }
    if (overviewJson.stats) setStats(overviewJson.stats);
    if (Array.isArray(overviewJson.tenants)) setTenants(overviewJson.tenants);
    if (overviewJson.tenantsPagination && typeof overviewJson.tenantsPagination.total === 'number') {
      setTenantsTotal(overviewJson.tenantsPagination.total);
      const maxPage = Math.max(1, Number(overviewJson.tenantsPagination.totalPages || 1));
      if (latestQueryRef.current.tenantsPage > maxPage) {
        setTenantsPage(maxPage);
      }
    } else if (Array.isArray(overviewJson.tenants)) {
      setTenantsTotal(overviewJson.tenants.length);
    }
    if (typeof overviewJson.auditLogsTotal === 'number') {
      setAuditLogsTotal(overviewJson.auditLogsTotal);
    }
    if (overviewJson.platformBranding) {
      const nextLoginBg = sanitizeLoginBackgroundConfig(overviewJson.platformBranding.loginBackground);
      const nextAssets = mergeLegacyLogoIntoBrandingAssets(overviewJson.platformBranding);
      const nextDomains = sanitizePlatformDomainConfig(overviewJson.platformBranding.domains);
      const nextLoginTopbar = sanitizeLoginTopbarConfig(overviewJson.platformBranding.loginTopbar);
      const nextLoginLogoUrl = (overviewJson.platformBranding.loginLogoUrl || '').trim();
      const nextLoginLogoStoragePath = isSafePlatformBrandingStoragePath(
        overviewJson.platformBranding.loginLogoStoragePath
      )
        ? overviewJson.platformBranding.loginLogoStoragePath.trim()
        : '';
      setBrandingForm({
        platformName: overviewJson.platformBranding.platformName || DEFAULT_PLATFORM_APP_NAME,
        platformSlogan: overviewJson.platformBranding.platformSlogan || '',
        platformLogoUrl: nextAssets.logoFull?.url || overviewJson.platformBranding.platformLogoUrl || '',
        loginLogoUrl: nextLoginLogoUrl,
        loginLogoStoragePath: nextLoginLogoStoragePath || undefined,
        loginTopbar: nextLoginTopbar,
        pageTitle: overviewJson.platformBranding.pageTitle || '',
        appName: overviewJson.platformBranding.appName || '',
        shortName: overviewJson.platformBranding.shortName || '',
        assets: nextAssets,
        domains: nextDomains,
        supportContact: overviewJson.platformBranding.supportContact || '',
        visibility: normalizeBrandingVisibility(overviewJson.platformBranding.visibility),
        loginBackground: nextLoginBg,
      });
      setBrandingAssetsForm(nextAssets);
      setDiscardedBrandingAssetPaths([]);
      setBrandingAssetsHasUnsavedChanges(false);
      setDomainsForm(nextDomains);
      setDomainsHasUnsavedChanges(false);
      setLoginLogoUrlForm(nextLoginLogoUrl);
      setLoginLogoStoragePathForm(nextLoginLogoStoragePath);
      setDiscardedLoginLogoPaths([]);
      setIsLoginLogoUrlEditorOpen(false);
      setLoginTopbarForm(nextLoginTopbar);
      setDiscardedTopbarLogoPaths([]);
      setIsTopbarLogoUrlEditorOpen(false);
      setTopbarHasUnsavedChanges(false);
      setLoginBgForm(nextLoginBg);
      setLoginAccentHexInput(nextLoginBg.accentColor || '');
      setLoginOverlayHexInput(nextLoginBg.overlayColor || DEFAULT_LOGIN_OVERLAY_COLOR);
      setLoginBgHasUnsavedChanges(false);
    }
  }, []);

  const loadTenantsPageData = useCallback(
    async (page: number, search: string, status: string, plan: string) => {
      const seq = ++tenantsReqSeqRef.current;
      setIsLoadingTenants(true);
      setErrorMsg('');
      try {
        const token = await getAccessToken();
        if (!token) {
          throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');
        }

        const res = await fetch(buildOverviewUrl(page, search, status, plan), {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat daftar toko (HTTP ${res.status}).`);
        }
        if (seq !== tenantsReqSeqRef.current) return;
        applyOverviewPayload(json);
      } catch (err: unknown) {
        if (seq === tenantsReqSeqRef.current) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar toko.');
        }
      } finally {
        if (seq === tenantsReqSeqRef.current) {
          setIsLoadingTenants(false);
        }
      }
    },
    [getAccessToken, buildOverviewUrl, applyOverviewPayload]
  );

  const loadAuditLogsPageData = useCallback(
    async (page: number, silent = false) => {
      const seq = ++auditReqSeqRef.current;
      if (!silent) setIsLoadingAuditLogs(true);
      try {
        const token = await getAccessToken();
        if (!token) {
          throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');
        }
        const params = new URLSearchParams({
          page: String(page),
          limit: String(AUDIT_LOGS_PAGE_SIZE),
        });
        const res = await fetch(`/api/super-admin/audit-logs?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat audit log (HTTP ${res.status}).`);
        }
        if (seq !== auditReqSeqRef.current) return;
        if (Array.isArray(json.items)) {
          setAuditLogs(json.items);
        }
        if (json.pagination && typeof json.pagination.total === 'number') {
          setAuditLogsTotal(json.pagination.total);
        }
        tabCacheRef.current.audit = { key: String(page), fetchedAt: Date.now() };
      } catch (err: unknown) {
        if (seq === auditReqSeqRef.current) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat audit log.');
        }
      } finally {
        if (seq === auditReqSeqRef.current) {
          setIsLoadingAuditLogs(false);
        }
      }
    },
    [getAccessToken]
  );

  const loadInvoicesPageData = useCallback(
    async (page: number, status: string, silent = false) => {
      const seq = ++invoicesReqSeqRef.current;
      if (!silent) setIsLoadingInvoices(true);
      try {
        const token = await getAccessToken();
        if (!token) {
          throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');
        }
        const params = new URLSearchParams({
          page: String(page),
          limit: String(INVOICES_PAGE_SIZE),
        });
        if (status && status !== 'all') params.set('status', status);
        const res = await fetch(`/api/super-admin/invoices?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat daftar tagihan (HTTP ${res.status}).`);
        }
        if (seq !== invoicesReqSeqRef.current) return;
        if (Array.isArray(json.items)) setInvoices(json.items);
        if (json.pagination && typeof json.pagination.total === 'number') {
          setInvoicesTotal(json.pagination.total);
        }
        if (json.counts && typeof json.counts === 'object') {
          if (typeof json.counts.all === 'number') setInvoicesAllCount(json.counts.all);
          if (typeof json.counts.waitingVerification === 'number') {
            setWaitingVerificationCount(json.counts.waitingVerification);
          }
        }
        tabCacheRef.current.invoices = { key: `${page}:${status}`, fetchedAt: Date.now() };
      } catch (err: unknown) {
        if (seq === invoicesReqSeqRef.current) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar tagihan.');
        }
      } finally {
        if (seq === invoicesReqSeqRef.current) {
          setIsLoadingInvoices(false);
        }
      }
    },
    [getAccessToken]
  );

  const loadTransactionsPageData = useCallback(
    async (page: number, silent = false) => {
      const seq = ++transactionsReqSeqRef.current;
      if (!silent) setIsLoadingTransactions(true);
      try {
        const token = await getAccessToken();
        if (!token) {
          throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');
        }
        const params = new URLSearchParams({
          page: String(page),
          limit: String(TRANSACTIONS_PAGE_SIZE),
        });
        const res = await fetch(`/api/super-admin/transactions?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat log transaksi (HTTP ${res.status}).`);
        }
        if (seq !== transactionsReqSeqRef.current) return;
        if (Array.isArray(json.items)) setTransactions(json.items);
        if (json.pagination && typeof json.pagination.total === 'number') {
          setTransactionsTotal(json.pagination.total);
        }
        tabCacheRef.current.transactions = { key: String(page), fetchedAt: Date.now() };
      } catch (err: unknown) {
        if (seq === transactionsReqSeqRef.current) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat log transaksi.');
        }
      } finally {
        if (seq === transactionsReqSeqRef.current) {
          setIsLoadingTransactions(false);
        }
      }
    },
    [getAccessToken]
  );

  const loadShadowLogsPageData = useCallback(
    async (page: number, silent = false) => {
      const seq = ++shadowReqSeqRef.current;
      if (!silent) setIsLoadingShadowLogs(true);
      try {
        const token = await getAccessToken();
        if (!token) {
          throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');
        }
        const params = new URLSearchParams({
          page: String(page),
          limit: String(SHADOW_LOGS_PAGE_SIZE),
        });
        const res = await fetch(`/api/super-admin/shadow-logs?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat shadow log (HTTP ${res.status}).`);
        }
        if (seq !== shadowReqSeqRef.current) return;
        if (Array.isArray(json.items)) setShadowLogs(json.items);
        if (json.pagination && typeof json.pagination.total === 'number') {
          setShadowLogsTotal(json.pagination.total);
        }
        tabCacheRef.current.shadow = { key: String(page), fetchedAt: Date.now() };
      } catch (err: unknown) {
        if (seq === shadowReqSeqRef.current) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat shadow log.');
        }
      } finally {
        if (seq === shadowReqSeqRef.current) {
          setIsLoadingShadowLogs(false);
        }
      }
    },
    [getAccessToken]
  );

  const loadPasswordRequestsPageData = useCallback(
    async (page: number, silent = false) => {
      const seq = ++passwordReqSeqRef.current;
      if (!silent) setIsLoadingPasswordRequests(true);
      try {
        const token = await getAccessToken();
        if (!token) {
          throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');
        }
        const params = new URLSearchParams({
          page: String(page),
          limit: String(PASSWORD_REQUESTS_PAGE_SIZE),
        });
        const res = await fetch(`/api/super-admin/password-requests?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat permintaan password (HTTP ${res.status}).`);
        }
        if (seq !== passwordReqSeqRef.current) return;
        if (Array.isArray(json.requests)) {
          setPasswordRequests(json.requests);
        }
        setPasswordRequestsMigrationMissing(Boolean(json.migrationMissing));
        if (typeof json.pendingCount === 'number') {
          setPendingPasswordRequestsCount(json.pendingCount);
        }
        if (json.pagination && typeof json.pagination.total === 'number') {
          setPasswordRequestsTotal(json.pagination.total);
        }
        tabCacheRef.current.password_requests = { key: String(page), fetchedAt: Date.now() };
      } catch (err: unknown) {
        if (seq === passwordReqSeqRef.current) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat permintaan password.');
        }
      } finally {
        if (seq === passwordReqSeqRef.current) {
          setIsLoadingPasswordRequests(false);
        }
      }
    },
    [getAccessToken]
  );

  const loadAllSuperAdminData = useCallback(
    async (silent = false, refreshActiveChild = false) => {
      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMsg('');
      try {
        const token = await getAccessToken();
        if (!token) {
          throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');
        }

        const q = latestQueryRef.current;
        const overviewUrl = buildOverviewUrl(q.tenantsPage, q.debouncedSearchQuery, q.statusFilter, q.planFilter);

        const [overviewRes, billingRes] = await Promise.all([
          fetch(overviewUrl, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch('/api/super-admin/billing', {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);

        const overviewJson = await overviewRes.json().catch(() => ({}));
        if (!overviewRes.ok) {
          throw new Error(overviewJson?.error || `Gagal memuat panel Super Admin (HTTP ${overviewRes.status}).`);
        }

        applyOverviewPayload(overviewJson);

        const billingJson = await billingRes.json().catch(() => ({}));
        if (billingRes.ok) {
          if (Array.isArray(billingJson.plans)) {
            setPlans(billingJson.plans);
            const drafts: Record<string, SubscriptionPlanItem> = {};
            for (const p of billingJson.plans as SubscriptionPlanItem[]) {
              drafts[p.code] = { ...p };
            }
            setPlanDrafts(drafts);
          }
          if (billingJson.billingAccounts) setBillingAccounts(billingJson.billingAccounts);
          if (billingJson.enforcement) setEnforcement(billingJson.enforcement);
          if (billingJson.counts && typeof billingJson.counts === 'object') {
            const c = billingJson.counts;
            if (typeof c.invoicesTotal === 'number') setInvoicesAllCount(c.invoicesTotal);
            if (typeof c.waitingVerification === 'number') setWaitingVerificationCount(c.waitingVerification);
            if (typeof c.transactionsTotal === 'number') setTransactionsTotal(c.transactionsTotal);
            if (typeof c.shadowLogsTotal === 'number') setShadowLogsTotal(c.shadowLogsTotal);
            if (typeof c.auditLogsTotal === 'number') setAuditLogsTotal(c.auditLogsTotal);
            if (typeof c.pendingPasswordRequests === 'number') {
              setPendingPasswordRequestsCount(c.pendingPasswordRequests);
            }
          } else if (typeof billingJson.auditLogsTotal === 'number') {
            setAuditLogsTotal(billingJson.auditLogsTotal);
          }
        }

        // Tandai cache tab lain sebagai stale agar direfresh diam-diam saat dikunjungi kembali
        tabCacheRef.current = {};

        // Refresh tab aktif yang menggunakan lazy-loading server-side pagination
        if (q.activeTab === 'billing') {
          await Promise.all([
            loadInvoicesPageData(q.invoicesPage, q.invoiceStatusFilter, silent),
            loadTransactionsPageData(q.transactionsPage, silent),
          ]);
        } else if (q.activeTab === 'shadow') {
          await loadShadowLogsPageData(q.shadowLogsPage, silent);
        } else if (q.activeTab === 'audit') {
          await loadAuditLogsPageData(q.auditLogsPage, silent);
        } else if (q.activeTab === 'password_requests') {
          await loadPasswordRequestsPageData(q.passwordRequestsPage, silent);
        }

        if (refreshActiveChild) {
          setChildRefreshSignal((n) => n + 1);
        }
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data Super Admin.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [
      getAccessToken,
      buildOverviewUrl,
      applyOverviewPayload,
      loadInvoicesPageData,
      loadTransactionsPageData,
      loadShadowLogsPageData,
      loadAuditLogsPageData,
      loadPasswordRequestsPageData,
    ]
  );

  useEffect(() => {
    void loadAllSuperAdminData(false);
  }, [loadAllSuperAdminData]);

  // Catat tab yang sudah pernah dikunjungi untuk keep-alive komponen tab mandiri
  useEffect(() => {
    setVisitedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

  // Debounce pencarian Daftar Toko dan reset halaman ke 1 dalam 1 render batch
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearchQuery((prev) => {
        if (prev !== searchQuery) {
          setTenantsPage(1);
        }
        return searchQuery;
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // Muat ulang Daftar Toko per halaman / filter (server-side)
  useEffect(() => {
    if (!hasMountedTenantsEffectRef.current) {
      hasMountedTenantsEffectRef.current = true;
      return;
    }
    void loadTenantsPageData(tenantsPage, debouncedSearchQuery, statusFilter, planFilter);
  }, [tenantsPage, debouncedSearchQuery, statusFilter, planFilter, loadTenantsPageData]);

  // Lazy load Tagihan & Invoice dengan SWR cache (instant saat pindah balik, refresh diam-diam jika > 30 detik)
  useEffect(() => {
    if (activeTab !== 'billing') return;
    const key = `${invoicesPage}:${invoiceStatusFilter}`;
    const cached = tabCacheRef.current.invoices;
    if (cached && cached.key === key) {
      if (Date.now() - cached.fetchedAt < TAB_SWR_TTL_MS) return;
      void loadInvoicesPageData(invoicesPage, invoiceStatusFilter, true);
      return;
    }
    void loadInvoicesPageData(invoicesPage, invoiceStatusFilter, false);
  }, [activeTab, invoicesPage, invoiceStatusFilter, loadInvoicesPageData]);

  // Lazy load Log Transaksi Pembayaran dengan SWR cache
  useEffect(() => {
    if (activeTab !== 'billing') return;
    const key = String(transactionsPage);
    const cached = tabCacheRef.current.transactions;
    if (cached && cached.key === key) {
      if (Date.now() - cached.fetchedAt < TAB_SWR_TTL_MS) return;
      void loadTransactionsPageData(transactionsPage, true);
      return;
    }
    void loadTransactionsPageData(transactionsPage, false);
  }, [activeTab, transactionsPage, loadTransactionsPageData]);

  // Lazy load Shadow Mode Logs dengan SWR cache
  useEffect(() => {
    if (activeTab !== 'shadow' || !permissions.canRunShadowMode) return;
    const key = String(shadowLogsPage);
    const cached = tabCacheRef.current.shadow;
    if (cached && cached.key === key) {
      if (Date.now() - cached.fetchedAt < TAB_SWR_TTL_MS) return;
      void loadShadowLogsPageData(shadowLogsPage, true);
      return;
    }
    void loadShadowLogsPageData(shadowLogsPage, false);
  }, [activeTab, shadowLogsPage, permissions.canRunShadowMode, loadShadowLogsPageData]);

  // Lazy load Audit Log dengan SWR cache
  useEffect(() => {
    if (activeTab !== 'audit') return;
    const key = String(auditLogsPage);
    const cached = tabCacheRef.current.audit;
    if (cached && cached.key === key) {
      if (Date.now() - cached.fetchedAt < TAB_SWR_TTL_MS) return;
      void loadAuditLogsPageData(auditLogsPage, true);
      return;
    }
    void loadAuditLogsPageData(auditLogsPage, false);
  }, [activeTab, auditLogsPage, loadAuditLogsPageData]);

  // Lazy load Permintaan Ganti Password dengan SWR cache
  useEffect(() => {
    if (activeTab !== 'password_requests' || !permissions.isOwnerSuperAdmin) return;
    const key = String(passwordRequestsPage);
    const cached = tabCacheRef.current.password_requests;
    if (cached && cached.key === key) {
      if (Date.now() - cached.fetchedAt < TAB_SWR_TTL_MS) return;
      void loadPasswordRequestsPageData(passwordRequestsPage, true);
      return;
    }
    void loadPasswordRequestsPageData(passwordRequestsPage, false);
  }, [activeTab, passwordRequestsPage, permissions.isOwnerSuperAdmin, loadPasswordRequestsPageData]);

  useEffect(() => {
    if (propRole) setCallerRole(propRole);
    if (propFullName) setCallerFullName(propFullName);
    if (propPermissions) setPermissions(propPermissions);
  }, [propRole, propFullName, propPermissions]);

  // Pastikan tab terlarang tidak pernah terbuka untuk Admin / Operator Support
  useEffect(() => {
    if (
      (!permissions.isOwnerSuperAdmin || callerRole !== 'super_admin') &&
      ['password_requests', 'member_audit', 'team', 'plans', 'ai_controls', 'shadow', 'branding'].includes(activeTab)
    ) {
      setActiveTab('tenants');
    }
  }, [permissions.isOwnerSuperAdmin, callerRole, activeTab]);

  const patchTenant = async (
    tenantId: string,
    payload: {
      name?: string;
      plan?: string;
      status?: string;
      maxUsers?: number;
      maxBranches?: number;
      trialEndsAt?: string | null;
      currentPeriodEnd?: string | null;
      menuOverrides?: TenantMenuOverrides;
      reason?: string;
    },
    feedbackLabel: string
  ) => {
    setErrorMsg('');
    setSuccessMsg('');
    setBusyTenantId(tenantId);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(`/api/super-admin/tenants/${encodeURIComponent(tenantId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal memperbarui tenant (HTTP ${res.status}).`);
      }

      const updated: TenantInfo = json.tenant;
      if (updated && currentTenantId && updated.id === currentTenantId) {
        onCurrentTenantUpdated?.(updated);
      }
      setSuccessMsg(feedbackLabel);
      await loadAllSuperAdminData(true);
      return true;
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui tenant.');
      return false;
    } finally {
      setBusyTenantId(null);
    }
  };

  const executeExtendTrial1Day = async (tenant: SuperAdminTenantItem) => {
    setErrorMsg('');
    setSuccessMsg('');
    setBusyTenantId(tenant.id);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');
      const res = await fetch(`/api/super-admin/tenants/${encodeURIComponent(tenant.id)}/extend-trial`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ days: 1, reason: 'Perpanjang trial +1 hari untuk pengujian oleh Developer' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Gagal memperpanjang trial.');

      setSuccessMsg(`Trial "${tenant.name}" diperpanjang +1 hari hingga ${formatDateTimeId(json.trialEndsAt)}.`);
      await loadAllSuperAdminData(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperpanjang trial.');
    } finally {
      setBusyTenantId(null);
    }
  };

  const handleExtendTrial1Day = (tenant: SuperAdminTenantItem) => {
    setConfirmDialog({
      title: 'Perpanjang Masa Trial +1 Hari?',
      description: 'Masa uji coba toko ini akan ditambah 1 hari dan dicatat di Audit Log.',
      details: [
        { label: 'Toko', value: tenant.name || tenant.id },
        { label: 'Paket Saat Ini', value: (tenant.plan || 'trial').toUpperCase() },
        { label: 'Tindakan', value: 'Tambah +1 Hari Trial' },
      ],
      tone: 'primary',
      confirmLabel: 'Ya, Tambah +1 Hari',
      onConfirm: () => executeExtendTrial1Day(tenant),
    });
  };

  const openEditModal = (tenant: SuperAdminTenantItem, initialTab: 'profile' | 'menus' = 'profile') => {
    setEditingTenant(tenant);
    setEditModalTab(initialTab);
    setEditForm({
      name: tenant.name || '',
      plan: (tenant.plan || 'trial').toLowerCase(),
      status: (tenant.status || 'trial').toLowerCase(),
      maxUsers: String(tenant.maxUsers ?? 4),
      maxBranches: String(tenant.maxBranches ?? 1),
      trialEndsAt: toDateInputValue(tenant.trialEndsAt),
      currentPeriodEnd: toDateInputValue(tenant.currentPeriodEnd),
      reason: '',
      menuOverrides: sanitizeTenantMenuOverrides(tenant.menuOverrides),
    });
  };

  const handleSetMenuOverrideMode = (menuKey: MenuKey, mode: 'default' | 'allow' | 'disable') => {
    if (mode === 'disable' && PROTECTED_TENANT_MENU_KEY_SET.has(menuKey)) return;
    setEditForm((prev) => {
      const nextOverrides: TenantMenuOverrides = { ...prev.menuOverrides };
      if (mode === 'default') {
        delete nextOverrides[menuKey];
      } else if (mode === 'allow') {
        nextOverrides[menuKey] = true;
      } else {
        nextOverrides[menuKey] = false;
      }
      return { ...prev, menuOverrides: nextOverrides };
    });
  };

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTenant) return;
    const maxUsersNum = Number(editForm.maxUsers);
    const maxBranchesNum = Number(editForm.maxBranches);
    if (!Number.isInteger(maxUsersNum) || maxUsersNum < 1) {
      setErrorMsg('Kuota anggota tim harus minimal 1.');
      return;
    }
    if (!Number.isInteger(maxBranchesNum) || maxBranchesNum < 1) {
      setErrorMsg('Kuota cabang harus minimal 1.');
      return;
    }
    const sanitizedOverrides = sanitizeTenantMenuOverrides(editForm.menuOverrides);
    setIsSavingTenant(true);
    const ok = await patchTenant(
      editingTenant.id,
      {
        name: editForm.name.trim(),
        plan: editForm.plan,
        status: editForm.status,
        maxUsers: maxUsersNum,
        maxBranches: maxBranchesNum,
        trialEndsAt: editForm.trialEndsAt || null,
        currentPeriodEnd: editForm.currentPeriodEnd || null,
        menuOverrides: sanitizedOverrides,
        ...(editForm.reason.trim() ? { reason: editForm.reason.trim() } : {}),
      },
      `Pengaturan toko "${editForm.name.trim()}" berhasil diperbarui.`
    );
    setIsSavingTenant(false);
    if (ok) setEditingTenant(null);
  };

  const handleCreateTenantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const storeName = createTenantForm.storeName.trim();
    const ownerName = createTenantForm.ownerName.trim();
    const ownerEmail = createTenantForm.ownerEmail.trim().toLowerCase();
    const ownerPassword = createTenantForm.ownerPassword;
    const durationDays = Number(createTenantForm.durationDays) || 1;

    if (storeName.length < 2 || ownerName.length < 2) {
      setErrorMsg('Nama toko dan nama pemilik wajib diisi.');
      return;
    }
    if (!ownerEmail || !ownerEmail.includes('@')) {
      setErrorMsg('Format email pemilik tidak valid.');
      return;
    }
    if (ownerPassword.length < 6) {
      setErrorMsg('Password awal minimal 6 karakter.');
      return;
    }

    setIsCreatingTenant(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/tenants/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          storeName,
          ownerName,
          ownerEmail,
          ownerPassword,
          plan: createTenantForm.plan,
          status: createTenantForm.status,
          durationDays,
          reason: createTenantForm.reason.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal membuat tenant baru (HTTP ${res.status}).`);
      }

      setCreatedCredentialBanner({
        storeName,
        ownerName,
        email: ownerEmail,
        password: ownerPassword,
        plan: createTenantForm.plan,
        durationDays,
      });
      setCopiedCreds(false);
      setShowCreateTenantModal(false);
      setCreateTenantForm({
        storeName: '',
        ownerName: '',
        ownerEmail: '',
        ownerPassword: '',
        plan: 'trial',
        status: 'trial',
        durationDays: '1',
        reason: 'Akun demo / trial dibuat pasca-permintaan WhatsApp',
      });
      setSuccessMsg(`Tenant "${storeName}" dan akun Owner (${ownerEmail}) berhasil dibuat.`);
      await loadAllSuperAdminData(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat tenant baru.');
    } finally {
      setIsCreatingTenant(false);
    }
  };

  const executeQuickExtend30Days = async (tenant: SuperAdminTenantItem) => {
    const nextExpiry = addDaysToDateString(tenant.currentPeriodEnd || tenant.trialEndsAt, 30);
    await patchTenant(
      tenant.id,
      {
        status: 'active',
        plan: tenant.plan === 'trial' ? 'basic' : tenant.plan,
        currentPeriodEnd: nextExpiry,
        reason: 'Perpanjangan cepat +30 hari dari panel Super Admin',
      },
      `Masa aktif "${tenant.name}" diperpanjang +30 hari hingga ${formatDateId(nextExpiry)}.`
    );
  };

  const handleQuickExtend30Days = (tenant: SuperAdminTenantItem) => {
    const nextExpiry = addDaysToDateString(tenant.currentPeriodEnd || tenant.trialEndsAt, 30);
    const targetPlan = tenant.plan === 'trial' ? 'basic' : tenant.plan;
    setConfirmDialog({
      title: 'Perpanjang Masa Aktif +30 Hari?',
      description:
        'Status toko akan disetel ke Aktif dan masa langganannya diperpanjang 30 hari dari periode terakhir.',
      details: [
        { label: 'Toko', value: tenant.name || tenant.id },
        { label: 'Paket Berlaku', value: (targetPlan || 'basic').toUpperCase() },
        { label: 'Aktif Hingga', value: formatDateId(nextExpiry) },
      ],
      tone: 'primary',
      confirmLabel: 'Ya, Perpanjang +30 Hari',
      onConfirm: () => executeQuickExtend30Days(tenant),
    });
  };

  const executeToggleSuspend = async (tenant: SuperAdminTenantItem) => {
    const isCurrentlySuspended = tenant.status === 'suspended';
    const nextStatus = isCurrentlySuspended ? 'active' : 'suspended';
    await patchTenant(
      tenant.id,
      {
        status: nextStatus,
        reason: isCurrentlySuspended ? 'Aktivasi manual oleh Super Admin' : 'Penangguhan manual oleh Super Admin',
      },
      isCurrentlySuspended
        ? `Toko "${tenant.name}" telah diaktifkan kembali.`
        : `Toko "${tenant.name}" telah ditangguhkan sementara.`
    );
  };

  const handleToggleSuspend = (tenant: SuperAdminTenantItem) => {
    const isCurrentlySuspended = tenant.status === 'suspended';
    setConfirmDialog({
      title: isCurrentlySuspended ? 'Aktifkan Kembali Toko Ini?' : 'Suspend (Tangguhkan) Toko Ini?',
      description: isCurrentlySuspended
        ? 'Akses pengguna toko ini akan dipulihkan kembali ke status Aktif.'
        : 'Seluruh pengguna toko ini tidak akan dapat mengakses operasional aplikasi sampai diaktifkan kembali.',
      details: [
        { label: 'Toko', value: tenant.name || tenant.id },
        { label: 'Status Saat Ini', value: isCurrentlySuspended ? 'Disuspend' : (tenant.status || 'aktif').toUpperCase() },
        { label: 'Status Baru', value: isCurrentlySuspended ? 'Aktif' : 'Disuspend' },
      ],
      tone: isCurrentlySuspended ? 'primary' : 'danger',
      confirmLabel: isCurrentlySuspended ? 'Ya, Aktifkan Toko' : 'Ya, Suspend Toko',
      onConfirm: () => executeToggleSuspend(tenant),
    });
  };

  const executeQuickSwitchPlan = async (tenant: SuperAdminTenantItem, targetPlan: SubscriptionPlanCode) => {
    const currentPlan = (tenant.plan || '').toLowerCase();
    if (currentPlan === targetPlan) return;
    const isSuspended = (tenant.status || '').toLowerCase() === 'suspended';
    const nextStatus = isSuspended ? 'suspended' : targetPlan === 'trial' ? 'trial' : 'active';
    const payload: {
      plan: SubscriptionPlanCode;
      status: string;
      trialEndsAt?: string;
      currentPeriodEnd?: string;
      reason: string;
    } = {
      plan: targetPlan,
      status: nextStatus,
      reason: `Pengujian lintas paket (${currentPlan || 'trial'} -> ${targetPlan}) oleh Developer`,
    };
    if (targetPlan === 'trial' && !tenant.trialEndsAt) {
      payload.trialEndsAt = addDaysToDateString(null, 7);
    }
    if (targetPlan !== 'trial' && !tenant.currentPeriodEnd) {
      payload.currentPeriodEnd = addDaysToDateString(null, 30);
    }
    await patchTenant(
      tenant.id,
      payload,
      `Paket "${tenant.name}" diubah ke ${targetPlan.toUpperCase()} (status: ${nextStatus}).`
    );
  };

  const handleQuickSwitchPlan = (tenant: SuperAdminTenantItem, targetPlan: SubscriptionPlanCode) => {
    const currentPlan = (tenant.plan || '').toLowerCase();
    if (currentPlan === targetPlan) return;
    const isSuspended = (tenant.status || '').toLowerCase() === 'suspended';
    const nextStatus = isSuspended ? 'suspended' : targetPlan === 'trial' ? 'trial' : 'active';
    setConfirmDialog({
      title: `Ubah Paket Toko ke ${targetPlan.toUpperCase()}?`,
      description: 'Hak akses fitur dan kuota paket toko ini akan langsung disesuaikan dengan paket tujuan.',
      details: [
        { label: 'Toko', value: tenant.name || tenant.id },
        { label: 'Perubahan Paket', value: `${(currentPlan || 'trial').toUpperCase()} → ${targetPlan.toUpperCase()}` },
        { label: 'Status Setelah Diubah', value: nextStatus.toUpperCase() },
      ],
      tone: 'warning',
      confirmLabel: `Ya, Ubah ke ${targetPlan.toUpperCase()}`,
      onConfirm: () => executeQuickSwitchPlan(tenant, targetPlan),
    });
  };

  const handleApplyTestPreset = (targetPlan: SubscriptionPlanCode) => {
    const allowedPlan = permissions.isOwnerSuperAdmin ? targetPlan : 'trial';
    const meta = getTestPlanMeta(allowedPlan);
    setCreateTenantForm((prev) => ({
      ...prev,
      plan: allowedPlan,
      status: meta.defaultStatus,
      durationDays: meta.defaultDurationDays,
    }));
  };

  const handleAutofillTestAccount = () => {
    const targetPlan = permissions.isOwnerSuperAdmin ? normalizePlanCode(createTenantForm.plan) : 'trial';
    const meta = getTestPlanMeta(targetPlan);
    const suffix = Math.floor(100 + Math.random() * 900);
    const randomPass = `Uji${meta.label}${suffix}!`;
    setCreateTenantForm({
      storeName: `Toko Uji ${meta.label} #${suffix}`,
      ownerName: `Tester ${meta.label} ${suffix}`,
      ownerEmail: `uji.${targetPlan}.${suffix}@test.nalamedia.local`,
      ownerPassword: randomPass,
      plan: targetPlan,
      status: meta.defaultStatus,
      durationDays: meta.defaultDurationDays,
      reason: `Akun uji paket ${meta.label.toUpperCase()} dibuat oleh Developer`,
    });
  };

  // --- Invoice Approval / Rejection ---
  const executeApproveInvoice = async (invoice: SubscriptionInvoiceItem) => {
    setErrorMsg('');
    setSuccessMsg('');
    setBusyInvoiceId(invoice.id);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');
      const res = await fetch(`/api/super-admin/invoices/${encodeURIComponent(invoice.id)}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason: 'Pembayaran terverifikasi oleh Super Admin' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || `Gagal menyetujui pembayaran.`);

      setSuccessMsg(
        json?.result?.idempotent
          ? `Tagihan ${invoice.invoiceNumber} sudah lunas sebelumnya (idempoten — masa aktif tidak digandakan).`
          : `Pembayaran ${invoice.invoiceNumber} disetujui! Paket ${invoice.planCode.toUpperCase()} kini aktif.`
      );
      await loadAllSuperAdminData(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyetujui tagihan.');
    } finally {
      setBusyInvoiceId(null);
    }
  };

  const handleApproveInvoice = (invoice: SubscriptionInvoiceItem) => {
    setConfirmDialog({
      title: 'Setujui Pembayaran & Aktifkan Paket?',
      description:
        'Tagihan akan ditandai lunas dan paket langganan toko langsung diaktifkan sesuai bukti pembayaran yang diverifikasi.',
      details: [
        { label: 'No. Tagihan', value: invoice.invoiceNumber },
        { label: 'Toko', value: invoice.tenantName || invoice.tenantId },
        { label: 'Nominal', value: formatIdr(invoice.amount) },
        { label: 'Paket Tujuan', value: invoice.planCode.toUpperCase() },
      ],
      tone: 'primary',
      confirmLabel: 'Ya, Setujui Pembayaran',
      onConfirm: () => executeApproveInvoice(invoice),
    });
  };

  const handleConfirmRejectInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModalInvoice) return;
    if (!rejectReason.trim()) {
      setErrorMsg('Alasan penolakan wajib diisi.');
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    setBusyInvoiceId(rejectModalInvoice.id);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');
      const res = await fetch(`/api/super-admin/invoices/${encodeURIComponent(rejectModalInvoice.id)}/reject`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || `Gagal menolak tagihan.`);

      setSuccessMsg(`Bukti pembayaran ${rejectModalInvoice.invoiceNumber} ditolak.`);
      setRejectModalInvoice(null);
      setRejectReason('');
      await loadAllSuperAdminData(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menolak tagihan.');
    } finally {
      setBusyInvoiceId(null);
    }
  };

  // --- Plans & Platform Bank Accounts ---
  const executeSavePlan = async (code: string) => {
    const draft = planDrafts[code];
    if (!draft) return;
    setErrorMsg('');
    setSuccessMsg('');
    setEditingPlanCode(code);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');
      const res = await fetch(`/api/super-admin/plans/${encodeURIComponent(code)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: draft.name,
          description: draft.description,
          priceMonthly: Number(draft.priceMonthly),
          maxBranches: Number(draft.maxBranches),
          maxUsersPerBranch: Number(draft.maxUsersPerBranch),
          enforceOnePerRole: Boolean(draft.enforceOnePerRole),
          isActive: Boolean(draft.isActive),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || `Gagal memperbarui paket.`);

      setSuccessMsg(`Konfigurasi paket ${draft.name} berhasil disimpan.`);
      await loadAllSuperAdminData(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui paket.');
    } finally {
      setEditingPlanCode(null);
    }
  };

  const handleSavePlan = (code: string) => {
    const draft = planDrafts[code];
    if (!draft) return;
    setConfirmDialog({
      title: `Simpan Perubahan Paket ${draft.name}?`,
      description: 'Perubahan harga, kuota cabang, dan kuota pengguna paket ini akan langsung disimpan ke konfigurasi SaaS.',
      details: [
        { label: 'Paket', value: `${draft.name} (${code.toUpperCase()})` },
        { label: 'Harga Bulanan', value: formatIdr(Number(draft.priceMonthly || 0)) },
        { label: 'Maks Cabang / User', value: `${draft.maxBranches} cabang · ${draft.maxUsersPerBranch} user/cabang` },
        { label: 'Status Paket', value: draft.isActive ? 'Aktif' : 'Nonaktif' },
      ],
      tone: 'primary',
      confirmLabel: 'Ya, Simpan Paket',
      onConfirm: () => executeSavePlan(code),
    });
  };

  const handleAddBankAccountRow = () => {
    const newAcc: BillingBankAccount = {
      id: `bank-${Date.now()}`,
      bankName: '',
      accountNumber: '',
      accountHolder: '',
      notes: '',
      isActive: true,
    };
    setBillingAccounts((prev) => ({
      ...prev,
      accounts: [...(prev.accounts || []), newAcc],
    }));
  };

  const handleRemoveBankAccountRow = (id: string) => {
    const target = (billingAccounts.accounts || []).find((a) => a.id === id);
    const hasContent = Boolean(
      target && (target.bankName.trim() || target.accountNumber.trim() || target.accountHolder.trim())
    );
    if (!hasContent) {
      setBillingAccounts((prev) => ({
        ...prev,
        accounts: prev.accounts.filter((a) => a.id !== id),
      }));
      return;
    }
    setConfirmDialog({
      title: 'Hapus Rekening Bank Tujuan?',
      description:
        'Rekening ini akan dihapus dari daftar rekening transfer langganan. Jangan lupa klik "Simpan Rekening & QRIS" setelahnya untuk menerapkan ke server.',
      details: [
        { label: 'Nama Bank', value: target?.bankName || '-' },
        { label: 'No. Rekening', value: target?.accountNumber || '-' },
        { label: 'Atas Nama', value: target?.accountHolder || '-' },
      ],
      tone: 'danger',
      confirmLabel: 'Ya, Hapus Rekening',
      requireDoubleConfirm: true,
      doubleConfirmLabel: 'Saya yakin ingin menghapus rekening tujuan pembayaran ini dari daftar.',
      onConfirm: () => {
        setBillingAccounts((prev) => ({
          ...prev,
          accounts: prev.accounts.filter((a) => a.id !== id),
        }));
      },
    });
  };

  const handleQrisFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const encoded = await compressImageFile(file, 640);
      setBillingAccounts((prev) => ({ ...prev, qrisImageUrl: encoded }));
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses gambar QRIS.');
    }
  };

  const executeSaveBillingAccounts = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setIsSavingBillingConfig(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/billing-accounts', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(billingAccounts),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || `Gagal menyimpan rekening tujuan SaaS.`);

      if (json.billingAccounts) setBillingAccounts(json.billingAccounts);
      setSuccessMsg('Rekening transfer bank & QRIS platform berhasil disimpan.');
      await loadAllSuperAdminData(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan rekening SaaS.');
    } finally {
      setIsSavingBillingConfig(false);
    }
  };

  const handleSaveBillingAccounts = (e: React.FormEvent) => {
    e.preventDefault();
    const activeCount = (billingAccounts.accounts || []).filter((a) => a.isActive).length;
    setConfirmDialog({
      title: 'Simpan Rekening Transfer & QRIS Platform?',
      description: 'Informasi rekening pembayaran dan gambar QRIS ini akan langsung ditampilkan pada halaman tagihan seluruh toko.',
      details: [
        { label: 'Total Rekening', value: `${(billingAccounts.accounts || []).length} rekening (${activeCount} aktif)` },
        { label: 'Gambar QRIS', value: billingAccounts.qrisImageUrl ? 'Terpasang' : 'Tidak dipasang' },
      ],
      tone: 'primary',
      confirmLabel: 'Ya, Simpan Rekening & QRIS',
      onConfirm: () => executeSaveBillingAccounts(),
    });
  };

  const executeEvaluateShadow = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setIsRunningShadow(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');
      const res = await fetch('/api/super-admin/lifecycle/evaluate-shadow', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || `Gagal menjalankan evaluasi shadow.`);

      setSuccessMsg(
        `Evaluasi Shadow Mode selesai: ${json.newlyLogged ?? 0} kandidat perubahan status baru dicatat (status tenant tetap aman tidak diubah).`
      );
      await loadAllSuperAdminData(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan evaluasi shadow.');
    } finally {
      setIsRunningShadow(false);
    }
  };

  const handleEvaluateShadow = () => {
    setConfirmDialog({
      title: 'Jalankan Evaluasi Shadow Lifecycle?',
      description:
        'Sistem akan memindai seluruh toko dan mencatat kandidat perubahan status pada log Shadow tanpa mengubah status operasional toko secara langsung.',
      details: [
        { label: 'Mode', value: 'Shadow Evaluation (Read-Only Status)' },
        { label: 'Cakupan', value: 'Seluruh Tenant Terdaftar' },
      ],
      tone: 'warning',
      confirmLabel: 'Ya, Jalankan Evaluasi',
      onConfirm: () => executeEvaluateShadow(),
    });
  };

  const handleUploadBrandingAsset = async (
    slot: PlatformBrandingAssetKey,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg('');
    setSuccessMsg('');

    const spec = PLATFORM_BRANDING_ASSET_SPEC_MAP[slot];
    const isSvg =
      file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
    const svgAllowed = slot === 'logoFull' || slot === 'logoSquare' || slot === 'favicon';

    if (isSvg && !svgAllowed) {
      setErrorMsg(
        `Slot "${spec.label}" memerlukan format raster (PNG/WEBP) agar kompatibel dengan Android/iOS/TWA.`
      );
      return;
    }

    const maxBytes = isSvg
      ? PLATFORM_BRANDING_ASSET_MAX_SVG_BYTES
      : PLATFORM_BRANDING_ASSET_MAX_BINARY_BYTES;
    if (file.size > maxBytes) {
      setErrorMsg(
        `Ukuran file "${spec.label}" terlalu besar (${formatFileSizeShort(file.size)}). Maksimal ${formatFileSizeShort(maxBytes)}.`
      );
      return;
    }

    setUploadingAssetSlot(slot);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const fileBase64 = await readFileAsDataUrl(file);
      const res = await fetch('/api/super-admin/branding-assets/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ slot, fileBase64 }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal mengunggah ${spec.label} (HTTP ${res.status}).`);
      }

      const prevStoragePath = brandingAssetsForm[slot]?.storagePath;
      if (isSafePlatformBrandingStoragePath(prevStoragePath) && prevStoragePath !== json.storagePath) {
        setDiscardedBrandingAssetPaths((prev) =>
          prev.includes(prevStoragePath) ? prev : [...prev, prevStoragePath]
        );
      }

      const nextEntry = {
        url: String(json.url || ''),
        storagePath: isSafePlatformBrandingStoragePath(json.storagePath) ? json.storagePath : undefined,
        mimeType: typeof json.mimeType === 'string' ? json.mimeType : undefined,
        updatedAt: typeof json.updatedAt === 'string' ? json.updatedAt : new Date().toISOString(),
      };

      setBrandingAssetsForm((prev) => ({
        ...prev,
        [slot]: nextEntry,
      }));
      if (slot === 'logoFull') {
        setBrandingForm((prev) => ({ ...prev, platformLogoUrl: nextEntry.url }));
      }
      setBrandingAssetsHasUnsavedChanges(true);
      setSuccessMsg(
        `File "${spec.label}" (${formatFileSizeShort(Number(json.sizeBytes || file.size))}) berhasil diunggah. Klik "Simpan 8 Aset Branding" untuk menerapkan secara global.`
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : `Gagal mengunggah ${spec.label}.`);
    } finally {
      setUploadingAssetSlot(null);
    }
  };

  const handleToggleAssetUrlEditor = (slot: PlatformBrandingAssetKey) => {
    setExpandedAssetUrlSlot((prev) => {
      if (prev === slot) return null;
      setAssetUrlDrafts((drafts) => ({
        ...drafts,
        [slot]: brandingAssetsForm[slot]?.url || '',
      }));
      return slot;
    });
  };

  const handleApplyBrandingAssetUrl = (slot: PlatformBrandingAssetKey) => {
    setErrorMsg('');
    setSuccessMsg('');
    const spec = PLATFORM_BRANDING_ASSET_SPEC_MAP[slot];
    const trimmed = (assetUrlDrafts[slot] || '').trim();
    if (!trimmed) {
      handleResetBrandingAsset(slot);
      setExpandedAssetUrlSlot(null);
      return;
    }
    if (!isSafePlatformBrandingAssetUrl(trimmed)) {
      setErrorMsg(
        `URL untuk "${spec.label}" tidak valid. Gunakan tautan https:// atau jalur relatif /... yang aman.`
      );
      return;
    }

    const prevStoragePath = brandingAssetsForm[slot]?.storagePath;
    if (isSafePlatformBrandingStoragePath(prevStoragePath)) {
      setDiscardedBrandingAssetPaths((prev) =>
        prev.includes(prevStoragePath) ? prev : [...prev, prevStoragePath]
      );
    }

    const nextEntry = {
      url: trimmed,
      updatedAt: new Date().toISOString(),
    };
    setBrandingAssetsForm((prev) => ({
      ...prev,
      [slot]: nextEntry,
    }));
    if (slot === 'logoFull') {
      setBrandingForm((prev) => ({ ...prev, platformLogoUrl: trimmed }));
    }
    setBrandingAssetsHasUnsavedChanges(true);
    setExpandedAssetUrlSlot(null);
  };

  const handleResetBrandingAsset = (slot: PlatformBrandingAssetKey) => {
    setErrorMsg('');
    setSuccessMsg('');
    const prevStoragePath = brandingAssetsForm[slot]?.storagePath;
    if (isSafePlatformBrandingStoragePath(prevStoragePath)) {
      setDiscardedBrandingAssetPaths((prev) =>
        prev.includes(prevStoragePath) ? prev : [...prev, prevStoragePath]
      );
    }
    setBrandingAssetsForm((prev) => {
      const next = { ...prev };
      delete next[slot];
      return next;
    });
    if (slot === 'logoFull') {
      setBrandingForm((prev) => ({ ...prev, platformLogoUrl: '' }));
    }
    setAssetUrlDrafts((prev) => ({ ...prev, [slot]: '' }));
    setBrandingAssetsHasUnsavedChanges(true);
  };

  const executeSaveBrandingAssets = async () => {
    setIsSavingBrandingAssets(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/branding', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          assets: brandingAssetsForm,
          discardedBrandingAssetPaths,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menyimpan 8 aset branding (HTTP ${res.status}).`);
      }
      if (json.platformBranding) {
        onPlatformBrandingUpdated(json.platformBranding);
      }
      setDiscardedBrandingAssetPaths([]);
      setBrandingAssetsHasUnsavedChanges(false);
      setSuccessMsg(
        '8 Aset Branding & Ikon PWA/TWA berhasil disimpan. Favicon, logo, notifikasi perangkat, dan /manifest.json kini otomatis memakai konfigurasi terbaru.'
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan 8 aset branding.');
    } finally {
      setIsSavingBrandingAssets(false);
    }
  };

  const handleSaveBrandingAssets = () => {
    setErrorMsg('');
    setSuccessMsg('');
    const customSlots = PLATFORM_BRANDING_ASSET_SPECS.filter((spec) => Boolean(brandingAssetsForm[spec.key]?.url));
    setConfirmDialog({
      title: 'Simpan 8 Aset Branding Global?',
      description:
        'Aset kustom yang disimpan akan langsung menyelaraskan logo UI, favicon, Apple Touch Icon, ikon notifikasi perangkat, dan /manifest.json (PWA/TWA) dengan fallback aman ke aset bawaan.',
      details: [
        {
          label: 'Slot Kustom Aktif',
          value: `${customSlots.length} dari ${PLATFORM_BRANDING_ASSET_SPECS.length} aset`,
        },
        {
          label: 'Daftar Slot Kustom',
          value: customSlots.length > 0 ? customSlots.map((s) => s.label).join(', ') : 'Semua memakai aset bawaan',
        },
      ],
      tone: 'primary',
      confirmLabel: 'Ya, Simpan 8 Aset Branding',
      onConfirm: () => executeSaveBrandingAssets(),
    });
  };

  const executeSaveDomains = async (validatedDomains: PlatformDomainConfig) => {
    setIsSavingDomains(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/branding', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          domains: validatedDomains,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menyimpan konfigurasi domain (HTTP ${res.status}).`);
      }
      if (json.platformBranding) {
        onPlatformBrandingUpdated(json.platformBranding);
      }
      setDomainsHasUnsavedChanges(false);
      setSuccessMsg(
        'Konfigurasi Domain & Tautan Platform berhasil disimpan dan langsung aktif untuk seluruh tautan runtime aplikasi.'
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi domain platform.');
    } finally {
      setIsSavingDomains(false);
    }
  };

  const handleSaveDomains = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const validation = validatePlatformDomainConfigPayload(domainsForm);
    if ('error' in validation) {
      setErrorMsg(validation.error);
      return;
    }

    const nextDomains = validation.value;
    setConfirmDialog({
      title: 'Simpan Domain & Tautan Platform?',
      description:
        'Perubahan ini akan langsung menyelaraskan tautan login tenant, link publik Online Store, base URL QR /cek-order, tombol Prompt Generator, tautan /register, dan footer struk default tanpa mengubah skema database.',
      details: [
        {
          label: 'Aplikasi POS (Login)',
          value: buildPlatformLoginUrl(nextDomains),
        },
        {
          label: 'Online Store',
          value: `https://${getPlatformOrderDomain(nextDomains)}/<slug>`,
        },
        {
          label: 'Base QR Cek Order',
          value: `${getPlatformTrackingBaseUrl(nextDomains)}/cek-order`,
        },
        {
          label: 'Prompt Generator',
          value: getPlatformPromptGeneratorUrl(nextDomains),
        },
        {
          label: 'Default Footer Struk',
          value: getPlatformDefaultReceiptSubtitle(nextDomains),
        },
      ],
      tone: 'primary',
      confirmLabel: 'Ya, Simpan Domain & Tautan',
      onConfirm: () => executeSaveDomains(nextDomains),
    });
  };

  const handleToggleBrandingVisibility = (key: keyof PlatformBrandingVisibility) => {
    setBrandingForm((prev) => {
      const current = normalizeBrandingVisibility(prev.visibility);
      return {
        ...prev,
        visibility: {
          ...current,
          [key]: !current[key],
        },
      };
    });
  };

  const executeSaveBranding = async (name: string) => {
    setIsSavingBranding(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const nextVisibility = normalizeBrandingVisibility(brandingForm.visibility);
      const res = await fetch('/api/super-admin/branding', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          platformName: name,
          platformSlogan: brandingForm.platformSlogan.trim(),
          pageTitle: (brandingForm.pageTitle || '').trim(),
          appName: (brandingForm.appName || '').trim(),
          shortName: (brandingForm.shortName || '').trim(),
          supportContact: (brandingForm.supportContact || '').trim(),
          visibility: nextVisibility,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menyimpan brand platform (HTTP ${res.status}).`);
      }
      if (json.platformBranding) {
        onPlatformBrandingUpdated(json.platformBranding);
      }
      setSuccessMsg('Identitas global platform, judul halaman, tagline, dan metadata PWA/TWA berhasil diperbarui.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan brand platform.');
    } finally {
      setIsSavingBranding(false);
    }
  };

  const handleSaveBranding = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const visibility = normalizeBrandingVisibility(brandingForm.visibility);
    const name = brandingForm.platformName.trim();
    const pageTitle = (brandingForm.pageTitle || '').trim();
    const appName = (brandingForm.appName || '').trim();
    const shortName = (brandingForm.shortName || '').trim();

    if (visibility.showPlatformName && !name) {
      setErrorMsg('Nama platform SaaS wajib diisi saat status tampilan aktif.');
      return;
    }
    if (pageTitle.length > 120) {
      setErrorMsg('Judul halaman maksimal 120 karakter.');
      return;
    }
    if (appName.length > 60) {
      setErrorMsg('Nama aplikasi PWA/TWA maksimal 60 karakter.');
      return;
    }
    if (shortName.length > 20) {
      setErrorMsg('Short Name maksimal 20 karakter.');
      return;
    }

    const previewResolvedTitle = resolvePlatformPageTitle({
      ...brandingForm,
      platformName: name,
      pageTitle,
      appName,
      shortName,
    });
    const previewResolvedAppName = resolvePlatformAppName({
      ...brandingForm,
      platformName: name,
      appName,
    });
    const previewResolvedShortName = resolvePlatformShortName({
      ...brandingForm,
      platformName: name,
      appName,
      shortName,
    });

    setConfirmDialog({
      title: 'Simpan Identitas Global Platform?',
      description:
        'Perubahan identitas, judul tab browser, tagline, serta nama PWA/TWA pada /manifest.json akan langsung diterapkan secara global.',
      details: [
        {
          label: 'Nama Platform',
          value: visibility.showPlatformName ? name || '-' : 'Disembunyikan',
        },
        {
          label: 'Tagline / Slogan',
          value: visibility.showPlatformSlogan ? brandingForm.platformSlogan.trim() || '-' : 'Disembunyikan',
        },
        {
          label: 'Judul Halaman (Tab)',
          value: previewResolvedTitle,
        },
        {
          label: 'PWA / TWA Name · Short Name',
          value: `${previewResolvedAppName} · ${previewResolvedShortName}`,
        },
        {
          label: 'Logo Platform',
          value: visibility.showPlatformLogo ? 'Aktif (dari slot Logo Full)' : 'Disembunyikan',
        },
      ],
      tone: 'primary',
      confirmLabel: 'Ya, Simpan Identitas Global',
      onConfirm: () => executeSaveBranding(name),
    });
  };

  const handleLoginBgModeChange = (mode: LoginBackgroundMode) => {
    setLoginBgForm((prev) => ({ ...prev, mode }));
    setLoginBgHasUnsavedChanges(true);
  };

  const handleLoginBgFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg('');
    setSuccessMsg('');
    setLoginBgUploadNotice('');

    if (loginBgForm.items.length >= LOGIN_BACKGROUND_MAX_ITEMS) {
      setErrorMsg(`Daftar latar belakang sudah mencapai batas maksimal ${LOGIN_BACKGROUND_MAX_ITEMS} item.`);
      return;
    }

    setIsUploadingLoginBg(true);
    try {
      const processed = await processLoginBackgroundFile(file);
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/login-backgrounds/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileBase64: processed.base64,
          mimeType: processed.mimeType,
          originalName: file.name,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal mengunggah latar belakang (HTTP ${res.status}).`);
      }

      const newItem: LoginBackgroundItem = {
        id: `bg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        url: String(json.url || ''),
        label: processed.suggestedLabel,
        source: 'upload',
        storagePath: typeof json.storagePath === 'string' ? json.storagePath : undefined,
        mimeType: typeof json.mimeType === 'string' ? json.mimeType : processed.mimeType,
        sizeBytes: typeof json.sizeBytes === 'number' ? json.sizeBytes : processed.sizeBytes,
        isActive: true,
        createdAt: new Date().toISOString(),
      };

      setLoginBgForm((prev) => {
        const nextItems = [...prev.items, newItem].slice(0, LOGIN_BACKGROUND_MAX_ITEMS);
        const nextSelected = prev.selectedItemId || newItem.id;
        return {
          ...prev,
          selectedItemId: nextSelected,
          items: nextItems,
        };
      });
      setLoginBgHasUnsavedChanges(true);

      const dimNote =
        processed.width && processed.height ? `, ${processed.width}×${processed.height} px` : '';
      const compressionSummary =
        processed.mimeType === 'image/gif'
          ? `Animasi GIF siap pakai (${formatFileSizeShort(processed.sizeBytes)}). Klik "Simpan Latar Login" untuk menerapkan.`
          : `Berhasil dioptimalkan: ${formatFileSizeShort(processed.originalSizeBytes)} → ${formatFileSizeShort(processed.sizeBytes)} (${processed.formatLabel}${dimNote}). Klik "Simpan Latar Login" untuk menerapkan.`;
      setLoginBgUploadNotice(compressionSummary);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses file latar belakang.');
    } finally {
      setIsUploadingLoginBg(false);
    }
  };

  const handleAddLoginBgUrl = () => {
    setErrorMsg('');
    setSuccessMsg('');
    setLoginBgUploadNotice('');

    if (loginBgForm.items.length >= LOGIN_BACKGROUND_MAX_ITEMS) {
      setErrorMsg(`Daftar latar belakang sudah mencapai batas maksimal ${LOGIN_BACKGROUND_MAX_ITEMS} item.`);
      return;
    }

    const trimmedUrl = loginBgUrlInput.trim();
    if (!trimmedUrl) {
      setErrorMsg('Masukkan tautan gambar terlebih dahulu.');
      return;
    }
    if (!isSafeLoginBackgroundUrl(trimmedUrl)) {
      setErrorMsg('Tautan tidak valid. Gunakan alamat https:// atau jalur aset lokal yang diawali /.');
      return;
    }

    const derivedLabel =
      loginBgLabelInput.trim() ||
      (() => {
        const cleanPath = trimmedUrl.split('?')[0].split('#')[0];
        const segment = cleanPath.split('/').filter(Boolean).pop() || 'Latar Tautan';
        return segment.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 60) || 'Latar Tautan';
      })();

    const newItem: LoginBackgroundItem = {
      id: `bg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      url: trimmedUrl,
      label: derivedLabel,
      source: 'url',
      isActive: true,
      createdAt: new Date().toISOString(),
    };

    setLoginBgForm((prev) => ({
      ...prev,
      selectedItemId: prev.selectedItemId || newItem.id,
      items: [...prev.items, newItem].slice(0, LOGIN_BACKGROUND_MAX_ITEMS),
    }));
    setLoginBgUrlInput('');
    setLoginBgLabelInput('');
    setLoginBgHasUnsavedChanges(true);
    setLoginBgUploadNotice('Tautan latar ditambahkan ke daftar. Klik "Simpan Latar Login" untuk menerapkan.');
  };

  const handleToggleLoginBgItem = (itemId: string) => {
    setLoginBgForm((prev) => {
      const nextItems = prev.items.map((item) =>
        item.id === itemId ? { ...item, isActive: !item.isActive } : item
      );
      let nextSelected = prev.selectedItemId || null;
      if (nextSelected === itemId) {
        const toggled = nextItems.find((i) => i.id === itemId);
        if (toggled && !toggled.isActive) {
          nextSelected = nextItems.find((i) => i.isActive)?.id || null;
        }
      } else if (!nextSelected) {
        nextSelected = nextItems.find((i) => i.isActive)?.id || null;
      }
      return {
        ...prev,
        selectedItemId: nextSelected,
        items: nextItems,
      };
    });
    setLoginBgHasUnsavedChanges(true);
  };

  const handleSelectPrimaryLoginBgItem = (itemId: string) => {
    setLoginBgForm((prev) => ({
      ...prev,
      selectedItemId: itemId,
      items: prev.items.map((item) =>
        item.id === itemId ? { ...item, isActive: true } : item
      ),
    }));
    setLoginBgHasUnsavedChanges(true);
  };

  const handleRemoveLoginBgItem = (item: LoginBackgroundItem) => {
    if (item.storagePath) {
      setDiscardedLoginBgPaths((prev) =>
        prev.includes(item.storagePath!) ? prev : [...prev, item.storagePath!]
      );
    }
    setLoginBgForm((prev) => {
      const nextItems = prev.items.filter((entry) => entry.id !== item.id);
      const nextSelected =
        prev.selectedItemId === item.id
          ? nextItems.find((entry) => entry.isActive)?.id || nextItems[0]?.id || null
          : prev.selectedItemId || null;
      return {
        ...prev,
        selectedItemId: nextSelected,
        items: nextItems,
      };
    });
    setLoginBgHasUnsavedChanges(true);
  };

  const handleSelectLoginAccentColor = (hex: string | null) => {
    const normalized = hex && isValidLoginHexColor(hex) ? hex.toLowerCase() : null;
    setLoginBgForm((prev) => ({
      ...prev,
      accentColor: normalized,
    }));
    setLoginAccentHexInput(normalized || '');
    setLoginBgHasUnsavedChanges(true);
  };

  const handleLoginAccentHexChange = (raw: string) => {
    setLoginAccentHexInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      setLoginBgForm((prev) => ({ ...prev, accentColor: null }));
      setLoginBgHasUnsavedChanges(true);
      return;
    }
    const candidate = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
    if (isValidLoginHexColor(candidate)) {
      setLoginBgForm((prev) => ({ ...prev, accentColor: candidate.toLowerCase() }));
      setLoginBgHasUnsavedChanges(true);
    }
  };

  const handleUpdateLoginOverlay = (nextColor: string, nextOpacity: number) => {
    const safeColor = normalizeLoginHexColor(nextColor, DEFAULT_LOGIN_OVERLAY_COLOR);
    const safeOpacity = normalizeLoginOverlayOpacity(nextOpacity);
    setLoginBgForm((prev) => ({
      ...prev,
      overlayColor: safeColor,
      overlayOpacity: safeOpacity,
    }));
    setLoginOverlayHexInput(safeColor);
    setLoginBgHasUnsavedChanges(true);
  };

  const handleLoginOverlayHexChange = (raw: string) => {
    setLoginOverlayHexInput(raw);
    const trimmed = raw.trim();
    const candidate = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
    if (isValidLoginHexColor(candidate)) {
      setLoginBgForm((prev) => ({ ...prev, overlayColor: candidate.toLowerCase() }));
      setLoginBgHasUnsavedChanges(true);
    }
  };

  const handleUploadLoginLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg('');
    setSuccessMsg('');

    const isSvg =
      file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
    const maxBytes = isSvg
      ? PLATFORM_BRANDING_ASSET_MAX_SVG_BYTES
      : PLATFORM_BRANDING_ASSET_MAX_BINARY_BYTES;
    if (file.size > maxBytes) {
      setErrorMsg(
        `Ukuran file Logo Layar Login terlalu besar (${formatFileSizeShort(file.size)}). Maksimal ${formatFileSizeShort(maxBytes)}.`
      );
      return;
    }

    setIsUploadingLoginLogo(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const fileBase64 = await readFileAsDataUrl(file);
      const res = await fetch('/api/super-admin/branding-assets/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ slot: 'loginLogo', fileBase64 }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal mengunggah Logo Layar Login (HTTP ${res.status}).`);
      }

      if (
        isSafePlatformBrandingStoragePath(loginLogoStoragePathForm) &&
        loginLogoStoragePathForm !== json.storagePath
      ) {
        setDiscardedLoginLogoPaths((prev) =>
          prev.includes(loginLogoStoragePathForm) ? prev : [...prev, loginLogoStoragePathForm]
        );
      }

      const uploadedUrl = String(json.url || '').trim();
      const uploadedPath = isSafePlatformBrandingStoragePath(json.storagePath)
        ? json.storagePath.trim()
        : '';
      setLoginLogoUrlForm(uploadedUrl);
      setLoginLogoStoragePathForm(uploadedPath);
      setIsLoginLogoUrlEditorOpen(false);
      setLoginBgHasUnsavedChanges(true);
      setSuccessMsg(
        'Logo Khusus Layar Login berhasil diunggah. Klik "Simpan Latar Login" untuk menerapkan secara global.'
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah Logo Khusus Layar Login.');
    } finally {
      setIsUploadingLoginLogo(false);
    }
  };

  const handleApplyLoginLogoUrl = () => {
    setErrorMsg('');
    setSuccessMsg('');
    const trimmed = loginLogoUrlDraft.trim();
    if (!trimmed) {
      handleResetLoginLogo();
      setIsLoginLogoUrlEditorOpen(false);
      return;
    }
    if (!isSafePlatformBrandingAssetUrl(trimmed)) {
      setErrorMsg(
        'URL Logo Khusus Layar Login tidak valid. Gunakan tautan https:// atau jalur relatif /... yang aman.'
      );
      return;
    }
    if (isSafePlatformBrandingStoragePath(loginLogoStoragePathForm)) {
      setDiscardedLoginLogoPaths((prev) =>
        prev.includes(loginLogoStoragePathForm) ? prev : [...prev, loginLogoStoragePathForm]
      );
    }
    setLoginLogoUrlForm(trimmed);
    setLoginLogoStoragePathForm('');
    setIsLoginLogoUrlEditorOpen(false);
    setLoginBgHasUnsavedChanges(true);
  };

  const handleResetLoginLogo = () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (isSafePlatformBrandingStoragePath(loginLogoStoragePathForm)) {
      setDiscardedLoginLogoPaths((prev) =>
        prev.includes(loginLogoStoragePathForm) ? prev : [...prev, loginLogoStoragePathForm]
      );
    }
    setLoginLogoUrlForm('');
    setLoginLogoStoragePathForm('');
    setLoginLogoUrlDraft('');
    setLoginBgHasUnsavedChanges(true);
  };

  const handleUploadTopbarLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg('');
    setSuccessMsg('');

    const isSvg =
      file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
    const maxBytes = isSvg
      ? PLATFORM_BRANDING_ASSET_MAX_SVG_BYTES
      : PLATFORM_BRANDING_ASSET_MAX_BINARY_BYTES;
    if (file.size > maxBytes) {
      setErrorMsg(
        `Ukuran file Logo Topbar terlalu besar (${formatFileSizeShort(file.size)}). Maksimal ${formatFileSizeShort(maxBytes)}.`
      );
      return;
    }

    setIsUploadingTopbarLogo(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const fileBase64 = await readFileAsDataUrl(file);
      const res = await fetch('/api/super-admin/branding-assets/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ slot: 'topbarLogo', fileBase64 }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal mengunggah Logo Topbar (HTTP ${res.status}).`);
      }

      if (
        isSafePlatformBrandingStoragePath(loginTopbarForm.logoStoragePath) &&
        loginTopbarForm.logoStoragePath !== json.storagePath
      ) {
        const oldPath = loginTopbarForm.logoStoragePath;
        setDiscardedTopbarLogoPaths((prev) => (prev.includes(oldPath) ? prev : [...prev, oldPath]));
      }

      const uploadedUrl = String(json.url || '').trim();
      const uploadedPath = isSafePlatformBrandingStoragePath(json.storagePath)
        ? json.storagePath.trim()
        : undefined;
      setLoginTopbarForm((prev) => ({
        ...prev,
        logoUrl: uploadedUrl,
        logoStoragePath: uploadedPath,
      }));
      setIsTopbarLogoUrlEditorOpen(false);
      setTopbarHasUnsavedChanges(true);
      setSuccessMsg(
        'Logo Topbar berhasil diunggah. Klik "Simpan Pengaturan Topbar" untuk menerapkan.'
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah Logo Topbar.');
    } finally {
      setIsUploadingTopbarLogo(false);
    }
  };

  const handleApplyTopbarLogoUrl = () => {
    setErrorMsg('');
    setSuccessMsg('');
    const trimmed = topbarLogoUrlDraft.trim();
    if (!trimmed) {
      handleResetTopbarLogo();
      setIsTopbarLogoUrlEditorOpen(false);
      return;
    }
    if (!isSafePlatformBrandingAssetUrl(trimmed)) {
      setErrorMsg(
        'URL Logo Topbar tidak valid. Gunakan tautan https:// atau jalur relatif /... yang aman.'
      );
      return;
    }
    if (isSafePlatformBrandingStoragePath(loginTopbarForm.logoStoragePath)) {
      const oldPath = loginTopbarForm.logoStoragePath;
      setDiscardedTopbarLogoPaths((prev) => (prev.includes(oldPath) ? prev : [...prev, oldPath]));
    }
    setLoginTopbarForm((prev) => ({
      ...prev,
      logoUrl: trimmed,
      logoStoragePath: undefined,
    }));
    setIsTopbarLogoUrlEditorOpen(false);
    setTopbarHasUnsavedChanges(true);
  };

  const handleResetTopbarLogo = () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (isSafePlatformBrandingStoragePath(loginTopbarForm.logoStoragePath)) {
      const oldPath = loginTopbarForm.logoStoragePath;
      setDiscardedTopbarLogoPaths((prev) => (prev.includes(oldPath) ? prev : [...prev, oldPath]));
    }
    setLoginTopbarForm((prev) => ({
      ...prev,
      logoUrl: '',
      logoStoragePath: undefined,
    }));
    setTopbarLogoUrlDraft('');
    setTopbarHasUnsavedChanges(true);
  };

  const executeSaveLoginTopbar = async () => {
    setIsSavingTopbar(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const validation = validateLoginTopbarConfigPayload(loginTopbarForm);
      if ('error' in validation) {
        setErrorMsg(validation.error);
        setIsSavingTopbar(false);
        return;
      }

      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/branding', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          loginTopbar: validation.value,
          discardedBrandingAssetPaths: discardedTopbarLogoPaths,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menyimpan pengaturan topbar (HTTP ${res.status}).`);
      }

      if (json.platformBranding) {
        onPlatformBrandingUpdated(json.platformBranding);
      }
      setDiscardedTopbarLogoPaths([]);
      setTopbarHasUnsavedChanges(false);
      setSuccessMsg('Pengaturan topbar halaman Masuk Toko berhasil disimpan.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan topbar.');
    } finally {
      setIsSavingTopbar(false);
    }
  };

  const handleSaveLoginTopbar = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const validation = validateLoginTopbarConfigPayload(loginTopbarForm);
    if ('error' in validation) {
      setErrorMsg(validation.error);
      return;
    }
    const effectiveMarketingDomain = getPlatformMarketingDomain(domainsForm);
    const effectiveRegisterTarget = resolveLoginTopbarRegisterTarget({
      loginTopbar: validation.value,
    });
    setConfirmDialog({
      title: 'Simpan Pengaturan Topbar Masuk Toko?',
      description:
        'Perubahan logo topbar, visibilitas, serta label tautan Website Utama & Daftar akan langsung tampil pada halaman Masuk Toko.',
      details: [
        {
          label: 'Logo Topbar',
          value: validation.value.logoUrl
            ? 'Kustom (Unggahan / URL Khusus)'
            : 'Otomatis (Logo Layar Login / Logo Full)',
        },
        {
          label: 'Tautan Website Utama',
          value: validation.value.showMarketingLink
            ? `Tampil (${validation.value.marketingLinkLabel || effectiveMarketingDomain})`
            : 'Disembunyikan',
        },
        {
          label: 'Tautan Daftar',
          value: validation.value.showRegisterLink
            ? `Tampil (${validation.value.registerLinkLabel || 'Daftar'} -> ${effectiveRegisterTarget.href})`
            : 'Disembunyikan',
        },
      ],
      confirmLabel: 'Ya, Simpan Topbar',
      onConfirm: executeSaveLoginTopbar,
    });
  };

  const executeSaveLoginBackground = async () => {
    setIsSavingLoginBg(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const sanitizedBg = sanitizeLoginBackgroundConfig(loginBgForm);
      const trimmedLoginLogo = loginLogoUrlForm.trim();
      const res = await fetch('/api/super-admin/branding', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          loginBackground: sanitizedBg,
          loginLogoUrl: trimmedLoginLogo,
          loginLogoStoragePath: trimmedLoginLogo ? loginLogoStoragePathForm : '',
          discardedStoragePaths: discardedLoginBgPaths,
          discardedBrandingAssetPaths: discardedLoginLogoPaths,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menyimpan latar belakang login (HTTP ${res.status}).`);
      }

      if (json.platformBranding) {
        onPlatformBrandingUpdated(json.platformBranding);
      }
      setDiscardedLoginBgPaths([]);
      setDiscardedLoginLogoPaths([]);
      setLoginBgUploadNotice('');
      setLoginBgHasUnsavedChanges(false);
      setSuccessMsg('Pengaturan logo layar login, latar belakang, shadow, dan warna tombol login berhasil disimpan.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan latar belakang layar login.');
    } finally {
      setIsSavingLoginBg(false);
    }
  };

  const handleSaveLoginBackground = () => {
    setErrorMsg('');
    setSuccessMsg('');
    const activeCount = loginBgForm.items.filter((item) => item.isActive).length;
    const overlayOpacityVal = normalizeLoginOverlayOpacity(loginBgForm.overlayOpacity);
    const overlayColorVal = normalizeLoginHexColor(loginBgForm.overlayColor, DEFAULT_LOGIN_OVERLAY_COLOR);
    const accentColorVal = loginBgForm.accentColor && isValidLoginHexColor(loginBgForm.accentColor)
      ? loginBgForm.accentColor.toUpperCase()
      : `Bawaan (${DEFAULT_PLATFORM_ACCENT_COLOR.toUpperCase()})`;
    setConfirmDialog({
      title: 'Simpan Latar & Tema Platform?',
      description:
        activeCount === 0
          ? 'Tidak ada latar gambar yang aktif, sehingga layar Login menggunakan latar polos bawaan dengan Logo Full dan warna tema platform pilihan Anda.'
          : 'Pengaturan logo khusus latar gelap, latar belakang, shadow background, dan warna tema ini akan langsung diselaraskan pada Portal Developer, Layar Login (/), Halaman Daftar, dan Cek Order.',
      details: [
        {
          label: 'Logo Khusus Layar Login',
          value: loginLogoUrlForm.trim() ? 'Kustom (Aktif saat latar foto tampil)' : 'Fallback otomatis ke Logo Full',
        },
        {
          label: 'Mode Tampilan',
          value: loginBgForm.mode === 'random' ? 'Acak (Dari Daftar Aktif)' : 'Tunggal / Tetap',
        },
        {
          label: 'Daftar Latar',
          value: `${activeCount} aktif dari ${loginBgForm.items.length} tersimpan`,
        },
        {
          label: 'Shadow Background',
          value:
            overlayOpacityVal === 0
              ? 'Tanpa Shadow (0% · Cerah Asli)'
              : `${overlayColorVal.toUpperCase()} · ${overlayOpacityVal}%`,
        },
        {
          label: 'Highlight Warna Tombol',
          value: accentColorVal,
        },
      ],
      tone: 'primary',
      confirmLabel: 'Ya, Simpan Latar Login',
      onConfirm: () => executeSaveLoginBackground(),
    });
  };

  const handleConfirmResetOwnerPassword = async () => {
    if (!resetOwnerConfirmTenant) return;
    setErrorMsg('');
    setSuccessMsg('');
    setIsResettingOwnerPassword(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(
        `/api/super-admin/tenants/${encodeURIComponent(resetOwnerConfirmTenant.id)}/reset-owner-password`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal mereset password owner (HTTP ${res.status}).`);
      }

      setResetOwnerResultBanner({
        tenantName: json.tenantName || resetOwnerConfirmTenant.name,
        ownerName: json.ownerName || resetOwnerConfirmTenant.ownerName || 'Admin/Owner',
        ownerEmail: json.ownerEmail || resetOwnerConfirmTenant.ownerEmail || '-',
        temporaryPassword: json.temporaryPassword,
      });
      setCopiedResetOwnerPw(false);
      setResetOwnerConfirmTenant(null);
      setSuccessMsg(
        `Password sementara acak berhasil dibuat untuk Owner ${json.tenantName || resetOwnerConfirmTenant.name}. Owner wajib mengganti password saat login pertama.`
      );
      await loadAllSuperAdminData(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mereset password owner.');
    } finally {
      setIsResettingOwnerPassword(false);
    }
  };

  const executeApprovePasswordRequest = async (reqItem: PasswordChangeRequestItem) => {
    setErrorMsg('');
    setSuccessMsg('');
    setBusyPasswordReqId(reqItem.id);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(
        `/api/super-admin/password-requests/${encodeURIComponent(reqItem.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            decision: 'approve',
            validHours: 24,
            reviewNotes: 'Disetujui (izin ganti password 1x berlaku 24 jam)',
          }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menyetujui permintaan (HTTP ${res.status}).`);
      }
      setSuccessMsg(
        `Permintaan ganti password untuk ${reqItem.user_name} (${reqItem.tenant_name}) disetujui. Berlaku 1 kali dalam 24 jam.`
      );
      await loadAllSuperAdminData(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyetujui permintaan password.');
    } finally {
      setBusyPasswordReqId(null);
    }
  };

  const handleApprovePasswordRequest = (reqItem: PasswordChangeRequestItem) => {
    setConfirmDialog({
      title: 'Setujui Permintaan Ganti Password?',
      description: 'Akun pemohon akan diberikan izin sekali pakai untuk mengganti password dalam 24 jam ke depan.',
      details: [
        { label: 'Nama Akun', value: reqItem.user_name },
        { label: 'Toko', value: reqItem.tenant_name },
        { label: 'Masa Berlaku Izin', value: '1x pakai · 24 jam' },
      ],
      tone: 'warning',
      confirmLabel: 'Ya, Setujui Permintaan',
      onConfirm: () => executeApprovePasswordRequest(reqItem),
    });
  };

  const executePruneAuditLogs = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setIsPruningAuditLogs(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/audit-logs/prune', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal membersihkan audit log lama (HTTP ${res.status}).`);
      }

      const deletedCount = Number(json.deletedCount ?? 0);
      const remainingCount = Number(json.remainingCount ?? 10);
      setSuccessMsg(
        deletedCount > 0
          ? `Audit Log berhasil dibersihkan: ${deletedCount} catatan lama dihapus, menyisakan ${remainingCount} catatan terbaru.`
          : `Tidak ada log lama yang perlu dihapus (tersisa ${remainingCount} catatan terbaru).`
      );
      setAuditLogsPage(1);
      await loadAuditLogsPageData(1, false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membersihkan audit log lama.');
    } finally {
      setIsPruningAuditLogs(false);
    }
  };

  const handlePruneAuditLogs = () => {
    const removableCount = Math.max(0, auditLogsTotal - 10);
    setConfirmDialog({
      title: 'Bersihkan Audit Log Lama?',
      description:
        'Catatan Audit Log yang lebih lama akan dihapus permanen dan sistem akan tetap menyisakan 10 catatan log terbaru.',
      details: [
        { label: 'Total Catatan Saat Ini', value: `${auditLogsTotal} catatan` },
        { label: 'Akan Disisakan', value: '10 catatan terbaru' },
        { label: 'Perkiraan Dihapus', value: `${removableCount} catatan lama` },
      ],
      tone: 'warning',
      confirmLabel: 'Ya, Hapus Log Lama',
      onConfirm: () => executePruneAuditLogs(),
    });
  };

  const handleConfirmRejectPasswordRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectPasswordReqModal) return;
    setErrorMsg('');
    setSuccessMsg('');
    setBusyPasswordReqId(rejectPasswordReqModal.id);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(
        `/api/super-admin/password-requests/${encodeURIComponent(rejectPasswordReqModal.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            decision: 'reject',
            reviewNotes: rejectPasswordReqNotes.trim() || 'Ditolak oleh Tim Developer',
          }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menolak permintaan (HTTP ${res.status}).`);
      }
      setSuccessMsg(
        `Permintaan ganti password dari ${rejectPasswordReqModal.user_name} (${rejectPasswordReqModal.tenant_name}) telah ditolak.`
      );
      setRejectPasswordReqModal(null);
      setRejectPasswordReqNotes('');
      await loadAllSuperAdminData(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menolak permintaan password.');
    } finally {
      setBusyPasswordReqId(null);
    }
  };

  const previewLogoUrl = resolvePlatformAssetUrl(
    { ...brandingForm, assets: brandingAssetsForm },
    'logoFull'
  );

  const effectiveEmail = callerEmail || sessionEmail || '';

  return (
    <DevPortalNav
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      permissions={permissions}
      callerRole={callerRole}
      callerFullName={callerFullName}
      callerEmail={effectiveEmail}
      platformBranding={platformBranding}
      tenantsCount={stats.totalTenants}
      waitingVerificationCount={waitingVerificationCount}
      pendingPasswordRequestsCount={pendingPasswordRequestsCount}
      shadowLogsCount={shadowLogsTotal}
      auditLogsCount={auditLogsTotal}
      isRefreshing={isRefreshing}
      isLoading={isLoading}
      onRefresh={() => void loadAllSuperAdminData(true, true)}
      onLogout={onLogout}
    >
      <div className="space-y-4 sm:space-y-5 min-w-0">
        {/* Feedback Alerts */}
        {errorMsg && (
          <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3.5 sm:p-4 flex items-start gap-3 text-sm">
            <ExclamationTriangleIcon className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="font-semibold">Perhatian</p>
              <p className="mt-0.5 break-words">{errorMsg}</p>
            </div>
          </div>
        )}

        {successMsg && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3.5 sm:p-4 flex items-start gap-3 text-sm">
            <CheckCircleIcon className="h-5 w-5 text-emerald-600 flex-shrink-0 mt-0.5" />
            <p className="font-medium flex-1 break-words">{successMsg}</p>
          </div>
        )}

        {createdCredentialBanner && (
          <div className="bg-slate-900 text-slate-100 rounded-xl p-4 sm:p-5 border border-slate-700 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Akses Masuk Siap Dikirim ke WhatsApp Klien
                </p>
                <p className="text-sm font-semibold mt-0.5">
                  {createdCredentialBanner.storeName} ({createdCredentialBanner.ownerName}) — Paket{' '}
                  {createdCredentialBanner.plan.toUpperCase()} ({createdCredentialBanner.durationDays} hari)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const loginUrl = buildPlatformLoginUrl(platformBranding?.domains);
                    const text = [
                      `Halo ${createdCredentialBanner.ownerName}, akun ${createdCredentialBanner.storeName} Anda sudah aktif.`,
                      `Link Login: ${loginUrl}`,
                      `Email: ${createdCredentialBanner.email}`,
                      `Password: ${createdCredentialBanner.password}`,
                      `Masa aktif awal: ${createdCredentialBanner.durationDays} hari.`,
                    ].join('\n');
                    void navigator.clipboard?.writeText(text).then(() => setCopiedCreds(true));
                  }}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold"
                >
                  {copiedCreds ? 'Tersalin!' : 'Salin Pesan Login'}
                </button>
                <button
                  type="button"
                  onClick={() => setCreatedCredentialBanner(null)}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                >
                  Tutup
                </button>
              </div>
            </div>
            <div className="bg-slate-950 rounded-lg p-3 text-xs font-mono text-slate-300 space-y-1 break-all">
              <p>Link Login: {buildPlatformLoginUrl(platformBranding?.domains)}</p>
              <p>Email: {createdCredentialBanner.email}</p>
              <p>Password: {createdCredentialBanner.password}</p>
            </div>
          </div>
        )}

        {resetOwnerResultBanner && (
          <div className="bg-amber-950 text-amber-50 rounded-xl p-4 sm:p-5 border border-amber-700 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Password Sementara Acak (Ditampilkan 1 Kali)
                </p>
                <p className="text-sm font-semibold mt-0.5">
                  {resetOwnerResultBanner.tenantName} — Owner: {resetOwnerResultBanner.ownerName}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const loginUrl = buildPlatformLoginUrl(platformBranding?.domains);
                    const text = [
                      `Halo ${resetOwnerResultBanner.ownerName}, password akun Admin/Owner ${resetOwnerResultBanner.tenantName} telah direset oleh Tim Developer.`,
                      `Link Login: ${loginUrl}`,
                      `Email: ${resetOwnerResultBanner.ownerEmail}`,
                      `Password Sementara: ${resetOwnerResultBanner.temporaryPassword}`,
                      `Demi keamanan, saat berhasil login Anda akan langsung diminta membuat password baru sendiri.`,
                    ].join('\n');
                    void navigator.clipboard?.writeText(text).then(() => setCopiedResetOwnerPw(true));
                  }}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
                >
                  {copiedResetOwnerPw ? 'Tersalin!' : 'Salin Pesan ke Owner'}
                </button>
                <button
                  type="button"
                  onClick={() => setResetOwnerResultBanner(null)}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-amber-900 hover:bg-amber-800 text-xs text-amber-100"
                >
                  Tutup
                </button>
              </div>
            </div>
            <div className="bg-black/40 rounded-lg p-3 text-xs font-mono text-amber-100 space-y-1 break-all">
              <p>Email Owner: {resetOwnerResultBanner.ownerEmail}</p>
              <p>
                Password Sementara:{' '}
                <span className="text-base font-bold text-amber-300 select-all">
                  {resetOwnerResultBanner.temporaryPassword}
                </span>
              </p>
            </div>
            <p className="text-[11px] text-amber-200">
              Password ini tidak disimpan di database dalam bentuk teks biasa. Salin sekarang sebelum menutup kotak ini; Owner wajib menggantinya saat pertama kali masuk.
            </p>
          </div>
        )}

        {/* Tab 1: Daftar Tenant */}
        {activeTab === 'tenants' && (
          <div className="space-y-4 sm:space-y-5">
            {/* Ringkasan Statistik Modern */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
              <div className="bg-white rounded-xl border border-gray-200 p-3.5 sm:p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-pink-50 text-pink-600 flex items-center justify-center shrink-0">
                  <BriefcaseIcon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-gray-500 truncate">Total Toko</p>
                  <p className="text-xl font-bold text-gray-900 tabular-nums leading-tight mt-0.5">
                    {stats.totalTenants}
                  </p>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-gray-200 p-3.5 sm:p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <CheckCircleIcon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-emerald-700 truncate">Paket Aktif</p>
                  <p className="text-xl font-bold text-emerald-700 tabular-nums leading-tight mt-0.5">
                    {stats.activeTenants}
                  </p>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-gray-200 p-3.5 sm:p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                  <SparklesIcon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-sky-700 truncate">Uji Coba</p>
                  <p className="text-xl font-bold text-sky-700 tabular-nums leading-tight mt-0.5">
                    {stats.trialTenants}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('billing')}
                className="bg-white rounded-xl border border-gray-200 hover:border-amber-300 p-3.5 sm:p-4 flex items-center gap-3 text-left transition-colors"
              >
                <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <CreditCardIcon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-amber-700 truncate">Verifikasi Bayar</p>
                  <p className="text-xl font-bold text-amber-700 tabular-nums leading-tight mt-0.5">
                    {waitingVerificationCount}
                  </p>
                </div>
              </button>

              <div className="bg-white rounded-xl border border-gray-200 p-3.5 sm:p-4 flex items-center gap-3 col-span-2 lg:col-span-1">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <ChartBarIcon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-gray-500 truncate">Akun &amp; Order</p>
                  <p className="text-sm sm:text-base font-bold text-gray-900 tabular-nums leading-tight mt-0.5 truncate">
                    {stats.totalUsers} user · {stats.totalOrders} order
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="p-4 border-b border-gray-200 flex flex-col lg:flex-row gap-3 lg:items-center lg:justify-between">
            <div className="relative flex-1 lg:max-w-md">
              <MagnifyingGlassIcon className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama toko, email owner, atau ID..."
                className="w-full pl-9 pr-3 min-h-[42px] text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
            <div className="flex flex-col sm:flex-row flex-wrap gap-2">
              <div className="grid grid-cols-2 sm:flex gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setTenantsPage(1);
                  }}
                  className="px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg bg-white"
                  aria-label="Filter status tenant"
                >
                  <option value="all">Semua Status</option>
                  <option value="active">Aktif</option>
                  <option value="trial">Uji Coba (Trial)</option>
                  <option value="past_due">Menunggu Bayar</option>
                  <option value="suspended">Ditangguhkan</option>
                </select>
                <select
                  value={planFilter}
                  onChange={(e) => {
                    setPlanFilter(e.target.value);
                    setTenantsPage(1);
                  }}
                  className="px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg bg-white"
                  aria-label="Filter paket tenant"
                >
                  <option value="all">Semua Paket</option>
                  <option value="trial">Trial</option>
                  <option value="basic">Basic</option>
                  <option value="pro">Pro</option>
                  <option value="enterprise">Enterprise</option>
                </select>
              </div>
              {permissions.canCreateTrial && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    if (!permissions.isOwnerSuperAdmin) {
                      setCreateTenantForm((p) => ({
                        ...p,
                        plan: 'trial',
                        status: 'trial',
                        durationDays: '1',
                      }));
                    }
                    setShowCreateTenantModal(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[42px] rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold whitespace-nowrap shrink-0"
                >
                  <PlusCircleIcon className="h-4 w-4" />
                  {permissions.isOwnerSuperAdmin ? 'Buat Tenant / Akun Trial Baru' : 'Buat Akun Trial Baru'}
                </button>
              )}
            </div>
          </div>

          {isLoading || (isLoadingTenants && tenants.length === 0) ? (
            <div className="p-10 text-center text-sm text-gray-500">Memuat daftar toko SaaS...</div>
          ) : tenants.length === 0 ? (
            <div className="p-10 text-center text-sm text-gray-500">
              Tidak ada toko yang cocok dengan filter pencarian.
            </div>
          ) : (
            <div className={isLoadingTenants ? 'opacity-60 transition-opacity' : ''}>
              {/* Mobile & Tablet Card View (< lg) */}
              <div className="divide-y divide-gray-200 lg:hidden">
                {tenants.map((tenant) => {
                  const planMeta = PLAN_LABELS[(tenant.plan || '').toLowerCase()] || {
                    label: tenant.plan || 'Trial',
                    tone: 'text-gray-700',
                  };
                  const statusMeta = STATUS_LABELS[(tenant.status || '').toLowerCase()] || {
                    label: tenant.status || '-',
                    tone: 'text-gray-700',
                  };
                  const isSelfTenant = Boolean(currentTenantId && tenant.id === currentTenantId);
                  const isBusy = busyTenantId === tenant.id;
                  const expiryDate =
                    tenant.status === 'trial'
                      ? tenant.trialEndsAt || tenant.currentPeriodEnd
                      : tenant.currentPeriodEnd || tenant.trialEndsAt;

                  return (
                    <div key={tenant.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-gray-900 truncate">
                            {tenant.name}
                            {isSelfTenant && <span className="ml-1.5 text-xs text-pink-600 font-semibold">· Workspace Anda</span>}
                          </p>
                          <p className="text-xs text-gray-600 truncate mt-0.5">
                            {tenant.ownerName || 'Owner'}
                            {tenant.ownerEmail ? ` · ${tenant.ownerEmail}` : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0 text-xs">
                          <p className={`font-bold ${planMeta.tone}`}>{planMeta.label}</p>
                          <p className={`font-semibold ${statusMeta.tone}`}>{statusMeta.label}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs bg-gray-50 rounded-lg p-3 border border-gray-100 tabular-nums">
                        <div>
                          <p className="text-gray-500">Cabang &amp; Tim</p>
                          <p className="font-semibold text-gray-900 mt-0.5">
                            {tenant.branchCount ?? 1}/{tenant.maxBranches ?? 1} cabang · {tenant.userCount}/{tenant.maxUsers ?? 4} akun
                          </p>
                          <p className="text-[11px] text-gray-500">{tenant.orderCount} order</p>
                        </div>
                        <div>
                          <p className="text-gray-500">Masa Berlaku</p>
                          <p className="font-semibold text-gray-900 mt-0.5">{formatDateId(expiryDate)}</p>
                          <p className="text-[11px] text-gray-500">Daftar {formatDateId(tenant.createdAt)}</p>
                          {Object.keys(tenant.menuOverrides || {}).length > 0 && (
                            <button
                              type="button"
                              disabled={!permissions.canManageTenants || isBusy}
                              onClick={() => permissions.canManageTenants && openEditModal(tenant, 'menus')}
                              className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-semibold hover:bg-indigo-100 disabled:cursor-default"
                            >
                              {Object.keys(tenant.menuOverrides || {}).length} menu kustom
                            </button>
                          )}
                        </div>
                      </div>

                      {permissions.canManageTenants && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-semibold text-gray-500">Ganti Paket Uji Cepat:</p>
                          <div className="grid grid-cols-4 gap-1.5">
                            {TEST_PLAN_OPTIONS.map((opt) => {
                              const isActivePlan = (tenant.plan || '').toLowerCase() === opt.code;
                              return (
                                <button
                                  key={opt.code}
                                  type="button"
                                  disabled={isBusy || isActivePlan}
                                  onClick={() => void handleQuickSwitchPlan(tenant, opt.code)}
                                  className={`min-h-[34px] px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                                    isActivePlan
                                      ? opt.activeClass
                                      : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                                  } disabled:cursor-default disabled:opacity-80`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {((permissions.canExtendTrial && canShowExtendTrialButton(tenant)) || permissions.canManageTenants) && (
                        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 pt-1">
                          {permissions.canExtendTrial && canShowExtendTrialButton(tenant) && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleExtendTrial1Day(tenant)}
                              className="min-h-[40px] px-3 py-2 text-xs font-semibold rounded-lg bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 disabled:opacity-50"
                            >
                              +1 Hari Trial
                            </button>
                          )}
                          {permissions.canManageTenants && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleQuickExtend30Days(tenant)}
                                className="min-h-[40px] px-3 py-2 text-xs font-semibold rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                +30 Hari
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleSuspend(tenant)}
                                className={`min-h-[40px] px-3 py-2 text-xs font-semibold rounded-lg border disabled:opacity-50 ${
                                  tenant.status === 'suspended'
                                    ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                                    : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                                }`}
                              >
                                {tenant.status === 'suspended' ? 'Aktifkan' : 'Suspend'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openEditModal(tenant)}
                                className="inline-flex items-center justify-center gap-1 min-h-[40px] px-3 py-2 text-xs font-semibold rounded-lg bg-gray-100 text-gray-800 border border-gray-200 hover:bg-gray-200 disabled:opacity-50"
                              >
                                <PencilIcon className="h-3.5 w-3.5" />
                                Edit
                              </button>
                              {permissions.isOwnerSuperAdmin && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setResetOwnerConfirmTenant(tenant)}
                                  className="inline-flex items-center justify-center gap-1 min-h-[40px] px-3 py-2 text-xs font-semibold rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 disabled:opacity-50"
                                >
                                  <KeyIcon className="h-3.5 w-3.5" />
                                  Reset PW
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View (>= lg) */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                  <thead className="bg-gray-50 text-xs font-semibold text-gray-600 uppercase">
                    <tr>
                      <th className="px-4 py-3 text-left">Toko &amp; Owner</th>
                      <th className="px-4 py-3 text-left">Paket &amp; Status</th>
                      <th className="px-4 py-3 text-left">Cabang &amp; Tim</th>
                      <th className="px-4 py-3 text-left">Masa Berlaku</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {tenants.map((tenant) => {
                      const planMeta = PLAN_LABELS[(tenant.plan || '').toLowerCase()] || {
                        label: tenant.plan || 'Trial',
                        tone: 'text-gray-700',
                      };
                      const statusMeta = STATUS_LABELS[(tenant.status || '').toLowerCase()] || {
                        label: tenant.status || '-',
                        tone: 'text-gray-700',
                      };
                      const isSelfTenant = Boolean(currentTenantId && tenant.id === currentTenantId);
                      const isBusy = busyTenantId === tenant.id;
                      const expiryDate =
                        tenant.status === 'trial'
                          ? tenant.trialEndsAt || tenant.currentPeriodEnd
                          : tenant.currentPeriodEnd || tenant.trialEndsAt;

                      return (
                        <tr key={tenant.id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 align-top">
                            <p className="font-semibold text-gray-900">
                              {tenant.name}
                              {isSelfTenant && <span className="ml-2 text-xs text-pink-600 font-semibold">· Workspace Anda</span>}
                            </p>
                            <p className="text-xs text-gray-600 mt-0.5">
                              {tenant.ownerName || 'Owner'}
                              {tenant.ownerEmail ? ` · ${tenant.ownerEmail}` : ''}
                            </p>
                            <p className="text-[11px] text-gray-400 font-mono mt-0.5">
                              {tenant.id.slice(0, 8)}... · Daftar {formatDateId(tenant.createdAt)}
                            </p>
                          </td>
                          <td className="px-4 py-3 align-top text-xs">
                            <p className={`font-bold ${planMeta.tone}`}>{planMeta.label}</p>
                            <p className={`font-semibold mt-0.5 ${statusMeta.tone}`}>{statusMeta.label}</p>
                            {Object.keys(tenant.menuOverrides || {}).length > 0 && (
                              <button
                                type="button"
                                disabled={!permissions.canManageTenants || isBusy}
                                onClick={() => permissions.canManageTenants && openEditModal(tenant, 'menus')}
                                title="Klik untuk melihat/mengatur izin menu khusus tenant ini"
                                className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-semibold hover:bg-indigo-100 disabled:cursor-default"
                              >
                                {Object.keys(tenant.menuOverrides || {}).length} menu kustom
                              </button>
                            )}
                            {permissions.canManageTenants && (
                              <div className="flex flex-wrap gap-1 mt-2" role="group" aria-label={`Ganti paket cepat ${tenant.name}`}>
                                {TEST_PLAN_OPTIONS.map((opt) => {
                                  const isActivePlan = (tenant.plan || '').toLowerCase() === opt.code;
                                  return (
                                    <button
                                      key={opt.code}
                                      type="button"
                                      disabled={isBusy || isActivePlan}
                                      onClick={() => void handleQuickSwitchPlan(tenant, opt.code)}
                                      title={isActivePlan ? `Paket aktif: ${opt.label}` : `Ubah paket ke ${opt.label}`}
                                      className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border transition-colors ${
                                        isActivePlan
                                          ? opt.activeClass
                                          : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-100'
                                      } disabled:cursor-default`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top text-xs text-gray-700 tabular-nums">
                            <p className="font-semibold">
                              {tenant.branchCount ?? 1} / {tenant.maxBranches ?? 1} cabang · {tenant.userCount} / {tenant.maxUsers ?? 4} akun
                            </p>
                            <p className="text-gray-500 mt-0.5">{tenant.orderCount} order</p>
                          </td>
                          <td className="px-4 py-3 align-top text-xs text-gray-700 tabular-nums">
                            <p className="font-medium">{formatDateId(expiryDate)}</p>
                            {tenant.status === 'trial' && tenant.trialEndsAt && (
                              <p className="text-[11px] text-blue-600">Akhir Uji Coba</p>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {permissions.canExtendTrial && canShowExtendTrialButton(tenant) && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleExtendTrial1Day(tenant)}
                                  className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 disabled:opacity-50 whitespace-nowrap"
                                  title="Perpanjang uji coba +1 hari untuk pengujian"
                                >
                                  +1 Hari Trial
                                </button>
                              )}
                              {permissions.canManageTenants && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleQuickExtend30Days(tenant)}
                                    className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    +30 Hari
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleToggleSuspend(tenant)}
                                    className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border disabled:opacity-50 whitespace-nowrap ${
                                      tenant.status === 'suspended'
                                        ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                                        : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                                    }`}
                                  >
                                    {tenant.status === 'suspended' ? 'Aktifkan' : 'Suspend'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => openEditModal(tenant)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-gray-100 text-gray-800 border border-gray-200 hover:bg-gray-200 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <PencilIcon className="h-3.5 w-3.5" />
                                    Edit
                                  </button>
                                  {permissions.isOwnerSuperAdmin && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => setResetOwnerConfirmTenant(tenant)}
                                      title="Buat password sementara acak untuk akun Admin/Owner toko ini"
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <KeyIcon className="h-3.5 w-3.5" />
                                      Reset PW
                                    </button>
                                  )}
                                </>
                              )}
                              {!(permissions.canExtendTrial && canShowExtendTrialButton(tenant)) &&
                                !permissions.canManageTenants && (
                                  <span className="text-xs text-gray-400">Hanya Lihat</span>
                                )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="px-4 py-3 border-t border-gray-200 bg-gray-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <p className="text-xs text-gray-600 tabular-nums">
                  Menampilkan{' '}
                  <span className="font-semibold text-gray-900">
                    {(tenantsPage - 1) * TENANTS_PAGE_SIZE + 1}–
                    {Math.min((tenantsPage - 1) * TENANTS_PAGE_SIZE + tenants.length, tenantsTotal)}
                  </span>{' '}
                  dari <span className="font-semibold text-gray-900">{tenantsTotal}</span> toko (default 10 terbaru per halaman)
                </p>
                <div className="[&>nav]:mt-0">
                  <Pagination
                    totalItems={tenantsTotal}
                    itemsPerPage={TENANTS_PAGE_SIZE}
                    currentPage={tenantsPage}
                    onPageChange={setTenantsPage}
                  />
                </div>
              </div>
            </div>
          )}
            </div>
          </div>
        )}

      {/* Tab Audit Data Member (Super Admin Owner Only) - Keep-Alive setelah kunjungan pertama */}
      {visitedTabs.has('member_audit') && permissions.canAuditMemberData && (
        <div className={activeTab === 'member_audit' ? '' : 'hidden'}>
          <DevMemberAuditTab
            getAccessToken={getAccessToken}
            isActive={activeTab === 'member_audit'}
            refreshTrigger={childRefreshSignal}
            onAuditChanged={() => void loadAllSuperAdminData(true)}
          />
        </div>
      )}

      {/* Tab Tim Developer (Super Admin Owner Only) - Keep-Alive setelah kunjungan pertama */}
      {visitedTabs.has('team') && permissions.canManageTeam && (
        <div className={activeTab === 'team' ? '' : 'hidden'}>
          <DevTeamTab
            getAccessToken={getAccessToken}
            currentUserEmail={callerEmail}
            isActive={activeTab === 'team'}
            refreshTrigger={childRefreshSignal}
            onTeamChanged={() => void loadAllSuperAdminData(true)}
          />
        </div>
      )}

      {/* Tab Kontrol AI Pengembang (Super Admin Only) - Keep-Alive setelah kunjungan pertama */}
      {visitedTabs.has('ai_controls') && permissions.isOwnerSuperAdmin && callerRole === 'super_admin' && (
        <div className={activeTab === 'ai_controls' ? '' : 'hidden'}>
          <DevAiControlTab
            getAccessToken={getAccessToken}
            isActive={activeTab === 'ai_controls'}
            refreshTrigger={childRefreshSignal}
            onControlsChanged={() => void loadAllSuperAdminData(true)}
          />
        </div>
      )}

      {/* Tab Retensi Log Aktivitas Cabang (Super Admin Only) - Keep-Alive setelah kunjungan pertama */}
      {visitedTabs.has('activity_retention') && permissions.isOwnerSuperAdmin && callerRole === 'super_admin' && (
        <div className={activeTab === 'activity_retention' ? '' : 'hidden'}>
          <DevActivityRetentionTab
            getAccessToken={getAccessToken}
            isActive={activeTab === 'activity_retention'}
            refreshTrigger={childRefreshSignal}
            onChanged={() => void loadAllSuperAdminData(true)}
          />
        </div>
      )}

      {/* Tab 2: Verifikasi Pembayaran & Invoice */}
      {activeTab === 'billing' && (
        <div className="space-y-6">
          {/* Ringkasan Rekening & QRIS Aktif untuk Referensi Developer */}
          <div className="bg-white rounded-xl border border-gray-200 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-gray-900 text-sm sm:text-base">
                  Rekening Bank &amp; QRIS Penerimaan Aktif
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Nomor rekening dan gambar QRIS di bawah ini adalah tujuan pembayaran yang ditampilkan ke seluruh member.
                </p>
              </div>
              {permissions.canManagePlansAndAccounts && (
                <button
                  type="button"
                  onClick={() => setActiveTab('plans')}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                >
                  Kelola Rekening &amp; QRIS
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
              <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(billingAccounts.accounts || []).filter((a) => a.isActive !== false).length === 0 ? (
                  <div className="sm:col-span-2 p-4 rounded-lg border border-dashed border-amber-300 bg-amber-50 text-xs text-amber-800">
                    Belum ada rekening bank aktif. Klik &ldquo;Kelola Rekening &amp; QRIS&rdquo; untuk menambahkan rekening penerimaan.
                  </div>
                ) : (
                  (billingAccounts.accounts || [])
                    .filter((a) => a.isActive !== false)
                    .map((acc) => (
                      <div
                        key={acc.id}
                        className="border border-gray-200 rounded-lg p-3 bg-gray-50/70 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-gray-500">{acc.bankName}</p>
                          <p className="font-mono text-sm font-bold text-gray-900 tabular-nums">{acc.accountNumber}</p>
                          <p className="text-xs text-gray-700 truncate">a/n {acc.accountHolder}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(acc.accountNumber).then(() => {
                              setCopiedAccountId(acc.id);
                              setTimeout(() => setCopiedAccountId(null), 1500);
                            });
                          }}
                          className="px-2.5 py-1 rounded border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-100 whitespace-nowrap"
                        >
                          {copiedAccountId === acc.id ? 'Tersalin' : 'Salin'}
                        </button>
                      </div>
                    ))
                )}
              </div>

              <div className="border border-gray-200 rounded-lg p-3 bg-gray-50/70 text-center">
                <p className="text-xs font-semibold text-gray-700 mb-2">Gambar QRIS Aktif</p>
                {billingAccounts.qrisImageUrl && isSafeImageUrl(billingAccounts.qrisImageUrl) ? (
                  <img
                    src={billingAccounts.qrisImageUrl}
                    alt="QRIS Penerimaan SaaS"
                    referrerPolicy="no-referrer"
                    className="max-h-40 mx-auto object-contain rounded border border-gray-200 bg-white p-1"
                  />
                ) : (
                  <p className="text-xs text-gray-400 py-6">QRIS belum diatur.</p>
                )}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="p-4 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-gray-900">Tagihan &amp; Konfirmasi Pembayaran SaaS</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Cocokkan bukti pembayaran yang dikirim member ke WhatsApp Developer sebelum menyetujui. Persetujuan bersifat idempoten.
                </p>
              </div>
              <select
                value={invoiceStatusFilter}
                onChange={(e) => {
                  setInvoiceStatusFilter(e.target.value);
                  setInvoicesPage(1);
                }}
                className="px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                aria-label="Filter status invoice"
              >
                <option value="all">Semua Tagihan ({invoicesAllCount})</option>
                <option value="waiting_verification">Menunggu Verifikasi ({waitingVerificationCount})</option>
                <option value="pending">Pending</option>
                <option value="paid">Lunas</option>
                <option value="rejected">Ditolak</option>
              </select>
            </div>

            {isLoadingInvoices && invoices.length === 0 ? (
              <div className="p-10 text-center text-sm text-gray-500">Memuat daftar tagihan langganan...</div>
            ) : invoices.length === 0 ? (
              <div className="p-10 text-center text-sm text-gray-500">
                Belum ada tagihan langganan yang cocok dengan filter ini.
              </div>
            ) : (
              <div className={isLoadingInvoices ? 'opacity-60 transition-opacity' : ''}>
                {/* Mobile Card View for Invoices (< lg) */}
                <div className="divide-y divide-gray-200 lg:hidden">
                  {invoices.map((inv) => {
                    const st = INVOICE_STATUS_LABELS[inv.status] || { label: inv.status, tone: 'text-gray-700' };
                    const canVerify = ['pending', 'waiting_verification'].includes(inv.status);
                    const isRowBusy = busyInvoiceId === inv.id;
                    const meta = (inv.metadata && typeof inv.metadata === 'object' ? inv.metadata : {}) as Record<
                      string,
                      unknown
                    >;
                    const channelLabel =
                      inv.paymentChannel === 'qris' || meta.paymentChannel === 'qris'
                        ? 'Pembayaran QRIS'
                        : 'Transfer Manual';
                    const reqName = typeof meta.requesterName === 'string' ? meta.requesterName.trim() : '';
                    const reqCity = typeof meta.requesterCity === 'string' ? meta.requesterCity.trim() : '';

                    return (
                      <div key={inv.id} className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-bold text-gray-900">{inv.invoiceNumber}</p>
                            <p className="font-bold text-sm text-gray-900 truncate mt-0.5">{inv.tenantName || '-'}</p>
                            <p className="text-xs text-gray-500 truncate">{inv.ownerEmail || '-'}</p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-bold text-gray-900 tabular-nums">{formatIdr(inv.amount)}</p>
                            <p className="text-xs font-bold uppercase text-gray-700">{inv.planCode}</p>
                          </div>
                        </div>

                        <div className="text-xs bg-gray-50 rounded-lg p-3 border border-gray-100 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-gray-500">{channelLabel}</span>
                            <span className={st.tone}>{st.label}</span>
                          </div>
                          <p className="text-[11px] text-gray-500 tabular-nums">{formatDateTimeId(inv.createdAt)}</p>
                          {(reqName || reqCity) && (
                            <p className="text-gray-600">
                              Pemohon: {reqName || '-'}
                              {reqCity ? ` (${reqCity})` : ''}
                            </p>
                          )}
                          {inv.paymentProofSignedUrl && (
                            <a
                              href={inv.paymentProofSignedUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-block text-pink-600 hover:underline font-semibold pt-0.5"
                            >
                              Buka Bukti Transfer
                            </a>
                          )}
                          {inv.paymentNote && <p className="text-gray-600">{inv.paymentNote}</p>}
                          {inv.rejectionReason && <p className="text-red-600">Ditolak: {inv.rejectionReason}</p>}
                          {inv.verifiedByEmail && (
                            <p className="text-[11px] text-gray-500">Diverifikasi oleh {inv.verifiedByEmail}</p>
                          )}
                        </div>

                        {canVerify && (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={isRowBusy}
                              onClick={() => void handleApproveInvoice(inv)}
                              className="min-h-[42px] px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                            >
                              Setujui
                            </button>
                            <button
                              type="button"
                              disabled={isRowBusy}
                              onClick={() => {
                                setRejectModalInvoice(inv);
                                setRejectReason('');
                              }}
                              className="min-h-[42px] px-3 py-2 rounded-lg border border-red-300 text-red-700 bg-white text-xs font-semibold hover:bg-red-50 disabled:opacity-50"
                            >
                              Tolak
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table View for Invoices (>= lg) */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200 text-xs">
                    <thead className="bg-gray-50 text-gray-600 uppercase">
                      <tr>
                        <th className="px-4 py-3 text-left">Invoice</th>
                        <th className="px-4 py-3 text-left">Toko &amp; Owner</th>
                        <th className="px-4 py-3 text-left">Paket</th>
                        <th className="px-4 py-3 text-right">Nominal</th>
                        <th className="px-4 py-3 text-left">Konfirmasi &amp; Catatan</th>
                        <th className="px-4 py-3 text-left">Status</th>
                        <th className="px-4 py-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 bg-white">
                      {invoices.map((inv) => {
                        const st = INVOICE_STATUS_LABELS[inv.status] || { label: inv.status, tone: 'text-gray-700' };
                        const canVerify = ['pending', 'waiting_verification'].includes(inv.status);
                        const isRowBusy = busyInvoiceId === inv.id;
                        const meta = (inv.metadata && typeof inv.metadata === 'object' ? inv.metadata : {}) as Record<
                          string,
                          unknown
                        >;
                        const channelLabel =
                          inv.paymentChannel === 'qris' || meta.paymentChannel === 'qris'
                            ? 'Pembayaran QRIS'
                            : 'Transfer Manual';
                        const reqName = typeof meta.requesterName === 'string' ? meta.requesterName.trim() : '';
                        const reqCity = typeof meta.requesterCity === 'string' ? meta.requesterCity.trim() : '';
                        const reqBiz = typeof meta.businessName === 'string' ? meta.businessName.trim() : '';

                        return (
                          <tr key={inv.id} className="hover:bg-gray-50">
                            <td className="px-4 py-3 align-top font-mono font-semibold text-gray-900 whitespace-nowrap">
                              {inv.invoiceNumber}
                              <span className="block font-sans font-normal text-[11px] text-gray-500 mt-0.5">
                                {formatDateTimeId(inv.createdAt)} · {channelLabel}
                              </span>
                            </td>
                            <td className="px-4 py-3 align-top">
                              <p className="font-semibold text-gray-900">{inv.tenantName || '-'}</p>
                              <p className="text-gray-500">{inv.ownerEmail || '-'}</p>
                              {(reqName || reqCity || reqBiz) && (
                                <p className="text-[11px] text-gray-600 mt-0.5">
                                  Pemohon: {reqName || '-'}
                                  {reqCity ? ` (${reqCity})` : ''}
                                  {reqBiz ? ` · ${reqBiz}` : ''}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 align-top uppercase font-bold text-gray-800 whitespace-nowrap">
                              {inv.planCode}
                            </td>
                            <td className="px-4 py-3 align-top text-right font-bold text-gray-900 tabular-nums whitespace-nowrap">
                              {formatIdr(inv.amount)}
                            </td>
                            <td className="px-4 py-3 align-top max-w-xs">
                              {inv.paymentProofSignedUrl ? (
                                <a
                                  href={inv.paymentProofSignedUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-pink-600 hover:underline font-semibold"
                                >
                                  Buka Bukti Transfer
                                </a>
                              ) : inv.status === 'waiting_verification' ? (
                                <span className="text-blue-700 font-semibold">Konfirmasi dikirim via WhatsApp</span>
                              ) : (
                                <span className="text-gray-400">Menunggu bukti via WhatsApp</span>
                              )}
                              {inv.paymentNote && <p className="text-gray-600 mt-0.5">{inv.paymentNote}</p>}
                              {inv.rejectionReason && <p className="text-red-600 mt-0.5">Ditolak: {inv.rejectionReason}</p>}
                            </td>
                            <td className="px-4 py-3 align-top whitespace-nowrap">
                              <span className={st.tone}>{st.label}</span>
                              {inv.verifiedByEmail && (
                                <span className="block text-[11px] text-gray-500 mt-0.5">oleh {inv.verifiedByEmail}</span>
                              )}
                            </td>
                            <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                              {canVerify ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isRowBusy}
                                    onClick={() => void handleApproveInvoice(inv)}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-50"
                                  >
                                    Setujui
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isRowBusy}
                                    onClick={() => {
                                      setRejectModalInvoice(inv);
                                      setRejectReason('');
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg border border-red-300 text-red-700 bg-white font-semibold hover:bg-red-50 disabled:opacity-50"
                                  >
                                    Tolak
                                  </button>
                                </div>
                              ) : (
                                <span className="text-gray-400">-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="px-4 py-3 border-t border-gray-200 bg-gray-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <p className="text-xs text-gray-600 tabular-nums">
                    Menampilkan{' '}
                    <span className="font-semibold text-gray-900">
                      {(invoicesPage - 1) * INVOICES_PAGE_SIZE + 1}–
                      {Math.min((invoicesPage - 1) * INVOICES_PAGE_SIZE + invoices.length, invoicesTotal)}
                    </span>{' '}
                    dari <span className="font-semibold text-gray-900">{invoicesTotal}</span> tagihan (default 10 terbaru per halaman)
                  </p>
                  <div className="[&>nav]:mt-0">
                    <Pagination
                      totalItems={invoicesTotal}
                      itemsPerPage={INVOICES_PAGE_SIZE}
                      currentPage={invoicesPage}
                      onPageChange={setInvoicesPage}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="p-4 border-b border-gray-200 flex items-center justify-between">
              <h4 className="font-bold text-gray-900 text-sm">Log Transaksi Pembayaran ({transactionsTotal})</h4>
            </div>
            {isLoadingTransactions && transactions.length === 0 ? (
              <div className="p-8 text-center text-sm text-gray-500">Memuat log transaksi pembayaran...</div>
            ) : transactions.length === 0 ? (
              <div className="p-8 text-center text-sm text-gray-500">Belum ada transaksi pembayaran tercatat.</div>
            ) : (
              <div className={isLoadingTransactions ? 'opacity-60 transition-opacity' : ''}>
                {/* Mobile Card View (< md) */}
                <div className="divide-y divide-gray-200 md:hidden">
                  {transactions.map((tx) => {
                    const methodLabel =
                      tx.paymentType === 'qris'
                        ? 'Pembayaran QRIS'
                        : tx.provider === 'manual_transfer'
                          ? 'Transfer Manual'
                          : tx.provider;
                    return (
                      <div key={tx.id} className="p-4 space-y-1.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-mono font-semibold text-gray-900 break-all">{tx.externalOrderId}</span>
                          <span className="font-bold text-gray-900 tabular-nums shrink-0">{formatIdr(tx.amount)}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-gray-600">
                          <span>{methodLabel}</span>
                          <span className="font-semibold text-gray-800">{tx.status}</span>
                        </div>
                        <p className="text-[11px] text-gray-400 tabular-nums">{formatDateTimeId(tx.createdAt)}</p>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table View (>= md) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200 text-xs">
                    <thead className="bg-gray-50 text-gray-600 uppercase">
                      <tr>
                        <th className="px-4 py-2.5 text-left">Order ID</th>
                        <th className="px-4 py-2.5 text-left">Metode</th>
                        <th className="px-4 py-2.5 text-right">Nominal</th>
                        <th className="px-4 py-2.5 text-left">Status</th>
                        <th className="px-4 py-2.5 text-left">Waktu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {transactions.map((tx) => {
                        const methodLabel =
                          tx.paymentType === 'qris'
                            ? 'Pembayaran QRIS'
                            : tx.provider === 'manual_transfer'
                              ? 'Transfer Manual'
                              : tx.provider;
                        return (
                          <tr key={tx.id} className="hover:bg-gray-50">
                            <td className="px-4 py-2.5 font-mono text-gray-900">{tx.externalOrderId}</td>
                            <td className="px-4 py-2.5 text-gray-700">{methodLabel}</td>
                            <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatIdr(tx.amount)}</td>
                            <td className="px-4 py-2.5 font-semibold text-gray-800">{tx.status}</td>
                            <td className="px-4 py-2.5 text-gray-500 tabular-nums">{formatDateTimeId(tx.createdAt)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="px-4 py-3 border-t border-gray-200 bg-gray-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <p className="text-xs text-gray-600 tabular-nums">
                    Menampilkan{' '}
                    <span className="font-semibold text-gray-900">
                      {(transactionsPage - 1) * TRANSACTIONS_PAGE_SIZE + 1}–
                      {Math.min((transactionsPage - 1) * TRANSACTIONS_PAGE_SIZE + transactions.length, transactionsTotal)}
                    </span>{' '}
                    dari <span className="font-semibold text-gray-900">{transactionsTotal}</span> transaksi (default 10 terbaru per halaman)
                  </p>
                  <div className="[&>nav]:mt-0">
                    <Pagination
                      totalItems={transactionsTotal}
                      itemsPerPage={TRANSACTIONS_PAGE_SIZE}
                      currentPage={transactionsPage}
                      onPageChange={setTransactionsPage}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Paket & Rekening SaaS (Super Admin Owner Only) */}
      {activeTab === 'plans' && permissions.canManagePlansAndAccounts && (
        <div className="space-y-8">
          {/* Katalog Paket Dinamis */}
          <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
            <div>
              <h3 className="text-lg font-bold text-gray-900">Konfigurasi Paket &amp; Harga Dinamis</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Perubahan harga bulanan dan kuota langsung berlaku untuk checkout baru. Pembayaran tahunan masih dalam tahap mendatang.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {plans.map((plan) => {
                const draft = planDrafts[plan.code] || plan;
                const isSavingThis = editingPlanCode === plan.code;
                return (
                  <div key={plan.code} className="border border-gray-200 rounded-xl p-4 space-y-3 bg-gray-50/40">
                    <div className="flex items-center justify-between border-b border-gray-200 pb-2">
                      <span className="font-mono text-xs font-bold uppercase text-gray-600">{plan.code}</span>
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700">
                        <input
                          type="checkbox"
                          checked={draft.isActive}
                          onChange={(e) =>
                            setPlanDrafts((p) => ({ ...p, [plan.code]: { ...draft, isActive: e.target.checked } }))
                          }
                        />
                        Aktif
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block font-semibold text-gray-700 mb-1">Nama Paket</label>
                        <input
                          type="text"
                          value={draft.name}
                          onChange={(e) =>
                            setPlanDrafts((p) => ({ ...p, [plan.code]: { ...draft, name: e.target.value } }))
                          }
                          className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-gray-700 mb-1">Harga Bulanan (Rp)</label>
                        <input
                          type="number"
                          min={0}
                          value={draft.priceMonthly}
                          onChange={(e) =>
                            setPlanDrafts((p) => ({
                              ...p,
                              [plan.code]: { ...draft, priceMonthly: Number(e.target.value) },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-gray-700 mb-1">Maks Cabang</label>
                        <input
                          type="number"
                          min={1}
                          value={draft.maxBranches}
                          onChange={(e) =>
                            setPlanDrafts((p) => ({
                              ...p,
                              [plan.code]: { ...draft, maxBranches: Number(e.target.value) },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-gray-700 mb-1">Maks Akun / Cabang</label>
                        <input
                          type="number"
                          min={1}
                          value={draft.maxUsersPerBranch}
                          onChange={(e) =>
                            setPlanDrafts((p) => ({
                              ...p,
                              [plan.code]: { ...draft, maxUsersPerBranch: Number(e.target.value) },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="text-xs">
                      <label className="block font-semibold text-gray-700 mb-1">Deskripsi</label>
                      <input
                        type="text"
                        value={draft.description}
                        onChange={(e) =>
                          setPlanDrafts((p) => ({ ...p, [plan.code]: { ...draft, description: e.target.value } }))
                        }
                        className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white"
                      />
                    </div>
                    <div className="flex items-center justify-between pt-2">
                      <label className="inline-flex items-center gap-1.5 text-xs text-gray-700">
                        <input
                          type="checkbox"
                          checked={draft.enforceOnePerRole}
                          onChange={(e) =>
                            setPlanDrafts((p) => ({
                              ...p,
                              [plan.code]: { ...draft, enforceOnePerRole: e.target.checked },
                            }))
                          }
                        />
                        Ketat 1 akun per role
                      </label>
                      <button
                        type="button"
                        disabled={isSavingThis}
                        onClick={() => void handleSavePlan(plan.code)}
                        className="px-3.5 py-1.5 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:opacity-50"
                      >
                        {isSavingThis ? 'Menyimpan...' : 'Simpan Paket'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Rekening Bank & QRIS Platform */}
          <form onSubmit={handleSaveBillingAccounts} className="bg-white rounded-xl border border-gray-200 p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-900">Rekening Bank &amp; QRIS Penerimaan SaaS</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Rekening &amp; gambar QRIS di sini tampil pada halaman Paket &amp; Langganan seluruh member saat memilih Transfer Manual atau Pembayaran QRIS.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddBankAccountRow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-800 hover:bg-gray-50"
              >
                <PlusCircleIcon className="h-4 w-4" />
                Tambah Rekening
              </button>
            </div>

            <div className="space-y-3">
              {billingAccounts.accounts.length === 0 && (
                <p className="text-xs text-gray-500 p-4 border border-dashed border-gray-300 rounded-lg text-center">
                  Belum ada rekening bank SaaS. Klik &ldquo;Tambah Rekening&rdquo; di kanan atas.
                </p>
              )}
              {billingAccounts.accounts.map((acc, index) => (
                <div key={acc.id} className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-3.5 border border-gray-200 rounded-lg bg-gray-50/50 items-end text-xs">
                  <div className="sm:col-span-3">
                    <label className="block font-semibold text-gray-700 mb-1">Bank / E-Wallet</label>
                    <input
                      type="text"
                      value={acc.bankName}
                      onChange={(e) =>
                        setBillingAccounts((p) => ({
                          ...p,
                          accounts: p.accounts.map((item, i) => (i === index ? { ...item, bankName: e.target.value } : item)),
                        }))
                      }
                      placeholder="BCA / Mandiri / BRI"
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white"
                      required
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-semibold text-gray-700 mb-1">No. Rekening</label>
                    <input
                      type="text"
                      value={acc.accountNumber}
                      onChange={(e) =>
                        setBillingAccounts((p) => ({
                          ...p,
                          accounts: p.accounts.map((item, i) =>
                            i === index ? { ...item, accountNumber: e.target.value } : item
                          ),
                        }))
                      }
                      placeholder="1234567890"
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white font-mono"
                      required
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-semibold text-gray-700 mb-1">Atas Nama</label>
                    <input
                      type="text"
                      value={acc.accountHolder}
                      onChange={(e) =>
                        setBillingAccounts((p) => ({
                          ...p,
                          accounts: p.accounts.map((item, i) =>
                            i === index ? { ...item, accountHolder: e.target.value } : item
                          ),
                        }))
                      }
                      placeholder="PT Platform SaaS"
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md bg-white"
                      required
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 font-medium text-gray-700">
                      <input
                        type="checkbox"
                        checked={acc.isActive !== false}
                        onChange={(e) =>
                          setBillingAccounts((p) => ({
                            ...p,
                            accounts: p.accounts.map((item, i) =>
                              i === index ? { ...item, isActive: e.target.checked } : item
                            ),
                          }))
                        }
                      />
                      Aktif
                    </label>
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleRemoveBankAccountRow(acc.id)}
                      className="p-1.5 text-gray-500 hover:text-red-600"
                      title="Hapus rekening"
                    >
                      <TrashIcon className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Gambar QRIS SaaS (URL atau Upload)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={billingAccounts.qrisImageUrl || ''}
                    onChange={(e) => setBillingAccounts((p) => ({ ...p, qrisImageUrl: e.target.value }))}
                    placeholder="Opsional: https://... atau upload QRIS"
                    className="flex-1 px-3 py-2 text-xs border border-gray-300 rounded-lg"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 bg-gray-100 hover:bg-gray-200 text-xs font-semibold cursor-pointer whitespace-nowrap">
                    <PhotoIcon className="h-4 w-4" />
                    Upload QRIS
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleQrisFileChange}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Instruksi Pembayaran</label>
                <input
                  type="text"
                  maxLength={500}
                  value={billingAccounts.instructions}
                  onChange={(e) => setBillingAccounts((p) => ({ ...p, instructions: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg"
                />
              </div>
            </div>

            {/* Pratinjau Rekening & Gambar QRIS Aktif */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
              <div className="border border-gray-200 rounded-lg p-4 bg-gray-50/70 space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wide text-gray-600">
                  Pratinjau Rekening Aktif ({billingAccounts.accounts.filter((a) => a.isActive !== false).length})
                </p>
                {billingAccounts.accounts.filter((a) => a.isActive !== false).length === 0 ? (
                  <p className="text-xs text-gray-400">Belum ada rekening bank aktif.</p>
                ) : (
                  <div className="space-y-2">
                    {billingAccounts.accounts
                      .filter((a) => a.isActive !== false)
                      .map((acc) => (
                        <div key={acc.id} className="bg-white border border-gray-200 rounded-lg p-2.5 text-xs">
                          <span className="font-semibold text-gray-700">{acc.bankName || 'Bank'}</span>
                          <span className="mx-1.5 text-gray-300">·</span>
                          <span className="font-mono font-bold text-gray-900">{acc.accountNumber || '-'}</span>
                          <span className="block text-gray-600 mt-0.5">a/n {acc.accountHolder || '-'}</span>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              <div className="border border-gray-200 rounded-lg p-4 bg-gray-50/70 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase tracking-wide text-gray-600">Pratinjau Gambar QRIS</p>
                  {billingAccounts.qrisImageUrl && (
                    <button
                      type="button"
                      onClick={() => setBillingAccounts((p) => ({ ...p, qrisImageUrl: '' }))}
                      className="text-xs font-semibold text-red-600 hover:underline"
                    >
                      Hapus QRIS
                    </button>
                  )}
                </div>
                {billingAccounts.qrisImageUrl && isSafeImageUrl(billingAccounts.qrisImageUrl) ? (
                  <div className="bg-white border border-gray-200 rounded-lg p-3 text-center">
                    <img
                      src={billingAccounts.qrisImageUrl}
                      alt="Pratinjau QRIS SaaS"
                      referrerPolicy="no-referrer"
                      className="max-h-56 mx-auto object-contain rounded"
                    />
                  </div>
                ) : (
                  <div className="bg-white border border-dashed border-gray-300 rounded-lg p-6 text-center text-xs text-gray-400">
                    Belum ada gambar QRIS. Unggah gambar QRIS atau masukkan URL di atas.
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-gray-200">
              <button
                type="submit"
                disabled={isSavingBillingConfig}
                className="px-5 py-2 rounded-lg bg-pink-600 text-white text-sm font-semibold hover:bg-pink-700 disabled:opacity-50"
              >
                {isSavingBillingConfig ? 'Menyimpan...' : 'Simpan Rekening & QRIS'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tab 4: Shadow Mode & Lifecycle (Super Admin Owner Only) */}
      {activeTab === 'shadow' && permissions.canRunShadowMode && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-gray-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-gray-900">Evaluasi Shadow Mode &amp; Grace Period</h3>
              <p className="text-xs text-gray-600 mt-0.5">
                Mode saat ini: <strong>{enforcement.mode.toUpperCase()}</strong> · Trial {enforcement.trialDays} hari · Grace period {enforcement.gracePeriodDays} hari · Tidak mengubah status atau memblokir tenant otomatis.
              </p>
            </div>
            <button
              type="button"
              disabled={isRunningShadow}
              onClick={() => void handleEvaluateShadow()}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-semibold hover:bg-pink-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isRunningShadow ? 'Mengevaluasi...' : 'Jalankan Evaluasi Shadow'}
            </button>
          </div>
          {isLoadingShadowLogs && shadowLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-gray-500">Memuat catatan evaluasi shadow...</div>
          ) : shadowLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-gray-500">
              Belum ada catatan kandidat evaluasi shadow. Klik &ldquo;Jalankan Evaluasi Shadow&rdquo; untuk memeriksa tenant yang melewati masa trial atau grace period.
            </div>
          ) : (
            <div className={isLoadingShadowLogs ? 'opacity-60 transition-opacity' : ''}>
              <div className="divide-y divide-gray-200 md:hidden">
                {shadowLogs.map((log) => (
                  <div key={log.id} className="p-4 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-gray-900">{log.tenantName || log.tenantId}</p>
                      <span className="font-bold text-amber-700">
                        {log.currentStatus} &rarr; {log.candidateStatus}
                      </span>
                    </div>
                    <p className="text-gray-600">{log.reason}</p>
                    <p className="text-[11px] text-gray-400 tabular-nums">{formatDateTimeId(log.evaluatedAt)}</p>
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-xs">
                  <thead className="bg-gray-50 text-gray-600 uppercase">
                    <tr>
                      <th className="px-4 py-3 text-left">Toko</th>
                      <th className="px-4 py-3 text-left">Status Saat Ini</th>
                      <th className="px-4 py-3 text-left">Kandidat Status</th>
                      <th className="px-4 py-3 text-left">Alasan</th>
                      <th className="px-4 py-3 text-left">Waktu Evaluasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {shadowLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 font-semibold text-gray-900">{log.tenantName || log.tenantId}</td>
                        <td className="px-4 py-3 text-gray-700">{log.currentStatus}</td>
                        <td className="px-4 py-3 font-bold text-amber-700">{log.candidateStatus}</td>
                        <td className="px-4 py-3 text-gray-600">{log.reason}</td>
                        <td className="px-4 py-3 text-gray-500 tabular-nums">{formatDateTimeId(log.evaluatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="px-4 py-3 border-t border-gray-200 bg-gray-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <p className="text-xs text-gray-600 tabular-nums">
                  Menampilkan{' '}
                  <span className="font-semibold text-gray-900">
                    {(shadowLogsPage - 1) * SHADOW_LOGS_PAGE_SIZE + 1}–
                    {Math.min((shadowLogsPage - 1) * SHADOW_LOGS_PAGE_SIZE + shadowLogs.length, shadowLogsTotal)}
                  </span>{' '}
                  dari <span className="font-semibold text-gray-900">{shadowLogsTotal}</span> evaluasi (default 10 terbaru per halaman)
                </p>
                <div className="[&>nav]:mt-0">
                  <Pagination
                    totalItems={shadowLogsTotal}
                    itemsPerPage={SHADOW_LOGS_PAGE_SIZE}
                    currentPage={shadowLogsPage}
                    onPageChange={setShadowLogsPage}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Audit Log */}
      {activeTab === 'audit' && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-gray-900">Audit Log Tindakan Administratif</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Seluruh perubahan paket, approval/penolakan pembayaran, edit tenant, pembersihan Audit Data Member, dan pengelolaan Tim Developer tercatat permanen beserta akun pelakunya.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-700 border border-gray-200 tabular-nums">
                Total {auditLogsTotal} catatan
              </span>
              {permissions.isOwnerSuperAdmin && callerRole === 'super_admin' && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveTab('activity_retention')}
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-lg border border-pink-200 bg-pink-50 text-pink-700 text-xs font-semibold hover:bg-pink-100 whitespace-nowrap transition-colors"
                  >
                    <span>Retensi Log Aktivitas →</span>
                  </button>
                  <button
                    type="button"
                    disabled={isPruningAuditLogs || isLoadingAuditLogs || auditLogsTotal <= 10}
                    onClick={handlePruneAuditLogs}
                    title={
                      auditLogsTotal <= 10
                        ? 'Minimal 10 catatan terbaru selalu dipertahankan'
                        : 'Hapus log lama dan sisakan 10 catatan terbaru'
                    }
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap transition-colors"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                    <span>
                      {isPruningAuditLogs ? 'Membersihkan...' : 'Hapus Log Lama (Sisakan 10)'}
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>
          {isLoadingAuditLogs && auditLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-gray-500">Memuat catatan audit log...</div>
          ) : auditLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-gray-500">Belum ada catatan audit log.</div>
          ) : (
            <div className={isLoadingAuditLogs ? 'opacity-60 transition-opacity' : ''}>
              {/* Mobile Card View for Audit Log (< md) */}
              <div className="divide-y divide-gray-200 md:hidden">
                {auditLogs.map((a) => {
                  const actorRoleLabel =
                    a.actorRole === 'super_admin'
                      ? 'Super Admin'
                      : a.actorRole === 'support_admin'
                        ? 'Admin Support'
                        : null;
                  return (
                    <div key={a.id} className="p-4 space-y-1.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-mono font-bold text-gray-900 break-all">{a.action}</span>
                        <span className="text-[11px] text-gray-400 tabular-nums shrink-0">
                          {formatDateTimeId(a.createdAt)}
                        </span>
                      </div>
                      <p className="text-gray-800 break-all">
                        {a.actorEmail}
                        {actorRoleLabel && (
                          <span className="ml-1.5 font-semibold text-pink-700">· {actorRoleLabel}</span>
                        )}
                      </p>
                      <p className="font-mono text-[11px] text-gray-500">
                        {a.targetType}: {a.targetId.slice(0, 18)}
                      </p>
                      {a.reason && <p className="text-gray-600">{a.reason}</p>}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View for Audit Log (>= md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-xs">
                  <thead className="bg-gray-50 text-gray-600 uppercase">
                    <tr>
                      <th className="px-4 py-3 text-left">Waktu</th>
                      <th className="px-4 py-3 text-left">Pelaku &amp; Peran</th>
                      <th className="px-4 py-3 text-left">Aksi</th>
                      <th className="px-4 py-3 text-left">Target</th>
                      <th className="px-4 py-3 text-left">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {auditLogs.map((a) => {
                      const actorRoleLabel =
                        a.actorRole === 'super_admin'
                          ? 'Super Admin'
                          : a.actorRole === 'support_admin'
                            ? 'Admin Support'
                            : null;
                      return (
                        <tr key={a.id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 text-gray-500 tabular-nums whitespace-nowrap">
                            {formatDateTimeId(a.createdAt)}
                          </td>
                          <td className="px-4 py-3 text-gray-800">
                            <p className="font-medium">{a.actorEmail}</p>
                            {actorRoleLabel && (
                              <p
                                className={`text-[11px] font-semibold ${
                                  a.actorRole === 'super_admin' ? 'text-pink-700' : 'text-blue-700'
                                }`}
                              >
                                {actorRoleLabel}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-gray-900">{a.action}</td>
                          <td className="px-4 py-3 font-mono text-gray-600">
                            {a.targetType}: {a.targetId.slice(0, 14)}
                          </td>
                          <td className="px-4 py-3 text-gray-600">{a.reason || '-'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="px-4 py-3 border-t border-gray-200 bg-gray-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <p className="text-xs text-gray-600 tabular-nums">
                  Menampilkan{' '}
                  <span className="font-semibold text-gray-900">
                    {(auditLogsPage - 1) * AUDIT_LOGS_PAGE_SIZE + 1}–
                    {Math.min((auditLogsPage - 1) * AUDIT_LOGS_PAGE_SIZE + auditLogs.length, auditLogsTotal)}
                  </span>{' '}
                  dari <span className="font-semibold text-gray-900">{auditLogsTotal}</span> log (default 10 terbaru per halaman)
                </p>
                <div className="[&>nav]:mt-0">
                  <Pagination
                    totalItems={auditLogsTotal}
                    itemsPerPage={AUDIT_LOGS_PAGE_SIZE}
                    currentPage={auditLogsPage}
                    onPageChange={setAuditLogsPage}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 6: Brand Platform SaaS (Super Admin Owner Only) */}
      {activeTab === 'branding' && permissions.canManageBranding && (() => {
        const activeLoginBgs = loginBgForm.items.filter((item) => item.isActive);
        const previewLoginBgItem =
          activeLoginBgs.length === 0
            ? null
            : loginBgForm.mode === 'single'
              ? activeLoginBgs.find((item) => item.id === loginBgForm.selectedItemId) || activeLoginBgs[0]
              : activeLoginBgs[loginBgPreviewIndex % activeLoginBgs.length] || activeLoginBgs[0];
        const isAtMaxLoginBgs = loginBgForm.items.length >= LOGIN_BACKGROUND_MAX_ITEMS;
        const currentOverlayColor = normalizeLoginHexColor(
          loginBgForm.overlayColor,
          DEFAULT_LOGIN_OVERLAY_COLOR
        );
        const currentOverlayOpacity = normalizeLoginOverlayOpacity(loginBgForm.overlayOpacity);
        const previewOverlayGradient = buildLoginOverlayGradient(
          currentOverlayColor,
          currentOverlayOpacity
        );
        const activeAccentHex =
          loginBgForm.accentColor && isValidLoginHexColor(loginBgForm.accentColor)
            ? loginBgForm.accentColor.toLowerCase()
            : null;
        const effectivePreviewAccentHex = activeAccentHex || DEFAULT_PLATFORM_ACCENT_COLOR;
        const previewAccentPalette = generatePaletteTriplets(effectivePreviewAccentHex);
        const previewAccentIsLight = isColorLight(effectivePreviewAccentHex);
        const brandingVisibility = normalizeBrandingVisibility(brandingForm.visibility);
        const hasAnyVisibleIdentityPreview =
          brandingVisibility.showPlatformLogo ||
          brandingVisibility.showPlatformName ||
          brandingVisibility.showPlatformSlogan ||
          (brandingVisibility.showSupportContact && Boolean(brandingForm.supportContact?.trim()));

        const renderVisibilityToggle = (
          key: keyof PlatformBrandingVisibility,
          label: string
        ) => {
          const isOn = brandingVisibility[key];
          return (
            <button
              type="button"
              role="switch"
              aria-checked={isOn}
              aria-label={`Atur tampilan ${label}`}
              onClick={() => handleToggleBrandingVisibility(key)}
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold focus:outline-none"
            >
              <span className={isOn ? 'text-emerald-700' : 'text-gray-400'}>
                {isOn ? 'Aktif' : 'Nonaktif'}
              </span>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  isOn ? 'bg-emerald-500' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    isOn ? 'translate-x-4' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>
          );
        };

        return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form
                onSubmit={handleSaveBranding}
                className="lg:col-span-2 bg-white rounded-xl border border-gray-200 p-6 space-y-5"
              >
                <div>
                  <h3 className="text-lg font-bold text-gray-900">Identitas Global Platform SaaS</h3>
                  <p className="text-xs text-gray-500 mt-1">
                    Atur nama, tagline, judul tab browser, serta nama aplikasi PWA/TWA yang otomatis tersinkron ke seluruh UI dan <code className="px-1 py-0.5 rounded bg-gray-100 text-gray-700">/manifest.json</code>.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className={brandingVisibility.showPlatformName ? '' : 'opacity-70'}>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-sm font-semibold text-gray-700">
                        Nama Platform SaaS {brandingVisibility.showPlatformName ? '*' : ''}
                      </label>
                      {renderVisibilityToggle('showPlatformName', 'Nama Platform SaaS')}
                    </div>
                    <input
                      type="text"
                      maxLength={60}
                      required={brandingVisibility.showPlatformName}
                      value={brandingForm.platformName}
                      onChange={(e) => setBrandingForm((p) => ({ ...p, platformName: e.target.value }))}
                      placeholder={DEFAULT_PLATFORM_APP_NAME}
                      className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                    />
                  </div>

                  <div className={brandingVisibility.showSupportContact ? '' : 'opacity-70'}>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-sm font-semibold text-gray-700">Kontak Dukungan (Opsional)</label>
                      {renderVisibilityToggle('showSupportContact', 'Kontak Dukungan')}
                    </div>
                    <input
                      type="text"
                      maxLength={100}
                      value={brandingForm.supportContact || ''}
                      onChange={(e) => setBrandingForm((p) => ({ ...p, supportContact: e.target.value }))}
                      placeholder="WhatsApp / Email CS SaaS"
                      className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className={brandingVisibility.showPlatformSlogan ? '' : 'opacity-70'}>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-sm font-semibold text-gray-700">Tagline / Slogan Platform</label>
                    {renderVisibilityToggle('showPlatformSlogan', 'Tagline / Slogan Platform')}
                  </div>
                  <input
                    type="text"
                    maxLength={120}
                    value={brandingForm.platformSlogan}
                    onChange={(e) => setBrandingForm((p) => ({ ...p, platformSlogan: e.target.value }))}
                    placeholder={DEFAULT_PLATFORM_SLOGAN}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">
                    Judul Halaman (<code className="text-xs font-mono text-gray-500">document.title</code>)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={brandingForm.pageTitle || ''}
                    onChange={(e) => setBrandingForm((p) => ({ ...p, pageTitle: e.target.value }))}
                    placeholder={`${DEFAULT_PLATFORM_APP_NAME} - ${DEFAULT_PLATFORM_SLOGAN} (kosongkan untuk otomatis)`}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    Tampil pada judul tab browser. Jika dikosongkan, otomatis mengikuti format Nama Platform &amp; Tagline.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1">
                      Nama Aplikasi PWA/TWA (<code className="text-xs font-mono text-gray-500">name</code>)
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={brandingForm.appName || ''}
                      onChange={(e) => setBrandingForm((p) => ({ ...p, appName: e.target.value }))}
                      placeholder={brandingForm.platformName.trim() || DEFAULT_PLATFORM_APP_NAME}
                      className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1">
                      Short Name (<code className="text-xs font-mono text-gray-500">short_name</code>)
                    </label>
                    <input
                      type="text"
                      maxLength={20}
                      value={brandingForm.shortName || ''}
                      onChange={(e) => setBrandingForm((p) => ({ ...p, shortName: e.target.value }))}
                      placeholder={DEFAULT_PLATFORM_SHORT_NAME}
                      className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-gray-800">Tampilkan Logo Platform di Layar Login &amp; Daftar</span>
                    <p className="text-[11px] text-gray-500">
                      File logo utama dikelola terpusat pada slot <strong>Logo Full</strong> di panel 8 Aset Branding di bawah.
                    </p>
                  </div>
                  {renderVisibilityToggle('showPlatformLogo', 'Logo Platform')}
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={isSavingBranding}
                    className="px-5 py-2.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold disabled:opacity-50"
                  >
                    {isSavingBranding ? 'Menyimpan...' : 'Simpan Identitas Global'}
                  </button>
                </div>
              </form>

              <div className="bg-white rounded-xl border border-gray-200 p-6 flex flex-col justify-between space-y-4">
                <div className="space-y-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-400">Pratinjau Identitas</p>
                  <div className="rounded-xl border border-gray-200 bg-gray-50 p-5 text-center space-y-2.5">
                    {brandingVisibility.showPlatformLogo && (
                      <div className="h-14 flex items-center justify-center">
                        <img
                          src={previewLogoUrl}
                          alt={brandingForm.platformName || 'Platform Logo'}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            if (e.currentTarget.src.endsWith('/logo-full.svg')) return;
                            e.currentTarget.src = '/logo-full.svg';
                          }}
                          className="max-h-14 max-w-full w-auto mx-auto object-contain"
                        />
                      </div>
                    )}
                    {brandingVisibility.showPlatformName && (
                      <h4 className="text-lg font-extrabold text-gray-900">
                        {brandingForm.platformName || DEFAULT_PLATFORM_APP_NAME}
                      </h4>
                    )}
                    {brandingVisibility.showPlatformSlogan && (
                      brandingVisibility.showPlatformName ? (
                        <p className="text-xs text-gray-600">
                          {brandingForm.platformSlogan || DEFAULT_PLATFORM_SLOGAN}
                        </p>
                      ) : (
                        <h4 className="text-lg font-extrabold text-gray-900">
                          {brandingForm.platformSlogan || DEFAULT_PLATFORM_SLOGAN}
                        </h4>
                      )
                    )}
                    {brandingVisibility.showSupportContact && brandingForm.supportContact && (
                      <p className="text-[11px] text-pink-700 font-medium pt-2 border-t border-gray-200">
                        Dukungan: {brandingForm.supportContact}
                      </p>
                    )}
                    {!hasAnyVisibleIdentityPreview && (
                      <p className="text-xs text-gray-400 italic py-4">
                        Seluruh elemen identitas sedang disembunyikan.
                      </p>
                    )}
                  </div>

                  <div className="rounded-xl border border-gray-200 bg-slate-50/70 p-3.5 space-y-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold uppercase tracking-wider text-gray-500">Metadata Tab &amp; PWA/TWA</span>
                      <a
                        href="/manifest.json"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-pink-700 hover:underline"
                      >
                        Lihat /manifest.json &rarr;
                      </a>
                    </div>
                    <div className="space-y-1 text-gray-700">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-gray-500 shrink-0">Tab Title:</span>
                        <span className="font-semibold text-right truncate">
                          {resolvePlatformPageTitle(brandingForm)}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-gray-500 shrink-0">App Name:</span>
                        <span className="font-semibold text-right truncate">
                          {resolvePlatformAppName(brandingForm)}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-gray-500 shrink-0">Short Name:</span>
                        <span className="font-semibold text-right truncate">
                          {resolvePlatformShortName(brandingForm)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-gray-500">
                  Catatan: Branding tiap toko tetap diatur oleh Owner di Pengaturan &rarr; Toko &amp; Tema Warna.
                </p>
              </div>
            </div>

            {/* Kartu Manajemen 8 Aset Branding & Ikon PWA/TWA */}
            <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-gray-900">8 Aset Branding &amp; Ikon PWA/TWA</h3>
                  <p className="text-xs text-gray-500 mt-1">
                    Kelola logo, favicon, ikon iOS/Android, badge notifikasi, dan ikon PWA/TWA langsung dari sini tanpa mengubah kode. Jika sebuah slot dikosongkan, sistem otomatis memakai file bawaan yang aman.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                    {PLATFORM_BRANDING_ASSET_SPECS.filter((s) => Boolean(brandingAssetsForm[s.key]?.url)).length} / {PLATFORM_BRANDING_ASSET_SPECS.length} kustom
                  </span>
                  {brandingAssetsHasUnsavedChanges && (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                      Belum disimpan
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {PLATFORM_BRANDING_ASSET_SPECS.map((spec) => {
                  const customEntry = brandingAssetsForm[spec.key];
                  const isCustom = Boolean(customEntry?.url);
                  const resolvedPreviewUrl = resolvePlatformAssetUrl(
                    { ...brandingForm, assets: brandingAssetsForm },
                    spec.key
                  );
                  const bgMode = assetPreviewBgMode[spec.key] || spec.defaultPreviewBg;
                  const isUploadingThis = uploadingAssetSlot === spec.key;
                  const isUrlEditorOpen = expandedAssetUrlSlot === spec.key;
                  const previewBgClass =
                    bgMode === 'dark'
                      ? 'bg-slate-900 border-slate-700'
                      : bgMode === 'light'
                        ? 'bg-white border-gray-200'
                        : 'bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:10px_10px] bg-slate-50 border-gray-200';

                  return (
                    <div
                      key={spec.key}
                      className="rounded-xl border border-gray-200 bg-white p-3.5 flex flex-col justify-between gap-3 hover:border-gray-300 transition-colors"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="text-xs font-bold text-gray-900 truncate">{spec.label}</h4>
                            <code className="text-[10px] font-mono text-gray-500 block truncate">
                              {spec.filename}
                            </code>
                          </div>
                          <span
                            className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              isCustom
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-gray-100 text-gray-600 border-gray-200'
                            }`}
                          >
                            {isCustom ? 'Kustom' : 'Bawaan'}
                          </span>
                        </div>

                        {/* Kotak Pratinjau + Pengalih Kontras Latar */}
                        <div className={`relative h-24 rounded-lg border flex items-center justify-center p-3 overflow-hidden ${previewBgClass}`}>
                          <img
                            src={resolvedPreviewUrl}
                            alt={spec.label}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              if (e.currentTarget.src.endsWith(spec.defaultPath)) return;
                              e.currentTarget.src = spec.defaultPath;
                            }}
                            className="max-h-16 max-w-full w-auto object-contain"
                          />
                          <div className="absolute bottom-1.5 right-1.5 inline-flex rounded-md overflow-hidden border border-gray-300/80 bg-white/90 shadow-sm text-[9px] font-semibold">
                            {(['light', 'checker', 'dark'] as const).map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() =>
                                  setAssetPreviewBgMode((prev) => ({ ...prev, [spec.key]: mode }))
                                }
                                title={
                                  mode === 'light'
                                    ? 'Latar Terang'
                                    : mode === 'dark'
                                      ? 'Latar Gelap (untuk ikon terang/monokrom)'
                                      : 'Latar Transparan'
                                }
                                className={`px-1.5 py-0.5 transition-colors ${
                                  bgMode === mode
                                    ? 'bg-slate-900 text-white'
                                    : 'text-gray-600 hover:bg-gray-100'
                                }`}
                              >
                                {mode === 'light' ? 'T' : mode === 'dark' ? 'G' : 'K'}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-0.5">
                          <p className="text-[11px] font-medium text-gray-700">{spec.recommendedSize}</p>
                          <p className="text-[10px] text-gray-500 leading-snug">{spec.purpose}</p>
                        </div>

                        {isUrlEditorOpen && (
                          <div className="pt-1 space-y-1.5">
                            <input
                              type="text"
                              value={assetUrlDrafts[spec.key] ?? ''}
                              onChange={(e) =>
                                setAssetUrlDrafts((prev) => ({ ...prev, [spec.key]: e.target.value }))
                              }
                              placeholder="https://... atau /aset.png"
                              className="w-full px-2.5 py-1.5 text-[11px] border border-gray-300 rounded-lg"
                            />
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setExpandedAssetUrlSlot(null)}
                                className="px-2 py-1 text-[10px] font-semibold text-gray-600 hover:bg-gray-100 rounded"
                              >
                                Batal
                              </button>
                              <button
                                type="button"
                                onClick={() => handleApplyBrandingAssetUrl(spec.key)}
                                className="px-2.5 py-1 text-[10px] font-semibold bg-pink-600 hover:bg-pink-700 text-white rounded"
                              >
                                Terapkan URL
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 pt-2 border-t border-gray-100">
                        <label
                          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                            isUploadingThis
                              ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-wait'
                              : 'bg-gray-100 hover:bg-gray-200 text-gray-800 border-gray-300 cursor-pointer'
                          }`}
                        >
                          <PhotoIcon className="h-3.5 w-3.5 shrink-0" />
                          <span>{isUploadingThis ? 'Mengunggah...' : 'Unggah'}</span>
                          <input
                            type="file"
                            accept={spec.accept}
                            disabled={isUploadingThis || isSavingBrandingAssets}
                            onChange={(e) => handleUploadBrandingAsset(spec.key, e)}
                            className="hidden"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => handleToggleAssetUrlEditor(spec.key)}
                          disabled={isUploadingThis || isSavingBrandingAssets}
                          className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                        >
                          URL
                        </button>
                        {isCustom && (
                          <button
                            type="button"
                            onClick={() => handleResetBrandingAsset(spec.key)}
                            disabled={isUploadingThis || isSavingBrandingAssets}
                            title="Kembalikan ke aset bawaan"
                            className="px-2 py-1.5 rounded-lg border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
                <p className="text-[11px] text-gray-500">
                  Tip kontras pratinjau: klik tombol <strong>T</strong> (Terang), <strong>K</strong> (Transparan), atau <strong>G</strong> (Gelap) di pojok pratinjau untuk memeriksa ikon terang/monokrom. Untuk pembaruan aplikasi Android TWA, cukup bangun ulang APK/AAB dari <code className="px-1 py-0.5 rounded bg-gray-100">/manifest.json</code> tanpa menyentuh <code className="px-1 py-0.5 rounded bg-gray-100">assetlinks.json</code>.
                </p>
                <button
                  type="button"
                  onClick={handleSaveBrandingAssets}
                  disabled={isSavingBrandingAssets || Boolean(uploadingAssetSlot)}
                  className="px-5 py-2.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold disabled:opacity-50 shrink-0"
                >
                  {isSavingBrandingAssets ? 'Menyimpan Aset...' : 'Simpan 8 Aset Branding'}
                </button>
              </div>
            </div>

            {/* Kartu Konfigurasi Domain & Tautan Platform */}
            <form
              onSubmit={handleSaveDomains}
              className="bg-white rounded-xl border border-gray-200 p-6 space-y-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-gray-900">Domain &amp; Tautan Platform</h3>
                  <p className="text-xs text-gray-500 mt-1">
                    Atur URL aplikasi POS, Online Store, website utama, base QR <code className="px-1 py-0.5 rounded bg-gray-100">/cek-order</code>, dan tombol Prompt Generator tanpa mengubah kode React. Kolom yang dikosongkan otomatis memakai konfigurasi environment atau bawaan aman.
                  </p>
                </div>
                {domainsHasUnsavedChanges && (
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                    Belum disimpan
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">
                    URL Aplikasi POS (<code className="text-xs font-mono text-gray-500">appUrl</code>)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={domainsForm.appUrl || ''}
                    onChange={(e) => {
                      setDomainsForm((prev) => ({ ...prev, appUrl: e.target.value }));
                      setDomainsHasUnsavedChanges(true);
                    }}
                    placeholder={DEFAULT_PLATFORM_APP_URL}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    Digunakan untuk link login WhatsApp tenant, fallback <code className="font-mono">/register</code>, dan QR <code className="font-mono">/cek-order</code>.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">
                    URL Online Store (<code className="text-xs font-mono text-gray-500">orderUrl</code>)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={domainsForm.orderUrl || ''}
                    onChange={(e) => {
                      setDomainsForm((prev) => ({ ...prev, orderUrl: e.target.value }));
                      setDomainsHasUnsavedChanges(true);
                    }}
                    placeholder={DEFAULT_PLATFORM_ORDER_URL}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    Digunakan pada generator tautan &amp; label publik etalase Add-on Online Store.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">
                    URL Website Utama / Landing (<code className="text-xs font-mono text-gray-500">marketingUrl</code>)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={domainsForm.marketingUrl || ''}
                    onChange={(e) => {
                      setDomainsForm((prev) => ({ ...prev, marketingUrl: e.target.value }));
                      setDomainsHasUnsavedChanges(true);
                    }}
                    placeholder={DEFAULT_PLATFORM_MARKETING_URL}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    Menjadi sumber tautan <code className="font-mono">/register</code>, redirect <code className="font-mono">/cek-order</code>, dan subtitle default footer struk.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">
                    URL Base QR Cek Order (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={domainsForm.trackingBaseUrl || ''}
                    onChange={(e) => {
                      setDomainsForm((prev) => ({ ...prev, trackingBaseUrl: e.target.value }));
                      setDomainsHasUnsavedChanges(true);
                    }}
                    placeholder="Kosongkan untuk otomatis (Env / appUrl / origin)"
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    Fallback aman: kolom ini &rarr; <code className="font-mono">VITE_LANDING_PAGE_URL</code> &rarr; <code className="font-mono">appUrl</code> &rarr; origin aktif.
                  </p>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-semibold text-gray-700 mb-1">
                    URL Tombol Prompt Generator (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={domainsForm.promptGeneratorUrl || ''}
                    onChange={(e) => {
                      setDomainsForm((prev) => ({ ...prev, promptGeneratorUrl: e.target.value }));
                      setDomainsHasUnsavedChanges(true);
                    }}
                    placeholder="Kosongkan untuk otomatis mengikuti Website Utama (marketingUrl)"
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              {/* Ringkasan URL Efektif */}
              <div className="rounded-xl border border-gray-200 bg-slate-50/70 p-4 space-y-2 text-[11px]">
                <p className="font-bold uppercase tracking-wider text-gray-500">Pratinjau Tautan Efektif Saat Ini</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5 text-gray-700">
                  <div className="truncate">
                    <span className="text-gray-500">Login Tenant: </span>
                    <code className="font-mono font-semibold">{buildPlatformLoginUrl(domainsForm)}</code>
                  </div>
                  <div className="truncate">
                    <span className="text-gray-500">Online Store: </span>
                    <code className="font-mono font-semibold">https://{getPlatformOrderDomain(domainsForm)}/&lt;slug&gt;</code>
                  </div>
                  <div className="truncate">
                    <span className="text-gray-500">Base Cek Order: </span>
                    <code className="font-mono font-semibold">{getPlatformTrackingBaseUrl(domainsForm)}/cek-order</code>
                  </div>
                  <div className="truncate">
                    <span className="text-gray-500">Prompt Generator: </span>
                    <code className="font-mono font-semibold">{getPlatformPromptGeneratorUrl(domainsForm)}</code>
                  </div>
                  <div className="truncate">
                    <span className="text-gray-500">Default Footer Struk: </span>
                    <code className="font-mono font-semibold">{getPlatformDefaultReceiptSubtitle(domainsForm)}</code>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
                <p className="text-[11px] text-gray-500">
                  Catatan migrasi subdomain: untuk pengenalan hostname awal saat boot (<code className="px-1 py-0.5 rounded bg-gray-100">app</code> / <code className="px-1 py-0.5 rounded bg-gray-100">admin</code> / <code className="px-1 py-0.5 rounded bg-gray-100">order</code>) &amp; isolasi sesi Developer, perbarui variabel <code className="px-1 py-0.5 rounded bg-gray-100">VITE_APP_URL</code>, <code className="px-1 py-0.5 rounded bg-gray-100">VITE_ADMIN_URL</code>, <code className="px-1 py-0.5 rounded bg-gray-100">VITE_ORDER_URL</code> (dan alias <code className="px-1 py-0.5 rounded bg-gray-100">VITE_*_HOSTS</code> bila masa transisi) di Environment Variables Vercel.
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  {Object.values(domainsForm).some((v) => typeof v === 'string' && Boolean(v.trim())) && (
                    <button
                      type="button"
                      disabled={isSavingDomains}
                      onClick={() => {
                        setDomainsForm({});
                        setDomainsHasUnsavedChanges(true);
                      }}
                      className="px-3.5 py-2.5 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                    >
                      Reset Bawaan
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={isSavingDomains}
                    className="px-5 py-2.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold disabled:opacity-50"
                  >
                    {isSavingDomains ? 'Menyimpan...' : 'Simpan Domain & Tautan'}
                  </button>
                </div>
              </div>
            </form>

            {/* Kartu Pengaturan Topbar Halaman Masuk Toko */}
            <form
              onSubmit={handleSaveLoginTopbar}
              className="bg-white rounded-xl border border-gray-200 p-6 space-y-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-gray-900">
                    Topbar Halaman Masuk Toko
                  </h3>
                  <p className="text-xs text-gray-500 mt-1">
                    Atur logo sisi kiri topbar serta visibilitas, label, dan tujuan tautan Website Utama (<code className="px-1 py-0.5 rounded bg-gray-100">marketingUrl</code>) &amp; Daftar pada halaman Masuk Toko.
                  </p>
                </div>
                {topbarHasUnsavedChanges && (
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                    Belum disimpan
                  </span>
                )}
              </div>

              {/* Logo Topbar */}
              <div className="rounded-xl border border-gray-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-bold text-gray-900">
                        Logo Topbar Masuk Toko (Opsional)
                      </h4>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          loginTopbarForm.logoUrl?.trim()
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-gray-100 text-gray-600 border-gray-200'
                        }`}
                      >
                        {loginTopbarForm.logoUrl?.trim()
                          ? 'Kustom (Topbar)'
                          : 'Fallback: Logo Layar Login / Full'}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">
                      Ditampilkan di sisi kiri topbar halaman Masuk Toko dan sebagai fallback logo gelap di layar Login Aplikasi. Jika kosong, otomatis memakai <strong>Logo Layar Login</strong> atau <strong>Logo Full</strong> tanpa pernah menampilkan nama/slug tenant lain.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="h-16 sm:w-48 shrink-0 rounded-lg border border-slate-700 bg-slate-900 px-3 flex items-center justify-center overflow-hidden">
                    {(() => {
                      const effectiveTopbarPreviewUrl = resolvePlatformTopbarLogoUrl({
                        ...brandingForm,
                        assets: brandingAssetsForm,
                        loginLogoUrl: loginLogoUrlForm,
                        loginTopbar: loginTopbarForm,
                      });
                      return (
                        <img
                          key={effectiveTopbarPreviewUrl}
                          src={effectiveTopbarPreviewUrl}
                          alt="Pratinjau Logo Topbar"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            const img = e.currentTarget;
                            if (img.src !== previewLogoUrl) {
                              img.src = previewLogoUrl;
                            } else if (!img.src.endsWith('/logo-full.svg')) {
                              img.src = '/logo-full.svg';
                            }
                          }}
                          className="max-h-11 max-w-full w-auto object-contain"
                        />
                      );
                    })()}
                  </div>

                  <div className="flex-1 flex flex-wrap items-center gap-2">
                    <label
                      className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                        isUploadingTopbarLogo
                          ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-wait'
                          : 'bg-white hover:bg-gray-100 text-gray-800 border-gray-300 cursor-pointer'
                      }`}
                    >
                      <PhotoIcon className="h-4 w-4 shrink-0" />
                      <span>{isUploadingTopbarLogo ? 'Mengunggah...' : 'Unggah Logo Topbar'}</span>
                      <input
                        type="file"
                        accept="image/svg+xml,image/png,image/webp,image/jpeg"
                        disabled={isUploadingTopbarLogo || isSavingTopbar}
                        onChange={handleUploadTopbarLogo}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={isUploadingTopbarLogo || isSavingTopbar}
                      onClick={() => {
                        setIsTopbarLogoUrlEditorOpen((prev) => {
                          if (!prev) setTopbarLogoUrlDraft(loginTopbarForm.logoUrl || '');
                          return !prev;
                        });
                      }}
                      className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                    >
                      Atur URL
                    </button>
                    {loginTopbarForm.logoUrl?.trim() && (
                      <button
                        type="button"
                        disabled={isUploadingTopbarLogo || isSavingTopbar}
                        onClick={handleResetTopbarLogo}
                        className="px-3 py-2 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        Reset ke Bawaan
                      </button>
                    )}
                  </div>
                </div>

                {isTopbarLogoUrlEditorOpen && (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={topbarLogoUrlDraft}
                      onChange={(e) => setTopbarLogoUrlDraft(e.target.value)}
                      placeholder="https://... atau /logo-topbar.svg"
                      className="flex-1 px-3 py-1.5 text-xs border border-gray-300 rounded-lg bg-white font-mono"
                    />
                    <div className="flex items-center gap-1.5 justify-end">
                      <button
                        type="button"
                        onClick={() => setIsTopbarLogoUrlEditorOpen(false)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyTopbarLogoUrl}
                        className="px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold"
                      >
                        Terapkan URL
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Pengaturan Tautan Website Utama & Daftar */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-gray-200 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-gray-900">Tautan Website Utama</h4>
                      <p className="text-[11px] text-gray-500">
                        Mengikuti <code className="font-mono">marketingUrl</code> aktif:{' '}
                        <code className="font-mono font-semibold text-gray-700">
                          {getPlatformMarketingOrigin(domainsForm)}
                        </code>
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={loginTopbarForm.showMarketingLink}
                      aria-label="Tampilkan tautan Website Utama di topbar"
                      onClick={() => {
                        setLoginTopbarForm((prev) => ({
                          ...prev,
                          showMarketingLink: !prev.showMarketingLink,
                        }));
                        setTopbarHasUnsavedChanges(true);
                      }}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold focus:outline-none shrink-0"
                    >
                      <span
                        className={
                          loginTopbarForm.showMarketingLink ? 'text-emerald-700' : 'text-gray-400'
                        }
                      >
                        {loginTopbarForm.showMarketingLink ? 'Tampil' : 'Sembunyi'}
                      </span>
                      <span
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                          loginTopbarForm.showMarketingLink ? 'bg-emerald-500' : 'bg-gray-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                            loginTopbarForm.showMarketingLink ? 'translate-x-4' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Label Tautan Website Utama (Opsional)
                    </label>
                    <input
                      type="text"
                      maxLength={LOGIN_TOPBAR_LABEL_MAX_LENGTH}
                      disabled={!loginTopbarForm.showMarketingLink}
                      value={loginTopbarForm.marketingLinkLabel || ''}
                      onChange={(e) => {
                        setLoginTopbarForm((prev) => ({
                          ...prev,
                          marketingLinkLabel: e.target.value,
                        }));
                        setTopbarHasUnsavedChanges(true);
                      }}
                      placeholder={`${getPlatformMarketingDomain(domainsForm)} (otomatis)`}
                      className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg disabled:bg-gray-100 disabled:text-gray-400"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-gray-200 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-gray-900">Tautan Daftar</h4>
                      <p className="text-[11px] text-gray-500">
                        Mengarah ke halaman pendaftaran akun (bawaan <code className="font-mono">/registrasi</code>).
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={loginTopbarForm.showRegisterLink}
                      aria-label="Tampilkan tautan Daftar di topbar"
                      onClick={() => {
                        setLoginTopbarForm((prev) => ({
                          ...prev,
                          showRegisterLink: !prev.showRegisterLink,
                        }));
                        setTopbarHasUnsavedChanges(true);
                      }}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold focus:outline-none shrink-0"
                    >
                      <span
                        className={
                          loginTopbarForm.showRegisterLink ? 'text-emerald-700' : 'text-gray-400'
                        }
                      >
                        {loginTopbarForm.showRegisterLink ? 'Tampil' : 'Sembunyi'}
                      </span>
                      <span
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                          loginTopbarForm.showRegisterLink ? 'bg-emerald-500' : 'bg-gray-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                            loginTopbarForm.showRegisterLink ? 'translate-x-4' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">
                        Label Tautan Daftar
                      </label>
                      <input
                        type="text"
                        maxLength={LOGIN_TOPBAR_LABEL_MAX_LENGTH}
                        disabled={!loginTopbarForm.showRegisterLink}
                        value={loginTopbarForm.registerLinkLabel || ''}
                        onChange={(e) => {
                          setLoginTopbarForm((prev) => ({
                            ...prev,
                            registerLinkLabel: e.target.value,
                          }));
                          setTopbarHasUnsavedChanges(true);
                        }}
                        placeholder="Daftar"
                        className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg disabled:bg-gray-100 disabled:text-gray-400"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">
                        URL Daftar (Opsional)
                      </label>
                      <input
                        type="text"
                        maxLength={LOGIN_TOPBAR_URL_MAX_LENGTH}
                        value={loginTopbarForm.registerUrl || ''}
                        onChange={(e) => {
                          setLoginTopbarForm((prev) => ({
                            ...prev,
                            registerUrl: e.target.value,
                          }));
                          setTopbarHasUnsavedChanges(true);
                        }}
                        placeholder="/registrasi atau https://app.../register"
                        className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
                <p className="text-[11px] text-gray-500">
                  Hanya jalur lokal aman (<code className="px-1 py-0.5 rounded bg-gray-100">/registrasi</code>, <code className="px-1 py-0.5 rounded bg-gray-100">/register</code>) atau tautan <code className="px-1 py-0.5 rounded bg-gray-100">https://</code> yang diizinkan. Tombol Demo tidak ditampilkan di Masuk Toko karena sudah tersedia di halaman Daftar.
                </p>
                <button
                  type="submit"
                  disabled={isSavingTopbar || isUploadingTopbarLogo}
                  className="px-5 py-2.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold disabled:opacity-50 shrink-0"
                >
                  {isSavingTopbar ? 'Menyimpan...' : 'Simpan Pengaturan Topbar'}
                </button>
              </div>
            </form>

            {/* Kartu Pengaturan Latar Belakang Layar Login Global */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white rounded-xl border border-gray-200 p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-gray-900">Latar Belakang Layar Login Global</h3>
                    <p className="text-xs text-gray-500 mt-1">
                      Berlaku untuk layar Login Nama Toko dan Login Akun Pengguna. Jika tidak ada latar yang aktif atau gambar gagal dimuat, tampilan otomatis kembali ke latar polos bawaan.
                    </p>
                  </div>
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                    {loginBgForm.items.length} / {LOGIN_BACKGROUND_MAX_ITEMS} latar &middot; {activeLoginBgs.length} aktif
                  </span>
                </div>

                {/* Logo Khusus Layar Login / Latar Gelap (Opsional) */}
                <div className="rounded-xl border border-gray-200 bg-slate-50/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-bold text-gray-900">
                          Logo Khusus Layar Login / Latar Gelap (Opsional)
                        </h4>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            loginLogoUrlForm.trim()
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-gray-100 text-gray-600 border-gray-200'
                          }`}
                        >
                          {loginLogoUrlForm.trim() ? 'Kustom (Latar Gelap)' : 'Fallback: Logo Full'}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">
                        Gunakan logo versi putih/terang agar kontras di atas latar foto login (<code className="font-mono">/</code>). Halaman Daftar &amp; area berlatar terang tetap memakai slot <strong>Logo Full</strong>; bila kosong atau latar foto nonaktif, otomatis kembali ke <strong>Logo Full</strong>.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <div className="h-16 sm:w-44 shrink-0 rounded-lg border border-slate-700 bg-slate-900 px-3 flex items-center justify-center overflow-hidden">
                      <img
                        key={loginLogoUrlForm.trim() || previewLogoUrl}
                        src={loginLogoUrlForm.trim() || previewLogoUrl}
                        alt="Pratinjau Logo Layar Login"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const img = e.currentTarget;
                          if (img.src !== previewLogoUrl) {
                            img.src = previewLogoUrl;
                          } else if (!img.src.endsWith('/logo-full.svg')) {
                            img.src = '/logo-full.svg';
                          }
                        }}
                        className="max-h-11 max-w-full w-auto object-contain"
                      />
                    </div>

                    <div className="flex-1 flex flex-wrap items-center gap-2">
                      <label
                        className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                          isUploadingLoginLogo
                            ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-wait'
                            : 'bg-white hover:bg-gray-100 text-gray-800 border-gray-300 cursor-pointer'
                        }`}
                      >
                        <PhotoIcon className="h-4 w-4 shrink-0" />
                        <span>{isUploadingLoginLogo ? 'Mengunggah...' : 'Unggah Logo Putih'}</span>
                        <input
                          type="file"
                          accept="image/svg+xml,image/png,image/webp,image/jpeg"
                          disabled={isUploadingLoginLogo || isSavingLoginBg}
                          onChange={handleUploadLoginLogo}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={isUploadingLoginLogo || isSavingLoginBg}
                        onClick={() => {
                          setIsLoginLogoUrlEditorOpen((prev) => {
                            if (!prev) setLoginLogoUrlDraft(loginLogoUrlForm);
                            return !prev;
                          });
                        }}
                        className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                      >
                        Atur URL
                      </button>
                      {loginLogoUrlForm.trim() && (
                        <button
                          type="button"
                          disabled={isUploadingLoginLogo || isSavingLoginBg}
                          onClick={handleResetLoginLogo}
                          className="px-3 py-2 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          Reset ke Logo Full
                        </button>
                      )}
                    </div>
                  </div>

                  {isLoginLogoUrlEditorOpen && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={loginLogoUrlDraft}
                        onChange={(e) => setLoginLogoUrlDraft(e.target.value)}
                        placeholder="https://... atau /logo-putih.svg"
                        className="flex-1 px-3 py-1.5 text-xs border border-gray-300 rounded-lg bg-white font-mono"
                      />
                      <div className="flex items-center gap-1.5 justify-end">
                        <button
                          type="button"
                          onClick={() => setIsLoginLogoUrlEditorOpen(false)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={handleApplyLoginLogoUrl}
                          className="px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold"
                        >
                          Terapkan URL
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Mode Tampilan */}
                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-gray-700">Mode Tampilan</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => handleLoginBgModeChange('single')}
                      className={`text-left p-3.5 rounded-xl border transition-colors ${
                        loginBgForm.mode === 'single'
                          ? 'border-pink-500 bg-pink-50/60 ring-1 ring-pink-500/30'
                          : 'border-gray-200 bg-white hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-gray-900">Tunggal / Tetap</span>
                        {loginBgForm.mode === 'single' && (
                          <span className="text-[11px] font-semibold text-pink-700">Dipilih</span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 mt-1">
                        Menampilkan 1 latar utama yang sama di layar Login Nama Toko dan Login Akun.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleLoginBgModeChange('random')}
                      className={`text-left p-3.5 rounded-xl border transition-colors ${
                        loginBgForm.mode === 'random'
                          ? 'border-pink-500 bg-pink-50/60 ring-1 ring-pink-500/30'
                          : 'border-gray-200 bg-white hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-gray-900">Acak (Dari Daftar Aktif)</span>
                        {loginBgForm.mode === 'random' && (
                          <span className="text-[11px] font-semibold text-pink-700">Dipilih</span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 mt-1">
                        Memilih 1 latar secara acak dan menguncinya selama sesi kunjungan agar tidak berkedip saat mengetik.
                      </p>
                    </button>
                  </div>
                </div>

                {/* Tambah Latar via Unggah File atau Tautan URL */}
                <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-gray-800">Tambah Latar Belakang</p>
                      <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">
                        Gambar JPEG, PNG, atau WEBP (maks 8 MB) otomatis diperkecil hingga lebar 1600 px &amp; dikompresi ringan &le; 450 KB. Animasi GIF maksimal 1,5 MB.
                      </p>
                    </div>
                    <label
                      className={`inline-flex shrink-0 items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold border transition-colors ${
                        isAtMaxLoginBgs || isUploadingLoginBg
                          ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'
                          : 'bg-white hover:bg-pink-50 text-pink-700 border-pink-300 cursor-pointer shadow-sm'
                      }`}
                    >
                      <PhotoIcon className="h-4 w-4" />
                      <span>{isUploadingLoginBg ? 'Mengompresi & Mengunggah...' : 'Unggah Gambar / GIF'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        disabled={isAtMaxLoginBgs || isUploadingLoginBg}
                        onChange={handleLoginBgFileChange}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div className="pt-3 border-t border-gray-200 space-y-2">
                    <p className="text-xs font-semibold text-gray-700">Atau tambah dari tautan gambar statis</p>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <input
                        type="text"
                        value={loginBgUrlInput}
                        disabled={isAtMaxLoginBgs || isUploadingLoginBg}
                        onChange={(e) => setLoginBgUrlInput(e.target.value)}
                        placeholder="https://contoh.com/latar.webp atau /latar-login.webp"
                        className="sm:col-span-6 px-3 py-2 text-sm bg-white border border-gray-300 rounded-lg disabled:bg-gray-100"
                      />
                      <input
                        type="text"
                        maxLength={80}
                        value={loginBgLabelInput}
                        disabled={isAtMaxLoginBgs || isUploadingLoginBg}
                        onChange={(e) => setLoginBgLabelInput(e.target.value)}
                        placeholder="Label (opsional)"
                        className="sm:col-span-3 px-3 py-2 text-sm bg-white border border-gray-300 rounded-lg disabled:bg-gray-100"
                      />
                      <button
                        type="button"
                        disabled={isAtMaxLoginBgs || isUploadingLoginBg || !loginBgUrlInput.trim()}
                        onClick={handleAddLoginBgUrl}
                        className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold disabled:opacity-40"
                      >
                        <PlusCircleIcon className="h-4 w-4" />
                        <span>Tambah Tautan</span>
                      </button>
                    </div>
                  </div>

                  {loginBgUploadNotice && (
                    <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800 font-medium">
                      {loginBgUploadNotice}
                    </div>
                  )}
                </div>

                {/* Daftar Item Latar Belakang */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-gray-800">Daftar Latar Tersimpan</p>
                    {isAtMaxLoginBgs && (
                      <span className="text-[11px] font-medium text-amber-700">
                        Batas maksimal {LOGIN_BACKGROUND_MAX_ITEMS} latar tercapai. Hapus salah satu untuk menambah baru.
                      </span>
                    )}
                  </div>

                  {loginBgForm.items.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-6 text-center">
                      <p className="text-sm font-semibold text-gray-700">Belum ada latar belakang kustom</p>
                      <p className="text-xs text-gray-500 mt-1">
                        Layar login saat ini menggunakan latar polos bawaan. Unggah gambar atau masukkan tautan di atas untuk menambahkan.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {loginBgForm.items.map((item, idx) => {
                        const isPrimary =
                          loginBgForm.mode === 'single' &&
                          (loginBgForm.selectedItemId === item.id ||
                            (!loginBgForm.selectedItemId && activeLoginBgs[0]?.id === item.id));
                        return (
                          <div
                            key={item.id}
                            className={`flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-xl border transition-colors ${
                              item.isActive
                                ? isPrimary
                                  ? 'border-pink-300 bg-pink-50/40'
                                  : 'border-gray-200 bg-white'
                                : 'border-gray-200 bg-gray-50/80 opacity-75'
                            }`}
                          >
                            <div className="relative w-full sm:w-28 h-24 sm:h-16 rounded-lg overflow-hidden bg-gray-200 border border-gray-200 shrink-0">
                              <img
                                src={item.url}
                                alt={item.label || `Latar ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                              {item.mimeType === 'image/gif' && (
                                <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-bold">
                                  GIF
                                </span>
                              )}
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-sm font-semibold text-gray-900 truncate">
                                  {item.label || `Latar ${idx + 1}`}
                                </p>
                                {isPrimary && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-pink-100 text-pink-700 border border-pink-200">
                                    Utama
                                  </span>
                                )}
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-gray-100 text-gray-600 border border-gray-200">
                                  {item.source === 'upload'
                                    ? `Unggahan${item.sizeBytes ? ` · ${formatFileSizeShort(item.sizeBytes)}` : ''}`
                                    : 'Tautan Statis'}
                                </span>
                              </div>
                              <p className="text-[11px] text-gray-500 truncate mt-0.5">{item.url}</p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {loginBgForm.mode === 'single' && !isPrimary && (
                                <button
                                  type="button"
                                  onClick={() => handleSelectPrimaryLoginBgItem(item.id)}
                                  className="px-2.5 py-1.5 rounded-lg border border-pink-300 bg-white hover:bg-pink-50 text-pink-700 text-xs font-semibold"
                                >
                                  Jadikan Utama
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleToggleLoginBgItem(item.id)}
                                className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                                  item.isActive
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100'
                                    : 'bg-gray-100 border-gray-300 text-gray-600 hover:bg-gray-200'
                                }`}
                              >
                                {item.isActive ? 'Aktif' : 'Nonaktif'}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleRemoveLoginBgItem(item)}
                                className="p-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-600"
                                title="Hapus latar ini"
                                aria-label="Hapus latar ini"
                              >
                                <TrashIcon className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Pengaturan Shadow Background & Highlight Warna Tombol (Colour Viewer) */}
                <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 space-y-5">
                  {/* Bagian A: Shadow / Peneduh Background */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-gray-800">Shadow / Peneduh Background</p>
                        <p className="text-[11px] text-gray-500">
                          Geser ke 0% agar gambar terang tampil 100% asli, atau pilih warna &amp; kepekatan untuk mengubah suasana.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white border border-gray-200 text-gray-700">
                          {currentOverlayOpacity === 0
                            ? '0% · Cerah Asli'
                            : `${currentOverlayColor.toUpperCase()} · ${currentOverlayOpacity}%`}
                        </span>
                        {(currentOverlayColor !== DEFAULT_LOGIN_OVERLAY_COLOR ||
                          currentOverlayOpacity !== DEFAULT_LOGIN_OVERLAY_OPACITY) && (
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateLoginOverlay(
                                DEFAULT_LOGIN_OVERLAY_COLOR,
                                DEFAULT_LOGIN_OVERLAY_OPACITY
                              )
                            }
                            className="text-[11px] font-semibold text-gray-600 hover:text-gray-900 underline"
                          >
                            Reset Bawaan
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {LOGIN_SHADOW_PRESETS.map((preset) => {
                        const isSelected =
                          currentOverlayOpacity === preset.opacity &&
                          (preset.opacity === 0 || currentOverlayColor === preset.color);
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => handleUpdateLoginOverlay(preset.color, preset.opacity)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-all ${
                              isSelected
                                ? 'border-gray-900 bg-white text-gray-900 ring-1 ring-gray-900/20 shadow-xs'
                                : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
                            }`}
                          >
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                              style={{
                                backgroundColor: preset.opacity === 0 ? '#ffffff' : preset.color,
                                opacity: preset.opacity === 0 ? 1 : Math.max(0.35, preset.opacity / 75),
                              }}
                            />
                            <span>{preset.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center bg-white border border-gray-200 rounded-lg p-3">
                      <div className="sm:col-span-7 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-gray-700">Kepekatan Shadow</span>
                          <span className="font-bold text-gray-900">{currentOverlayOpacity}%</span>
                        </div>
                        <input
                          type="range"
                          min={LOGIN_OVERLAY_OPACITY_MIN}
                          max={LOGIN_OVERLAY_OPACITY_MAX}
                          step={1}
                          value={currentOverlayOpacity}
                          onChange={(e) =>
                            handleUpdateLoginOverlay(currentOverlayColor, Number(e.target.value))
                          }
                          className="w-full accent-pink-600 cursor-pointer"
                        />
                        <div className="flex justify-between text-[10px] text-gray-400">
                          <span>0% (Asli / Cerah)</span>
                          <span>35% (Bawaan)</span>
                          <span>75% (Pekat)</span>
                        </div>
                      </div>
                      <div className="sm:col-span-5 flex flex-wrap items-center gap-2 sm:justify-end">
                        <label className="flex items-center gap-1.5 text-xs font-medium text-gray-700">
                          <span>Warna:</span>
                          <input
                            type="color"
                            value={currentOverlayColor}
                            onChange={(e) =>
                              handleUpdateLoginOverlay(e.target.value, currentOverlayOpacity)
                            }
                            className="w-9 h-8 p-0.5 border border-gray-300 rounded cursor-pointer bg-white"
                          />
                        </label>
                        <input
                          type="text"
                          value={loginOverlayHexInput}
                          onChange={(e) => handleLoginOverlayHexChange(e.target.value)}
                          placeholder="#020617"
                          maxLength={7}
                          className="w-24 px-2 py-1.5 border border-gray-300 rounded-md font-mono text-xs uppercase bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Bagian B: Highlight Warna Tombol & Colour Viewer (seperti di Pengaturan Aplikasi) */}
                  <div className="pt-4 border-t border-gray-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-gray-800">
                          Highlight Warna Tombol &amp; Colour Viewer
                        </p>
                        <p className="text-[11px] text-gray-500">
                          Menyelaraskan warna Portal Developer, Layar Login (/), Halaman Daftar, dan Cek Order (tidak memengaruhi tema aplikasi toko tenant).
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] px-2 py-0.5 rounded bg-white border border-gray-200 text-gray-600">
                          {activeAccentHex ? (
                            <>
                              Aktif: <strong className="font-mono uppercase">{activeAccentHex}</strong> &middot; Teks:{' '}
                              <strong>{previewAccentIsLight ? 'Gelap Otomatis' : 'Putih'}</strong>
                            </>
                          ) : (
                            <>
                              Bawaan: <strong className="font-mono uppercase">{DEFAULT_PLATFORM_ACCENT_COLOR}</strong>
                            </>
                          )}
                        </span>
                        {activeAccentHex && (
                          <button
                            type="button"
                            onClick={() => handleSelectLoginAccentColor(null)}
                            className="text-[11px] font-semibold text-gray-600 hover:text-gray-900 underline"
                          >
                            Reset Bawaan
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Preset Cepat seperti di Pengaturan Tema Aplikasi */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {DEVELOPER_THEME_PRESETS.map((preset) => {
                        const isActive =
                          preset.hex.toLowerCase() === DEFAULT_PLATFORM_ACCENT_COLOR
                            ? !activeAccentHex || activeAccentHex === DEFAULT_PLATFORM_ACCENT_COLOR
                            : activeAccentHex === preset.hex.toLowerCase();
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => handleSelectLoginAccentColor(preset.hex)}
                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left transition-all ${
                              isActive
                                ? 'border-gray-900 bg-white ring-1 ring-gray-900/20 shadow-xs'
                                : 'border-gray-200 bg-white hover:border-gray-300'
                            }`}
                          >
                            <span
                              className="w-4 h-4 rounded-full shrink-0 border border-black/10"
                              style={{ backgroundColor: preset.hex }}
                            />
                            <span className="text-[11px] font-semibold text-gray-700 truncate">
                              {preset.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Colour Viewer Matrix (Spektrum Swatch 11x5) */}
                    <div className="bg-white border border-gray-200 rounded-xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                          Colour Viewer (Spektrum Swatch)
                        </p>
                        {!activeAccentHex && (
                          <span className="text-[11px] text-gray-400">
                            Klik salah satu warna untuk mengaktifkan
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-11 gap-1.5">
                        {LOGIN_COLOUR_VIEWER_SWATCHES.map((col, colIdx) => (
                          <div key={colIdx} className="flex flex-col gap-1.5">
                            {col.map((swatchHex) => {
                              const isActive = activeAccentHex === swatchHex.toLowerCase();
                              return (
                                <button
                                  key={swatchHex}
                                  type="button"
                                  onClick={() => handleSelectLoginAccentColor(swatchHex)}
                                  title={swatchHex.toUpperCase()}
                                  className={`w-full aspect-square rounded transition-transform ${
                                    isActive
                                      ? 'ring-2 ring-offset-1 ring-gray-900 scale-110 z-10'
                                      : 'hover:scale-105'
                                  }`}
                                  style={{ backgroundColor: swatchHex }}
                                />
                              );
                            })}
                          </div>
                        ))}
                      </div>

                      {/* Custom Picker & Hex Input */}
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <label className="flex items-center gap-2 text-xs font-medium text-gray-700">
                          <span>Custom Picker:</span>
                          <input
                            type="color"
                            value={effectivePreviewAccentHex}
                            onChange={(e) => handleSelectLoginAccentColor(e.target.value)}
                            className="w-10 h-8 p-0.5 border border-gray-300 rounded cursor-pointer bg-white"
                          />
                        </label>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-gray-700">Hex:</span>
                          <input
                            type="text"
                            value={loginAccentHexInput}
                            onChange={(e) => handleLoginAccentHexChange(e.target.value)}
                            placeholder={DEFAULT_PLATFORM_ACCENT_COLOR.toUpperCase()}
                            maxLength={7}
                            className="w-28 px-2.5 py-1.5 border border-gray-300 rounded-md font-mono text-xs uppercase bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-amber-700 font-medium">
                    {loginBgHasUnsavedChanges ? 'Ada perubahan latar & warna login yang belum disimpan.' : ''}
                  </p>
                  <button
                    type="button"
                    disabled={isSavingLoginBg || isUploadingLoginBg || isUploadingLoginLogo}
                    onClick={handleSaveLoginBackground}
                    className="px-5 py-2.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold disabled:opacity-50"
                  >
                    {isSavingLoginBg ? 'Menyimpan...' : 'Simpan Latar Login'}
                  </button>
                </div>
              </div>

              {/* Pratinjau Visual Layar Login dengan Shadow & Highlight Warna Real-time */}
              <div className="bg-white rounded-xl border border-gray-200 p-6 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-gray-400">Pratinjau Layar Login</p>
                    {loginBgForm.mode === 'random' && activeLoginBgs.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLoginBgPreviewIndex((n) => n + 1)}
                        className="text-[11px] font-semibold text-pink-600 hover:text-pink-700"
                      >
                        Acak Pratinjau
                      </button>
                    )}
                  </div>

                  <div className="relative rounded-xl overflow-hidden border border-slate-800 bg-[#0b0f17] min-h-[260px] flex flex-col p-3.5 text-white">
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_#1e293b_0%,_#0f172a_50%,_#090d14_100%)]"
                    />
                    {previewLoginBgItem && (
                      <>
                        <img
                          src={previewLoginBgItem.url}
                          alt="Pratinjau latar login"
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        {previewOverlayGradient && (
                          <div
                            className="absolute inset-0"
                            style={{ backgroundImage: previewOverlayGradient }}
                          />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-r from-black/55 via-black/25 to-black/70" />
                      </>
                    )}

                    {/* Mini Topbar Preview */}
                    <div className="relative z-10 flex items-center gap-2.5 pb-3">
                      {(() => {
                        const miniTopbarLogo = resolvePlatformTopbarLogoUrl({
                          ...brandingForm,
                          assets: brandingAssetsForm,
                          loginLogoUrl: loginLogoUrlForm,
                          loginTopbar: loginTopbarForm,
                        });
                        return (
                          <img
                            key={miniTopbarLogo}
                            src={miniTopbarLogo}
                            alt={brandingForm.platformName || 'Topbar Logo'}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              const img = e.currentTarget;
                              if (img.src !== previewLogoUrl) {
                                img.src = previewLogoUrl;
                              } else if (!img.src.endsWith('/logo-full.svg')) {
                                img.src = '/logo-full.svg';
                              }
                            }}
                            className="h-4 max-w-[70px] w-auto object-contain"
                          />
                        );
                      })()}
                      <div className="flex items-center gap-1.5 text-[8px] font-semibold text-white/85 truncate">
                        {loginTopbarForm.showMarketingLink && (
                          <span className="truncate">
                            {loginTopbarForm.marketingLinkLabel?.trim() ||
                              getPlatformMarketingDomain(domainsForm)}
                          </span>
                        )}
                        {loginTopbarForm.showMarketingLink && loginTopbarForm.showRegisterLink && (
                          <span className="text-white/35">|</span>
                        )}
                        {loginTopbarForm.showRegisterLink && (
                          <span>{loginTopbarForm.registerLinkLabel?.trim() || 'Daftar'}</span>
                        )}
                      </div>
                    </div>

                    {/* Mini Split-Screen Body Preview */}
                    <div className="relative z-10 flex-1 grid grid-cols-12 gap-2.5 items-center">
                      <div className="col-span-6 space-y-1.5 text-left">
                        <div className="text-lg font-extrabold leading-[0.95] tracking-tight text-white">
                          Welcome
                          <br />
                          Back
                        </div>
                        <p className="text-[7px] leading-relaxed text-white/80 line-clamp-3">
                          Aplikasi terintegrasi untuk alur order, produksi, dan laporan usaha percetakan.
                        </p>
                      </div>

                      <div className="col-span-6 space-y-1.5 text-center">
                        {brandingVisibility.showPlatformLogo && (() => {
                          const previewEffectiveLoginLogo = resolvePlatformLoginLogoUrl(
                            {
                              ...brandingForm,
                              assets: brandingAssetsForm,
                              loginLogoUrl: loginLogoUrlForm,
                            },
                            { hasBackgroundImage: true }
                          );
                          return (
                            <img
                              key={previewEffectiveLoginLogo}
                              src={previewEffectiveLoginLogo}
                              alt={brandingForm.platformName || 'Platform Logo'}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                const img = e.currentTarget;
                                if (img.src !== previewLogoUrl) {
                                  img.src = previewLogoUrl;
                                } else if (!img.src.endsWith('/logo-full.svg')) {
                                  img.src = '/logo-full.svg';
                                }
                              }}
                              className="h-5 max-w-[90px] w-auto mx-auto object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
                            />
                          );
                        })()}
                        <div className="space-y-0.5">
                          {brandingVisibility.showPlatformName && (
                            <div className="text-[9px] font-bold text-white truncate">
                              {brandingForm.platformName.trim() || 'NALAMEDIA'}
                            </div>
                          )}
                          {brandingVisibility.showPlatformSlogan && brandingForm.platformSlogan.trim() && (
                            <div className="text-[7px] text-white/80 truncate">
                              {brandingForm.platformSlogan.trim()}
                            </div>
                          )}
                        </div>
                        <div className="h-5 rounded bg-white/95 border border-white/20" />
                        <div className="grid grid-cols-2 gap-1">
                          <div
                            style={{
                              backgroundColor: activeAccentHex
                                ? `rgb(${previewAccentPalette['600']})`
                                : NALA_ORANGE_ACCENT_COLOR,
                              color: activeAccentHex && previewAccentIsLight ? '#0f172a' : '#ffffff',
                            }}
                            className="h-5 rounded text-[8px] font-semibold flex items-center justify-center"
                          >
                            Lanjutkan
                          </div>
                          <div className="h-5 rounded border border-white/35 bg-white/10 text-white text-[8px] font-semibold flex items-center justify-center">
                            Daftar Akun
                          </div>
                        </div>
                        {brandingVisibility.showSupportContact && brandingForm.supportContact?.trim() && (
                          <div className="pt-1 text-[7px] text-white/70 truncate">
                            Bantuan: {brandingForm.supportContact.trim()}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-gray-500 leading-relaxed">
                  {previewLoginBgItem
                    ? `Menampilkan "${previewLoginBgItem.label || 'Latar Kustom'}" · Shadow ${
                        currentOverlayOpacity === 0
                          ? '0% (cerah asli)'
                          : `${currentOverlayColor.toUpperCase()} (${currentOverlayOpacity}%)`
                      } · Tema ${effectivePreviewAccentHex.toUpperCase()}${activeAccentHex ? '' : ' (bawaan)'}.`
                    : `Tidak ada latar aktif (latar polos bawaan) · Tema ${effectivePreviewAccentHex.toUpperCase()}${
                        activeAccentHex ? '' : ' (bawaan)'
                      }.`}
                </p>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Tab Permintaan Ganti Password Owner (1x Approval) */}
      {activeTab === 'password_requests' && permissions.isOwnerSuperAdmin && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-gray-900">Permintaan Ganti Password Admin/Owner</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Setujui permintaan agar Admin/Owner toko mendapat izin 1 kali ganti password (otomatis terkunci kembali setelah digunakan atau setelah 24 jam).
              </p>
            </div>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 tabular-nums">
              {pendingPasswordRequestsCount} Menunggu Persetujuan
            </span>
          </div>

          {passwordRequestsMigrationMissing ? (
            <div className="p-5">
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900 space-y-1">
                <p className="font-bold">Tabel Permintaan Password Belum Dibuat</p>
                <p className="text-xs leading-relaxed">
                  Jalankan file migrasi <code className="bg-amber-100 px-1.5 py-0.5 rounded font-mono">supabase_stage3_07_password_requests.sql</code> di Supabase SQL Editor untuk mengaktifkan antrean persetujuan ganti password Admin/Owner.
                </p>
              </div>
            </div>
          ) : isLoadingPasswordRequests && passwordRequests.length === 0 ? (
            <div className="p-8 text-center text-sm text-gray-500">
              Memuat permintaan ganti password...
            </div>
          ) : passwordRequests.length === 0 ? (
            <div className="p-8 text-center text-sm text-gray-500">
              Belum ada permintaan ganti password dari Admin/Owner toko.
            </div>
          ) : (
            <div className={isLoadingPasswordRequests ? 'opacity-60 transition-opacity' : ''}>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                <thead className="bg-gray-50 text-xs font-semibold text-gray-600 uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Toko &amp; Owner</th>
                    <th className="px-4 py-3 text-left">Alasan / Catatan</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-left">Waktu</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {passwordRequests.map((reqItem) => {
                    const isBusyReq = busyPasswordReqId === reqItem.id;
                    const statusBadgeMap: Record<
                      PasswordChangeRequestItem['status'],
                      { label: string; cls: string }
                    > = {
                      pending: { label: 'Menunggu', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
                      approved: { label: 'Disetujui (Aktif)', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
                      used: { label: 'Sudah Digunakan', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
                      rejected: { label: 'Ditolak', cls: 'bg-red-50 text-red-700 border-red-200' },
                      expired: { label: 'Kedaluwarsa', cls: 'bg-gray-100 text-gray-600 border-gray-200' },
                    };
                    const badge = statusBadgeMap[reqItem.status] || statusBadgeMap.pending;

                    return (
                      <tr key={reqItem.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 align-top">
                          <p className="font-semibold text-gray-900">{reqItem.tenant_name}</p>
                          <p className="text-xs text-gray-600 mt-0.5">
                            {reqItem.user_name} · {reqItem.user_email}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-top text-xs text-gray-700 max-w-xs">
                          <p className="break-words">{reqItem.reason || <span className="text-gray-400 italic">Tanpa alasan tambahan</span>}</p>
                          {reqItem.review_notes && (
                            <p className="text-[11px] text-gray-500 mt-1">
                              Catatan Dev: {reqItem.review_notes}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top">
                          <span className={`inline-block px-2 py-0.5 text-xs font-semibold rounded border ${badge.cls}`}>
                            {badge.label}
                          </span>
                          {reqItem.status === 'approved' && reqItem.expires_at && (
                            <p className="text-[11px] text-emerald-700 mt-1">
                              Berlaku s/d {formatDateId(reqItem.expires_at)}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top text-xs text-gray-600 tabular-nums whitespace-nowrap">
                          <p>Diajukan: {formatDateId(reqItem.created_at)}</p>
                          {reqItem.used_at && <p className="text-blue-700 mt-0.5">Dipakai: {formatDateId(reqItem.used_at)}</p>}
                        </td>
                        <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                          {reqItem.status === 'pending' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusyReq}
                                onClick={() => void handleApprovePasswordRequest(reqItem)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                              >
                                {isBusyReq ? 'Memproses...' : 'Setujui (1x / 24 Jam)'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusyReq}
                                onClick={() => {
                                  setRejectPasswordReqModal(reqItem);
                                  setRejectPasswordReqNotes('');
                                }}
                                className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-semibold disabled:opacity-50"
                              >
                                Tolak
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-gray-400">
                              {reqItem.reviewed_by_email ? `Oleh ${reqItem.reviewed_by_email}` : 'Selesai'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>

              <div className="px-4 py-3 border-t border-gray-200 bg-gray-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <p className="text-xs text-gray-600 tabular-nums">
                  Menampilkan{' '}
                  <span className="font-semibold text-gray-900">
                    {(passwordRequestsPage - 1) * PASSWORD_REQUESTS_PAGE_SIZE + 1}–
                    {Math.min(
                      (passwordRequestsPage - 1) * PASSWORD_REQUESTS_PAGE_SIZE + passwordRequests.length,
                      passwordRequestsTotal
                    )}
                  </span>{' '}
                  dari <span className="font-semibold text-gray-900">{passwordRequestsTotal}</span> permintaan (default 10 terbaru per halaman)
                </p>
                <div className="[&>nav]:mt-0">
                  <Pagination
                    totalItems={passwordRequestsTotal}
                    itemsPerPage={PASSWORD_REQUESTS_PAGE_SIZE}
                    currentPage={passwordRequestsPage}
                    onPageChange={setPasswordRequestsPage}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal Konfirmasi Reset Password Owner (Acak Sementara) */}
      {resetOwnerConfirmTenant && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-gray-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <KeyIcon className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">Reset Password Admin/Owner?</h3>
                <p className="text-xs text-gray-600 mt-1 leading-relaxed">
                  Sistem akan membuat <strong>password acak sementara (12 karakter)</strong> untuk akun Owner{' '}
                  <strong>{resetOwnerConfirmTenant.name}</strong> ({resetOwnerConfirmTenant.ownerEmail || 'Owner'}).
                </p>
              </div>
            </div>
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-1">
              <p>• Password lama Owner akan langsung tidak berlaku.</p>
              <p>• Password acak hanya ditampilkan <strong>1 kali</strong> setelah dikonfirmasi.</p>
              <p>• Saat Owner masuk dengan password sementara ini, sistem akan <strong>mewajibkan ganti password baru sendiri</strong>.</p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isResettingOwnerPassword}
                onClick={() => setResetOwnerConfirmTenant(null)}
                className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isResettingOwnerPassword}
                onClick={() => void handleConfirmResetOwnerPassword()}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                {isResettingOwnerPassword ? 'Membuat Password...' : 'Ya, Generate Password Acak'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tolak Permintaan Ganti Password Owner */}
      {rejectPasswordReqModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-gray-200 max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-gray-900">Tolak Permintaan Ganti Password</h3>
            <p className="text-xs text-gray-600">
              Pemohon: <strong>{rejectPasswordReqModal.user_name}</strong> ({rejectPasswordReqModal.tenant_name}). Berikan alasan penolakan singkat agar terlihat jelas di panel Owner.
            </p>
            <form onSubmit={handleConfirmRejectPasswordRequest} className="space-y-4">
              <textarea
                rows={3}
                maxLength={300}
                value={rejectPasswordReqNotes}
                onChange={(e) => setRejectPasswordReqNotes(e.target.value)}
                placeholder="Contoh: Mohon konfirmasi identitas owner melalui WhatsApp resmi terlebih dahulu"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busyPasswordReqId === rejectPasswordReqModal.id}
                  onClick={() => setRejectPasswordReqModal(null)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busyPasswordReqId === rejectPasswordReqModal.id}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {busyPasswordReqId === rejectPasswordReqModal.id ? 'Menolak...' : 'Tolak Permintaan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tolak Bukti Transfer */}
      {rejectModalInvoice && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-gray-200 max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-gray-900">Tolak Bukti Pembayaran</h3>
            <p className="text-xs text-gray-600">
              Invoice <strong className="font-mono">{rejectModalInvoice.invoiceNumber}</strong> ({rejectModalInvoice.tenantName}). Berikan alasan jelas agar Owner dapat mengunggah bukti yang valid.
            </p>
            <form onSubmit={handleConfirmRejectInvoice} className="space-y-4">
              <textarea
                rows={3}
                required
                maxLength={500}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Contoh: Nominal transfer tidak sesuai atau mutasi belum masuk"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectModalInvoice(null)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busyInvoiceId === rejectModalInvoice.id}
                  className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-50"
                >
                  Tolak Bukti
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Edit Tenant */}
      {editingTenant && (() => {
        const overrideKeys = Object.keys(editForm.menuOverrides || {});
        const overrideCount = overrideKeys.length;
        const enabledOverrideCount = overrideKeys.filter(
          (k) => editForm.menuOverrides[k as MenuKey] === true
        ).length;
        const disabledOverrideCount = overrideKeys.filter(
          (k) => editForm.menuOverrides[k as MenuKey] === false
        ).length;

        return (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl border border-gray-200 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
              <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between shrink-0">
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-gray-900 truncate">Kelola Toko / Paket SaaS</h3>
                  <p className="text-xs text-gray-500 truncate mt-0.5">
                    {editingTenant.name} · Paket {getTestPlanMeta(editForm.plan).label}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingTenant(null)}
                  className="text-gray-400 hover:text-gray-600 text-xl font-bold px-2"
                  aria-label="Tutup modal"
                >
                  &times;
                </button>
              </div>

              {/* Sub-tab Navigasi Modal */}
              <div className="px-6 pt-3 border-b border-gray-200 bg-gray-50/70 flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditModalTab('profile')}
                  className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors -mb-px ${
                    editModalTab === 'profile'
                      ? 'border-pink-600 text-pink-700 bg-white rounded-t-lg'
                      : 'border-transparent text-gray-600 hover:text-gray-900'
                  }`}
                >
                  Profil &amp; Paket SaaS
                </button>
                <button
                  type="button"
                  onClick={() => setEditModalTab('menus')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors -mb-px ${
                    editModalTab === 'menus'
                      ? 'border-pink-600 text-pink-700 bg-white rounded-t-lg'
                      : 'border-transparent text-gray-600 hover:text-gray-900'
                  }`}
                >
                  <span>Akses Menu Tenant</span>
                  {overrideCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-bold tabular-nums">
                      {overrideCount}
                    </span>
                  )}
                </button>
              </div>

              <form onSubmit={handleSaveEditModal} className="flex flex-col flex-1 min-h-0">
                <div className="p-6 space-y-4 overflow-y-auto flex-1">
                  {editModalTab === 'profile' ? (
                    <>
                      {currentTenantId && editingTenant.id === currentTenantId && (
                        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-3 text-xs">
                          Ini adalah workspace yang sedang Anda gunakan. Jika diubah menjadi <strong>Suspended</strong>, menu operasional dikunci namun Billing, Ekspor Data, dan Developer SaaS tetap terbuka.
                        </div>
                      )}

                      <div>
                        <label className="block text-sm font-semibold text-gray-700 mb-1">Nama Toko</label>
                        <input
                          type="text"
                          required
                          maxLength={100}
                          value={editForm.name}
                          onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                        />
                      </div>

                      <div className="space-y-2">
                        <label className="block text-xs font-semibold text-gray-700">Pilih Cepat Paket Uji</label>
                        <div className="grid grid-cols-4 gap-2">
                          {TEST_PLAN_OPTIONS.map((opt) => {
                            const isSelected = editForm.plan === opt.code;
                            return (
                              <button
                                key={opt.code}
                                type="button"
                                onClick={() =>
                                  setEditForm((p) => ({
                                    ...p,
                                    plan: opt.code,
                                    status:
                                      p.status === 'suspended'
                                        ? 'suspended'
                                        : opt.code === 'trial'
                                          ? 'trial'
                                          : p.status === 'trial'
                                            ? 'active'
                                            : p.status,
                                  }))
                                }
                                className={`min-h-[36px] px-2 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                                  isSelected
                                    ? opt.activeClass
                                    : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[11px] text-gray-600 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 leading-relaxed">
                          <strong className="text-gray-800">Cakupan Menu {getTestPlanMeta(editForm.plan).label}:</strong>{' '}
                          {getTestPlanMeta(editForm.plan).accessSummary}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-1">Paket</label>
                          <select
                            value={editForm.plan}
                            onChange={(e) => {
                              const nextPlan = e.target.value;
                              setEditForm((p) => ({
                                ...p,
                                plan: nextPlan,
                                status:
                                  p.status === 'suspended'
                                    ? 'suspended'
                                    : nextPlan === 'trial'
                                      ? 'trial'
                                      : p.status === 'trial'
                                        ? 'active'
                                        : p.status,
                              }));
                            }}
                            className="w-full px-2.5 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                          >
                            <option value="trial">Trial</option>
                            <option value="basic">Basic</option>
                            <option value="pro">Pro</option>
                            <option value="enterprise">Enterprise</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-1">Status</label>
                          <select
                            value={editForm.status}
                            onChange={(e) => setEditForm((p) => ({ ...p, status: e.target.value }))}
                            className="w-full px-2.5 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                          >
                            <option value="trial">Trial</option>
                            <option value="active">Aktif</option>
                            <option value="past_due">Menunggu Bayar</option>
                            <option value="suspended">Suspended</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-1">Maks Akun</label>
                          <input
                            type="number"
                            min={1}
                            max={1000}
                            required
                            value={editForm.maxUsers}
                            onChange={(e) => setEditForm((p) => ({ ...p, maxUsers: e.target.value }))}
                            className="w-full px-2.5 py-2 text-sm border border-gray-300 rounded-lg tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-1">Maks Cabang</label>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            required
                            value={editForm.maxBranches}
                            onChange={(e) => setEditForm((p) => ({ ...p, maxBranches: e.target.value }))}
                            className="w-full px-2.5 py-2 text-sm border border-gray-300 rounded-lg tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-1">Akhir Masa Trial</label>
                          <input
                            type="date"
                            value={editForm.trialEndsAt}
                            onChange={(e) => setEditForm((p) => ({ ...p, trialEndsAt: e.target.value }))}
                            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-1">Akhir Periode Aktif</label>
                          <input
                            type="date"
                            value={editForm.currentPeriodEnd}
                            onChange={(e) => setEditForm((p) => ({ ...p, currentPeriodEnd: e.target.value }))}
                            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Catatan Audit (Opsional)</label>
                        <input
                          type="text"
                          maxLength={300}
                          value={editForm.reason}
                          onChange={(e) => setEditForm((p) => ({ ...p, reason: e.target.value }))}
                          placeholder="Alasan perubahan manual"
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-800">
                            Kontrol Menu Khusus Tenant (Paket {getTestPlanMeta(editForm.plan).label})
                          </p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            {overrideCount === 0
                              ? 'Semua menu mengikuti aturan bawaan paket.'
                              : `${overrideCount} menu kustom (${enabledOverrideCount} dibuka paksa, ${disabledOverrideCount} dinonaktifkan).`}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={overrideCount === 0}
                          onClick={() => setEditForm((p) => ({ ...p, menuOverrides: {} }))}
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                        >
                          Reset ke Default Paket
                        </button>
                      </div>

                      <div className="divide-y divide-gray-200 border border-gray-200 rounded-lg overflow-hidden">
                        {CONTROLLABLE_TENANT_MENUS.map((menu) => {
                          const isProtected = PROTECTED_TENANT_MENU_KEY_SET.has(menu.key);
                          const planDefaultAllowed = isMenuAllowedByPlanDefault(menu.key, editForm.plan);
                          const overrideVal = editForm.menuOverrides?.[menu.key];
                          const currentMode: 'default' | 'allow' | 'disable' =
                            overrideVal === true
                              ? 'allow'
                              : overrideVal === false && !isProtected
                                ? 'disable'
                                : 'default';

                          return (
                            <div
                              key={menu.key}
                              className="px-3.5 py-2.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-semibold text-gray-900">{menu.label}</span>
                                  <span
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                      planDefaultAllowed
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                        : 'bg-gray-100 text-gray-600 border border-gray-200'
                                    }`}
                                  >
                                    Bawaan: {planDefaultAllowed ? 'Aktif' : 'Terkunci'}
                                  </span>
                                  {isProtected && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                                      <LockClosedIcon className="h-2.5 w-2.5" />
                                      Dilindungi
                                    </span>
                                  )}
                                </div>
                                {menu.hint && (
                                  <p className="text-[11px] text-gray-500 mt-0.5">{menu.hint}</p>
                                )}
                              </div>

                              <div
                                className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 shrink-0 self-start sm:self-center"
                                role="group"
                                aria-label={`Akses menu ${menu.label}`}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleSetMenuOverrideMode(menu.key, 'default')}
                                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                                    currentMode === 'default'
                                      ? 'bg-white text-gray-900 shadow-sm border border-gray-200'
                                      : 'text-gray-600 hover:text-gray-900'
                                  }`}
                                >
                                  Ikuti Paket
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSetMenuOverrideMode(menu.key, 'allow')}
                                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                                    currentMode === 'allow'
                                      ? 'bg-emerald-600 text-white shadow-sm'
                                      : 'text-gray-600 hover:text-emerald-700'
                                  }`}
                                >
                                  Aktif
                                </button>
                                <button
                                  type="button"
                                  disabled={isProtected}
                                  title={
                                    isProtected
                                      ? 'Menu Pengaturan dilindungi agar tenant tidak terkunci dari profil & langganan'
                                      : `Nonaktifkan & sembunyikan menu ${menu.label}`
                                  }
                                  onClick={() => handleSetMenuOverrideMode(menu.key, 'disable')}
                                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                                    currentMode === 'disable'
                                      ? 'bg-red-600 text-white shadow-sm'
                                      : isProtected
                                        ? 'text-gray-300 cursor-not-allowed'
                                        : 'text-gray-600 hover:text-red-700'
                                  }`}
                                >
                                  Nonaktif
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <p className="text-[11px] text-gray-500 leading-relaxed">
                        <strong>Catatan:</strong> Menu berstatus <strong>Nonaktif</strong> disembunyikan total dari navigasi dan diblokir di route tanpa menghapus pengaturan role milik tenant. Mode Demo tetap terisolasi penuh.
                      </p>
                    </>
                  )}
                </div>

                <div className="px-6 py-4 border-t border-gray-200 bg-gray-50/70 flex items-center justify-between gap-3 shrink-0">
                  <span className="text-[11px] text-gray-500 hidden sm:inline">
                    Perubahan dicatat di Audit Log Super Admin.
                  </span>
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      onClick={() => setEditingTenant(null)}
                      className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingTenant}
                      className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-semibold hover:bg-pink-700 disabled:opacity-50"
                    >
                      {isSavingTenant ? 'Menyimpan...' : 'Simpan Perubahan'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
      {/* Modal Buat Tenant / Akun Trial Baru */}
      {showCreateTenantModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setShowCreateTenantModal(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl max-w-lg w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-gray-200 pb-3">
              <div>
                <h3 className="text-lg font-bold text-gray-900">Buat Tenant / Akun Trial Baru</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Buat workspace toko + akun Owner sekaligus setelah calon member menghubungi WhatsApp.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateTenantModal(false)}
                className="text-gray-400 hover:text-gray-700 text-xl leading-none"
                aria-label="Tutup modal buat tenant"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleCreateTenantSubmit} className="space-y-4" autoComplete="off">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Nama Usaha / Toko <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    placeholder="Contoh: Maju Jaya Print"
                    value={createTenantForm.storeName}
                    onChange={(e) => setCreateTenantForm((p) => ({ ...p, storeName: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Nama Pemilik / Admin <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    placeholder="Contoh: Budi"
                    value={createTenantForm.ownerName}
                    onChange={(e) => setCreateTenantForm((p) => ({ ...p, ownerName: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Email Login Owner <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="budi@majujayaprint.com"
                    value={createTenantForm.ownerEmail}
                    onChange={(e) => setCreateTenantForm((p) => ({ ...p, ownerEmail: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Password Awal <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    minLength={6}
                    maxLength={128}
                    placeholder="Minimal 6 karakter"
                    value={createTenantForm.ownerPassword}
                    onChange={(e) => setCreateTenantForm((p) => ({ ...p, ownerPassword: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-2.5 bg-gray-50 border border-gray-200 rounded-xl p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-gray-800">Preset Paket Uji Lintas Tier</span>
                  <button
                    type="button"
                    onClick={handleAutofillTestAccount}
                    className="px-2.5 py-1 rounded-md bg-white border border-pink-300 text-pink-700 hover:bg-pink-50 text-[11px] font-semibold"
                  >
                    Isi Cepat Data Akun Uji
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {TEST_PLAN_OPTIONS.map((opt) => {
                    const effectivePlan = permissions.isOwnerSuperAdmin ? createTenantForm.plan : 'trial';
                    const isSelected = effectivePlan === opt.code;
                    const isDisabled = !permissions.isOwnerSuperAdmin && opt.code !== 'trial';
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => handleApplyTestPreset(opt.code)}
                        className={`min-h-[34px] px-2 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                          isSelected
                            ? opt.activeClass
                            : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                        } disabled:opacity-40 disabled:cursor-not-allowed`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-gray-600 leading-relaxed">
                  <strong className="text-gray-800">
                    Akses Menu {getTestPlanMeta(permissions.isOwnerSuperAdmin ? createTenantForm.plan : 'trial').label}:
                  </strong>{' '}
                  {getTestPlanMeta(permissions.isOwnerSuperAdmin ? createTenantForm.plan : 'trial').accessSummary}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Paket Awal</label>
                  <select
                    value={permissions.isOwnerSuperAdmin ? createTenantForm.plan : 'trial'}
                    disabled={!permissions.isOwnerSuperAdmin}
                    onChange={(e) => {
                      const nextPlan = e.target.value;
                      setCreateTenantForm((p) => ({
                        ...p,
                        plan: nextPlan,
                        status: nextPlan === 'trial' ? 'trial' : 'active',
                        durationDays: nextPlan === 'trial' ? '1' : '30',
                      }));
                    }}
                    className="w-full px-2.5 min-h-[42px] text-sm border border-gray-300 rounded-lg bg-white disabled:bg-gray-100"
                  >
                    <option value="trial">Trial</option>
                    {permissions.isOwnerSuperAdmin && (
                      <>
                        <option value="basic">Basic</option>
                        <option value="pro">Pro</option>
                        <option value="enterprise">Enterprise</option>
                      </>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Status Awal</label>
                  <select
                    value={permissions.isOwnerSuperAdmin ? createTenantForm.status : 'trial'}
                    disabled={!permissions.isOwnerSuperAdmin}
                    onChange={(e) => setCreateTenantForm((p) => ({ ...p, status: e.target.value }))}
                    className="w-full px-2.5 min-h-[42px] text-sm border border-gray-300 rounded-lg bg-white disabled:bg-gray-100"
                  >
                    <option value="trial">Trial</option>
                    {permissions.isOwnerSuperAdmin && <option value="active">Aktif</option>}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Durasi (Hari){!permissions.isOwnerSuperAdmin ? ' (Maks 14)' : ''}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={permissions.isOwnerSuperAdmin ? 3650 : 14}
                    required
                    value={createTenantForm.durationDays}
                    onChange={(e) => setCreateTenantForm((p) => ({ ...p, durationDays: e.target.value }))}
                    className="w-full px-2.5 min-h-[42px] text-sm border border-gray-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>

              {!permissions.isOwnerSuperAdmin && (
                <p className="text-[11px] text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                  Peran Admin / Operator Support hanya dapat membuat akun Uji Coba (Trial) maksimal 14 hari.
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Catatan Audit</label>
                <input
                  type="text"
                  maxLength={300}
                  value={createTenantForm.reason}
                  onChange={(e) => setCreateTenantForm((p) => ({ ...p, reason: e.target.value }))}
                  className="w-full px-3 min-h-[42px] text-sm border border-gray-300 rounded-lg"
                />
              </div>

              <div className="pt-4 border-t border-gray-200 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateTenantModal(false)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isCreatingTenant}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-semibold hover:bg-pink-700 disabled:opacity-50"
                >
                  {isCreatingTenant ? 'Membuat Akun...' : 'Buat Tenant & Akun Owner'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Dialog Konfirmasi In-Frame untuk Seluruh Aksi Sensitif Portal Developer */}
      <DevConfirmDialog
        isOpen={Boolean(confirmDialog)}
        title={confirmDialog?.title || ''}
        description={confirmDialog?.description || ''}
        details={confirmDialog?.details || []}
        tone={confirmDialog?.tone || 'primary'}
        confirmLabel={confirmDialog?.confirmLabel || 'Ya, Lanjutkan'}
        isBusy={isConfirmDialogBusy}
        requireDoubleConfirm={Boolean(confirmDialog?.requireDoubleConfirm)}
        doubleConfirmLabel={confirmDialog?.doubleConfirmLabel}
        onCancel={() => {
          if (!isConfirmDialogBusy) setConfirmDialog(null);
        }}
        onConfirm={() => {
          if (!confirmDialog || isConfirmDialogBusy) return;
          const action = confirmDialog.onConfirm;
          setIsConfirmDialogBusy(true);
          void Promise.resolve(action()).finally(() => {
            setIsConfirmDialogBusy(false);
            setConfirmDialog(null);
          });
        }}
      />
      </div>
    </DevPortalNav>
  );
};

export default SuperAdminDashboard;
