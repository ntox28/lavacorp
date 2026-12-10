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

export type BranchAiLanguageStyle =
  | 'id_gaul'
  | 'id_jawa'
  | 'id_sunda'
  | 'id_betawi'
  | 'auto_sender';

export type BranchAiLimitReplyVariant =
  | 'santai_gaul'
  | 'ringkas_sigap'
  | 'akrab_tim_owner'
  | 'custom';

export type MentionLimitHitReason = 'minute' | 'hour' | 'day' | 'input_too_long';

export interface BranchAiMentionLimits {
  maxPerMinute: number;
  maxPerHour: number;
  maxPerDay: number;
  maxInputChars: number;
  maxReplyChars: number;
  maxReplyLines: number;
}

export interface BranchAiChatPreferences {
  languageStyle: BranchAiLanguageStyle;
  mentionLimits: BranchAiMentionLimits;
  limitReplyVariant: BranchAiLimitReplyVariant;
  limitReplyCustomText: string;
}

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
  chatPreferences: BranchAiChatPreferences;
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
  limitReached?: boolean;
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

export const AI_LANGUAGE_STYLE_OPTIONS: Array<{
  value: BranchAiLanguageStyle;
  label: string;
  sample: string;
}> = [
  {
    value: 'id_gaul',
    label: 'Indonesia Santai Gaul',
    sample: 'Sip, lanjut gas terus ya! Lagi pada semangat mantengin antrian nih!',
  },
  {
    value: 'id_jawa',
    label: 'Indonesia – Jawa',
    sample: 'Siap Mas/Mbak, lanjut gas terus ya! Monggo dilanjut, semangat tenan!',
  },
  {
    value: 'id_sunda',
    label: 'Indonesia – Sunda',
    sample: 'Siap Kang/Teh, gaskeun terus! Mangga dilanjut, mantap pisan!',
  },
  {
    value: 'id_betawi',
    label: 'Indonesia – Betawi / Jakarta',
    sample: 'Mantap dah Bang/Mpok, lanjut gas terus! Beres semua pokoknya!',
  },
  {
    value: 'auto_sender',
    label: 'Otomatis Ikuti Bahasa Pengirim',
    sample: 'Menyesuaikan gaya bahasa atau logat pengirim pesan secara santai & luwes.',
  },
];

export const AI_LIMIT_REPLY_VARIANT_OPTIONS: Array<{
  value: BranchAiLimitReplyVariant;
  label: string;
  desc: string;
}> = [
  {
    value: 'santai_gaul',
    label: 'Santai & Gaul',
    desc: 'Nada rileks, akrab, dan luwes khas suasana kerja tim percetakan.',
  },
  {
    value: 'ringkas_sigap',
    label: 'Ringkas & Sigap',
    desc: 'To the point, singkat, dan langsung menginfokan jeda panggil ulang.',
  },
  {
    value: 'akrab_tim_owner',
    label: 'Akrab ke Tim & Owner',
    desc: 'Menyapa pengirim secara hangat dan tetap menyemangati ritme kerja tim.',
  },
  {
    value: 'custom',
    label: 'Teks Kustom',
    desc: 'Tulis sendiri kalimat balasan saat batas panggilan mention tercapai.',
  },
];

export const DEFAULT_BRANCH_AI_MENTION_LIMITS: BranchAiMentionLimits = {
  maxPerMinute: 6,
  maxPerHour: 40,
  maxPerDay: 150,
  maxInputChars: 300,
  maxReplyChars: 350,
  maxReplyLines: 4,
};

export const buildDefaultBranchAiChatPreferences = (): BranchAiChatPreferences => ({
  languageStyle: 'id_gaul',
  mentionLimits: { ...DEFAULT_BRANCH_AI_MENTION_LIMITS },
  limitReplyVariant: 'santai_gaul',
  limitReplyCustomText: '',
});

const VALID_LANGUAGE_STYLES = new Set<BranchAiLanguageStyle>([
  'id_gaul',
  'id_jawa',
  'id_sunda',
  'id_betawi',
  'auto_sender',
]);

const VALID_LIMIT_VARIANTS = new Set<BranchAiLimitReplyVariant>([
  'santai_gaul',
  'ringkas_sigap',
  'akrab_tim_owner',
  'custom',
]);

const clampInt = (raw: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
};

