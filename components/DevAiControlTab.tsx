import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ADDON_METADATA,
  ALL_ADDON_CODES,
  type AddonCode,
  type AddonLockReason,
  type EffectiveAddonAccess,
  type TenantAddonRecord,
} from '../shared/tenantAiTypes';
import { getPlatformOrderDomain } from '../shared/platformDomainConfig';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  LockClosedIcon,
  MagnifyingGlassIcon,
  PencilIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from './Icons';
import DevConfirmDialog, {
  type DevConfirmDetailItem,
  type DevConfirmTone,
} from './DevConfirmDialog';
import DevOnlineStoreTemplatesPanel from './DevOnlineStoreTemplatesPanel';

const AI_CONTROLS_SWR_TTL_MS = 30_000;
const FALLBACK_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const LEGACY_DEFAULT_MODEL = 'gemini-3.1-flash-lite';

type TenantAiAccessMode = 'plan_default' | 'custom_granted' | 'revoked';

type EffectiveAiLockReason =
  | 'GLOBAL_KILL_SWITCH'
  | 'TENANT_FORCE_DISABLED'
  | 'ACCESS_REVOKED'
  | 'CUSTOM_EXPIRED'
  | 'ENTERPRISE_REQUIRED'
  | AddonLockReason;

interface AvailableAiModelOption {
  id: string;
  label: string;
  tier: 'free_default' | 'standard' | 'premium' | 'custom';
}

interface BranchChatAiPlatformConfig {
  globalKillSwitch: boolean;
  globalKillSwitchReason: string;
  defaultModel: string;
  defaultDailyLimitPerBranch: number;
  availableModels: AvailableAiModelOption[];
}

interface TenantAiEntitlement {
  tenantId: string;
  accessMode: TenantAiAccessMode;
  forceDisabled: boolean;
  forceDisabledReason: string;
  modelOverride: string | null;
  dailyAiLimitOverride: number | null;
  customAgreementNote: string;
  customExpiresAt: string | null;
  updatedByEmail: string | null;
  updatedAt: string | null;
}

interface EffectiveAiAccessStatus {
  canUseInteractiveAi: boolean;
  accessSource: 'enterprise_plan' | 'custom_granted' | 'locked';
  lockReason: EffectiveAiLockReason;
  lockMessage: string;
  isForceDisabled: boolean;
  customExpiresAt: string | null;
  dailyLimit: number;
}

interface TenantOnlineOrderControl {
  tenantId: string;
  enabled: boolean;
  forceDisabled: boolean;
  forceDisabledReason: string;
  updatedByEmail: string | null;
  updatedAt: string | null;
}

interface EffectiveOnlineOrderAccess {
  canUseOnlineOrder: boolean;
  enabled: boolean;
  isForceDisabled: boolean;
  forceDisabledReason: string;
  lockReason: string | null;
  lockMessage: string;
}

interface TenantAddonOverviewEntry {
  record: TenantAddonRecord;
  effective: EffectiveAddonAccess;
}

interface TenantAddonManagementItem {
  tenantId: string;
  tenantName: string;
  plan: string;
  status: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  tenantExpiry: string | null;
  tenantActive: boolean;
  tenantRemainingDays: number | null;
  addons: Record<AddonCode, TenantAddonOverviewEntry>;
  entitlement: TenantAiEntitlement;
  effectiveAccess: EffectiveAiAccessStatus;
  onlineOrderControl: TenantOnlineOrderControl;
  onlineOrderAccess: EffectiveOnlineOrderAccess;
  effectiveModel: string;
  todayAiCalls: number;
  todayReminderCalls: number;
  aiEnabledBranches: number;
  reminderEnabledBranches: number;
}

interface DevAiControlTabProps {
  getAccessToken: () => Promise<string | null>;
  isActive?: boolean;
  refreshTrigger?: number;
  onControlsChanged?: () => void;
}

interface AddonEditorFormState {
  isEnabled: boolean;
  revokedByDeveloper: boolean;
  startsAt: string;
  expiresAt: string;
  activationReason: string;
  deactivationReason: string;
  agreementNote: string;
  modelOverride: string;
  dailyAiLimitOverride: string;
}

const DEFAULT_MODEL_PRESETS: AvailableAiModelOption[] = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (Default Hemat)', tier: 'free_default' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Flash (Standar Cepat)', tier: 'standard' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Pro (Pintar / Berbayar)', tier: 'premium' },
];

