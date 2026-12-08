import { isSupabaseConfigured, supabase as prodSupabase } from '../../supabaseClient';
import {
  getCurrentUtcDateYmd,
  mapDbRowToBranchChatMessage,
  type BranchDailyChatMessage,
} from './branchTeamChat';

export type BranchTimezone = 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';
export type BranchWorkMode = 'non_shift' | 'shift';
export type ScheduleMessageMode = 'custom' | 'natural_template' | 'ai_natural';
export type SchedulePurpose =
  | 'opening'
  | 'break'
  | 'shift_change'
  | 'closing'
  | 'custom_notice';

export interface BranchWorkHours {
  start: string;
  end: string;
}

export interface BranchShiftItem {
  id: string;
  name: string;
  start: string;
  end: string;
}

export interface BranchAiScheduleSlot {
  id: string;
  enabled: boolean;
  time: string;
  purpose: SchedulePurpose;
  label: string;
  shiftName: string;
  roomTag: string;
  mode: ScheduleMessageMode;
  customText: string;
  daysOfWeek: number[];
}

export interface BranchAiAllowedTopics {
  orders: boolean;
  receivables: boolean;
  production: boolean;
  inventory: boolean;
}

export interface BranchChatAiSettings {
  tenantId: string;
  branchId: string;
  reminderEnabled: boolean;
  aiEnabled: boolean;
  botName: string;
  botHandle: string;
  timezone: BranchTimezone;
  cityRegion: string;
  workMode: BranchWorkMode;
  workHours: BranchWorkHours;
  shifts: BranchShiftItem[];
  schedules: BranchAiScheduleSlot[];
  allowedTopics: BranchAiAllowedTopics;
  updatedAt: string | null;
  updatedByName: string | null;
}

export type EffectiveAiLockReason =
  | 'GLOBAL_KILL_SWITCH'
  | 'TENANT_FORCE_DISABLED'
  | 'ACCESS_REVOKED'
  | 'CUSTOM_EXPIRED'
  | 'ENTERPRISE_REQUIRED'
  | null;

export interface EffectiveAiAccessStatus {
  canUseInteractiveAi: boolean;
  accessSource: 'enterprise_plan' | 'custom_granted' | 'locked';
  lockReason: EffectiveAiLockReason;
  lockMessage: string;
  isForceDisabled: boolean;
  customExpiresAt: string | null;
  dailyLimit: number;
}

export interface BranchChatAiConfigResponse {
  ok: boolean;
  schemaNotReady?: boolean;
  settings: BranchChatAiSettings;
  access: EffectiveAiAccessStatus;
  canEdit: boolean;
  error?: string;
}

export interface BranchChatAiReplyResult {
  ok: boolean;
  chatMessage?: BranchDailyChatMessage;
  code?: string;
  error?: string;
}

export interface BranchChatAiScheduleTickResult {
  ok: boolean;
  dispatched: BranchDailyChatMessage[];
}

export const BRANCH_CHAT_AI_CONFIG_EVENT = 'nala:branch-chat-ai-config-changed';

export const BRANCH_TIMEZONE_OPTIONS: Array<{ value: BranchTimezone; label: string; short: string }> = [
  { value: 'Asia/Jakarta', label: 'WIB (Waktu Indonesia Barat)', short: 'WIB' },
  { value: 'Asia/Makassar', label: 'WITA (Waktu Indonesia Tengah)', short: 'WITA' },
  { value: 'Asia/Jayapura', label: 'WIT (Waktu Indonesia Timur)', short: 'WIT' },
];

export const SCHEDULE_PURPOSE_OPTIONS: Array<{ value: SchedulePurpose; label: string }> = [
  { value: 'opening', label: 'Sapaan Masuk Kerja' },
  { value: 'break', label: 'Pengingat Istirahat' },
  { value: 'shift_change', label: 'Pergantian Shift' },
  { value: 'closing', label: 'Notice Pulang / Tutup' },
  { value: 'custom_notice', label: 'Pengingat Khusus' },
];