export const normalizeClientChatPreferences = (
  raw?: Partial<BranchAiChatPreferences> | null
): BranchAiChatPreferences => {
  const defaults = buildDefaultBranchAiChatPreferences();
  if (!raw || typeof raw !== 'object') return defaults;

  const lang = VALID_LANGUAGE_STYLES.has(raw.languageStyle as BranchAiLanguageStyle)
    ? (raw.languageStyle as BranchAiLanguageStyle)
    : defaults.languageStyle;

  const variant = VALID_LIMIT_VARIANTS.has(raw.limitReplyVariant as BranchAiLimitReplyVariant)
    ? (raw.limitReplyVariant as BranchAiLimitReplyVariant)
    : defaults.limitReplyVariant;

  const rawLimits = raw.mentionLimits || ({} as Partial<BranchAiMentionLimits>);
  return {
    languageStyle: lang,
    mentionLimits: {
      maxPerMinute: clampInt(rawLimits.maxPerMinute, 0, 60, defaults.mentionLimits.maxPerMinute),
      maxPerHour: clampInt(rawLimits.maxPerHour, 0, 500, defaults.mentionLimits.maxPerHour),
      maxPerDay: clampInt(rawLimits.maxPerDay, 0, 5000, defaults.mentionLimits.maxPerDay),
      maxInputChars: clampInt(rawLimits.maxInputChars, 60, 1000, defaults.mentionLimits.maxInputChars),
      maxReplyChars: clampInt(rawLimits.maxReplyChars, 120, 800, defaults.mentionLimits.maxReplyChars),
      maxReplyLines: clampInt(rawLimits.maxReplyLines, 1, 4, defaults.mentionLimits.maxReplyLines),
    },
    limitReplyVariant: variant,
    limitReplyCustomText:
      typeof raw.limitReplyCustomText === 'string'
        ? raw.limitReplyCustomText.trim().slice(0, 240)
        : '',
  };
};

/**
 * Menghasilkan pratinjau/balasan ketika batas panggilan mention (@) atau batas panjang pesan tercapai.
 * Bebas istilah teknis internal dan selaras dengan pilihan gaya bahasa serta varian pesan.
 */