const PLAN_BADGE_META: Record<string, { label: string; className: string }> = {
  trial: { label: 'Trial', className: 'bg-blue-50 text-blue-700 border-blue-200' },
  basic: { label: 'Basic', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  pro: { label: 'Pro', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  enterprise: { label: 'Enterprise', className: 'bg-pink-50 text-pink-700 border-pink-200' },
};

const TENANT_STATUS_META: Record<string, { label: string; className: string }> = {
  trial: { label: 'Uji Coba', className: 'bg-blue-50 text-blue-700 border-blue-200' },
  active: { label: 'Aktif', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  past_due: { label: 'Lewat Tempo', className: 'bg-red-50 text-red-700 border-red-200' },
  suspended: { label: 'Disuspend', className: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const normalizeAiModelId = (raw?: string | null): string => {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.toLowerCase() === LEGACY_DEFAULT_MODEL) {
    return FALLBACK_DEFAULT_MODEL;
  }
  return trimmed;
};

const normalizeAiModelOverride = (raw?: string | null): string | null => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === LEGACY_DEFAULT_MODEL) {
    return FALLBACK_DEFAULT_MODEL;
  }
  return trimmed;
};

const normalizeAvailableModelsList = (
  models?: AvailableAiModelOption[] | null
): AvailableAiModelOption[] => {
  const map = new Map<string, AvailableAiModelOption>();
  for (const preset of DEFAULT_MODEL_PRESETS) {
    map.set(preset.id, preset);
  }
  for (const item of models || []) {
    if (!item?.id) continue;
    const id = normalizeAiModelId(item.id);
    if (id === FALLBACK_DEFAULT_MODEL) continue;
    const cleanLabel = String(item.label || id)
      .trim()
      .replace(/gemini\s*3\.1\s*flash\s*lite/gi, 'Gemini 3.5 Flash Lite');
    if (!map.has(id)) {
      map.set(id, {
        id,
        label: cleanLabel,
        tier: item.tier || 'custom',
      });
    }
  }
  return Array.from(map.values());
};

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
  const str = String(iso).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};

const buildFallbackAddonEntry = (
  tenantId: string,
  addonCode: AddonCode,
  tenantStatus: string,
  tenantExpiry: string | null,
  tenantActive: boolean
): TenantAddonOverviewEntry => ({
  record: {
    tenantId,
    addonCode,
    isEnabled: false,
    revokedByDeveloper: false,
    disabledByOwner: false,
    startsAt: null,
    expiresAt: null,
    activationReason: '',
    deactivationReason: '',
    agreementNote: '',
    activatedByEmail: null,
    updatedByEmail: null,
    createdAt: null,
    updatedAt: null,
  },
  effective: {
    addonCode,
    canAccess: false,
    isEnabled: false,
    revokedByDeveloper: false,
    disabledByOwner: false,
    tenantActive,
    tenantStatus,
    tenantExpiry,
    startsAt: null,
    expiresAt: null,
    effectiveExpiry: null,
    lockReason: tenantActive ? 'ADDON_DISABLED' : 'TENANT_INACTIVE',
    lockMessage: tenantActive
      ? `${ADDON_METADATA[addonCode].label} belum diaktifkan.`
      : 'Langganan toko sedang tidak aktif.',
    deactivationReason: '',
    agreementNote: '',
  },
});

const getAddonPillMeta = (
  entry: TenantAddonOverviewEntry
): { stateLabel: string; className: string; detail: string } => {
  const { effective, record } = entry;
  if (effective.canAccess) {
    return {
      stateLabel: 'Aktif',
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100',
      detail: effective.effectiveExpiry
        ? `s.d. ${formatDateId(effective.effectiveExpiry)}`
        : 'Mengikuti masa aktif tenant',
    };
  }

  switch (effective.lockReason) {
    case 'GLOBAL_KILL_SWITCH':
      return {
        stateLabel: 'Kill-Switch',
        className: 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100',
        detail: 'Global Kill-Switch AI aktif',
      };
    case 'REVOKED_BY_DEVELOPER':
      return {
        stateLabel: 'Dicabut',
        className: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100',
        detail: record.deactivationReason || 'Dicabut oleh Developer',
      };
    case 'TENANT_PAST_DUE':
    case 'TENANT_SUSPENDED':
    case 'TENANT_EXPIRED':
    case 'TENANT_INACTIVE':
      return {
        stateLabel: record.isEnabled ? 'Terkunci (Tenant)' : 'Nonaktif',
        className: record.isEnabled
          ? 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
          : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200',
        detail: effective.lockMessage || 'Langganan toko tidak aktif',
      };
    case 'ADDON_EXPIRED':
      return {
        stateLabel: 'Kedaluwarsa',
        className: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100',
        detail: record.expiresAt ? `Berakhir ${formatDateId(record.expiresAt)}` : 'Masa berlaku habis',
      };
    case 'ADDON_NOT_STARTED':
      return {
        stateLabel: 'Terjadwal',
        className: 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100',
        detail: record.startsAt ? `Mulai ${formatDateId(record.startsAt)}` : 'Belum mulai',
      };
    case 'DISABLED_BY_OWNER':
      return {
        stateLabel: 'Off (Owner)',
        className: 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200',
        detail: 'Dinonaktifkan sementara oleh Owner',
      };
    default:
      return {
        stateLabel: 'Nonaktif',
        className: 'bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-200',
        detail: 'Belum diaktifkan',
      };
  }
};

const buildFormFromTenantAddon = (
  item: TenantAddonManagementItem,
  addonCode: AddonCode
): AddonEditorFormState => {
  const entry = item.addons[addonCode];
  const rec = entry.record;
  return {
    isEnabled: Boolean(rec.isEnabled),
    revokedByDeveloper: Boolean(rec.revokedByDeveloper),
    startsAt: toDateInputValue(rec.startsAt),
    expiresAt: toDateInputValue(rec.expiresAt),
    activationReason: rec.activationReason || '',
    deactivationReason: rec.deactivationReason || '',
    agreementNote: rec.agreementNote || '',
    modelOverride: normalizeAiModelOverride(item.entitlement?.modelOverride) || '',
    dailyAiLimitOverride:
      item.entitlement?.dailyAiLimitOverride !== null &&
      item.entitlement?.dailyAiLimitOverride !== undefined
        ? String(item.entitlement.dailyAiLimitOverride)
        : '',
  };
};

const DevAiControlTab: React.FC<DevAiControlTabProps> = ({
  getAccessToken,
  isActive = true,
  refreshTrigger = 0,
  onControlsChanged,
}) => {
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [schemaNotReady, setSchemaNotReady] = useState(false);
  const [addonsSchemaNotReady, setAddonsSchemaNotReady] = useState(false);
  const [geminiKeyConfigured, setGeminiKeyConfigured] = useState(false);
  const [envDefaultModel, setEnvDefaultModel] = useState(FALLBACK_DEFAULT_MODEL);
  const [availableModels, setAvailableModels] = useState<AvailableAiModelOption[]>(DEFAULT_MODEL_PRESETS);

  const [platformConfig, setPlatformConfig] = useState<BranchChatAiPlatformConfig>({
    globalKillSwitch: false,
    globalKillSwitchReason: '',
    defaultModel: FALLBACK_DEFAULT_MODEL,
    defaultDailyLimitPerBranch: 150,
    availableModels: DEFAULT_MODEL_PRESETS,
  });

  const [platformForm, setPlatformForm] = useState({
    globalKillSwitch: false,
    globalKillSwitchReason: '',
    defaultModel: FALLBACK_DEFAULT_MODEL,
    defaultDailyLimitPerBranch: '150',
  });
  const [isSavingPlatform, setIsSavingPlatform] = useState(false);

  const [tenants, setTenants] = useState<TenantAddonManagementItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [addonFilter, setAddonFilter] = useState<
    | 'all'
    | 'ai_active'
    | 'online_order_active'
    | 'midtrans_active'
    | 'online_store_active'
    | 'revoked'
    | 'tenant_inactive'
  >('all');
  const [planFilter, setPlanFilter] = useState<'all' | 'enterprise' | 'pro' | 'basic' | 'trial'>('all');

  const [editingTenantId, setEditingTenantId] = useState<string | null>(null);
  const [selectedAddon, setSelectedAddon] = useState<AddonCode>('ai_assistant');
  const [addonForm, setAddonForm] = useState<AddonEditorFormState>({
    isEnabled: false,
    revokedByDeveloper: false,
    startsAt: '',
    expiresAt: '',
    activationReason: '',
    deactivationReason: '',
    agreementNote: '',
    modelOverride: '',
    dailyAiLimitOverride: '',
  });
  const [isSavingAddon, setIsSavingAddon] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    details: DevConfirmDetailItem[];
    tone: DevConfirmTone;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [isConfirmBusy, setIsConfirmBusy] = useState(false);

  const lastFetchedAtRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const prevActiveRef = useRef(isActive);
  const prevRefreshTriggerRef = useRef(refreshTrigger);

  const editingTenant = useMemo(
    () => (editingTenantId ? tenants.find((t) => t.tenantId === editingTenantId) || null : null),
    [editingTenantId, tenants]
  );

  const syncPlatformForm = useCallback((cfg: BranchChatAiPlatformConfig) => {
    const normalizedDefaultModel = normalizeAiModelId(cfg.defaultModel);
    const normalizedAvailableModels = normalizeAvailableModelsList(cfg.availableModels);
    const normalizedCfg: BranchChatAiPlatformConfig = {
      ...cfg,
      defaultModel: normalizedDefaultModel,
      availableModels: normalizedAvailableModels,
    };
    setPlatformConfig(normalizedCfg);
    setAvailableModels(normalizedAvailableModels);
    setPlatformForm({
      globalKillSwitch: Boolean(normalizedCfg.globalKillSwitch),
      globalKillSwitchReason: normalizedCfg.globalKillSwitchReason || '',
      defaultModel: normalizedDefaultModel,
      defaultDailyLimitPerBranch: String(normalizedCfg.defaultDailyLimitPerBranch ?? 150),
    });
  }, []);

  const loadAddonsOverview = useCallback(
    async (silent = false) => {
      if (silent) setIsRefreshing(true);
      else setIsLoading(true);
      setErrorMsg('');
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sesi login tidak ditemukan.');

        const res = await fetch('/api/super-admin/addons', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat Add-on Management (HTTP ${res.status}).`);
        }

        setSchemaNotReady(Boolean(json.schemaNotReady));
        setAddonsSchemaNotReady(Boolean(json.addonsSchemaNotReady));
        setGeminiKeyConfigured(Boolean(json.geminiKeyConfigured));
        setEnvDefaultModel(normalizeAiModelId(json.envDefaultModel));
        if (json.platformConfig) {
          syncPlatformForm(json.platformConfig as BranchChatAiPlatformConfig);
        }

        const normalizedTenants: TenantAddonManagementItem[] = Array.isArray(json.tenants)
          ? (json.tenants as Partial<TenantAddonManagementItem>[]).map((row) => {
              const tenantId = String(row.tenantId || '');
              const tenantStatus = String(row.status || 'trial');
              const tenantExpiry = row.tenantExpiry ?? null;
              const tenantActive = Boolean(row.tenantActive);
              const rawAddons = (row.addons || {}) as Partial<
                Record<AddonCode, TenantAddonOverviewEntry>
              >;

              const addons: Record<AddonCode, TenantAddonOverviewEntry> = {
                ai_assistant:
                  rawAddons.ai_assistant ||
                  buildFallbackAddonEntry(tenantId, 'ai_assistant', tenantStatus, tenantExpiry, tenantActive),
                online_order:
                  rawAddons.online_order ||
                  buildFallbackAddonEntry(tenantId, 'online_order', tenantStatus, tenantExpiry, tenantActive),
                midtrans_gateway:
                  rawAddons.midtrans_gateway ||
                  buildFallbackAddonEntry(tenantId, 'midtrans_gateway', tenantStatus, tenantExpiry, tenantActive),
                online_store:
                  rawAddons.online_store ||
                  buildFallbackAddonEntry(tenantId, 'online_store', tenantStatus, tenantExpiry, tenantActive),
              };

              return {
                tenantId,
                tenantName: String(row.tenantName || 'Tanpa Nama'),
                plan: String(row.plan || 'trial'),
                status: String(row.status || 'trial'),
                trialEndsAt: row.trialEndsAt ?? null,
                currentPeriodEnd: row.currentPeriodEnd ?? null,
                tenantExpiry,
                tenantActive,
                tenantRemainingDays:
                  typeof row.tenantRemainingDays === 'number' ? row.tenantRemainingDays : null,
                addons,
                entitlement: {
                  tenantId,
                  accessMode: row.entitlement?.accessMode || 'plan_default',
                  forceDisabled: Boolean(row.entitlement?.forceDisabled),
                  forceDisabledReason: String(row.entitlement?.forceDisabledReason || ''),
                  modelOverride: normalizeAiModelOverride(row.entitlement?.modelOverride),
                  dailyAiLimitOverride: row.entitlement?.dailyAiLimitOverride ?? null,
                  customAgreementNote: String(row.entitlement?.customAgreementNote || ''),
                  customExpiresAt: row.entitlement?.customExpiresAt ?? null,
                  updatedByEmail: row.entitlement?.updatedByEmail ?? null,
                  updatedAt: row.entitlement?.updatedAt ?? null,
                },
                effectiveAccess: row.effectiveAccess || {
                  canUseInteractiveAi: false,
                  accessSource: 'locked',
                  lockReason: 'ADDON_DISABLED',
                  lockMessage: '',
                  isForceDisabled: false,
                  customExpiresAt: null,
                  dailyLimit: 150,
                },
                onlineOrderControl: row.onlineOrderControl || {
                  tenantId,
                  enabled: false,
                  forceDisabled: false,
                  forceDisabledReason: '',
                  updatedByEmail: null,
                  updatedAt: null,
                },
                onlineOrderAccess: row.onlineOrderAccess || {
                  canUseOnlineOrder: false,
                  enabled: false,
                  isForceDisabled: false,
                  forceDisabledReason: '',
                  lockReason: 'NOT_ENABLED',
                  lockMessage: '',
                },
                effectiveModel: normalizeAiModelId(row.effectiveModel),
                todayAiCalls: Number(row.todayAiCalls || 0),
                todayReminderCalls: Number(row.todayReminderCalls || 0),
                aiEnabledBranches: Number(row.aiEnabledBranches || 0),
                reminderEnabledBranches: Number(row.reminderEnabledBranches || 0),
              };
            })
          : [];

        setTenants(normalizedTenants);
        lastFetchedAtRef.current = Date.now();
        hasLoadedOnceRef.current = true;
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal memuat Add-on Management pengembang.'
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [getAccessToken, syncPlatformForm]
  );

  useEffect(() => {
    void loadAddonsOverview(false);
  }, [loadAddonsOverview]);

  useEffect(() => {
    const wasActive = prevActiveRef.current;
    prevActiveRef.current = isActive;
    if (!wasActive && isActive && hasLoadedOnceRef.current) {
      if (Date.now() - lastFetchedAtRef.current >= AI_CONTROLS_SWR_TTL_MS) {
        void loadAddonsOverview(true);
      }
    }
  }, [isActive, loadAddonsOverview]);

  useEffect(() => {
    if (prevRefreshTriggerRef.current !== refreshTrigger) {
      prevRefreshTriggerRef.current = refreshTrigger;
      if (isActive && hasLoadedOnceRef.current) {
        void loadAddonsOverview(true);
      }
    }
  }, [refreshTrigger, isActive, loadAddonsOverview]);

  useEffect(() => {
    if (!editingTenantId || confirmState) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSavingAddon) {
        setEditingTenantId(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [editingTenantId, isSavingAddon, confirmState]);

  const modelPresetList = useMemo(
    () => normalizeAvailableModelsList(availableModels),
    [availableModels]
  );

  const summaryStats = useMemo(() => {
    let aiActiveCount = 0;
    let onlineOrderActiveCount = 0;
    let midtransActiveCount = 0;
    let onlineStoreActiveCount = 0;
    let totalCallsToday = 0;

    for (const t of tenants) {
      if (t.addons.ai_assistant.effective.canAccess) aiActiveCount += 1;
      if (t.addons.online_order.effective.canAccess) onlineOrderActiveCount += 1;
      if (t.addons.midtrans_gateway.effective.canAccess) midtransActiveCount += 1;
      if (t.addons.online_store.effective.canAccess) onlineStoreActiveCount += 1;
      totalCallsToday += Number(t.todayAiCalls || 0);
    }

    return {
      totalTenants: tenants.length,
      aiActiveCount,
      onlineOrderActiveCount,
      midtransActiveCount,
      onlineStoreActiveCount,
      totalCallsToday,
    };
  }, [tenants]);

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenants.filter((item) => {
      if (planFilter !== 'all' && (item.plan || '').toLowerCase() !== planFilter) {
        return false;
      }
      if (addonFilter === 'ai_active' && !item.addons.ai_assistant.effective.canAccess) return false;
      if (addonFilter === 'online_order_active' && !item.addons.online_order.effective.canAccess) {
        return false;
      }
      if (addonFilter === 'midtrans_active' && !item.addons.midtrans_gateway.effective.canAccess) {
        return false;
      }
      if (addonFilter === 'online_store_active' && !item.addons.online_store.effective.canAccess) {
        return false;
      }
      if (
        addonFilter === 'revoked' &&
        !ALL_ADDON_CODES.some((code) => item.addons[code].record.revokedByDeveloper)
      ) {
        return false;
      }
      if (addonFilter === 'tenant_inactive' && item.tenantActive) return false;

      if (q) {
        const hay = [
          item.tenantName,
          item.tenantId,
          item.plan,
          item.status,
          item.effectiveModel,
          ...ALL_ADDON_CODES.flatMap((code) => [
            item.addons[code].record.agreementNote,
            item.addons[code].record.activationReason,
            item.addons[code].record.deactivationReason,
          ]),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tenants, searchQuery, addonFilter, planFilter]);

  const executeSavePlatformConfig = async (modelId: string, parsedLimit: number) => {
    setIsSavingPlatform(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/addons/ai-platform', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          globalKillSwitch: platformForm.globalKillSwitch,
          globalKillSwitchReason: platformForm.globalKillSwitchReason.trim(),
          defaultModel: modelId,
          defaultDailyLimitPerBranch: Math.trunc(parsedLimit),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menyimpan pengaturan global AI (HTTP ${res.status}).`);
      }

      if (json.platformConfig) {
        syncPlatformForm(json.platformConfig as BranchChatAiPlatformConfig);
      }
      setSuccessMsg(
        platformForm.globalKillSwitch
          ? 'Global Kill-Switch AI diaktifkan. Seluruh Add-on AI Assistant sementara dikunci.'
          : 'Pengaturan platform AI global berhasil disimpan.'
      );
      await loadAddonsOverview(true);
      onControlsChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan platform AI.');
    } finally {
      setIsSavingPlatform(false);
    }
  };

  const handleSavePlatformConfig = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const modelId = normalizeAiModelId(platformForm.defaultModel);
    if (!modelId) {
      setErrorMsg('ID model AI default tidak boleh kosong.');
      return;
    }

    const parsedLimit = Number(platformForm.defaultDailyLimitPerBranch);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 0 || parsedLimit > 5000) {
      setErrorMsg('Batas panggilan AI harian default harus angka antara 0 sampai 5000.');
      return;
    }

    const limitInt = Math.trunc(parsedLimit);
    const killSwitchActive = platformForm.globalKillSwitch;

    setConfirmState({
      title: killSwitchActive
        ? 'Aktifkan Global Kill-Switch AI?'
        : 'Simpan Pengaturan Platform AI Global?',
      description: killSwitchActive
        ? 'Global Kill-Switch akan mengunci Add-on AI Assistant di seluruh tenant tanpa memengaruhi Online Order maupun Midtrans.'
        : 'Perubahan konfigurasi global AI akan langsung berlaku untuk tenant yang mengikuti pengaturan default platform.',
      details: [
        {
          label: 'Global Kill-Switch AI',
          value: killSwitchActive ? 'AKTIF (Semua AI Dikunci)' : 'Nonaktif (Normal)',
        },
        { label: 'Model AI Default', value: modelId },
        {
          label: 'Batas Harian / Cabang',
          value: limitInt > 0 ? `${limitInt} panggilan/hari` : 'Tanpa batas harian',
        },
      ],
      tone: killSwitchActive ? 'danger' : 'primary',
      confirmLabel: killSwitchActive ? 'Ya, Aktifkan & Simpan' : 'Ya, Simpan Pengaturan Global',
      onConfirm: () => executeSavePlatformConfig(modelId, limitInt),
    });
  };

  const openTenantAddonModal = (item: TenantAddonManagementItem, initialAddon: AddonCode = 'ai_assistant') => {
    setErrorMsg('');
    setSuccessMsg('');
    setEditingTenantId(item.tenantId);
    setSelectedAddon(initialAddon);
    setAddonForm(buildFormFromTenantAddon(item, initialAddon));
  };

  const handleSelectModalAddonTab = (addonCode: AddonCode) => {
    if (!editingTenant || isSavingAddon) return;
    setErrorMsg('');
    setSelectedAddon(addonCode);
    setAddonForm(buildFormFromTenantAddon(editingTenant, addonCode));
  };

  const tenantExpiryDateInput = editingTenant ? toDateInputValue(editingTenant.tenantExpiry) : '';

  const dateValidationError = useMemo(() => {
    if (!editingTenant) return '';
    if (addonForm.startsAt && addonForm.expiresAt && addonForm.startsAt > addonForm.expiresAt) {
      return 'Tanggal mulai Add-on tidak boleh melewati tanggal kedaluwarsa.';
    }
    if (addonForm.expiresAt && tenantExpiryDateInput && addonForm.expiresAt > tenantExpiryDateInput) {
      return `Masa berlaku Add-on (${formatDateId(addonForm.expiresAt)}) tidak boleh melebihi sisa masa aktif tenant (${formatDateId(editingTenant.tenantExpiry)}).`;
    }
    return '';
  }, [editingTenant, addonForm.startsAt, addonForm.expiresAt, tenantExpiryDateInput]);

  const executeSaveTenantAddon = async (
    targetTenant: TenantAddonManagementItem,
    addonCode: AddonCode,
    payload: Record<string, unknown>
  ) => {
    setIsSavingAddon(true);
    setErrorMsg('');
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(
        `/api/super-admin/addons/tenants/${encodeURIComponent(targetTenant.tenantId)}/${encodeURIComponent(addonCode)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          json?.error || `Gagal menyimpan pengaturan ${ADDON_METADATA[addonCode].label} (HTTP ${res.status}).`
        );
      }

      setTenants((prev) =>
        prev.map((row) => {
          if (row.tenantId !== targetTenant.tenantId) return row;
          const updatedAddons: Record<AddonCode, TenantAddonOverviewEntry> = {
            ...row.addons,
            [addonCode]: {
              record: json.record || row.addons[addonCode].record,
              effective: json.effective || row.addons[addonCode].effective,
            },
          };
          return {
            ...row,
            addons: updatedAddons,
            entitlement: json.entitlement
              ? {
                  ...json.entitlement,
                  modelOverride: normalizeAiModelOverride(json.entitlement.modelOverride),
                }
              : row.entitlement,
            effectiveAccess: json.effectiveAccess || row.effectiveAccess,
            effectiveModel: json.effectiveModel
              ? normalizeAiModelId(json.effectiveModel)
              : row.effectiveModel,
            onlineOrderControl: json.onlineOrderControl || row.onlineOrderControl,
            onlineOrderAccess: json.onlineOrderAccess || row.onlineOrderAccess,
          };
        })
      );

      if (json.record) {
        setAddonForm((prev) => ({
          ...prev,
          isEnabled: Boolean(json.record.isEnabled),
          revokedByDeveloper: Boolean(json.record.revokedByDeveloper),
          startsAt: toDateInputValue(json.record.startsAt),
          expiresAt: toDateInputValue(json.record.expiresAt),
          activationReason: String(json.record.activationReason || ''),
          deactivationReason: String(json.record.deactivationReason || ''),
          agreementNote: String(json.record.agreementNote || ''),
          modelOverride: json.entitlement
            ? normalizeAiModelOverride(json.entitlement.modelOverride) || ''
            : prev.modelOverride,
          dailyAiLimitOverride:
            json.entitlement &&
            json.entitlement.dailyAiLimitOverride !== null &&
            json.entitlement.dailyAiLimitOverride !== undefined
              ? String(json.entitlement.dailyAiLimitOverride)
              : json.entitlement
                ? ''
                : prev.dailyAiLimitOverride,
        }));
      }

      setSuccessMsg(
        `${ADDON_METADATA[addonCode].label} untuk "${targetTenant.tenantName}" berhasil diperbarui.`
      );
      onControlsChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan Add-on.');
    } finally {
      setIsSavingAddon(false);
    }
  };

  const handleSubmitAddonForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTenant) return;

    setErrorMsg('');
    setSuccessMsg('');

    if (addonsSchemaNotReady) {
      setErrorMsg(
        'Migrasi SQL Tahap 16 (supabase_stage3_16_addon_management_phase_a.sql) harus dijalankan terlebih dahulu.'
      );
      return;
    }

    if (dateValidationError) {
      setErrorMsg(dateValidationError);
      return;
    }

    if (addonForm.isEnabled && !addonForm.revokedByDeveloper && !editingTenant.tenantActive) {
      setErrorMsg(
        'Tidak dapat mengaktifkan Add-on karena langganan tenant sedang tidak aktif (past_due, suspended, atau kedaluwarsa).'
      );
      return;
    }

    let parsedLimit: number | null = null;
    let normalizedOverride: string | null = null;
    if (selectedAddon === 'ai_assistant') {
      const rawLimit = addonForm.dailyAiLimitOverride.trim();
      if (rawLimit !== '') {
        const n = Number(rawLimit);
        if (!Number.isFinite(n) || n < 0 || n > 5000) {
          setErrorMsg('Override batas harian AI harus kosong (ikuti default) atau angka 0–5000.');
          return;
        }
        parsedLimit = Math.trunc(n);
      }
      normalizedOverride = normalizeAiModelOverride(addonForm.modelOverride);
    }

    const payload: Record<string, unknown> = {
      isEnabled: addonForm.isEnabled,
      revokedByDeveloper: addonForm.revokedByDeveloper,
      startsAt: addonForm.startsAt.trim() || null,
      expiresAt: addonForm.expiresAt.trim() || null,
      activationReason: addonForm.activationReason.trim(),
      deactivationReason: addonForm.deactivationReason.trim(),
      agreementNote: addonForm.agreementNote.trim(),
      ...(selectedAddon === 'ai_assistant'
        ? {
            modelOverride: normalizedOverride,
            dailyAiLimitOverride: parsedLimit,
          }
        : {}),
    };

    const meta = ADDON_METADATA[selectedAddon];
    const isRestrictive = addonForm.revokedByDeveloper || !addonForm.isEnabled;
    const targetTenant = editingTenant;
    const addonCode = selectedAddon;

    const details: DevConfirmDetailItem[] = [
      { label: 'Toko', value: targetTenant.tenantName || targetTenant.tenantId },
      { label: 'Add-on', value: meta.label },
      {
        label: 'Status Aktivasi',
        value: addonForm.revokedByDeveloper
          ? 'Dicabut Paksa (Revoked)'
          : addonForm.isEnabled
            ? 'Aktif'
            : 'Nonaktif',
      },
      {
        label: 'Masa Berlaku Add-on',
        value: addonForm.expiresAt
          ? `s.d. ${formatDateId(addonForm.expiresAt)}`
          : targetTenant.tenantExpiry
            ? `Mengikuti Tenant (maks ${formatDateId(targetTenant.tenantExpiry)})`
            : 'Tanpa batas tanggal eksplisit',
      },
      ...(addonCode === 'ai_assistant'
        ? [
            {
              label: 'Model AI',
              value: normalizedOverride
                ? `${normalizedOverride} (Override)`
                : `${platformConfig.defaultModel} (Default)`,
            },
            {
              label: 'Kuota Harian AI',
              value:
                parsedLimit === null
                  ? `${platformConfig.defaultDailyLimitPerBranch} / cabang / hari (Default)`
                  : parsedLimit === 0
                    ? 'Tanpa batas harian (Custom)'
                    : `${parsedLimit} / cabang / hari (Custom)`,
            },
          ]
        : []),
    ];

    setConfirmState({
      title: `Simpan Pengaturan ${meta.label}?`,
      description: addonForm.revokedByDeveloper
        ? `Akses ${meta.label} untuk toko ini akan dicabut tanpa menghapus konfigurasi atau riwayat sebelumnya.`
        : `Perubahan status dan masa berlaku ${meta.label} akan langsung diterapkan ke toko ini.`,
      details,
      tone: isRestrictive ? 'danger' : 'primary',
      confirmLabel: `Ya, Simpan ${meta.shortLabel}`,
      onConfirm: () => executeSaveTenantAddon(targetTenant, addonCode, payload),
    });
  };

  const platformIsDirty =
    platformForm.globalKillSwitch !== platformConfig.globalKillSwitch ||
    platformForm.globalKillSwitchReason.trim() !== (platformConfig.globalKillSwitchReason || '').trim() ||
    platformForm.defaultModel.trim() !== (platformConfig.defaultModel || '').trim() ||
    platformForm.defaultDailyLimitPerBranch.trim() !==
      String(platformConfig.defaultDailyLimitPerBranch ?? 150);

  const selectedPlatformPreset = modelPresetList.some((m) => m.id === platformForm.defaultModel.trim())
    ? platformForm.defaultModel.trim()
    : '__custom__';

  const selectedTenantModelPreset =
    addonForm.modelOverride.trim() === ''
      ? ''
      : modelPresetList.some((m) => m.id === addonForm.modelOverride.trim())
        ? addonForm.modelOverride.trim()
        : '__custom__';

  return (
    <div className="space-y-6">
      {/* Migration Alerts */}
      {addonsSchemaNotReady && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3">
          <ExclamationTriangleIcon className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-900">
            <p className="font-semibold">Migrasi SQL Add-on Management (Tahap 16) belum dijalankan</p>
            <p className="text-xs text-amber-800 mt-1">
              Jalankan file{' '}
              <span className="font-mono font-semibold">
                supabase_stage3_16_addon_management_phase_a.sql
              </span>{' '}
              di Supabase SQL Editor agar tabel terpusat <span className="font-mono">tenant_addons</span> aktif
              dan dapat menyimpan aktivasi serta masa berlaku seluruh Add-on (AI Assistant, Online Order, Midtrans).
            </p>
          </div>
        </div>
      )}

      {schemaNotReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
          <ExclamationTriangleIcon className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-900">
            <p className="font-semibold">Migrasi SQL Asisten AI (Tahap 15) belum dijalankan</p>
            <p className="text-xs text-amber-800 mt-1">
              Jalankan file <span className="font-mono font-semibold">supabase_stage3_15_branch_chat_ai.sql</span> di
              Supabase SQL Editor agar konfigurasi model AI dan riwayat pemakaian harian tersimpan penuh.
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <ExclamationTriangleIcon className="h-5 w-5 text-red-600 shrink-0" />
            <span className="break-words">{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-xs font-semibold text-red-700 hover:underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircleIcon className="h-5 w-5 text-emerald-600 shrink-0" />
            <span className="break-words">{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg('')}
            className="text-xs font-semibold text-emerald-700 hover:underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* KPI Strip: Ringkasan 4 Add-on Management */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs font-medium text-gray-500">Status Global AI</p>
          <p
            className={`text-base font-bold mt-1 ${
              platformConfig.globalKillSwitch ? 'text-red-600' : 'text-emerald-700'
            }`}
          >
            {platformConfig.globalKillSwitch ? 'Kill-Switch Aktif' : 'Normal (Berjalan)'}
          </p>
          <p className="text-[11px] text-gray-500 mt-1">
            API Key:{' '}
            <span className={geminiKeyConfigured ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
              {geminiKeyConfigured ? 'Tersedia' : 'Belum Diatur'}
            </span>
          </p>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs font-medium text-gray-500">AI Assistant Aktif</p>
          <p className="text-2xl font-bold text-gray-900 mt-1 tabular-nums">
            {summaryStats.aiActiveCount}
            <span className="text-xs font-normal text-gray-400"> / {summaryStats.totalTenants}</span>
          </p>
          <p className="text-[11px] text-gray-500 mt-1">Chat Tim, Analis &amp; Harga</p>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs font-medium text-gray-500">Online Order (Parser)</p>
          <p className="text-2xl font-bold text-teal-700 mt-1 tabular-nums">
            {summaryStats.onlineOrderActiveCount}
            <span className="text-xs font-normal text-gray-400"> / {summaryStats.totalTenants}</span>
          </p>
          <p className="text-[11px] text-gray-500 mt-1">Parser teks menu Penjualan</p>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs font-medium text-gray-500">Midtrans Gateway</p>
          <p className="text-2xl font-bold text-indigo-700 mt-1 tabular-nums">
            {summaryStats.midtransActiveCount}
            <span className="text-xs font-normal text-gray-400"> / {summaryStats.totalTenants}</span>
          </p>
          <p className="text-[11px] text-gray-500 mt-1">Pembayaran online toko</p>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs font-medium text-gray-500">Online Store (Publik)</p>
          <p className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
            {summaryStats.onlineStoreActiveCount}
            <span className="text-xs font-normal text-gray-400"> / {summaryStats.totalTenants}</span>
          </p>
          <p className="text-[11px] text-gray-500 mt-1">{getPlatformOrderDomain()}</p>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs font-medium text-gray-500">Panggilan AI Hari Ini</p>
          <p className="text-2xl font-bold text-pink-600 mt-1 tabular-nums">
            {summaryStats.totalCallsToday}
          </p>
          <p className="text-[11px] text-gray-500 mt-1 font-mono truncate" title={platformConfig.defaultModel}>
            {platformConfig.defaultModel}
          </p>
        </div>
      </div>

      {/* PANEL 1: KONTROL PLATFORM AI GLOBAL */}
      <form
        onSubmit={handleSavePlatformConfig}
        className="bg-white rounded-xl border border-gray-200 overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-4 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
              <ShieldCheckIcon className="h-5 w-5 text-pink-600 shrink-0" />
              <span>Kontrol Platform AI Global</span>
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Mengatur sakelar darurat global khusus AI Assistant, model AI default, dan kuota panggilan harian default per cabang.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAddonsOverview(true)}
              disabled={isLoading || isRefreshing}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 whitespace-nowrap"
            >
              <ArrowPathIcon className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-pink-600' : ''}`} />
              <span>Muat Ulang</span>
            </button>
            <button
              type="submit"
              disabled={isSavingPlatform || isLoading}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:opacity-50 whitespace-nowrap transition-colors"
            >
              {isSavingPlatform ? 'Menyimpan...' : 'Simpan Pengaturan Global'}
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-5">
          <div
            className={`rounded-xl border p-4 transition-colors ${
              platformForm.globalKillSwitch
                ? 'bg-red-50/70 border-red-200'
                : 'bg-slate-50 border-gray-200'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-gray-900">Global Kill-Switch (Matikan Paksa Seluruh AI)</p>
                <p className="text-xs text-gray-600 mt-0.5">
                  Hanya memengaruhi Add-on AI Assistant di seluruh tenant. Add-on Online Order dan Midtrans Gateway tetap berjalan independen.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={platformForm.globalKillSwitch}
                onClick={() =>
                  setPlatformForm((prev) => ({
                    ...prev,
                    globalKillSwitch: !prev.globalKillSwitch,
                  }))
                }
                className={`inline-flex items-center gap-2.5 min-h-[40px] px-3.5 py-2 rounded-lg border text-xs font-bold shrink-0 whitespace-nowrap transition-colors ${
                  platformForm.globalKillSwitch
                    ? 'bg-red-600 text-white border-red-700 hover:bg-red-700'
                    : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                }`}
              >
                <span
                  className={`inline-block w-8 h-4 rounded-full relative transition-colors ${
                    platformForm.globalKillSwitch ? 'bg-white/30' : 'bg-gray-300'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${
                      platformForm.globalKillSwitch ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </span>
                <span>{platformForm.globalKillSwitch ? 'AKTIF (Semua AI Dikunci)' : 'NONAKTIF (Normal)'}</span>
              </button>
            </div>

            <div className="mt-3">
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Alasan / Pesan Global Kill-Switch (tampil ke tenant saat aktif)
              </label>
              <input
                type="text"
                maxLength={240}
                value={platformForm.globalKillSwitchReason}
                onChange={(e) =>
                  setPlatformForm((prev) => ({
                    ...prev,
                    globalKillSwitchReason: e.target.value,
                  }))
                }
                placeholder="Contoh: Pemeliharaan layanan AI sementara oleh tim pengembang."
                className="w-full min-h-[40px] px-3 py-2 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-pink-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Preset Model AI Default
              </label>
              <select
                value={selectedPlatformPreset}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val !== '__custom__') {
                    setPlatformForm((prev) => ({ ...prev, defaultModel: val }));
                  }
                }}
                className="w-full min-h-[40px] px-3 py-2 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-pink-500"
              >
                {modelPresetList.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                <option value="__custom__">Model Kustom (Ketik ID Manual)</option>
              </select>
              <p className="text-[11px] text-gray-500 mt-1">
                Env fallback: <span className="font-mono">{envDefaultModel}</span>
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                ID Model AI Default Aktif
              </label>
              <input
                type="text"
                value={platformForm.defaultModel}
                onChange={(e) =>
                  setPlatformForm((prev) => ({ ...prev, defaultModel: e.target.value }))
                }
                placeholder={FALLBACK_DEFAULT_MODEL}
                className="w-full min-h-[40px] px-3 py-2 text-sm font-mono bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-pink-500"
                required
              />
              <p className="text-[11px] text-gray-500 mt-1">
                Default awal: <span className="font-mono">{FALLBACK_DEFAULT_MODEL}</span>
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Batas Panggilan AI Harian Default / Cabang
              </label>
              <input
                type="number"
                min={0}
                max={5000}
                step={1}
                value={platformForm.defaultDailyLimitPerBranch}
                onChange={(e) =>
                  setPlatformForm((prev) => ({
                    ...prev,
                    defaultDailyLimitPerBranch: e.target.value,
                  }))
                }
                className="w-full min-h-[40px] px-3 py-2 text-sm tabular-nums bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-pink-500"
                required
              />
              <p className="text-[11px] text-gray-500 mt-1">
                Isi <span className="font-mono font-semibold">0</span> jika tanpa batas harian (maks 5000).
              </p>
            </div>
          </div>

          {platformIsDirty && (
            <p className="text-xs font-medium text-amber-700">
              Ada perubahan pada konfigurasi global AI yang belum disimpan.
            </p>
          )}
        </div>
      </form>

      {/* PANEL 2: ADD-ON MANAGEMENT PER TENANT */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-gray-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <SparklesIcon className="h-5 w-5 text-pink-600 shrink-0" />
                <span>Add-on Management per Tenant</span>
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Aktivasi manual &amp; masa berlaku 4 Add-on (AI Assistant, Online Order Parser, Midtrans Gateway, Online Store Publik). Masa aktif Add-on wajib &le; masa aktif tenant dan terkunci otomatis saat tenant past_due/suspended/expired.
              </p>
            </div>
            <p className="text-xs text-gray-500 tabular-nums">
              Menampilkan <span className="font-semibold text-gray-900">{filteredTenants.length}</span> dari{' '}
              <span className="font-semibold text-gray-900">{tenants.length}</span> tenant
            </p>
          </div>

          <div className="flex flex-col md:flex-row gap-2.5">
            <div className="relative flex-1 min-w-0">
              <MagnifyingGlassIcon className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama toko, ID tenant, model AI, atau catatan perjanjian..."
                className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-pink-500"
              />
            </div>

            <div className="flex flex-wrap gap-2 shrink-0">
              <select
                value={addonFilter}
                onChange={(e) =>
                  setAddonFilter(
                    e.target.value as
                      | 'all'
                      | 'ai_active'
                      | 'online_order_active'
                      | 'midtrans_active'
                      | 'online_store_active'
                      | 'revoked'
                      | 'tenant_inactive'
                  )
                }
                aria-label="Filter status Add-on"
                className="min-h-[40px] px-3 py-2 text-xs font-semibold bg-white border border-gray-300 rounded-lg text-gray-700 focus:outline-none focus:ring-2 focus:ring-pink-500"
              >
                <option value="all">Semua Status Add-on</option>
                <option value="ai_active">AI Assistant Aktif</option>
                <option value="online_order_active">Online Order (Parser) Aktif</option>
                <option value="midtrans_active">Midtrans Aktif</option>
                <option value="online_store_active">Online Store (Publik) Aktif</option>
                <option value="revoked">Ada Add-on Dicabut</option>
                <option value="tenant_inactive">Langganan Tidak Aktif</option>
              </select>

              <select
                value={planFilter}
                onChange={(e) =>
                  setPlanFilter(e.target.value as 'all' | 'enterprise' | 'pro' | 'basic' | 'trial')
                }
                aria-label="Filter paket tenant"
                className="min-h-[40px] px-3 py-2 text-xs font-semibold bg-white border border-gray-300 rounded-lg text-gray-700 focus:outline-none focus:ring-2 focus:ring-pink-500"
              >
                <option value="all">Semua Paket</option>
                <option value="enterprise">Enterprise</option>
                <option value="pro">Pro</option>
                <option value="basic">Basic</option>
                <option value="trial">Trial</option>
              </select>
            </div>
          </div>
        </div>

        {isLoading ? (
          <div className="p-10 text-center text-sm text-gray-500">Memuat daftar Add-on tenant...</div>
        ) : filteredTenants.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-gray-700">Tidak ada tenant yang cocok dengan filter.</p>
            {(searchQuery || addonFilter !== 'all' || planFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setAddonFilter('all');
                  setPlanFilter('all');
                }}
                className="text-xs font-semibold text-pink-600 hover:underline"
              >
                Reset Filter
              </button>
            )}
          </div>
        ) : (
          <div className={isRefreshing ? 'opacity-65 transition-opacity' : ''}>
            {/* Mobile & Tablet Cards (< lg) */}
            <div className="divide-y divide-gray-200 lg:hidden">
              {filteredTenants.map((item) => {
                const planBadge = PLAN_BADGE_META[(item.plan || '').toLowerCase()] || {
                  label: item.plan || 'Trial',
                  className: 'bg-gray-100 text-gray-700 border-gray-200',
                };
                const statusMeta = TENANT_STATUS_META[(item.status || '').toLowerCase()] || {
                  label: item.status || '-',
                  className: 'bg-gray-100 text-gray-700 border-gray-200',
                };

                return (
                  <div key={item.tenantId} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 truncate">{item.tenantName}</p>
                        <p className="text-[11px] text-gray-500 mt-0.5">
                          <span className="font-mono">{item.tenantId.slice(0, 8)}...</span> · Masa aktif:{' '}
                          <span className={item.tenantActive ? 'text-gray-700 font-medium' : 'text-red-600 font-semibold'}>
                            {item.tenantExpiry ? formatDateId(item.tenantExpiry) : 'Belum diatur'}
                          </span>
                          {item.tenantRemainingDays !== null && (
                            <span className="ml-1">
                              ({item.tenantRemainingDays > 0 ? `${item.tenantRemainingDays} hr` : 'Habis'})
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${planBadge.className}`}
                        >
                          {planBadge.label}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${statusMeta.className}`}
                        >
                          {statusMeta.label}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {ALL_ADDON_CODES.map((code) => {
                        const entry = item.addons[code];
                        const pill = getAddonPillMeta(entry);
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => openTenantAddonModal(item, code)}
                            className={`text-left rounded-lg border px-2.5 py-2 transition-colors ${pill.className}`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[11px] font-bold">{ADDON_METADATA[code].shortLabel}</span>
                              <span className="text-[10px] font-semibold">{pill.stateLabel}</span>
                            </div>
                            <p className="text-[10px] opacity-85 truncate mt-0.5">{pill.detail}</p>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs text-gray-600 bg-gray-50 rounded-lg px-3 py-2 border border-gray-100 tabular-nums">
                      <span className="truncate font-mono">{item.effectiveModel}</span>
                      <span className="shrink-0">
                        {item.todayAiCalls} AI · {item.todayReminderCalls} pengingat
                      </span>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => openTenantAddonModal(item, 'ai_assistant')}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg bg-pink-600 text-white hover:bg-pink-700"
                      >
                        <PencilIcon className="h-3.5 w-3.5" />
                        <span>Kelola Add-on</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>= lg) */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-sm">
                <thead className="bg-gray-50 text-xs font-semibold text-gray-600 uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Toko &amp; Masa Aktif</th>
                    <th className="px-4 py-3 text-left">Status Add-on (Klik untuk Atur)</th>
                    <th className="px-4 py-3 text-left">Model &amp; Kuota AI</th>
                    <th className="px-4 py-3 text-left">Pemakaian Hari Ini</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {filteredTenants.map((item) => {
                    const planBadge = PLAN_BADGE_META[(item.plan || '').toLowerCase()] || {
                      label: item.plan || 'Trial',
                      className: 'bg-gray-100 text-gray-700 border-gray-200',
                    };
                    const statusMeta = TENANT_STATUS_META[(item.status || '').toLowerCase()] || {
                      label: item.status || '-',
                      className: 'bg-gray-100 text-gray-700 border-gray-200',
                    };

                    return (
                      <tr key={item.tenantId} className="hover:bg-gray-50">
                        <td className="px-4 py-3 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-gray-900">{item.tenantName}</p>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${planBadge.className}`}
                            >
                              {planBadge.label}
                            </span>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${statusMeta.className}`}
                            >
                              {statusMeta.label}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-500 mt-1 tabular-nums">
                            <span className="font-mono">{item.tenantId.slice(0, 8)}...</span> · Berlaku s.d.{' '}
                            <span className={item.tenantActive ? 'font-medium text-gray-700' : 'font-semibold text-red-600'}>
                              {item.tenantExpiry ? formatDateId(item.tenantExpiry) : 'Belum diatur'}
                            </span>
                            {item.tenantRemainingDays !== null && (
                              <span
                                className={`ml-1 ${
                                  item.tenantRemainingDays <= 3 ? 'text-red-600 font-semibold' : 'text-gray-500'
                                }`}
                              >
                                ({item.tenantRemainingDays > 0 ? `sisa ${item.tenantRemainingDays} hr` : 'habis'})
                              </span>
                            )}
                          </p>
                        </td>

                        <td className="px-4 py-3 align-top">
                          <div className="flex flex-wrap gap-1.5">
                            {ALL_ADDON_CODES.map((code) => {
                              const entry = item.addons[code];
                              const pill = getAddonPillMeta(entry);
                              return (
                                <button
                                  key={code}
                                  type="button"
                                  onClick={() => openTenantAddonModal(item, code)}
                                  title={`${ADDON_METADATA[code].label}: ${pill.detail}`}
                                  className={`inline-flex flex-col items-start px-2.5 py-1 rounded-lg border text-left transition-colors ${pill.className}`}
                                >
                                  <span className="text-[11px] font-bold leading-tight whitespace-nowrap">
                                    {ADDON_METADATA[code].shortLabel}: {pill.stateLabel}
                                  </span>
                                  <span className="text-[10px] opacity-80 leading-tight max-w-[155px] truncate">
                                    {pill.detail}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </td>

                        <td className="px-4 py-3 align-top text-xs tabular-nums">
                          <p className="font-mono font-semibold text-gray-900">
                            {item.effectiveModel}
                            {item.entitlement.modelOverride && (
                              <span className="ml-1.5 font-sans text-[10px] font-semibold text-indigo-700">
                                (Override)
                              </span>
                            )}
                          </p>
                          <p className="text-gray-600 mt-0.5">
                            Batas:{' '}
                            {item.effectiveAccess.dailyLimit > 0
                              ? `${item.effectiveAccess.dailyLimit} / cabang / hari`
                              : 'Tanpa batas'}
                            {item.entitlement.dailyAiLimitOverride !== null && (
                              <span className="ml-1 text-[10px] font-semibold text-indigo-700">(Custom)</span>
                            )}
                          </p>
                        </td>

                        <td className="px-4 py-3 align-top text-xs text-gray-700 tabular-nums">
                          <p className="font-semibold text-gray-900">
                            {item.todayAiCalls} panggilan AI · {item.todayReminderCalls} pengingat
                          </p>
                          <p className="text-gray-500 mt-0.5">
                            {item.aiEnabledBranches} cabang AI aktif · {item.reminderEnabledBranches} cabang pengingat
                          </p>
                        </td>

                        <td className="px-4 py-3 align-top text-right">
                          <button
                            type="button"
                            onClick={() => openTenantAddonModal(item, 'ai_assistant')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-pink-600 text-white hover:bg-pink-700 whitespace-nowrap transition-colors"
                          >
                            <PencilIcon className="h-3.5 w-3.5" />
                            <span>Kelola Add-on</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* PANEL 3: KATALOG TEMPLATE RESMI & PANTAUAN ONLINE STORE */}
      <DevOnlineStoreTemplatesPanel getAccessToken={getAccessToken} isActive={isActive} />

      {/* MODAL ADD-ON MANAGEMENT PER TENANT */}
      {editingTenant && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dev-addon-tenant-modal-title"
          onClick={() => {
            if (!isSavingAddon) setEditingTenantId(null);
          }}
        >
          <div
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-gray-200 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 id="dev-addon-tenant-modal-title" className="text-base font-bold text-gray-900 truncate">
                  Add-on Management · {editingTenant.tenantName}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
                  Paket:{' '}
                  <span className="font-semibold text-gray-800 uppercase">{editingTenant.plan}</span> · Status:{' '}
                  <span
                    className={`font-semibold ${
                      editingTenant.tenantActive ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {TENANT_STATUS_META[(editingTenant.status || '').toLowerCase()]?.label ||
                      editingTenant.status}
                  </span>{' '}
                  · Masa Aktif Tenant:{' '}
                  <span className="font-semibold text-gray-800">
                    {editingTenant.tenantExpiry ? formatDateId(editingTenant.tenantExpiry) : 'Belum diatur'}
                  </span>
                  {editingTenant.tenantRemainingDays !== null && (
                    <span>
                      {' '}
                      ({editingTenant.tenantRemainingDays > 0
                        ? `sisa ${editingTenant.tenantRemainingDays} hari`
                        : 'sudah berakhir'})
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingAddon}
                onClick={() => setEditingTenantId(null)}
                className="min-h-[36px] min-w-[36px] rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800 flex items-center justify-center"
                aria-label="Tutup modal"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleSubmitAddonForm} className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Tenant Inactive Lock Banner */}
              {!editingTenant.tenantActive && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 flex items-start gap-2.5">
                  <LockClosedIcon className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Langganan Tenant Sedang Tidak Aktif</p>
                    <p className="mt-0.5">
                      Sesuai aturan ketat masa aktif, seluruh Add-on otomatis terkunci saat tenant berstatus{' '}
                      <span className="font-mono font-semibold">{editingTenant.status}</span> atau melewati batas
                      langganan. Aktivasi Add-on baru diblokir hingga langganan tenant kembali aktif.
                    </p>
                  </div>
                </div>
              )}

              {/* 3-Addon Segmented Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {ALL_ADDON_CODES.map((code) => {
                  const meta = ADDON_METADATA[code];
                  const entry = editingTenant.addons[code];
                  const pill = getAddonPillMeta(entry);
                  const isSelected = selectedAddon === code;

                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => handleSelectModalAddonTab(code)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        isSelected
                          ? 'bg-pink-50 border-pink-400 ring-1 ring-pink-300'
                          : 'bg-white border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-gray-900">{meta.shortLabel}</p>
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold ${pill.className}`}
                        >
                          {pill.stateLabel}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 mt-1 line-clamp-2 leading-snug">
                        {meta.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Phase B info banner when viewing Midtrans */}
              {selectedAddon === 'midtrans_gateway' && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-900">
                  <p className="font-semibold">Fase A · Aktivasi &amp; Masa Berlaku Add-on Midtrans</p>
                  <p className="mt-0.5 text-indigo-800">
                    Panel ini mengontrol hak akses dan masa berlaku Midtrans Payment Gateway milik toko. Kredensial
                    Merchant/Client/Server Key per tenant (khusus Owner) akan ditambahkan pada Fase B.
                  </p>
                </div>
              )}

              {/* Current Effective Access Readout */}
              {(() => {
                const currentEntry = editingTenant.addons[selectedAddon];
                const currentEff = currentEntry.effective;
                return (
                  <div
                    className={`rounded-xl border px-4 py-3 text-xs ${
                      currentEff.canAccess
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                        : 'bg-slate-50 border-gray-200 text-gray-700'
                    }`}
                  >
                    <p className="font-semibold">
                      Status Efektif Saat Ini:{' '}
                      {currentEff.canAccess ? 'AKTIF & DAPAT DIGUNAKAN' : 'TERKUNCI / NONAKTIF'}
                    </p>
                    <p className="mt-0.5">
                      {currentEff.canAccess
                        ? currentEff.effectiveExpiry
                          ? `Berlaku hingga ${formatDateId(currentEff.effectiveExpiry)} (dibatasi masa aktif tenant).`
                          : 'Aktif selama langganan tenant tetap aktif.'
                        : currentEff.lockMessage || 'Add-on belum diaktifkan.'}
                    </p>
                  </div>
                );
              })()}

              {/* Switches: Status Aktivasi & Revoke Developer */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div
                  className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                    addonForm.isEnabled
                      ? 'bg-emerald-50/60 border-emerald-200'
                      : 'bg-gray-50 border-gray-200'
                  }`}
                >
                  <div>
                    <p className="text-xs font-bold text-gray-900">Status Add-on</p>
                    <p className="text-[11px] text-gray-600 mt-0.5">
                      {addonForm.isEnabled ? 'Diaktifkan oleh Developer' : 'Nonaktif (default)'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={addonForm.isEnabled}
                    disabled={!addonForm.isEnabled && !editingTenant.tenantActive}
                    onClick={() =>
                      setAddonForm((prev) => ({
                        ...prev,
                        isEnabled: !prev.isEnabled,
                        ...(prev.isEnabled ? {} : { revokedByDeveloper: false }),
                      }))
                    }
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-bold shrink-0 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                      addonForm.isEnabled
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                    }`}
                  >
                    {addonForm.isEnabled ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>

                <div
                  className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                    addonForm.revokedByDeveloper
                      ? 'bg-rose-50/70 border-rose-200'
                      : 'bg-gray-50 border-gray-200'
                  }`}
                >
                  <div>
                    <p className="text-xs font-bold text-gray-900 flex items-center gap-1">
                      <LockClosedIcon className="h-3.5 w-3.5 text-rose-600" />
                      <span>Cabut Akses (Revoke)</span>
                    </p>
                    <p className="text-[11px] text-gray-600 mt-0.5">
                      Kunci paksa tanpa menghapus data/riwayat.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={addonForm.revokedByDeveloper}
                    onClick={() =>
                      setAddonForm((prev) => ({
                        ...prev,
                        revokedByDeveloper: !prev.revokedByDeveloper,
                      }))
                    }
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-bold shrink-0 transition-colors ${
                      addonForm.revokedByDeveloper
                        ? 'bg-rose-600 text-white border-rose-700'
                        : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                    }`}
                  >
                    {addonForm.revokedByDeveloper ? 'Dicabut' : 'Normal'}
                  </button>
                </div>
              </div>

              {/* Tanggal Mulai & Tanggal Kedaluwarsa (Capped <= TenantExpiry) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Tanggal Mulai Add-on (opsional)
                  </label>
                  <input
                    type="date"
                    value={addonForm.startsAt}
                    max={tenantExpiryDateInput || undefined}
                    onChange={(e) =>
                      setAddonForm((prev) => ({ ...prev, startsAt: e.target.value }))
                    }
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    Kosongkan agar langsung berlaku saat disimpan.
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-gray-700">
                      Tanggal Kedaluwarsa Add-on
                    </label>
                    {tenantExpiryDateInput && (
                      <button
                        type="button"
                        onClick={() =>
                          setAddonForm((prev) => ({ ...prev, expiresAt: tenantExpiryDateInput }))
                        }
                        className="text-[11px] font-semibold text-pink-600 hover:underline"
                      >
                        Ikuti Masa Aktif Tenant
                      </button>
                    )}
                  </div>
                  <input
                    type="date"
                    value={addonForm.expiresAt}
                    max={tenantExpiryDateInput || undefined}
                    onChange={(e) =>
                      setAddonForm((prev) => ({ ...prev, expiresAt: e.target.value }))
                    }
                    className={`w-full min-h-[38px] px-3 py-1.5 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                      dateValidationError
                        ? 'border-red-400 focus:ring-red-500'
                        : 'border-gray-300 focus:ring-pink-500'
                    }`}
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    {tenantExpiryDateInput
                      ? `Batas maksimal: ${formatDateId(editingTenant.tenantExpiry)}. Tidak diperpanjang otomatis saat tenant renew.`
                      : 'Kosong = mengikuti batas langganan tenant yang aktif.'}
                  </p>
                </div>
              </div>

              {dateValidationError && (
                <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {dateValidationError}
                </p>
              )}

              {/* Alasan Aktivasi, Alasan Nonaktif/Cabut, Catatan Perjanjian */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Alasan Aktivasi (opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={addonForm.activationReason}
                    onChange={(e) =>
                      setAddonForm((prev) => ({ ...prev, activationReason: e.target.value }))
                    }
                    placeholder="Contoh: Pembayaran Add-on terverifikasi via WA"
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Alasan Penonaktifan / Pencabutan (opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={addonForm.deactivationReason}
                    onChange={(e) =>
                      setAddonForm((prev) => ({ ...prev, deactivationReason: e.target.value }))
                    }
                    placeholder="Contoh: Masa add-on selesai atau pelanggaran kuota"
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Catatan Perjanjian (opsional)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={addonForm.agreementNote}
                  onChange={(e) =>
                    setAddonForm((prev) => ({ ...prev, agreementNote: e.target.value }))
                  }
                  placeholder="Contoh: Disetujui via WA 15 Des, aktif 30 hari mengikuti periode paket Pro."
                  className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
                />
              </div>

              {/* Konfigurasi Khusus AI Assistant (Model Override & Batas Harian) */}
              {selectedAddon === 'ai_assistant' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-gray-100">
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-gray-700">
                      Override Model AI per Tenant (opsional)
                    </label>
                    <select
                      value={selectedTenantModelPreset}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '') {
                          setAddonForm((prev) => ({ ...prev, modelOverride: '' }));
                        } else if (val !== '__custom__') {
                          setAddonForm((prev) => ({ ...prev, modelOverride: val }));
                        }
                      }}
                      className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
                    >
                      <option value="">Ikuti Default Platform ({platformConfig.defaultModel})</option>
                      {modelPresetList.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                      <option value="__custom__">Model Kustom (Ketik ID di Bawah)</option>
                    </select>
                    <input
                      type="text"
                      value={addonForm.modelOverride}
                      onChange={(e) =>
                        setAddonForm((prev) => ({ ...prev, modelOverride: e.target.value }))
                      }
                      placeholder={`Kosong = ${platformConfig.defaultModel}`}
                      className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-2">
                      Override Batas Harian AI / Cabang (opsional)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      step={1}
                      value={addonForm.dailyAiLimitOverride}
                      onChange={(e) =>
                        setAddonForm((prev) => ({
                          ...prev,
                          dailyAiLimitOverride: e.target.value,
                        }))
                      }
                      placeholder={`Kosong = default (${platformConfig.defaultDailyLimitPerBranch})`}
                      className="w-full min-h-[38px] px-3 py-1.5 text-sm tabular-nums bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
                    />
                    <p className="text-[11px] text-gray-500 mt-1.5">
                      Kosongkan untuk mengikuti default platform ({platformConfig.defaultDailyLimitPerBranch}
                      /cabang/hari). Isi <span className="font-mono">0</span> untuk tanpa batas.
                    </p>
                  </div>
                </div>
              )}

              {/* Audit metadata */}
              {editingTenant.addons[selectedAddon].record.updatedAt && (
                <p className="text-[11px] text-gray-500 pt-1">
                  Terakhir diubah: {formatDateTimeId(editingTenant.addons[selectedAddon].record.updatedAt)}
                  {editingTenant.addons[selectedAddon].record.updatedByEmail
                    ? ` oleh ${editingTenant.addons[selectedAddon].record.updatedByEmail}`
                    : ''}
                  {editingTenant.addons[selectedAddon].record.activatedByEmail
                    ? ` · Diaktifkan pertama oleh ${editingTenant.addons[selectedAddon].record.activatedByEmail}`
                    : ''}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-200">
                <button
                  type="button"
                  disabled={isSavingAddon}
                  onClick={() => setEditingTenantId(null)}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={isSavingAddon || Boolean(dateValidationError) || addonsSchemaNotReady}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:opacity-50"
                >
                  {isSavingAddon
                    ? 'Menyimpan...'
                    : `Simpan ${ADDON_METADATA[selectedAddon].shortLabel}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dialog Konfirmasi In-Frame */}
      <DevConfirmDialog
        isOpen={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        details={confirmState?.details || []}
        tone={confirmState?.tone || 'primary'}
        confirmLabel={confirmState?.confirmLabel || 'Ya, Lanjutkan'}
        isBusy={isConfirmBusy}
        onCancel={() => {
          if (!isConfirmBusy) setConfirmState(null);
        }}
        onConfirm={() => {
          if (!confirmState || isConfirmBusy) return;
          const action = confirmState.onConfirm;
          setIsConfirmBusy(true);
          void action().finally(() => {
            setIsConfirmBusy(false);
            setConfirmState(null);
          });
        }}
      />
    </div>
  );
};

export default DevAiControlTab;