export const DAY_OF_WEEK_OPTIONS: Array<{ value: number; short: string }> = [
  { value: 1, short: 'Sen' },
  { value: 2, short: 'Sel' },
  { value: 3, short: 'Rab' },
  { value: 4, short: 'Kam' },
  { value: 5, short: 'Jum' },
  { value: 6, short: 'Sab' },
  { value: 0, short: 'Min' },
];

const DEMO_AI_SETTINGS_STORAGE_KEY = 'nala_demo_branch_chat_ai_settings_v1';
const DEMO_AI_DISPATCH_LOG_KEY = 'nala_demo_branch_chat_ai_dispatch_v1';
const DEMO_CHAT_STORAGE_KEY = 'nala_demo_branch_daily_chats_v2';

export const buildDefaultBranchChatAiSettings = (
  tenantId = '',
  branchId = ''
): BranchChatAiSettings => ({
  tenantId,
  branchId,
  reminderEnabled: false,
  aiEnabled: false,
  botName: 'Nala Bot',
  botHandle: 'nala.bot',
  timezone: 'Asia/Jakarta',
  cityRegion: '',
  workMode: 'non_shift',
  workHours: { start: '08:00', end: '17:00' },
  shifts: [
    { id: 'shift-pagi', name: 'Shift Pagi', start: '08:00', end: '16:00' },
    { id: 'shift-sore', name: 'Shift Sore', start: '15:00', end: '22:00' },
  ],
  schedules: [
    {
      id: 'slot-masuk',
      enabled: true,
      time: '08:00',
      purpose: 'opening',
      label: 'Sapaan Masuk Kerja',
      shiftName: '',
      roomTag: 'Semua',
      mode: 'natural_template',
      customText: '',
      daysOfWeek: [1, 2, 3, 4, 5, 6],
    },
    {
      id: 'slot-istirahat',
      enabled: false,
      time: '12:00',
      purpose: 'break',
      label: 'Pengingat Istirahat',
      shiftName: '',
      roomTag: 'Semua',
      mode: 'natural_template',
      customText: '',
      daysOfWeek: [1, 2, 3, 4, 5, 6],
    },
    {
      id: 'slot-pulang',
      enabled: false,
      time: '17:00',
      purpose: 'closing',
      label: 'Notice Pulang & Estafet',
      shiftName: '',
      roomTag: 'Semua',
      mode: 'natural_template',
      customText: '',
      daysOfWeek: [1, 2, 3, 4, 5, 6],
    },
  ],
  allowedTopics: {
    orders: true,
    receivables: false,
    production: true,
    inventory: true,
  },
  updatedAt: null,
  updatedByName: null,
});

export const buildDefaultDemoAiSettings = (): BranchChatAiSettings => ({
  ...buildDefaultBranchChatAiSettings('demo-tenant', 'demo-branch'),
  reminderEnabled: true,
  aiEnabled: true,
  cityRegion: 'Jakarta',
  allowedTopics: {
    orders: true,
    receivables: true,
    production: true,
    inventory: true,
  },
});

export const buildLockedAccessFallback = (): EffectiveAiAccessStatus => ({
  canUseInteractiveAi: false,
  accessSource: 'locked',
  lockReason: 'ENTERPRISE_REQUIRED',
  lockMessage:
    'Asisten AI pintar (@nala.bot) eksklusif Paket Enterprise atau dapat diajukan melalui request khusus & perjanjian ke pengembang. Mode Pengingat Otomatis tetap dapat digunakan.',
  isForceDisabled: false,
  customExpiresAt: null,
  dailyLimit: 150,
});

export const buildDemoAccessStatus = (): EffectiveAiAccessStatus => ({
  canUseInteractiveAi: true,
  accessSource: 'enterprise_plan',
  lockReason: null,
  lockMessage: '',
  isForceDisabled: false,
  customExpiresAt: null,
  dailyLimit: 150,
});

export const sanitizeClientBotHandle = (raw: string): string => {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9._-]+/g, '')
    .slice(0, 24);
  return cleaned || 'nala.bot';
};

export const escapeRegExp = (str: string): string =>
  str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Mengecek apakah pesan mengandung mention @<botHandle> secara akurat.
 */