export const buildMentionLimitReplyPreview = (params: {
  reason: MentionLimitHitReason;
  variant: BranchAiLimitReplyVariant;
  languageStyle: BranchAiLanguageStyle;
  botName: string;
  customText?: string;
  callerName?: string;
  maxInputChars?: number;
}): string => {
  const bot = (params.botName || '').trim() || 'Nala Bot';
  const caller = (params.callerName || '').trim() || 'Tim';
  const maxIn = params.maxInputChars ?? DEFAULT_BRANCH_AI_MENTION_LIMITS.maxInputChars;

  if (params.variant === 'custom' && params.customText && params.customText.trim()) {
    const cleanCustom = params.customText
      .trim()
      .replace(/\{bot\}/gi, bot)
      .replace(/\{nama\}/gi, caller)
      .replace(/\b(gemini|supabase|token|quota|sql|postgres|api[_\s-]?key)\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (cleanCustom) {
      return cleanCustom.slice(0, 240);
    }
  }

  const langKey: Exclude<BranchAiLanguageStyle, 'auto_sender'> =
    params.languageStyle === 'auto_sender' ? 'id_gaul' : params.languageStyle;

  if (params.reason === 'input_too_long') {
    if (params.variant === 'ringkas_sigap') {
      return `Pesan ke ${bot} melebihi batas ${maxIn} karakter. Mohon diringkas lalu kirim ulang ya.`;
    }
    if (params.variant === 'akrab_tim_owner') {
      if (langKey === 'id_jawa') {
        return `Siap ${caller}, pesannya kepanjangan dikit nih. Diringkas maksimal ${maxIn} karakter dulu ya, nanti ${bot} langsung bantu!`;
      }
      if (langKey === 'id_sunda') {
        return `Siap ${caller}, pesanna panjang teuing sakedik. Diringkes maksimal ${maxIn} karakter heula nya, engke ${bot} langsung ngabantos!`;
      }
      if (langKey === 'id_betawi') {
        return `Siap ${caller}, pesannya kepanjangan dikit nih. Ringkesin dulu maksimal ${maxIn} karakter ya, ntar ${bot} langsung gaskeun bantu!`;
      }
      return `Siap ${caller}, pesannya kepanjangan sedikit nih! Diringkas dulu maksimal ${maxIn} karakter ya, nanti ${bot} langsung bantu.`;
    }
    if (langKey === 'id_jawa') {
      return `Wih ceritane dawa tenan! Diringkas maksimal ${maxIn} karakter sek ya biar ${bot} cepat nangkap maksudnya.`;
    }
    if (langKey === 'id_sunda') {
      return `Wih pesanna panjang pisan! Diringkes maksimal ${maxIn} karakter heula nya supados ${bot} gancang ngartosna.`;
    }
    if (langKey === 'id_betawi') {
      return `Wih panjang bener pesannya! Ringkesin dulu maksimal ${maxIn} karakter ya biar ${bot} makin sat-set jawabnya.`;
    }
    return `Wih pesannya kepanjangan nih! Diringkas dulu maksimal ${maxIn} karakter ya biar ${bot} bisa langsung sat-set bantu.`;
  }

  if (params.variant === 'ringkas_sigap') {
    if (params.reason === 'minute') {
      return `Batas panggilan per menit untuk ${bot} sedang tercapai. Silakan panggil ulang dalam 1 menit.`;
    }
    if (params.reason === 'hour') {
      return `Batas panggilan per jam untuk ${bot} sudah tercapai. Silakan panggil kembali pada jam berikutnya.`;
    }
    return `Batas panggilan harian ${bot} untuk cabang ini sudah tercapai. Layanan siap digunakan kembali besok.`;
  }

  if (params.variant === 'akrab_tim_owner') {
    const byLang: Record<
      Exclude<BranchAiLanguageStyle, 'auto_sender'>,
      Record<'minute' | 'hour' | 'day', string>
    > = {
      id_gaul: {
        minute: `Siap ${caller}, panggilan ke ${bot} lagi padet banget barusan! Kasih jeda semenit dulu ya, habis itu langsung siap gas lagi.`,
        hour: `Semangat terus ${caller} dan tim! Batas panggilan ${bot} sejam ini sudah penuh, istirahat sebentar dulu lalu lanjut di jam berikutnya ya.`,
        day: `Keren banget kerja tim hari ini, ${caller}! Batas panggilan ${bot} hari ini sudah tercapai, besok siap nemenin tim lagi ya!`,
      },
      id_jawa: {
        minute: `Siap ${caller}, panggilan ke ${bot} nembe rame tenan! Kasih jeda sedela semenit dulu ya, habis itu langsung gas lagi.`,
        hour: `Semangat terus ${caller} lan tim! Batas panggilan ${bot} sejam iki udah penuh, ngaso sebentar dulu lalu lanjut di jam berikutnya ya.`,
        day: `Mantap tenan kerja tim hari ini, ${caller}! Batas panggilan ${bot} hari ini udah tercapai, besok siap nemenin tim lagi ya!`,
      },
      id_sunda: {
        minute: `Siap ${caller}, panggilan ka ${bot} nembe rame pisan! Kasih jeda samenit heula nya, engke langsung gaskeun deui.`,
        hour: `Sumanget terus ${caller} sareng tim! Batas panggilan ${bot} sajam ieu tos pinuh, rehat sakedap heula lajeng di jam salajengna nya.`,
        day: `Mantap pisan gawe tim dinten ieu, ${caller}! Batas panggilan ${bot} dinten ieu tos mentok, enjing siap marengan tim deui nya!`,
      },
      id_betawi: {
        minute: `Siap ${caller}, panggilan ke ${bot} lagi rame bener barusan! Kasih jeda semenit dulu dah, abis itu langsung gas lagi.`,
        hour: `Semangat terus ${caller} sama tim! Panggilan ${bot} sejam ini udah penuh, ngaso bentar dulu ntar lanjut lagi di jam berikutnya ya.`,
        day: `Mantap bener kerja tim hari ini, ${caller}! Batas panggilan ${bot} hari ini udah mentok, besok siap nemenin tim lagi ya!`,
      },
    };
    return byLang[langKey][params.reason];
  }

  // Default: santai_gaul
  const santaiByLang: Record<
    Exclude<BranchAiLanguageStyle, 'auto_sender'>,
    Record<'minute' | 'hour' | 'day', string>
  > = {
    id_gaul: {
      minute: `Wih santai dulu ya, panggilan ke ${bot} lagi rame banget barusan. Tarik napas bentar, panggil lagi semenit lagi ya!`,
      hour: `Wah, ${bot} barusan ngebut banget nih sejam ini. Istirahat sebentar dulu ya, nanti lanjut panggil lagi di jam berikutnya!`,
      day: `Mantap jiwa semangatnya hari ini! Batas panggilan ${bot} buat hari ini udah mentok nih, kita lanjut gas lagi besok ya!`,
    },
    id_jawa: {
      minute: `Wih alon-alon sek ya, panggilan ke ${bot} lagi rame tenan barusan. Ngaso sedela, coba panggil lagi semenit lagi ya!`,
      hour: `Wah ${bot} nembe lembur banget sejam iki. Istirahat sedela dulu ya, mengko dilanjut panggil lagi di jam berikutnya!`,
      day: `Mantap tenan semangatnya hari ini! Batas panggilan ${bot} hari ini udah penuh, besok kita lanjut gas lagi ya!`,
    },
    id_sunda: {
      minute: `Wih kalem heula nya, panggilan ka ${bot} keur rame pisan barusan. Rehat sakeudeung, cobian panggil deui samenit deui nya!`,
      hour: `Wah ${bot} nembe ngebut pisan sajam ieu. Istirahat heula sakedap nya, engke dilanjut panggil deui di jam salajengna!`,
      day: `Mantap pisan sumangetna dinten ieu! Batas panggilan ${bot} dinten ieu tos mentok, urang lanjut gaskeun deui enjing nya!`,
    },
    id_betawi: {
      minute: `Wih santai dulu dah, panggilan ke ${bot} lagi rame bener barusan. Ngaso bentar, panggil lagi semenit lagi ya!`,
      hour: `Wah ${bot} barusan ngebut bener sejam ini. Istirahat bentar dulu ya, ntar lanjut panggil lagi di jam berikutnya!`,
      day: `Mantap bener dah semangatnya hari ini! Batas panggilan ${bot} buat hari ini udah mentok, besok kita lanjut gas lagi ya!`,
    },
  };
  return santaiByLang[langKey][params.reason];
};

const DEMO_AI_SETTINGS_STORAGE_KEY = 'nala_demo_branch_chat_ai_settings_v1';
const DEMO_AI_DISPATCH_LOG_KEY = 'nala_demo_branch_chat_ai_dispatch_v1';
const DEMO_AI_MENTION_HISTORY_KEY = 'nala_demo_branch_chat_ai_mentions_v1';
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
  chatPreferences: buildDefaultBranchAiChatPreferences(),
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
  chatPreferences: buildDefaultBranchAiChatPreferences(),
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

const mergeClientSettingsWithDefaults = (
  tenantId: string,
  branchId: string,
  incoming?: Partial<BranchChatAiSettings> | null
): BranchChatAiSettings => {
  const defaults = buildDefaultBranchChatAiSettings(tenantId, branchId);
  if (!incoming || typeof incoming !== 'object') return defaults;
  return {
    ...defaults,
    ...incoming,
    tenantId: incoming.tenantId || tenantId,
    branchId: incoming.branchId || branchId,
    allowedTopics: {
      ...defaults.allowedTopics,
      ...(incoming.allowedTopics || {}),
    },
    workHours: {
      ...defaults.workHours,
      ...(incoming.workHours || {}),
    },
    chatPreferences: normalizeClientChatPreferences(incoming.chatPreferences),
  };
};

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
        chatPreferences: normalizeClientChatPreferences(parsed.chatPreferences),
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

const readDemoMentionTimestamps = (utcYmd: string): number[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(DEMO_AI_MENTION_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { utcYmd?: string; timestamps?: number[] };
    if (parsed?.utcYmd !== utcYmd || !Array.isArray(parsed.timestamps)) return [];
    return parsed.timestamps.filter((t) => Number.isFinite(t));
  } catch {
    return [];
  }
};

const writeDemoMentionTimestamps = (utcYmd: string, timestamps: number[]): void => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      DEMO_AI_MENTION_HISTORY_KEY,
      JSON.stringify({ utcYmd, timestamps: timestamps.slice(-600) })
    );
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
  const lang = settings.chatPreferences.languageStyle;

  if (/(coding|koding|source\s*code|supabase|postgres|react|typescript|system\s*prompt|hpp|modal|gaji|prive)/i.test(low)) {
    return 'Maaf, informasi teknis sistem maupun data sensitif tidak dapat diakses melalui chat tim.';
  }

  if (/\bbudi\b/i.test(low) && !/santoso|pratama/i.test(low)) {
    return 'Ada beberapa nama cocok untuk "Budi":\n1. Budi Santoso\n2. Budi Pratama\nSebutkan nama lengkapnya.';
  }

  if (/budi\s+santoso/i.test(low)) {
    if (!settings.allowedTopics.orders) {
      return 'Akses info order sedang dinonaktifkan di pengaturan cabang ini.';
    }
    const wantsPay = /(harga|biaya|bayar|lunas|piutang|tagihan|sisa|dp)/i.test(low);
    const payPart = wantsPay && settings.allowedTopics.receivables ? ' · Bayar: DP (Sisa Rp150.000)' : '';
    const prodPart = settings.allowedTopics.production ? ' · Produksi: Proses Cetak' : '';
    return `#INV-104 | Budi Santoso | Spanduk Flexi 340 (3x1m)${prodPart}${payPart}`;
  }

  if (/budi\s+pratama/i.test(low)) {
    if (!settings.allowedTopics.orders) {
      return 'Akses info order sedang dinonaktifkan di pengaturan cabang ini.';
    }
    const wantsPay = /(harga|biaya|bayar|lunas|piutang|tagihan|sisa|dp)/i.test(low);
    const payPart = wantsPay && settings.allowedTopics.receivables ? ' · Bayar: Lunas' : '';
    const prodPart = settings.allowedTopics.production ? ' · Produksi: Siap Ambil' : '';
    return `#INV-109 | Budi Pratama | X-Banner 60x160cm (2 pcs)${prodPart}${payPart}`;
  }

  if (/(piutang|tagihan|belum\s+lunas|tempo)/i.test(low)) {
    if (!settings.allowedTopics.receivables) {
      return 'Akses info piutang/tagihan sedang dinonaktifkan di pengaturan cabang ini.';
    }
    return 'Piutang aktif Cabang Demo: 2 nota (total sisa Rp425.000).\n1. #INV-104 Budi Santoso — Sisa Rp150.000 (DP)\n2. #INV-108 CV Maju Jaya — Sisa Rp275.000 (Belum Lunas)';
  }

  if (/(stok|bahan|flexi|tinta|roll|inventaris)/i.test(low)) {
    if (!settings.allowedTopics.inventory) {
      return 'Akses info stok/bahan sedang dinonaktifkan di pengaturan cabang ini.';
    }
    return 'Stok menipis Cabang Demo:\n1. Flexi 340gr — 1 roll\n2. Tinta Cyan Eco-Solvent — 2 botol';
  }

  if (/(produksi|antrian|cetak|siap\s+ambil)/i.test(low)) {
    if (!settings.allowedTopics.production) {
      return 'Akses info produksi/antrian sedang dinonaktifkan di pengaturan cabang ini.';
    }
    return 'Antrian Cabang Demo: 2 Dalam Antrian, 1 Proses Cetak (#INV-104), 1 Siap Ambil (#INV-109).';
  }

  if (/(order|orderan|pesanan|nota|invoice|rekap)/i.test(low)) {
    if (!settings.allowedTopics.orders) {
      return 'Akses info order sedang dinonaktifkan di pengaturan cabang ini.';
    }
    return 'Ringkasan Cabang Demo hari ini: 4 order aktif (2 antrian, 1 proses cetak, 1 siap ambil).';
  }

  // Obrolan santai / gaul tanpa menawarkan topik data cabang secara memaksa
  if (lang === 'id_jawa') {
    return 'Siap, lanjut gas terus ya! Suasana tim lagi mantap tenan nih!';
  }
  if (lang === 'id_sunda') {
    return 'Siap Kang/Teh, gaskeun terus! Suasana tim keur mantap pisan yeuh!';
  }
  if (lang === 'id_betawi') {
    return 'Mantap jiwa dah! Lanjut gas terus ya, semangat tim!';
  }
  return 'Sip, lanjut gas terus ya! Hahaha mantap jiwa semangat timnya!';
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
        error: json?.error || 'Gagal memuat pengaturan Asisten Chat Tim.',
      };
    }

    return {
      ok: true,
      schemaNotReady: Boolean(json.schemaNotReady),
      settings: mergeClientSettingsWithDefaults(params.tenantId, params.branchId, json.settings),
      access: json.access || buildLockedAccessFallback(),
      canEdit: Boolean(json.canEdit),
    };
  } catch {
    return {
      ok: false,
      settings: fallbackSettings,
      access: buildLockedAccessFallback(),
      canEdit: false,
      error: 'Gagal menghubungi layanan pengaturan Asisten Chat Tim.',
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
  const normalizedPrefs = normalizeClientChatPreferences(params.settings.chatPreferences);

  if (params.isDemoMode) {
    const sanitized: BranchChatAiSettings = {
      ...params.settings,
      tenantId: 'demo-tenant',
      branchId: 'demo-branch',
      botName: params.settings.botName.trim().slice(0, 40) || 'Nala Bot',
      botHandle: sanitizeClientBotHandle(params.settings.botHandle),
      cityRegion: params.settings.cityRegion.trim().slice(0, 80),
      chatPreferences: normalizedPrefs,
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
        settings: {
          ...params.settings,
          chatPreferences: normalizedPrefs,
        },
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json?.error || 'Gagal menyimpan pengaturan Pengingat & Asisten Chat.' };
    }

    const mergedSaved = json.settings
      ? mergeClientSettingsWithDefaults(params.tenantId, params.branchId, json.settings)
      : undefined;

    if (mergedSaved && json.access) {
      dispatchBranchChatAiConfigChanged(
        params.tenantId,
        params.branchId,
        mergedSaved,
        json.access
      );
    }

    return {
      ok: true,
      settings: mergedSaved,
      access: json.access,
    };
  } catch {
    return { ok: false, error: 'Gagal menghubungi layanan saat menyimpan pengaturan.' };
  }
};

