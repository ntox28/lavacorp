import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

const AI_CONTROLS_SWR_TTL_MS = 30_000;
const FALLBACK_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const LEGACY_DEFAULT_MODEL = 'gemini-3.1-flash-lite';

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

const ACCESS_MODE_LABELS: Record<TenantAiAccessMode, string> = {
  plan_default: 'Ikuti Paket',
  custom_granted: 'Persetujuan Khusus (Custom)',
  revoked: 'Cabut Akses (Revoked)',
};

type TenantAiAccessMode = 'plan_default' | 'custom_granted' | 'revoked';

type EffectiveAiLockReason =
  | 'GLOBAL_KILL_SWITCH'
  | 'TENANT_FORCE_DISABLED'
  | 'ACCESS_REVOKED'
  | 'CUSTOM_EXPIRED'
  | 'ENTERPRISE_REQUIRED'
  | null;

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
  lockReason: 'ENTERPRISE_REQUIRED' | 'FORCE_DISABLED' | 'NOT_ENABLED' | 'DEMO_MODE' | null;
  lockMessage: string;
}

interface TenantAiControlItem {
  tenantId: string;
  tenantName: string;
  plan: string;
  status: string;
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

const PLAN_BADGE_META: Record<string, { label: string; className: string }> = {
  trial: { label: 'Trial', className: 'bg-blue-50 text-blue-700 border-blue-200' },
  basic: { label: 'Basic', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  pro: { label: 'Pro', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  enterprise: { label: 'Enterprise', className: 'bg-pink-50 text-pink-700 border-pink-200' },
};

const TENANT_STATUS_LABELS: Record<string, string> = {
  trial: 'Uji Coba',
  active: 'Aktif',
  past_due: 'Lewat Tempo',
  suspended: 'Disuspend',
};

const DEFAULT_MODEL_PRESETS: AvailableAiModelOption[] = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (Default Hemat)', tier: 'free_default' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Flash (Standar Cepat)', tier: 'standard' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Pro (Pintar / Berbayar)', tier: 'premium' },
];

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

const getEffectiveStatusBadge = (
  item: TenantAiControlItem
): { label: string; className: string; detail: string } => {
  const { effectiveAccess, entitlement } = item;
  if (effectiveAccess.canUseInteractiveAi) {
    if (effectiveAccess.accessSource === 'custom_granted') {
      return {
        label: 'Aktif · Custom Disetujui',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        detail: entitlement.customExpiresAt
          ? `Berlaku s.d. ${formatDateId(entitlement.customExpiresAt)}`
          : 'Izin khusus tanpa batas waktu',
      };
    }
    return {
      label: 'Aktif · Paket Enterprise',
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      detail: 'Aktif otomatis dari paket Enterprise',
    };
  }

  switch (effectiveAccess.lockReason) {
    case 'GLOBAL_KILL_SWITCH':
      return {
        label: 'Terkunci · Global Kill-Switch',
        className: 'bg-red-50 text-red-700 border-red-200',
        detail: 'Seluruh AI dimatikan sementara di tingkat platform',
      };
    case 'TENANT_FORCE_DISABLED':
      return {
        label: 'Force-Off Pengembang',
        className: 'bg-red-50 text-red-700 border-red-200',
        detail: entitlement.forceDisabledReason || 'Dimatikan paksa oleh Super Admin',
      };
    case 'ACCESS_REVOKED':
      return {
        label: 'Akses Dicabut',
        className: 'bg-rose-50 text-rose-700 border-rose-200',
        detail: 'Mode akses dicabut manual (revoked)',
      };
    case 'CUSTOM_EXPIRED':
      return {
        label: 'Custom Kedaluwarsa',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
        detail: entitlement.customExpiresAt
          ? `Berakhir ${formatDateId(entitlement.customExpiresAt)}`
          : 'Masa berlaku izin khusus habis',
      };
    default:
      return {
        label: 'Terkunci · Butuh Enterprise',
        className: 'bg-gray-100 text-gray-600 border-gray-200',
        detail: 'Hanya Pengingat Otomatis aktif (tanpa AI interaktif)',
      };
  }
};

const normalizeClientOnlineOrderControl = (
  tenantId: string,
  raw?: Partial<TenantOnlineOrderControl> | null
): TenantOnlineOrderControl => ({
  tenantId,
  enabled: Boolean(raw?.enabled),
  forceDisabled: Boolean(raw?.forceDisabled),
  forceDisabledReason: String(raw?.forceDisabledReason || ''),
  updatedByEmail: raw?.updatedByEmail ?? null,
  updatedAt: raw?.updatedAt ?? null,
});

const normalizeClientOnlineOrderAccess = (
  plan: string,
  control: TenantOnlineOrderControl,
  raw?: Partial<EffectiveOnlineOrderAccess> | null
): EffectiveOnlineOrderAccess => {
  if (raw && typeof raw === 'object' && typeof raw.canUseOnlineOrder === 'boolean') {
    return {
      canUseOnlineOrder: Boolean(raw.canUseOnlineOrder),
      enabled: Boolean(raw.enabled),
      isForceDisabled: Boolean(raw.isForceDisabled),
      forceDisabledReason: String(raw.forceDisabledReason || ''),
      lockReason: raw.lockReason ?? null,
      lockMessage: String(raw.lockMessage || ''),
    };
  }
  const isEnterprise = (plan || '').toLowerCase() === 'enterprise';
  if (!isEnterprise) {
    return {
      canUseOnlineOrder: false,
      enabled: control.enabled,
      isForceDisabled: control.forceDisabled,
      forceDisabledReason: control.forceDisabledReason,
      lockReason: 'ENTERPRISE_REQUIRED',
      lockMessage: 'Khusus paket Enterprise.',
    };
  }
  if (control.forceDisabled) {
    return {
      canUseOnlineOrder: false,
      enabled: control.enabled,
      isForceDisabled: true,
      forceDisabledReason: control.forceDisabledReason,
      lockReason: 'FORCE_DISABLED',
      lockMessage: control.forceDisabledReason || 'Force-Off pengembang.',
    };
  }
  if (!control.enabled) {
    return {
      canUseOnlineOrder: false,
      enabled: false,
      isForceDisabled: false,
      forceDisabledReason: '',
      lockReason: 'NOT_ENABLED',
      lockMessage: 'Belum diaktifkan.',
    };
  }
  return {
    canUseOnlineOrder: true,
    enabled: true,
    isForceDisabled: false,
    forceDisabledReason: '',
    lockReason: null,
    lockMessage: '',
  };
};

const getOnlineOrderStatusBadge = (
  item: TenantAiControlItem
): { label: string; className: string } | null => {
  if ((item.plan || '').toLowerCase() !== 'enterprise') return null;
  if (item.onlineOrderAccess.canUseOnlineOrder) {
    return {
      label: 'Online Order: Aktif',
      className: 'bg-teal-50 text-teal-700 border-teal-200',
    };
  }
  if (item.onlineOrderControl.forceDisabled) {
    return {
      label: 'Online Order: Force-Off',
      className: 'bg-rose-50 text-rose-700 border-rose-200',
    };
  }
  return {
    label: 'Online Order: Nonaktif',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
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

  // Editable form state for Global Platform panel
  const [platformForm, setPlatformForm] = useState({
    globalKillSwitch: false,
    globalKillSwitchReason: '',
    defaultModel: FALLBACK_DEFAULT_MODEL,
    defaultDailyLimitPerBranch: '150',
  });
  const [isSavingPlatform, setIsSavingPlatform] = useState(false);

  // Tenant list + filters
  const [tenants, setTenants] = useState<TenantAiControlItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [accessFilter, setAccessFilter] = useState<'all' | 'active' | 'custom_granted' | 'locked' | 'force_off'>('all');
  const [planFilter, setPlanFilter] = useState<'all' | 'enterprise' | 'pro' | 'basic' | 'trial'>('all');

  // Edit tenant modal state
  const [editingTenant, setEditingTenant] = useState<TenantAiControlItem | null>(null);
  const [tenantForm, setTenantForm] = useState({
    accessMode: 'plan_default' as TenantAiAccessMode,
    forceDisabled: false,
    forceDisabledReason: '',
    modelOverride: '',
    dailyAiLimitOverride: '',
    customAgreementNote: '',
    customExpiresAt: '',
    onlineOrderEnabled: false,
    onlineOrderForceDisabled: false,
    onlineOrderForceDisabledReason: '',
  });
  const [isSavingTenant, setIsSavingTenant] = useState(false);
  const [quickBusyTenantId, setQuickBusyTenantId] = useState<string | null>(null);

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

  const loadAiControls = useCallback(
    async (silent = false) => {
      if (silent) setIsRefreshing(true);
      else setIsLoading(true);
      setErrorMsg('');
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sesi login tidak ditemukan.');

        const res = await fetch('/api/super-admin/ai-controls', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat kontrol AI (HTTP ${res.status}).`);
        }

        setSchemaNotReady(Boolean(json.schemaNotReady));
        setGeminiKeyConfigured(Boolean(json.geminiKeyConfigured));
        setEnvDefaultModel(normalizeAiModelId(json.envDefaultModel));
        if (json.platformConfig) {
          syncPlatformForm(json.platformConfig as BranchChatAiPlatformConfig);
        }
        const normalizedTenants = Array.isArray(json.tenants)
          ? (json.tenants as TenantAiControlItem[]).map((row) => {
              const onlineOrderControl = normalizeClientOnlineOrderControl(
                row.tenantId,
                row.onlineOrderControl
              );
              const onlineOrderAccess = normalizeClientOnlineOrderAccess(
                row.plan,
                onlineOrderControl,
                row.onlineOrderAccess
              );
              return {
                ...row,
                effectiveModel: normalizeAiModelId(row.effectiveModel),
                entitlement: {
                  ...row.entitlement,
                  modelOverride: normalizeAiModelOverride(row.entitlement?.modelOverride),
                },
                onlineOrderControl,
                onlineOrderAccess,
              };
            })
          : [];
        setTenants(normalizedTenants);
        lastFetchedAtRef.current = Date.now();
        hasLoadedOnceRef.current = true;
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat kontrol AI pengembang.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [getAccessToken, syncPlatformForm]
  );

  useEffect(() => {
    void loadAiControls(false);
  }, [loadAiControls]);

  // SWR: refresh diam-diam saat kembali ke tab jika cache > 30 detik
  useEffect(() => {
    const wasActive = prevActiveRef.current;
    prevActiveRef.current = isActive;
    if (!wasActive && isActive && hasLoadedOnceRef.current) {
      if (Date.now() - lastFetchedAtRef.current >= AI_CONTROLS_SWR_TTL_MS) {
        void loadAiControls(true);
      }
    }
  }, [isActive, loadAiControls]);

  // Refresh saat tombol "Segarkan" di header ditekan
  useEffect(() => {
    if (prevRefreshTriggerRef.current !== refreshTrigger) {
      prevRefreshTriggerRef.current = refreshTrigger;
      if (isActive && hasLoadedOnceRef.current) {
        void loadAiControls(true);
      }
    }
  }, [refreshTrigger, isActive, loadAiControls]);

  // Tutup modal dengan Escape (hanya jika dialog konfirmasi tidak terbuka)
  useEffect(() => {
    if (!editingTenant || confirmState) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSavingTenant) {
        setEditingTenant(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [editingTenant, isSavingTenant, confirmState]);

  const modelPresetList = useMemo(
    () => normalizeAvailableModelsList(availableModels),
    [availableModels]
  );

  const summaryStats = useMemo(() => {
    let activeCount = 0;
    let customGrantedCount = 0;
    let forceOffCount = 0;
    let totalCallsToday = 0;
    for (const t of tenants) {
      if (t.effectiveAccess.canUseInteractiveAi) activeCount += 1;
      if (t.entitlement.accessMode === 'custom_granted') customGrantedCount += 1;
      if (t.entitlement.forceDisabled) forceOffCount += 1;
      totalCallsToday += Number(t.todayAiCalls || 0);
    }
    return {
      totalTenants: tenants.length,
      activeCount,
      customGrantedCount,
      forceOffCount,
      totalCallsToday,
    };
  }, [tenants]);

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenants.filter((item) => {
      if (planFilter !== 'all' && (item.plan || '').toLowerCase() !== planFilter) {
        return false;
      }
      if (accessFilter === 'active' && !item.effectiveAccess.canUseInteractiveAi) return false;
      if (accessFilter === 'custom_granted' && item.entitlement.accessMode !== 'custom_granted') return false;
      if (accessFilter === 'locked' && item.effectiveAccess.canUseInteractiveAi) return false;
      if (accessFilter === 'force_off' && !item.entitlement.forceDisabled) return false;

      if (q) {
        const hay = [
          item.tenantName,
          item.tenantId,
          item.plan,
          item.entitlement.customAgreementNote,
          item.entitlement.forceDisabledReason,
          item.effectiveModel,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tenants, searchQuery, accessFilter, planFilter]);

  const executeSavePlatformConfig = async (modelId: string, parsedLimit: number) => {
    setIsSavingPlatform(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/super-admin/ai-controls/platform', {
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
          ? 'Global Kill-Switch diaktifkan. Seluruh Asisten AI tenant sementara dikunci.'
          : 'Pengaturan platform AI global berhasil disimpan.'
      );
      await loadAiControls(true);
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
        ? 'Aktifkan Global Kill-Switch & Simpan Pengaturan AI?'
        : 'Simpan Pengaturan Platform AI Global?',
      description: killSwitchActive
        ? 'Global Kill-Switch akan segera mengunci seluruh Asisten AI interaktif pada semua toko hingga dinonaktifkan kembali.'
        : 'Perubahan konfigurasi global ini akan langsung berlaku untuk seluruh toko yang mengikuti pengaturan default platform.',
      details: [
        {
          label: 'Global Kill-Switch',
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

  const openTenantModal = (
    item: TenantAiControlItem,
    presetMode?: TenantAiAccessMode
  ) => {
    setErrorMsg('');
    setSuccessMsg('');
    setEditingTenant(item);
    setTenantForm({
      accessMode: presetMode ?? item.entitlement.accessMode,
      forceDisabled: presetMode === 'custom_granted' ? false : Boolean(item.entitlement.forceDisabled),
      forceDisabledReason: item.entitlement.forceDisabledReason || '',
      modelOverride: normalizeAiModelOverride(item.entitlement.modelOverride) || '',
      dailyAiLimitOverride:
        item.entitlement.dailyAiLimitOverride !== null &&
        item.entitlement.dailyAiLimitOverride !== undefined
          ? String(item.entitlement.dailyAiLimitOverride)
          : '',
      customAgreementNote: item.entitlement.customAgreementNote || '',
      customExpiresAt: toDateInputValue(item.entitlement.customExpiresAt),
      onlineOrderEnabled: Boolean(item.onlineOrderControl?.enabled),
      onlineOrderForceDisabled: Boolean(item.onlineOrderControl?.forceDisabled),
      onlineOrderForceDisabledReason: item.onlineOrderControl?.forceDisabledReason || '',
    });
  };

  const executeQuickToggleForceOff = async (item: TenantAiControlItem) => {
    setErrorMsg('');
    setSuccessMsg('');
    const nextForce = !item.entitlement.forceDisabled;
    setQuickBusyTenantId(item.tenantId);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(
        `/api/super-admin/ai-controls/tenants/${encodeURIComponent(item.tenantId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            forceDisabled: nextForce,
            forceDisabledReason: nextForce
              ? item.entitlement.forceDisabledReason || 'Dimatikan sementara oleh Super Admin'
              : '',
          }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal memperbarui status Force-Off (HTTP ${res.status}).`);
      }

      setTenants((prev) =>
        prev.map((row) =>
          row.tenantId === item.tenantId
            ? {
                ...row,
                entitlement: json.entitlement
                  ? {
                      ...json.entitlement,
                      modelOverride: normalizeAiModelOverride(json.entitlement.modelOverride),
                    }
                  : row.entitlement,
                effectiveAccess: json.effectiveAccess || row.effectiveAccess,
                effectiveModel: normalizeAiModelId(json.effectiveModel || row.effectiveModel),
              }
            : row
        )
      );
      setSuccessMsg(
        nextForce
          ? `Asisten AI untuk "${item.tenantName}" berhasil dimatikan paksa (Force-Off).`
          : `Force-Off untuk "${item.tenantName}" berhasil dicabut.`
      );
      onControlsChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah Force-Off tenant.');
    } finally {
      setQuickBusyTenantId(null);
    }
  };

  const handleQuickToggleForceOff = (item: TenantAiControlItem) => {
    const nextForce = !item.entitlement.forceDisabled;
    setConfirmState({
      title: nextForce ? 'Aktifkan Force-Off AI untuk Toko Ini?' : 'Cabut Force-Off AI untuk Toko Ini?',
      description: nextForce
        ? 'Asisten AI interaktif pada seluruh cabang toko ini akan langsung dikunci oleh pengembang.'
        : 'Penguncian paksa akan dicabut dan akses AI toko kembali mengikuti paket/izin khusus yang berlaku.',
      details: [
        { label: 'Toko', value: item.tenantName || item.tenantId },
        { label: 'Paket', value: (item.plan || 'trial').toUpperCase() },
        {
          label: 'Tindakan',
          value: nextForce ? 'Aktifkan Force-Off (Kunci AI)' : 'Cabut Force-Off (Pulihkan AI)',
        },
      ],
      tone: nextForce ? 'danger' : 'warning',
      confirmLabel: nextForce ? 'Ya, Aktifkan Force-Off' : 'Ya, Cabut Force-Off',
      onConfirm: () => executeQuickToggleForceOff(item),
    });
  };

  const executeQuickToggleOnlineOrder = async (
    item: TenantAiControlItem,
    nextPatch: { enabled: boolean; forceDisabled: boolean; forceDisabledReason: string },
    successLabel: string
  ) => {
    setErrorMsg('');
    setSuccessMsg('');
    setQuickBusyTenantId(item.tenantId);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch(
        `/api/super-admin/ai-controls/tenants/${encodeURIComponent(item.tenantId)}/online-order`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(nextPatch),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Gagal memperbarui kontrol Online Order (HTTP ${res.status}).`);
      }

      setTenants((prev) =>
        prev.map((row) =>
          row.tenantId === item.tenantId
            ? {
                ...row,
                onlineOrderControl: normalizeClientOnlineOrderControl(
                  row.tenantId,
                  json.onlineOrderControl
                ),
                onlineOrderAccess: normalizeClientOnlineOrderAccess(
                  row.plan,
                  normalizeClientOnlineOrderControl(row.tenantId, json.onlineOrderControl),
                  json.onlineOrderAccess
                ),
              }
            : row
        )
      );
      setSuccessMsg(successLabel);
      onControlsChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah kontrol Online Order tenant.');
    } finally {
      setQuickBusyTenantId(null);
    }
  };

  const handleQuickToggleOnlineOrder = (item: TenantAiControlItem) => {
    if ((item.plan || '').toLowerCase() !== 'enterprise') return;

    if (item.onlineOrderControl.forceDisabled) {
      setConfirmState({
        title: 'Cabut Force-Off Online Order?',
        description:
          'Force-Off fitur Online Order akan dicabut. Opsi Online Order di Simulasi Harga akan kembali mengikuti status aktif toko ini tanpa memengaruhi pengaturan AI.',
        details: [
          { label: 'Toko', value: item.tenantName || item.tenantId },
          { label: 'Fitur', value: 'Online Order (Simulasi Harga)' },
          { label: 'Tindakan', value: 'Cabut Force-Off & Aktifkan' },
        ],
        tone: 'warning',
        confirmLabel: 'Ya, Cabut Force-Off Online',
        onConfirm: () =>
          executeQuickToggleOnlineOrder(
            item,
            { enabled: true, forceDisabled: false, forceDisabledReason: '' },
            `Force-Off Online Order untuk "${item.tenantName}" berhasil dicabut dan fitur diaktifkan.`
          ),
      });
      return;
    }

    if (item.onlineOrderAccess.canUseOnlineOrder) {
      setConfirmState({
        title: 'Aktifkan Force-Off Online Order?',
        description:
          'Opsi Online Order pada tab Simulasi Harga toko ini akan langsung disembunyikan/nonaktif. Fitur Chat AI, Analistic, dan Price Inteligent tetap berjalan normal.',
        details: [
          { label: 'Toko', value: item.tenantName || item.tenantId },
          { label: 'Fitur', value: 'Online Order (Simulasi Harga)' },
          { label: 'Tindakan', value: 'Force-Off Online Order' },
        ],
        tone: 'danger',
        confirmLabel: 'Ya, Force-Off Online Order',
        onConfirm: () =>
          executeQuickToggleOnlineOrder(
            item,
            {
              enabled: item.onlineOrderControl.enabled,
              forceDisabled: true,
              forceDisabledReason:
                item.onlineOrderControl.forceDisabledReason ||
                'Dimatikan paksa (Force-Off) oleh Super Admin',
            },
            `Fitur Online Order untuk "${item.tenantName}" berhasil dimatikan paksa (Force-Off).`
          ),
      });
      return;
    }

    setConfirmState({
      title: 'Aktifkan Fitur Online Order?',
      description:
        'Opsi Online Order akan muncul pada menu Order -> Simulasi Harga -> Tipe Pelanggan untuk Owner, Admin, dan Kasir toko Enterprise ini.',
      details: [
        { label: 'Toko', value: item.tenantName || item.tenantId },
        { label: 'Paket', value: (item.plan || 'enterprise').toUpperCase() },
        { label: 'Tindakan', value: 'Aktifkan Online Order' },
      ],
      tone: 'primary',
      confirmLabel: 'Ya, Aktifkan Online Order',
      onConfirm: () =>
        executeQuickToggleOnlineOrder(
          item,
          { enabled: true, forceDisabled: false, forceDisabledReason: '' },
          `Fitur Online Order untuk "${item.tenantName}" berhasil diaktifkan.`
        ),
    });
  };

  const executeSaveTenantEntitlement = async (
    targetTenant: TenantAiControlItem,
    parsedLimit: number | null,
    normalizedOverride: string | null
  ) => {
    setIsSavingTenant(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const isEnterprise = (targetTenant.plan || '').toLowerCase() === 'enterprise';
      const aiChanged =
        tenantForm.accessMode !== targetTenant.entitlement.accessMode ||
        tenantForm.forceDisabled !== Boolean(targetTenant.entitlement.forceDisabled) ||
        (tenantForm.forceDisabled ? tenantForm.forceDisabledReason.trim() : '') !==
          (targetTenant.entitlement.forceDisabledReason || '').trim() ||
        (normalizedOverride || null) !== (normalizeAiModelOverride(targetTenant.entitlement.modelOverride) || null) ||
        parsedLimit !== (targetTenant.entitlement.dailyAiLimitOverride ?? null) ||
        tenantForm.customAgreementNote.trim() !== (targetTenant.entitlement.customAgreementNote || '').trim() ||
        (tenantForm.customExpiresAt.trim() || '') !== toDateInputValue(targetTenant.entitlement.customExpiresAt);

      const onlineOrderChanged =
        isEnterprise &&
        (tenantForm.onlineOrderEnabled !== Boolean(targetTenant.onlineOrderControl.enabled) ||
          tenantForm.onlineOrderForceDisabled !==
            Boolean(targetTenant.onlineOrderControl.forceDisabled) ||
          (tenantForm.onlineOrderForceDisabled
            ? tenantForm.onlineOrderForceDisabledReason.trim()
            : '') !== (targetTenant.onlineOrderControl.forceDisabledReason || '').trim());

      let nextEntitlement = targetTenant.entitlement;
      let nextEffectiveAccess = targetTenant.effectiveAccess;
      let nextEffectiveModel = targetTenant.effectiveModel;
      let nextOnlineOrderControl = targetTenant.onlineOrderControl;
      let nextOnlineOrderAccess = targetTenant.onlineOrderAccess;

      if (aiChanged || !onlineOrderChanged) {
        const res = await fetch(
          `/api/super-admin/ai-controls/tenants/${encodeURIComponent(targetTenant.tenantId)}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              accessMode: tenantForm.accessMode,
              forceDisabled: tenantForm.forceDisabled,
              forceDisabledReason: tenantForm.forceDisabled ? tenantForm.forceDisabledReason.trim() : '',
              modelOverride: normalizedOverride,
              dailyAiLimitOverride: parsedLimit,
              customAgreementNote: tenantForm.customAgreementNote.trim(),
              customExpiresAt: tenantForm.customExpiresAt.trim() || null,
            }),
          }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal menyimpan izin AI tenant (HTTP ${res.status}).`);
        }
        if (json.entitlement) {
          nextEntitlement = {
            ...json.entitlement,
            modelOverride: normalizeAiModelOverride(json.entitlement.modelOverride),
          };
        }
        if (json.effectiveAccess) nextEffectiveAccess = json.effectiveAccess;
        if (json.effectiveModel) nextEffectiveModel = normalizeAiModelId(json.effectiveModel);
      }

      if (onlineOrderChanged) {
        const ooRes = await fetch(
          `/api/super-admin/ai-controls/tenants/${encodeURIComponent(targetTenant.tenantId)}/online-order`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              enabled: tenantForm.onlineOrderEnabled,
              forceDisabled: tenantForm.onlineOrderForceDisabled,
              forceDisabledReason: tenantForm.onlineOrderForceDisabled
                ? tenantForm.onlineOrderForceDisabledReason.trim()
                : '',
            }),
          }
        );
        const ooJson = await ooRes.json().catch(() => ({}));
        if (!ooRes.ok) {
          throw new Error(
            ooJson?.error || `Gagal menyimpan kontrol Online Order tenant (HTTP ${ooRes.status}).`
          );
        }
        nextOnlineOrderControl = normalizeClientOnlineOrderControl(
          targetTenant.tenantId,
          ooJson.onlineOrderControl
        );
        nextOnlineOrderAccess = normalizeClientOnlineOrderAccess(
          targetTenant.plan,
          nextOnlineOrderControl,
          ooJson.onlineOrderAccess
        );
      }

      setTenants((prev) =>
        prev.map((row) =>
          row.tenantId === targetTenant.tenantId
            ? {
                ...row,
                entitlement: nextEntitlement,
                effectiveAccess: nextEffectiveAccess,
                effectiveModel: nextEffectiveModel,
                onlineOrderControl: nextOnlineOrderControl,
                onlineOrderAccess: nextOnlineOrderAccess,
              }
            : row
        )
      );
      setSuccessMsg(`Kontrol AI & fitur untuk "${targetTenant.tenantName}" berhasil diperbarui.`);
      setEditingTenant(null);
      onControlsChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan tenant.');
    } finally {
      setIsSavingTenant(false);
    }
  };

  const handleSaveTenantEntitlement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTenant) return;

    setErrorMsg('');
    setSuccessMsg('');

    const rawLimit = tenantForm.dailyAiLimitOverride.trim();
    let parsedLimit: number | null = null;
    if (rawLimit !== '') {
      const n = Number(rawLimit);
      if (!Number.isFinite(n) || n < 0 || n > 5000) {
        setErrorMsg('Override batas harian harus kosong (ikuti default) atau angka 0–5000.');
        return;
      }
      parsedLimit = Math.trunc(n);
    }

    const normalizedOverride = normalizeAiModelOverride(tenantForm.modelOverride);
    const targetTenant = editingTenant;
    const isEnterprise = (targetTenant.plan || '').toLowerCase() === 'enterprise';
    const isRestrictive =
      tenantForm.forceDisabled ||
      tenantForm.accessMode === 'revoked' ||
      (isEnterprise && tenantForm.onlineOrderForceDisabled);

    const details: DevConfirmDetailItem[] = [
      { label: 'Toko', value: targetTenant.tenantName || targetTenant.tenantId },
      { label: 'Mode Akses AI', value: ACCESS_MODE_LABELS[tenantForm.accessMode] },
      { label: 'Force-Off AI', value: tenantForm.forceDisabled ? 'AKTIF (Dikunci)' : 'Normal' },
      ...(isEnterprise
        ? [
            {
              label: 'Online Order',
              value: tenantForm.onlineOrderForceDisabled
                ? 'Force-Off (Dikunci)'
                : tenantForm.onlineOrderEnabled
                  ? 'Aktif'
                  : 'Nonaktif',
            },
          ]
        : []),
      {
        label: 'Model AI',
        value: normalizedOverride
          ? `${normalizedOverride} (Override)`
          : `${platformConfig.defaultModel} (Default)`,
      },
      {
        label: 'Kuota Harian',
        value:
          parsedLimit === null
            ? `${platformConfig.defaultDailyLimitPerBranch} / cabang / hari (Default)`
            : parsedLimit === 0
              ? 'Tanpa batas harian (Custom)'
              : `${parsedLimit} / cabang / hari (Custom)`,
      },
    ];

    setConfirmState({
      title: 'Simpan Perubahan Kontrol Tenant?',
      description:
        'Pastikan status AI, kontrol Online Order, model, serta kuota harian untuk toko ini sudah sesuai sebelum disimpan.',
      details,
      tone: isRestrictive ? 'danger' : 'primary',
      confirmLabel: 'Ya, Simpan Izin Tenant',
      onConfirm: () => executeSaveTenantEntitlement(targetTenant, parsedLimit, normalizedOverride),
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
    tenantForm.modelOverride.trim() === ''
      ? ''
      : modelPresetList.some((m) => m.id === tenantForm.modelOverride.trim())
        ? tenantForm.modelOverride.trim()
        : '__custom__';

  return (
    <div className="space-y-6">
      {/* Alerts */}
      {schemaNotReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
          <ExclamationTriangleIcon className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-900">
            <p className="font-semibold">Migrasi SQL Asisten AI (Tahap 15) belum dijalankan</p>
            <p className="text-xs text-amber-800 mt-1">
              Jalankan file <span className="font-mono font-semibold">supabase_stage3_15_branch_chat_ai.sql</span> di
              Supabase SQL Editor agar izin khusus per tenant dan riwayat pemakaian AI tersimpan penuh.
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

      {/* Ringkasan Operasional AI */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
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
          <p className="text-xs font-medium text-gray-500">Tenant AI Aktif</p>
          <p className="text-2xl font-bold text-gray-900 mt-1 tabular-nums">
            {summaryStats.activeCount}
            <span className="text-xs font-normal text-gray-400"> / {summaryStats.totalTenants}</span>
          </p>
          <p className="text-[11px] text-gray-500 mt-1">Enterprise &amp; izin khusus</p>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs font-medium text-gray-500">Izin Khusus (Custom)</p>
          <p className="text-2xl font-bold text-indigo-700 mt-1 tabular-nums">
            {summaryStats.customGrantedCount}
          </p>
          <p className="text-[11px] text-gray-500 mt-1">Disetujui via perjanjian</p>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs font-medium text-gray-500">Force-Off Tenant</p>
          <p
            className={`text-2xl font-bold mt-1 tabular-nums ${
              summaryStats.forceOffCount > 0 ? 'text-red-600' : 'text-gray-900'
            }`}
          >
            {summaryStats.forceOffCount}
          </p>
          <p className="text-[11px] text-gray-500 mt-1">Dikunci paksa pengembang</p>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4 col-span-2 lg:col-span-1">
          <p className="text-xs font-medium text-gray-500">Panggilan AI Hari Ini</p>
          <p className="text-2xl font-bold text-pink-600 mt-1 tabular-nums">
            {summaryStats.totalCallsToday}
          </p>
          <p className="text-[11px] text-gray-500 mt-1 font-mono truncate" title={platformConfig.defaultModel}>
            {platformConfig.defaultModel}
          </p>
        </div>
      </div>

      {/* PANEL 1: PLATFORM GLOBAL */}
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
              Mengatur sakelar darurat global, model AI default, dan kuota panggilan harian default per cabang.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAiControls(true)}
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
          {/* Global Kill-Switch */}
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
                  Gerbang utama: jika aktif, seluruh fitur AI pada semua toko (balasan chat AI, jadwal mode AI natural,
                  Analistic Inteligent, &amp; Price Inteligent) langsung terkunci. Pengingat template non-AI tetap
                  mengikuti paket &amp; saklar Owner.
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

          {/* Model Default & Kuota Default */}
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
              Ada perubahan pada konfigurasi global yang belum disimpan.
            </p>
          )}
        </div>
      </form>

      {/* PANEL 2: PERSETUJUAN & KONTROL PER TENANT */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-gray-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <SparklesIcon className="h-5 w-5 text-pink-600 shrink-0" />
                <span>Persetujuan &amp; Kontrol AI per Tenant</span>
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Kontrol satu pintu untuk seluruh modul AI tenant (Chat AI, jadwal mode AI natural, Analistic
                Inteligent, &amp; Price Inteligent), override model, serta kuota harian.
              </p>
            </div>
            <p className="text-xs text-gray-500 tabular-nums">
              Menampilkan <span className="font-semibold text-gray-900">{filteredTenants.length}</span> dari{' '}
              <span className="font-semibold text-gray-900">{tenants.length}</span> tenant
            </p>
          </div>

          {/* Search & Filter Controls */}
          <div className="flex flex-col md:flex-row gap-2.5">
            <div className="relative flex-1 min-w-0">
              <MagnifyingGlassIcon className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama toko, ID tenant, model, atau catatan perjanjian..."
                className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-pink-500"
              />
            </div>

            <div className="flex flex-wrap gap-2 shrink-0">
              <select
                value={accessFilter}
                onChange={(e) =>
                  setAccessFilter(
                    e.target.value as 'all' | 'active' | 'custom_granted' | 'locked' | 'force_off'
                  )
                }
                aria-label="Filter status izin AI"
                className="min-h-[40px] px-3 py-2 text-xs font-semibold bg-white border border-gray-300 rounded-lg text-gray-700 focus:outline-none focus:ring-2 focus:ring-pink-500"
              >
                <option value="all">Semua Status AI</option>
                <option value="active">AI Aktif</option>
                <option value="custom_granted">Custom Disetujui</option>
                <option value="locked">Terkunci</option>
                <option value="force_off">Force-Off</option>
              </select>

              <select
                value={planFilter}
                onChange={(e) =>
                  setPlanFilter(
                    e.target.value as 'all' | 'enterprise' | 'pro' | 'basic' | 'trial'
                  )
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
          <div className="p-10 text-center text-sm text-gray-500">Memuat daftar kontrol AI tenant...</div>
        ) : filteredTenants.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-gray-700">Tidak ada tenant yang cocok dengan filter.</p>
            {(searchQuery || accessFilter !== 'all' || planFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setAccessFilter('all');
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
                const effBadge = getEffectiveStatusBadge(item);
                const onlineOrderBadge = getOnlineOrderStatusBadge(item);
                const isEnterpriseTenant = (item.plan || '').toLowerCase() === 'enterprise';
                const isBusy = quickBusyTenantId === item.tenantId;
                const canQuickGrant =
                  !item.effectiveAccess.canUseInteractiveAi &&
                  item.entitlement.accessMode !== 'custom_granted' &&
                  !item.entitlement.forceDisabled;

                return (
                  <div key={item.tenantId} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 truncate">{item.tenantName || 'Tanpa Nama'}</p>
                        <p className="text-[11px] text-gray-500 font-mono mt-0.5">
                          {item.tenantId.slice(0, 8)}... ·{' '}
                          {TENANT_STATUS_LABELS[(item.status || '').toLowerCase()] || item.status}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${planBadge.className}`}
                      >
                        {planBadge.label}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${effBadge.className}`}
                      >
                        {effBadge.label}
                      </span>
                      {onlineOrderBadge && (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${onlineOrderBadge.className}`}
                        >
                          {onlineOrderBadge.label}
                        </span>
                      )}
                      <span className="text-xs text-gray-500">{effBadge.detail}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs bg-gray-50 rounded-lg p-3 border border-gray-100 tabular-nums">
                      <div className="min-w-0">
                        <p className="text-gray-500">Model &amp; Kuota</p>
                        <p className="font-mono font-semibold text-gray-900 truncate mt-0.5">
                          {item.effectiveModel}
                        </p>
                        <p className="text-[11px] text-gray-500">
                          {item.effectiveAccess.dailyLimit > 0
                            ? `${item.effectiveAccess.dailyLimit} / cabang / hari`
                            : 'Tanpa batas harian'}
                        </p>
                      </div>
                      <div>
                        <p className="text-gray-500">Aktivitas Hari Ini</p>
                        <p className="font-semibold text-gray-900 mt-0.5">
                          {item.todayAiCalls} AI · {item.todayReminderCalls} pengingat
                        </p>
                        <p className="text-[11px] text-gray-500">
                          {item.aiEnabledBranches} cabang AI aktif
                        </p>
                      </div>
                    </div>

                    {item.entitlement.customAgreementNote && (
                      <p className="text-xs text-gray-600 bg-indigo-50/50 border border-indigo-100 rounded-lg px-3 py-2">
                        Catatan: {item.entitlement.customAgreementNote}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openTenantModal(item)}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg bg-gray-100 text-gray-800 border border-gray-200 hover:bg-gray-200 disabled:opacity-50"
                      >
                        <PencilIcon className="h-3.5 w-3.5" />
                        <span>Atur Izin</span>
                      </button>

                      {isEnterpriseTenant && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickToggleOnlineOrder(item)}
                          className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg border disabled:opacity-50 ${
                            item.onlineOrderControl.forceDisabled
                              ? 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'
                              : item.onlineOrderAccess.canUseOnlineOrder
                                ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                                : 'bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100'
                          }`}
                        >
                          {item.onlineOrderControl.forceDisabled
                            ? 'Cabut Force-Off Online'
                            : item.onlineOrderAccess.canUseOnlineOrder
                              ? 'Force-Off Online'
                              : 'Aktifkan Online Order'}
                        </button>
                      )}

                      {canQuickGrant && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openTenantModal(item, 'custom_granted')}
                          className="min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50"
                        >
                          Setujui Custom
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleQuickToggleForceOff(item)}
                        className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg border disabled:opacity-50 ${
                          item.entitlement.forceDisabled
                            ? 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'
                            : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                        }`}
                      >
                        {item.entitlement.forceDisabled ? 'Cabut Force-Off AI' : 'Force-Off AI'}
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
                    <th className="px-4 py-3 text-left">Toko &amp; Paket</th>
                    <th className="px-4 py-3 text-left">Izin AI Efektif &amp; Perjanjian</th>
                    <th className="px-4 py-3 text-left">Model &amp; Kuota</th>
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
                    const effBadge = getEffectiveStatusBadge(item);
                    const onlineOrderBadge = getOnlineOrderStatusBadge(item);
                    const isEnterpriseTenant = (item.plan || '').toLowerCase() === 'enterprise';
                    const isBusy = quickBusyTenantId === item.tenantId;
                    const canQuickGrant =
                      !item.effectiveAccess.canUseInteractiveAi &&
                      item.entitlement.accessMode !== 'custom_granted' &&
                      !item.entitlement.forceDisabled;

                    return (
                      <tr key={item.tenantId} className="hover:bg-gray-50">
                        <td className="px-4 py-3 align-top">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-gray-900">{item.tenantName || 'Tanpa Nama'}</p>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${planBadge.className}`}
                            >
                              {planBadge.label}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-500 mt-0.5">
                            <span className="font-mono">{item.tenantId.slice(0, 8)}...</span> · Status Toko:{' '}
                            {TENANT_STATUS_LABELS[(item.status || '').toLowerCase()] || item.status}
                          </p>
                        </td>

                        <td className="px-4 py-3 align-top text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${effBadge.className}`}
                            >
                              {effBadge.label}
                            </span>
                            {onlineOrderBadge && (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${onlineOrderBadge.className}`}
                              >
                                {onlineOrderBadge.label}
                              </span>
                            )}
                          </div>
                          <p className="text-gray-600 mt-1">{effBadge.detail}</p>
                          {item.entitlement.customAgreementNote && (
                            <p className="text-[11px] text-indigo-700 mt-0.5 max-w-xs truncate" title={item.entitlement.customAgreementNote}>
                              Catatan: {item.entitlement.customAgreementNote}
                            </p>
                          )}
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
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {isEnterpriseTenant && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleQuickToggleOnlineOrder(item)}
                                className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border disabled:opacity-50 whitespace-nowrap ${
                                  item.onlineOrderControl.forceDisabled
                                    ? 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'
                                    : item.onlineOrderAccess.canUseOnlineOrder
                                      ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                                      : 'bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100'
                                }`}
                              >
                                {item.onlineOrderControl.forceDisabled
                                  ? 'Cabut Force-Off Online'
                                  : item.onlineOrderAccess.canUseOnlineOrder
                                    ? 'Force-Off Online'
                                    : 'Aktifkan Online'}
                              </button>
                            )}
                            {canQuickGrant && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openTenantModal(item, 'custom_granted')}
                                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
                              >
                                Setujui Custom
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openTenantModal(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-gray-100 text-gray-800 border border-gray-200 hover:bg-gray-200 disabled:opacity-50 whitespace-nowrap"
                            >
                              <PencilIcon className="h-3.5 w-3.5" />
                              <span>Atur</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleQuickToggleForceOff(item)}
                              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border disabled:opacity-50 whitespace-nowrap ${
                                item.entitlement.forceDisabled
                                  ? 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'
                                  : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                              }`}
                            >
                              {item.entitlement.forceDisabled ? 'Cabut Force-Off AI' : 'Force-Off AI'}
                            </button>
                          </div>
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

      {/* MODAL EDITOR IZIN AI PER TENANT */}
      {editingTenant && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dev-ai-tenant-modal-title"
          onClick={() => {
            if (!isSavingTenant) setEditingTenant(null);
          }}
        >
          <div
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-gray-200 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 id="dev-ai-tenant-modal-title" className="text-base font-bold text-gray-900 truncate">
                  Kontrol AI · {editingTenant.tenantName}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Paket:{' '}
                  <span className="font-semibold text-gray-800 uppercase">{editingTenant.plan}</span> · ID:{' '}
                  <span className="font-mono">{editingTenant.tenantId.slice(0, 8)}...</span>
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingTenant}
                onClick={() => setEditingTenant(null)}
                className="min-h-[36px] min-w-[36px] rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800 flex items-center justify-center"
                aria-label="Tutup modal"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleSaveTenantEntitlement} className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Mode Akses AI */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-gray-800">Mode Akses Asisten AI</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        value: 'plan_default',
                        title: 'Ikuti Paket',
                        desc: 'Aktif otomatis di Enterprise; terkunci di paket bawah.',
                      },
                      {
                        value: 'custom_granted',
                        title: 'Persetujuan Khusus',
                        desc: 'Aktifkan AI untuk tenant non-Enterprise sesuai perjanjian.',
                      },
                      {
                        value: 'revoked',
                        title: 'Cabut Akses',
                        desc: 'Matikan seluruh fitur AI tenant (Chat AI, jadwal AI, Analistic & Price Inteligent).',
                      },
                    ] as const
                  ).map((opt) => {
                    const selected = tenantForm.accessMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setTenantForm((prev) => ({ ...prev, accessMode: opt.value }))
                        }
                        className={`p-3 rounded-xl border text-left transition-colors ${
                          selected
                            ? opt.value === 'revoked'
                              ? 'bg-rose-50 border-rose-400 text-rose-900'
                              : opt.value === 'custom_granted'
                                ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                                : 'bg-pink-50 border-pink-400 text-pink-900'
                            : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        <p className="text-xs font-bold">{opt.title}</p>
                        <p className="text-[11px] opacity-80 mt-0.5 leading-snug">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Force-Off per Tenant */}
              <div
                className={`rounded-xl border p-4 space-y-3 ${
                  tenantForm.forceDisabled ? 'bg-red-50/70 border-red-200' : 'bg-gray-50 border-gray-200'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                      <LockClosedIcon className="h-4 w-4 text-red-600" />
                      <span>Sakelar Force-Off Pengembang</span>
                    </p>
                    <p className="text-[11px] text-gray-600 mt-0.5">
                      Gerbang satu pintu: mematikan seluruh fitur AI toko ini (Chat AI, jadwal mode AI natural,
                      Analistic Inteligent, &amp; Price Inteligent) tanpa mengubah paket langganan. Pengingat template
                      non-AI tetap mengikuti paket &amp; saklar Owner.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={tenantForm.forceDisabled}
                    onClick={() =>
                      setTenantForm((prev) => ({
                        ...prev,
                        forceDisabled: !prev.forceDisabled,
                      }))
                    }
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-bold shrink-0 whitespace-nowrap transition-colors ${
                      tenantForm.forceDisabled
                        ? 'bg-red-600 text-white border-red-700'
                        : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                    }`}
                  >
                    {tenantForm.forceDisabled ? 'Force-Off AKTIF' : 'Normal'}
                  </button>
                </div>

                {tenantForm.forceDisabled && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Alasan Force-Off (tampil di pengaturan tenant)
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={tenantForm.forceDisabledReason}
                      onChange={(e) =>
                        setTenantForm((prev) => ({
                          ...prev,
                          forceDisabledReason: e.target.value,
                        }))
                      }
                      placeholder="Contoh: Penggunaan melebihi batas wajar, hubungi tim pengembang."
                      className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-white border border-red-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                    />
                  </div>
                )}
              </div>

              {/* Kontrol Fitur Online Order (Terpisah dari Global Kill-Switch & AI Force-Off) */}
              {(editingTenant.plan || '').toLowerCase() === 'enterprise' ? (
                <div
                  className={`rounded-xl border p-4 space-y-3 ${
                    tenantForm.onlineOrderForceDisabled
                      ? 'bg-rose-50/70 border-rose-200'
                      : tenantForm.onlineOrderEnabled
                        ? 'bg-teal-50/60 border-teal-200'
                        : 'bg-slate-50 border-gray-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-gray-900">
                        Kontrol Fitur Online Order (Simulasi Harga · Enterprise)
                      </p>
                      <p className="text-[11px] text-gray-600 mt-0.5">
                        Terpisah dari Global Kill-Switch &amp; Force-Off AI. Mengaktifkan Force-Off langsung
                        menyembunyikan opsi Online Order di menu Order -&gt; Simulasi Harga tanpa mematikan fitur AI.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex items-center justify-between gap-2 bg-white rounded-lg border border-gray-200 px-3 py-2.5">
                      <div>
                        <p className="text-xs font-semibold text-gray-800">Status Fitur</p>
                        <p className="text-[11px] text-gray-500">
                          {tenantForm.onlineOrderEnabled ? 'Aktif untuk Enterprise' : 'Nonaktif'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={tenantForm.onlineOrderEnabled}
                        onClick={() =>
                          setTenantForm((prev) => ({
                            ...prev,
                            onlineOrderEnabled: !prev.onlineOrderEnabled,
                          }))
                        }
                        className={`min-h-[34px] px-3 py-1 rounded-lg border text-xs font-bold shrink-0 transition-colors ${
                          tenantForm.onlineOrderEnabled
                            ? 'bg-teal-600 text-white border-teal-700'
                            : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                        }`}
                      >
                        {tenantForm.onlineOrderEnabled ? 'Aktif' : 'Nonaktif'}
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-white rounded-lg border border-gray-200 px-3 py-2.5">
                      <div>
                        <p className="text-xs font-semibold text-gray-800">Force-Off Online Order</p>
                        <p className="text-[11px] text-gray-500">
                          {tenantForm.onlineOrderForceDisabled ? 'Dikunci paksa' : 'Normal'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={tenantForm.onlineOrderForceDisabled}
                        onClick={() =>
                          setTenantForm((prev) => ({
                            ...prev,
                            onlineOrderForceDisabled: !prev.onlineOrderForceDisabled,
                          }))
                        }
                        className={`min-h-[34px] px-3 py-1 rounded-lg border text-xs font-bold shrink-0 transition-colors ${
                          tenantForm.onlineOrderForceDisabled
                            ? 'bg-rose-600 text-white border-rose-700'
                            : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                        }`}
                      >
                        {tenantForm.onlineOrderForceDisabled ? 'Force-Off AKTIF' : 'Normal'}
                      </button>
                    </div>
                  </div>

                  {tenantForm.onlineOrderForceDisabled && (
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">
                        Alasan Force-Off Online Order (opsional)
                      </label>
                      <input
                        type="text"
                        maxLength={240}
                        value={tenantForm.onlineOrderForceDisabledReason}
                        onChange={(e) =>
                          setTenantForm((prev) => ({
                            ...prev,
                            onlineOrderForceDisabledReason: e.target.value,
                          }))
                        }
                        placeholder="Contoh: Pemeliharaan format Online Order sementara."
                        className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-white border border-rose-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-xs text-gray-600">
                  <span className="font-semibold text-gray-800">Online Order (Simulasi Harga):</span> Fitur ini
                  khusus untuk tenant paket <span className="font-semibold">Enterprise</span> dan otomatis nonaktif
                  pada paket selain Enterprise.
                </div>
              )}

              {/* Catatan Perjanjian & Masa Berlaku */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Catatan Syarat &amp; Perjanjian (opsional)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={tenantForm.customAgreementNote}
                    onChange={(e) =>
                      setTenantForm((prev) => ({
                        ...prev,
                        customAgreementNote: e.target.value,
                      }))
                    }
                    placeholder="Contoh: Add-on AI disetujui via WA 12 Des, paket Pro + kuota 200/hari."
                    className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Masa Berlaku Custom (opsional)
                  </label>
                  <input
                    type="date"
                    value={tenantForm.customExpiresAt}
                    onChange={(e) =>
                      setTenantForm((prev) => ({
                        ...prev,
                        customExpiresAt: e.target.value,
                      }))
                    }
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                  {tenantForm.customExpiresAt ? (
                    <button
                      type="button"
                      onClick={() => setTenantForm((prev) => ({ ...prev, customExpiresAt: '' }))}
                      className="text-[11px] font-semibold text-gray-500 hover:text-red-600 mt-1"
                    >
                      Hapus tanggal (tanpa batas)
                    </button>
                  ) : (
                    <p className="text-[11px] text-gray-500 mt-1">Kosong = tanpa batas waktu</p>
                  )}
                </div>
              </div>

              {/* Override Model & Batas Harian */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-gray-100">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-gray-700">
                    Override Model AI per Tenant (opsional)
                  </label>
                  <select
                    value={selectedTenantModelPreset}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '') {
                        setTenantForm((prev) => ({ ...prev, modelOverride: '' }));
                      } else if (val !== '__custom__') {
                        setTenantForm((prev) => ({ ...prev, modelOverride: val }));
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
                    value={tenantForm.modelOverride}
                    onChange={(e) =>
                      setTenantForm((prev) => ({ ...prev, modelOverride: e.target.value }))
                    }
                    placeholder={`Kosong = ${platformConfig.defaultModel}`}
                    className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-2">
                    Override Batas Harian / Cabang (opsional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    step={1}
                    value={tenantForm.dailyAiLimitOverride}
                    onChange={(e) =>
                      setTenantForm((prev) => ({
                        ...prev,
                        dailyAiLimitOverride: e.target.value,
                      }))
                    }
                    placeholder={`Kosong = default (${platformConfig.defaultDailyLimitPerBranch})`}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm tabular-nums bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                  <p className="text-[11px] text-gray-500 mt-1.5">
                    Kosongkan untuk mengikuti default platform ({platformConfig.defaultDailyLimitPerBranch}/cabang/hari).
                    Isi <span className="font-mono">0</span> untuk tanpa batas.
                  </p>
                </div>
              </div>

              {editingTenant.entitlement.updatedAt && (
                <p className="text-[11px] text-gray-500 pt-1">
                  Terakhir diubah: {formatDateTimeId(editingTenant.entitlement.updatedAt)}
                  {editingTenant.entitlement.updatedByEmail
                    ? ` oleh ${editingTenant.entitlement.updatedByEmail}`
                    : ''}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-200">
                <button
                  type="button"
                  disabled={isSavingTenant}
                  onClick={() => setEditingTenant(null)}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingTenant}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:opacity-50"
                >
                  {isSavingTenant ? 'Menyimpan...' : 'Simpan Izin Tenant'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dialog Konfirmasi In-Frame untuk Semua Aksi Sensitif Kontrol AI */}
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