export const hasAiBotMention = (message: string, botHandle: string): boolean => {
  const handle = sanitizeClientBotHandle(botHandle);
  if (!message || !handle) return false;
  const regex = new RegExp(`(^|[\\s(])@${escapeRegExp(handle)}(?=$|[\\s,.:;!?/)])`, 'i');
  return regex.test(message);
};

export const dispatchBranchChatAiConfigChanged = (
  tenantId: string,
  branchId: string,
  settings: BranchChatAiSettings,
  access: EffectiveAiAccessStatus
): void => {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(BRANCH_CHAT_AI_CONFIG_EVENT, {
        detail: { tenantId, branchId, settings, access },
      })
    );
  } catch {
    // Ignore event error
  }
};

async function resolveBearerToken(explicitGetter?: () => Promise<string | null>): Promise<string | null> {
  if (explicitGetter) {
    try {
      const tok = await explicitGetter();
      if (tok) return tok;
    } catch {
      // Fallback below
    }
  }
  if (!isSupabaseConfigured || !prodSupabase) return null;
  try {
    const { data } = await prodSupabase.auth.getSession();
    return data.session?.access_token || null;
  } catch {
    return null;
  }
}

// ============================================================================
// ISOLATED DEMO MODE STORE & SIMULATOR (ZERO PRODUCTION ACCESS / ZERO LLM COST)
// ============================================================================

const readDemoAiSettings = (): BranchChatAiSettings => {
  if (typeof window === 'undefined') return buildDefaultDemoAiSettings();
  try {
    const raw = window.sessionStorage.getItem(DEMO_AI_SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BranchChatAiSettings>;
      return {
        ...buildDefaultDemoAiSettings(),
        ...parsed,
        tenantId: 'demo-tenant',
        branchId: 'demo-branch',
        allowedTopics: {
          ...buildDefaultDemoAiSettings().allowedTopics,
          ...(parsed.allowedTopics || {}),
        },
        workHours: {
          ...buildDefaultDemoAiSettings().workHours,
          ...(parsed.workHours || {}),
        },
      };
    }
  } catch {
    // Ignore storage error
  }
  return buildDefaultDemoAiSettings();
};

const writeDemoAiSettings = (settings: BranchChatAiSettings): void => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(DEMO_AI_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage error
  }
};

const appendDemoChatMessage = (utcYmd: string, msg: BranchDailyChatMessage): void => {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(DEMO_CHAT_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as { utcYmd?: string; messages?: BranchDailyChatMessage[] }) : null;
    const existing = parsed?.utcYmd === utcYmd && Array.isArray(parsed.messages) ? parsed.messages : [];
    window.sessionStorage.setItem(
      DEMO_CHAT_STORAGE_KEY,
      JSON.stringify({ utcYmd, messages: [...existing, msg] })
    );
  } catch {
    // Ignore storage error
  }
};