export const requestBranchChatAiReply = async (params: {
  branchId: string;
  roomTag: string;
  message: string;
  isDemoMode: boolean;
  callerName?: string;
  getAccessToken?: () => Promise<string | null>;
}): Promise<BranchChatAiReplyResult> => {
  if (params.isDemoMode) {
    const settings = readDemoAiSettings();
    if (!settings.aiEnabled) {
      return {
        ok: false,
        code: 'AI_DISABLED_IN_BRANCH',
        error: `Maaf, fitur ${settings.botName || 'Nala Bot'} belum diaktifkan.`,
      };
    }

    const utcYmd = getCurrentUtcDateYmd();
    const prefs = normalizeClientChatPreferences(settings.chatPreferences);
    const limits = prefs.mentionLimits;
    const nowMs = Date.now();
    const timestamps = readDemoMentionTimestamps(utcYmd);

    const strippedForLen = params.message
      .replace(new RegExp(`@${escapeRegExp(sanitizeClientBotHandle(settings.botHandle))}`, 'gi'), '')
      .replace(/@nala\.bot/gi, '')
      .trim();

    let limitHitReason: MentionLimitHitReason | null = null;
    if (strippedForLen.length > limits.maxInputChars) {
      limitHitReason = 'input_too_long';
    } else if (
      limits.maxPerMinute > 0 &&
      timestamps.filter((t) => nowMs - t < 60_000).length >= limits.maxPerMinute
    ) {
      limitHitReason = 'minute';
    } else if (
      limits.maxPerHour > 0 &&
      timestamps.filter((t) => nowMs - t < 3_600_000).length >= limits.maxPerHour
    ) {
      limitHitReason = 'hour';
    } else if (limits.maxPerDay > 0 && timestamps.length >= limits.maxPerDay) {
      limitHitReason = 'day';
    }

    let replyText = '';
    if (limitHitReason) {
      replyText = buildMentionLimitReplyPreview({
        reason: limitHitReason,
        variant: prefs.limitReplyVariant,
        languageStyle: prefs.languageStyle,
        botName: settings.botName,
        customText: prefs.limitReplyCustomText,
        callerName: params.callerName,
        maxInputChars: limits.maxInputChars,
      });
    } else {
      replyText = simulateDemoAiReplyText(params.message, settings);
      const lines = replyText.split('\n').slice(0, limits.maxReplyLines).join('\n');
      replyText =
        lines.length > limits.maxReplyChars
          ? `${lines.slice(0, Math.max(20, limits.maxReplyChars - 3))}...`
          : lines;
      writeDemoMentionTimestamps(utcYmd, [...timestamps, nowMs]);
    }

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
    return { ok: true, chatMessage: botMsg, limitReached: Boolean(limitHitReason) };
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
        error: json?.error || 'Asisten belum dapat merespons saat ini.',
      };
    }
    return {
      ok: true,
      chatMessage: json.chatMessage ? mapDbRowToBranchChatMessage(json.chatMessage) : undefined,
      limitReached: Boolean(json.limitReached),
    };
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Koneksi ke asisten sedang terkendala. Silakan coba lagi sebentar lagi.',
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