const simulateDemoAiReplyText = (message: string, settings: BranchChatAiSettings): string => {
  const low = message.toLowerCase();

  if (/(coding|koding|source\s*code|supabase|postgres|react|typescript|system\s*prompt|hpp|modal|gaji|prive)/i.test(low)) {
    return 'Maaf, informasi teknis sistem maupun data sensitif tidak dapat diakses melalui chat tim.';
  }

  if (/\bbudi\b/i.test(low) && !/santoso|pratama/i.test(low)) {
    return 'Ada beberapa nama cocok untuk "Budi":\n1. Budi Santoso\n2. Budi Pratama\nSebutkan nama lengkapnya.';
  }

  if (/budi\s+santoso/i.test(low)) {
    if (!settings.allowedTopics.orders) {
      return 'Akses info order sedang dinonaktifkan di pengaturan AI cabang ini.';
    }
    const payPart = settings.allowedTopics.receivables ? ' · Bayar: DP (Sisa Rp150.000)' : '';
    const prodPart = settings.allowedTopics.production ? ' · Produksi: Proses Cetak' : '';
    return `#INV-104 | Budi Santoso | Spanduk Flexi 340 (3x1m)${prodPart}${payPart}`;
  }

  if (/budi\s+pratama/i.test(low)) {
    if (!settings.allowedTopics.orders) {
      return 'Akses info order sedang dinonaktifkan di pengaturan AI cabang ini.';
    }
    const payPart = settings.allowedTopics.receivables ? ' · Bayar: Lunas' : '';
    const prodPart = settings.allowedTopics.production ? ' · Produksi: Siap Ambil' : '';
    return `#INV-109 | Budi Pratama | X-Banner 60x160cm (2 pcs)${prodPart}${payPart}`;
  }

  if (/(piutang|tagihan|belum\s+lunas|tempo)/i.test(low)) {
    if (!settings.allowedTopics.receivables) {
      return 'Akses info piutang/tagihan sedang dinonaktifkan di pengaturan AI cabang ini.';
    }
    return 'Piutang aktif Cabang Demo: 2 nota (total sisa Rp425.000).\n1. #INV-104 Budi Santoso — Sisa Rp150.000 (DP)\n2. #INV-108 CV Maju Jaya — Sisa Rp275.000 (Belum Lunas)';
  }

  if (/(stok|bahan|flexi|tinta|roll|inventaris)/i.test(low)) {
    if (!settings.allowedTopics.inventory) {
      return 'Akses info stok/bahan sedang dinonaktifkan di pengaturan AI cabang ini.';
    }
    return 'Stok menipis Cabang Demo:\n1. Flexi 340gr — 1 roll\n2. Tinta Cyan Eco-Solvent — 2 botol';
  }

  if (/(produksi|antrian|cetak|siap\s+ambil)/i.test(low)) {
    if (!settings.allowedTopics.production) {
      return 'Akses info produksi/antrian sedang dinonaktifkan di pengaturan AI cabang ini.';
    }
    return 'Antrian Cabang Demo: 2 Dalam Antrian, 1 Proses Cetak (#INV-104), 1 Siap Ambil (#INV-109).';
  }

  if (!settings.allowedTopics.orders) {
    return 'Akses info order sedang dinonaktifkan di pengaturan AI cabang ini.';
  }
  return 'Ringkasan Cabang Demo hari ini: 4 order aktif (2 antrian, 1 proses cetak, 1 siap ambil).\nSebutkan nomor nota atau nama pelanggan (mis. "info order Budi") untuk detail cepat.';
};

// ============================================================================
// PUBLIC CLIENT OPERATIONS
// ============================================================================

export const fetchBranchChatAiConfig = async (params: {
  tenantId: string;
  branchId: string;
  isDemoMode: boolean;
  getAccessToken?: () => Promise<string | null>;
}): Promise<BranchChatAiConfigResponse> => {
  if (params.isDemoMode) {
    return {
      ok: true,
      settings: readDemoAiSettings(),
      access: buildDemoAccessStatus(),
      canEdit: true,
    };
  }

  const fallbackSettings = buildDefaultBranchChatAiSettings(params.tenantId, params.branchId);
  const token = await resolveBearerToken(params.getAccessToken);
  if (!token || !params.branchId) {
    return {
      ok: false,
      settings: fallbackSettings,
      access: buildLockedAccessFallback(),
      canEdit: false,
    };
  }

  try {
    const res = await fetch(
      `/api/branch-chat/ai-config?branchId=${encodeURIComponent(params.branchId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        settings: fallbackSettings,
        access: buildLockedAccessFallback(),
        canEdit: false,
        error: json?.error || 'Gagal memuat pengaturan AI Chat Tim.',
      };
    }

    return {
      ok: true,
      schemaNotReady: Boolean(json.schemaNotReady),
      settings: json.settings || fallbackSettings,
      access: json.access || buildLockedAccessFallback(),
      canEdit: Boolean(json.canEdit),
    };
  } catch {
    return {
      ok: false,
      settings: fallbackSettings,
      access: buildLockedAccessFallback(),
      canEdit: false,
      error: 'Gagal menghubungi server untuk pengaturan AI Chat Tim.',
    };
  }
};

export const saveBranchChatAiConfig = async (params: {
  tenantId: string;
  branchId: string;
  settings: BranchChatAiSettings;
  isDemoMode: boolean;
  getAccessToken?: () => Promise<string | null>;
}): Promise<{
  ok: boolean;
  settings?: BranchChatAiSettings;
  access?: EffectiveAiAccessStatus;
  error?: string;
}> => {
  if (params.isDemoMode) {
    const sanitized: BranchChatAiSettings = {
      ...params.settings,
      tenantId: 'demo-tenant',
      branchId: 'demo-branch',
      botName: params.settings.botName.trim().slice(0, 40) || 'Nala Bot',
      botHandle: sanitizeClientBotHandle(params.settings.botHandle),
      cityRegion: params.settings.cityRegion.trim().slice(0, 80),
      updatedAt: new Date().toISOString(),
    };
    const demoAccess = buildDemoAccessStatus();
    writeDemoAiSettings(sanitized);
    dispatchBranchChatAiConfigChanged('demo-tenant', 'demo-branch', sanitized, demoAccess);
    return { ok: true, settings: sanitized, access: demoAccess };
  }

  const token = await resolveBearerToken(params.getAccessToken);
  if (!token) {
    return { ok: false, error: 'Sesi login tidak ditemukan. Silakan masuk ulang.' };
  }

  try {
    const res = await fetch('/api/branch-chat/ai-config', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        branchId: params.branchId,
        settings: params.settings,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json?.error || 'Gagal menyimpan pengaturan AI & Pengingat.' };
    }

    if (json.settings && json.access) {
      dispatchBranchChatAiConfigChanged(
        params.tenantId,
        params.branchId,
        json.settings,
        json.access
      );
    }

    return {
      ok: true,
      settings: json.settings,
      access: json.access,
    };
  } catch {
    return { ok: false, error: 'Gagal menghubungi server saat menyimpan pengaturan AI.' };
  }
};

export const requestBranchChatAiReply = async (params: {
  branchId: string;
  roomTag: string;
  message: string;
  isDemoMode: boolean;
  getAccessToken?: () => Promise<string | null>;
}): Promise<BranchChatAiReplyResult> => {
  if (params.isDemoMode) {
    const settings = readDemoAiSettings();
    if (!settings.aiEnabled) {
      return {
        ok: false,
        code: 'AI_DISABLED_IN_BRANCH',
        error: `Asisten AI (@${settings.botHandle}) belum diaktifkan di Pengaturan Chat Tim.`,
      };
    }

    const utcYmd = getCurrentUtcDateYmd();
    const replyText = simulateDemoAiReplyText(params.message, settings);
    const botMsg: BranchDailyChatMessage = {
      id: `demo-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tenantId: 'demo-tenant',
      branchId: 'demo-branch',
      chatDateUtc: utcYmd,
      senderUserId: '00000000-0000-4000-a000-000000000001',
      senderName: settings.botName,
      senderRole: 'AI Bot',
      roomTag: params.roomTag || 'Semua',
      message: replyText,
      isPinned: false,
      pinnedAt: null,
      pinnedByUserId: null,
      pinnedByName: null,
      isDeleted: false,
      deletedAt: null,
      deletedByUserId: null,
      deletedByName: null,
      deletedByRole: null,
      createdAt: new Date().toISOString(),
    };
    appendDemoChatMessage(utcYmd, botMsg);
    return { ok: true, chatMessage: botMsg };
  }

  const token = await resolveBearerToken(params.getAccessToken);
  if (!token) {
    return { ok: false, code: 'UNAUTHORIZED', error: 'Sesi login tidak ditemukan.' };
  }

  try {
    const res = await fetch('/api/branch-chat/ai-reply', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        branchId: params.branchId,
        roomTag: params.roomTag,
        message: params.message,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        code: json?.code || 'ERROR',
        error: json?.error || 'Asisten AI belum dapat merespons saat ini.',
      };
    }
    return {
      ok: true,
      chatMessage: json.chatMessage ? mapDbRowToBranchChatMessage(json.chatMessage) : undefined,
    };
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Gagal menghubungi layanan Asisten AI.',
    };
  }
};

export const triggerBranchChatScheduleTick = async (params: {
  branchId: string;
  isDemoMode: boolean;
  getAccessToken?: () => Promise<string | null>;
}): Promise<BranchChatAiScheduleTickResult> => {
  if (params.isDemoMode) {
    const settings = readDemoAiSettings();
    if (!settings.reminderEnabled || settings.schedules.length === 0) {
      return { ok: true, dispatched: [] };
    }
    const utcYmd = getCurrentUtcDateYmd();
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: settings.timezone,
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    let h = Number(parts.find((p) => p.type === 'hour')?.value || '0');
    if (h === 24) h = 0;
    const m = Number(parts.find((p) => p.type === 'minute')?.value || '0');
    const nowMins = h * 60 + m;
    const weekdayMap: Record<string, number> = {
      sun: 0,
      mon: 1,
      tue: 2,
      wed: 3,
      thu: 4,
      fri: 5,
      sat: 6,
    };
    const dayOfWeek =
      weekdayMap[(parts.find((p) => p.type === 'weekday')?.value || '').toLowerCase()] ??
      now.getDay();

    let sentMap: Record<string, boolean> = {};
    if (typeof window !== 'undefined') {
      try {
        const raw = window.sessionStorage.getItem(DEMO_AI_DISPATCH_LOG_KEY);
        if (raw) sentMap = JSON.parse(raw) || {};
      } catch {
        sentMap = {};
      }
    }

    const dispatched: BranchDailyChatMessage[] = [];
    const tzShort =
      BRANCH_TIMEZONE_OPTIONS.find((t) => t.value === settings.timezone)?.short || 'WIB';

    for (const slot of settings.schedules) {
      if (!slot.enabled || !slot.daysOfWeek.includes(dayOfWeek)) continue;
      const [sh, sm] = slot.time.split(':').map(Number);
      const slotMins = (Number.isFinite(sh) ? sh : 0) * 60 + (Number.isFinite(sm) ? sm : 0);
      const diff = nowMins - slotMins;
      if (diff < 0 || diff > 15) continue;

      const key = `${utcYmd}:${slot.id}`;
      if (sentMap[key]) continue;
      sentMap[key] = true;

      const text =
        slot.mode === 'custom' && slot.customText.trim()
          ? slot.customText.trim()
          : `Pengingat ${slot.label} (${slot.time} ${tzShort}) untuk tim Cabang Demo${settings.cityRegion ? ` (${settings.cityRegion})` : ''}. Pastikan estafet order & antrian berjalan lancar.`;

      const msg: BranchDailyChatMessage = {
        id: `demo-sched-${Date.now()}-${slot.id}`,
        tenantId: 'demo-tenant',
        branchId: 'demo-branch',
        chatDateUtc: utcYmd,
        senderUserId: '00000000-0000-4000-a000-000000000002',
        senderName: `${settings.botName} · Pengingat`,
        senderRole: 'Pengingat',
        roomTag: slot.roomTag || 'Semua',
        message: text,
        isPinned: false,
        pinnedAt: null,
        pinnedByUserId: null,
        pinnedByName: null,
        isDeleted: false,
        deletedAt: null,
        deletedByUserId: null,
        deletedByName: null,
        deletedByRole: null,
        createdAt: new Date().toISOString(),
      };
      appendDemoChatMessage(utcYmd, msg);
      dispatched.push(msg);
    }

    if (typeof window !== 'undefined' && dispatched.length > 0) {
      try {
        window.sessionStorage.setItem(DEMO_AI_DISPATCH_LOG_KEY, JSON.stringify(sentMap));
      } catch {
        // Ignore storage error
      }
    }

    return { ok: true, dispatched };
  }

  const token = await resolveBearerToken(params.getAccessToken);
  if (!token || !params.branchId) {
    return { ok: false, dispatched: [] };
  }

  try {
    const res = await fetch('/api/branch-chat/ai-schedule-tick', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ branchId: params.branchId }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, dispatched: [] };
    const rows = Array.isArray(json.dispatched) ? json.dispatched : [];
    const dispatched = rows
      .map((item: { chatMessage?: Record<string, unknown> }) =>
        item?.chatMessage ? mapDbRowToBranchChatMessage(item.chatMessage) : null
      )
      .filter((m: BranchDailyChatMessage | null): m is BranchDailyChatMessage => Boolean(m));
    return { ok: true, dispatched };
  } catch {
    return { ok: false, dispatched: [] };
  }
};
