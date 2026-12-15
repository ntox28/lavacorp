import { isSupabaseConfigured, supabase as prodSupabase } from '../../supabaseClient';
import {
  DEFAULT_TENANT_AI_SETTINGS,
  deriveTenantAiLabels,
  isDefaultBranchBotHandle,
  isDefaultBranchBotName,
  normalizeTenantAiSettings,
  type TenantAddonsAccessMap,
  type TenantAiDerivedLabels,
  type TenantAiSettings,
} from '../../shared/tenantAiTypes';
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

export type ScheduleStylePreset =
  | 'santai_gaul'
  | 'hangat_semangat'
  | 'ringkas_sigap'
  | 'jawa'
  | 'sunda'
  | 'betawi'
  | 'custom_prompt';

export interface BranchWeatherSnapshot {
  conditionText: string;
  temperatureC: number;
  locationLabel: string;
}

export interface BranchAiChatPreferences {
  languageStyle: BranchAiLanguageStyle;
  mentionLimits: BranchAiMentionLimits;
  limitReplyVariant: BranchAiLimitReplyVariant;
  limitReplyCustomText: string;
  weatherEnabled: boolean;
  entertainmentEnabled: boolean;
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
  stylePreset: ScheduleStylePreset;
  customStylePrompt: string;
  includeWeather: boolean;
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
  | 'TENANT_SUSPENDED'
  | 'TENANT_PAST_DUE'
  | 'TENANT_EXPIRED'
  | 'TENANT_INACTIVE'
  | 'ADDON_DISABLED'
  | 'REVOKED_BY_DEVELOPER'
  | 'DISABLED_BY_OWNER'
  | 'ADDON_NOT_STARTED'
  | 'ADDON_EXPIRED'
  | null;

export interface EffectiveAiAccessStatus {
  canUseReminders?: boolean;
  reminderLockMessage?: string;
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
  tenantAiSettings?: TenantAiSettings;
  access: EffectiveAiAccessStatus;
  canEdit: boolean;
  error?: string;
}

export type OnlineOrderLockReason =
  | 'ENTERPRISE_REQUIRED'
  | 'FORCE_DISABLED'
  | 'NOT_ENABLED'
  | 'DEMO_MODE'
  | 'TENANT_SUSPENDED'
  | 'TENANT_PAST_DUE'
  | 'TENANT_EXPIRED'
  | 'TENANT_INACTIVE'
  | 'ADDON_DISABLED'
  | 'REVOKED_BY_DEVELOPER'
  | 'DISABLED_BY_OWNER'
  | 'ADDON_NOT_STARTED'
  | 'ADDON_EXPIRED'
  | null;

export interface EffectiveOnlineOrderAccess {
  canUseOnlineOrder: boolean;
  enabled: boolean;
  isForceDisabled: boolean;
  forceDisabledReason: string;
  lockReason: OnlineOrderLockReason;
  lockMessage: string;
}

export interface TenantAiSettingsResponse {
  ok: boolean;
  settings: TenantAiSettings;
  labels: TenantAiDerivedLabels;
  access: EffectiveAiAccessStatus;
  onlineOrderAccess?: EffectiveOnlineOrderAccess;
  addons?: TenantAddonsAccessMap;
  addonsSchemaNotReady?: boolean;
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

export interface BranchSchedulePreviewResult {
  ok: boolean;
  message?: string;
  weather?: BranchWeatherSnapshot | null;
  usedAi?: boolean;
  effectiveMode?: ScheduleMessageMode;
  error?: string;
}

export interface BranchScheduleTestSendResult {
  ok: boolean;
  chatMessage?: BranchDailyChatMessage;
  weather?: BranchWeatherSnapshot | null;
  usedAi?: boolean;
  effectiveMode?: ScheduleMessageMode;
  error?: string;
}

export const BRANCH_CHAT_AI_CONFIG_EVENT = 'nala:branch-chat-ai-config-changed';
export const TENANT_AI_SETTINGS_EVENT = 'nala:tenant-ai-settings-changed';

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

export const SCHEDULE_STYLE_PRESET_OPTIONS: Array<{
  value: ScheduleStylePreset;
  label: string;
  desc: string;
}> = [
  {
    value: 'santai_gaul',
    label: 'Santai Gaul Percetakan',
    desc: 'Akrab, luwes, dan cocok untuk ritme tim produksi sehari-hari.',
  },
  {
    value: 'hangat_semangat',
    label: 'Hangat & Menyemangati',
    desc: 'Ramah, apresiatif, dan menyemangati tim memulai atau menutup kerja.',
  },
  {
    value: 'ringkas_sigap',
    label: 'Ringkas & Sigap',
    desc: 'Singkat, padat, dan langsung fokus koordinasi tugas operasional.',
  },
  {
    value: 'jawa',
    label: 'Indonesia – Jawa',
    desc: 'Nuansa ramah khas Jawa yang sopan dan tetap jelas dipahami semua staf.',
  },
  {
    value: 'sunda',
    label: 'Indonesia – Sunda',
    desc: 'Nuansa hangat khas Sunda yang akrab dan menyemangati tim.',
  },
  {
    value: 'betawi',
    label: 'Indonesia – Betawi / Jakarta',
    desc: 'Nuansa santai khas Jakarta yang luwes dan energik.',
  },
  {
    value: 'custom_prompt',
    label: 'Kustom (Arahan Sendiri)',
    desc: 'Tentukan sendiri gaya bahasa atau tambahan catatan khusus untuk jadwal ini.',
  },
];

const VALID_SCHEDULE_STYLE_PRESETS = new Set<ScheduleStylePreset>([
  'santai_gaul',
  'hangat_semangat',
  'ringkas_sigap',
  'jawa',
  'sunda',
  'betawi',
  'custom_prompt',
]);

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
  weatherEnabled: true,
  entertainmentEnabled: true,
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
    weatherEnabled:
      typeof raw.weatherEnabled === 'boolean' ? raw.weatherEnabled : defaults.weatherEnabled,
    entertainmentEnabled:
      typeof raw.entertainmentEnabled === 'boolean'
        ? raw.entertainmentEnabled
        : defaults.entertainmentEnabled,
  };
};

export const normalizeClientScheduleSlot = (
  raw: Partial<BranchAiScheduleSlot> | null | undefined,
  fallbackId = 'slot-1'
): BranchAiScheduleSlot => {
  const stylePreset: ScheduleStylePreset = VALID_SCHEDULE_STYLE_PRESETS.has(
    raw?.stylePreset as ScheduleStylePreset
  )
    ? (raw?.stylePreset as ScheduleStylePreset)
    : 'santai_gaul';
  return {
    id: raw?.id || fallbackId,
    enabled: Boolean(raw?.enabled ?? true),
    time: raw?.time || '08:00',
    purpose: raw?.purpose || 'custom_notice',
    label: raw?.label || 'Pengingat Tim',
    shiftName: raw?.shiftName || '',
    roomTag: raw?.roomTag || 'Semua',
    mode: raw?.mode || 'natural_template',
    customText: raw?.customText || '',
    daysOfWeek:
      Array.isArray(raw?.daysOfWeek) && raw.daysOfWeek.length > 0
        ? raw.daysOfWeek
        : [1, 2, 3, 4, 5, 6],
    stylePreset,
    customStylePrompt: typeof raw?.customStylePrompt === 'string' ? raw.customStylePrompt : '',
    includeWeather: typeof raw?.includeWeather === 'boolean' ? raw.includeWeather : false,
  };
};

export const stripRawHtmlTags = (text: string): string =>
  String(text || '')
    .replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6]|tr)\s*>/gi, '\n')
    .replace(/<\/?[a-z][a-z0-9]*(?:\s+[^<>]*)?\/?>/gi, '')
    .replace(/<\/?[a-z][a-z0-9]*(?:\s+[^<>]*)?$/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const stripTechnicalClientText = (text: string): string =>
  stripRawHtmlTags(text)
    .replace(/\b(gemini|supabase|token|quota|sql|postgres|api[_\s-]?key|open-?meteo)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

export const buildLocalSchedulePreviewText = (params: {
  slot: BranchAiScheduleSlot;
  branchName: string;
  cityRegion: string;
  timezone: BranchTimezone;
  weatherEnabled: boolean;
  weather?: BranchWeatherSnapshot | null;
}): string => {
  const tzShort =
    BRANCH_TIMEZONE_OPTIONS.find((t) => t.value === params.timezone)?.short || 'WIB';
  const timeLabel = `${params.slot.time || '08:00'} ${tzShort}`;
  const cleanCity = params.cityRegion.trim();
  const loc = cleanCity ? `${params.branchName} (${cleanCity})` : params.branchName;
  const shiftInfo = params.slot.shiftName ? ` ${params.slot.shiftName}` : '';
  const style = params.slot.stylePreset || 'santai_gaul';
  const effectiveWeather =
    params.weatherEnabled && params.slot.includeWeather && cleanCity
      ? params.weather || null
      : null;

  if (params.slot.mode === 'custom' && params.slot.customText.trim()) {
    let text = params.slot.customText
      .replace(/\{cabang\}/gi, params.branchName)
      .replace(/\{kota\}/gi, cleanCity || params.branchName)
      .replace(/\{jam\}/gi, timeLabel)
      .replace(/\{shift\}/gi, params.slot.shiftName || 'Tim');

    if (effectiveWeather) {
      text = text
        .replace(/\{cuaca\}/gi, effectiveWeather.conditionText)
        .replace(/\{suhu\}/gi, `${effectiveWeather.temperatureC}°C`);
    } else {
      text = text
        .replace(/\s*\(\s*\{(?:cuaca|suhu)\}(?:\s*[,/-]\s*\{(?:cuaca|suhu)\})?\s*\)/gi, '')
        .replace(/\{cuaca\}/gi, '')
        .replace(/\{suhu\}/gi, '');
    }
    return stripTechnicalClientText(text).slice(0, 500);
  }

  const area = effectiveWeather?.locationLabel || cleanCity || 'wilayah cabang';
  const isChallenging = effectiveWeather
    ? /(mendung|gerimis|hujan|berkabut|petir)/i.test(effectiveWeather.conditionText)
    : false;

  let weatherClause = '';
  if (effectiveWeather) {
    const cond = effectiveWeather.conditionText;
    const temp = `${effectiveWeather.temperatureC}°C`;
    switch (style) {
      case 'hangat_semangat':
        weatherClause = isChallenging
          ? `Walau cuaca lagi ${cond} dengan suhu ${temp} di wilayah ${area}, semoga kalian tetap semangat untuk aktivitas hari ini.`
          : `Cuaca lagi ${cond} dengan suhu ${temp} di wilayah ${area}, semoga makin semangat menjalani aktivitas hari ini.`;
        break;
      case 'ringkas_sigap':
        weatherClause = `Cuaca ${area}: ${cond} (${temp}).`;
        break;
      case 'jawa':
        weatherClause = isChallenging
          ? `Senajan cuaca lagi ${cond} (${temp}) ning wilayah ${area}, mugi-mugi tetep semangat lan lancar kerjane ya, Mas/Mbak.`
          : `Cuaca lagi ${cond} (${temp}) ning wilayah ${area}, mugi-mugi tambah semangat lan lancar garapane ya, Mas/Mbak.`;
        break;
      case 'sunda':
        weatherClause = isChallenging
          ? `Sanajan cuaca nuju ${cond} (${temp}) di wilayah ${area}, mugia tetep sumanget kanggo kagiatan dinten ieu nya, Kang/Teh.`
          : `Cuaca nuju ${cond} (${temp}) di wilayah ${area}, mugia langkung sumanget garap padamelan dinten ieu nya, Kang/Teh.`;
        break;
      case 'betawi':
        weatherClause = isChallenging
          ? `Biar cuaca lagi ${cond} (${temp}) di wilayah ${area}, semangat kerjaan jangan sampai kendor ya Bang/Mpok.`
          : `Cuaca lagi ${cond} (${temp}) di wilayah ${area}, mantap banget nih buat ngegas kerjaan hari ini Bang/Mpok.`;
        break;
      default:
        weatherClause = isChallenging
          ? `Walau cuaca lagi ${cond} dengan suhu ${temp} di wilayah ${area}, gas terus jangan kendor ya!`
          : `Cuaca lagi ${cond} dengan suhu ${temp} di wilayah ${area}, pas banget buat gas kerja hari ini!`;
        break;
    }
  }

  const baseByStyle: Record<ScheduleStylePreset, Record<SchedulePurpose, string>> = {
    santai_gaul: {
      opening: `Pagi tim${shiftInfo} ${loc} (${timeLabel})! Yuk cek antrian prioritas & siapin bahan biar orderan hari ini lancar jaya.`,
      break: `Sudah jam ${timeLabel} nih tim${shiftInfo} ${loc}! Waktunya istirahat bergantian ya, pastikan kasir & mesin tetap aman terjaga.`,
      shift_change: `Waktunya oper shift${shiftInfo} tim ${loc} (${timeLabel})! Jangan lupa estafet catatan order prioritas & kondisi bahan di chat ya.`,
      closing: `Sudah jam ${timeLabel} tim${shiftInfo} ${loc}! Sebelum pulang, cek nota pending, rapikan area kerja, dan matikan mesin yang tidak dipakai ya.`,
      custom_notice: `Info ${params.slot.label} (${timeLabel}) buat tim${shiftInfo} ${loc}! Yuk langsung koordinasi di ruang chat biar gercep.`,
    },
    hangat_semangat: {
      opening: `Semangat pagi tim${shiftInfo} ${loc} (${timeLabel})! Semoga hari ini dilancarkan rezekinya dan semua antrian selesai dengan rapi.`,
      break: `Pengingat istirahat (${timeLabel}) untuk tim${shiftInfo} ${loc}. Jangan lupa makan dan isi tenaga bergantian agar tetap fit melayani pelanggan.`,
      shift_change: `Terima kasih atas kerja kerasnya tim${shiftInfo} ${loc} (${timeLabel}). Mohon estafetkan progres order & catatan penting untuk tim berikutnya.`,
      closing: `Terima kasih untuk kerja keras hari ini, tim${shiftInfo} ${loc} (${timeLabel}). Cek kembali nota belum selesai, kas laci, dan pastikan mesin sudah aman sebelum pulang.`,
      custom_notice: `Pengingat ${params.slot.label} (${timeLabel}) untuk tim${shiftInfo} ${loc}. Semangat selalu dan mohon koordinasikan tindak lanjutnya di chat cabang.`,
    },
    ringkas_sigap: {
      opening: `Mulai operasional${shiftInfo} · ${loc} (${timeLabel}). Cek antrian prioritas, catatan sematan, dan kesiapan bahan sebelum produksi.`,
      break: `Jadwal istirahat${shiftInfo} (${timeLabel}) · ${loc}. Atur piket kasir/produksi bergantian dan amankan mesin aktif.`,
      shift_change: `Serah terima${shiftInfo} (${timeLabel}) · ${loc}. Estafetkan status order prioritas, nota pending, dan stok bahan di chat.`,
      closing: `Tutup operasional${shiftInfo} (${timeLabel}) · ${loc}. Cek nota pending, kas laci, matikan mesin, dan tulis catatan estafet besok.`,
      custom_notice: `Pengingat ${params.slot.label} (${timeLabel}) · ${loc}. Mohon tindak lanjuti sesuai pembagian tugas.`,
    },
    jawa: {
      opening: `Sugeng enjang tim${shiftInfo} ${loc} (${timeLabel})! Monggo dicek antrian prioritas lan bahan cetake, mugi lancar sedoyo dino iki ya Mas/Mbak.`,
      break: `Sampun jam ${timeLabel} Mas/Mbak tim${shiftInfo} ${loc}. Monggo istirahat gantian rumiyin, mesin lan kasir tetep dijagi nggih.`,
      shift_change: `Wancine ganti shift${shiftInfo} tim ${loc} (${timeLabel}). Monggo estafet catatan order prioritas lan stok bahan teng chat nggih Mas/Mbak.`,
      closing: `Matur nuwun kerja kerase dino iki tim${shiftInfo} ${loc} (${timeLabel}). Sakderenge kondur, monggo cek nota pending, kas, lan pateni mesin nggih.`,
      custom_notice: `Pengeling ${params.slot.label} (${timeLabel}) kanggo tim${shiftInfo} ${loc}. Monggo dikoordinasike bareng teng chat cabang nggih Mas/Mbak.`,
    },
    sunda: {
      opening: `Wilujeng enjing tim${shiftInfo} ${loc} (${timeLabel})! Hayu urang cek antrian prioritas sareng bahan cetak, mugia lancar sadayana Kang/Teh.`,
      break: `Tos tabuh ${timeLabel} Kang/Teh tim${shiftInfo} ${loc}. Mangga istirahat gantian heula, pastikeun kasir sareng mesin tetep aman nya.`,
      shift_change: `Waktosna gentos shift${shiftInfo} tim ${loc} (${timeLabel}). Mangga estafetkeun catetan order prioritas sareng stok bahan di chat nya Kang/Teh.`,
      closing: `Hatur nuhun kerja kerasna dinten ieu tim${shiftInfo} ${loc} (${timeLabel}). Sateuacan mulih, cek heula nota pending, kas, sareng pareuman mesin nya.`,
      custom_notice: `Info ${params.slot.label} (${timeLabel}) kanggo tim${shiftInfo} ${loc}. Mangga langsung dikoordinasikeun di ruang chat nya Kang/Teh.`,
    },
    betawi: {
      opening: `Semangat pagi tim${shiftInfo} ${loc} (${timeLabel})! Yuk cek antrian prioritas dan siapin bahan biar orderan hari ini beres semua, Bang/Mpok!`,
      break: `Udah jam ${timeLabel} nih tim${shiftInfo} ${loc}! Istirahat gantian dulu ya Bang/Mpok, jaga kasir sama mesin biar tetep aman.`,
      shift_change: `Waktunya ganti shift${shiftInfo} tim ${loc} (${timeLabel})! Jangan lupa oper catatan order prioritas sama kondisi bahan di chat ya Bang/Mpok.`,
      closing: `Mantap kerjaan hari ini tim${shiftInfo} ${loc} (${timeLabel})! Sebelum pulang, cek nota pending, kas laci, sama matiin mesin ya Bang/Mpok.`,
      custom_notice: `Info ${params.slot.label} (${timeLabel}) buat tim${shiftInfo} ${loc}! Langsung koordinasi di chat ya biar beres semua Bang/Mpok.`,
    },
    custom_prompt: {
      opening: `Selamat memulai aktivitas${shiftInfo}, tim ${loc} (${timeLabel}). Cek antrian prioritas dan kesiapan bahan hari ini ya.`,
      break: `Pengingat istirahat (${timeLabel}) untuk tim${shiftInfo} ${loc}. Atur giliran jaga agar layanan tetap berjalan lancar.`,
      shift_change: `Waktunya pergantian shift${shiftInfo} di ${loc} (${timeLabel}). Mohon estafetkan progres order dan catatan penting di chat cabang.`,
      closing: `Pengingat jam pulang${shiftInfo} (${timeLabel}) di ${loc}. Cek nota belum selesai, kas laci, dan matikan mesin sebelum pulang.`,
      custom_notice: `Pengingat ${params.slot.label} (${timeLabel}) untuk tim${shiftInfo} ${loc}. Mohon koordinasikan tindak lanjutnya di ruang chat cabang.`,
    },
  };

  const baseText =
    (baseByStyle[style] || baseByStyle.santai_gaul)[params.slot.purpose] ||
    baseByStyle.santai_gaul.custom_notice;

  const parts: string[] = [];
  if (weatherClause) {
    if (style === 'hangat_semangat' && params.slot.purpose === 'opening') {
      parts.push(`Semangat tim${shiftInfo}, ${weatherClause.charAt(0).toLowerCase()}${weatherClause.slice(1)}`);
      parts.push(`Selamat mulai kerja di ${loc} (${timeLabel}) — yuk cek antrian prioritas hari ini!`);
    } else {
      parts.push(baseText);
      parts.push(weatherClause);
    }
  } else {
    parts.push(baseText);
  }

  if (style === 'custom_prompt' && params.slot.customStylePrompt.trim()) {
    const cleanNote = stripTechnicalClientText(params.slot.customStylePrompt.trim()).slice(0, 180);
    if (cleanNote) parts.push(cleanNote);
  }

  return stripRawHtmlTags(parts.join(' ').replace(/\s{2,}/g, ' ').trim()).slice(0, 500);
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
    const cleanCustom = stripTechnicalClientText(
      params.customText
        .trim()
        .replace(/\{bot\}/gi, bot)
        .replace(/\{nama\}/gi, caller)
    );
    if (cleanCustom) {
      return stripRawHtmlTags(cleanCustom.slice(0, 240));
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
const DEMO_TENANT_AI_SETTINGS_STORAGE_KEY = 'nala_demo_tenant_ai_settings_v1';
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
      stylePreset: 'santai_gaul',
      customStylePrompt: '',
      includeWeather: false,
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
      stylePreset: 'ringkas_sigap',
      customStylePrompt: '',
      includeWeather: false,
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
      stylePreset: 'hangat_semangat',
      customStylePrompt: '',
      includeWeather: false,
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
  cityRegion: 'Karanganyar',
  allowedTopics: {
    orders: true,
    receivables: true,
    production: true,
    inventory: true,
  },
  chatPreferences: buildDefaultBranchAiChatPreferences(),
});

export const buildLockedAccessFallback = (): EffectiveAiAccessStatus => ({
  canUseReminders: true,
  reminderLockMessage: '',
  canUseInteractiveAi: false,
  accessSource: 'locked',
  lockReason: 'ENTERPRISE_REQUIRED',
  lockMessage:
    'Asisten AI pintar eksklusif Paket Enterprise atau dapat diajukan melalui request khusus & perjanjian ke pengembang. Mode Pengingat Otomatis tetap dapat digunakan sesuai paket aktif.',
  isForceDisabled: false,
  customExpiresAt: null,
  dailyLimit: 150,
});

export const buildDemoAccessStatus = (): EffectiveAiAccessStatus => ({
  canUseReminders: true,
  reminderLockMessage: '',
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

export const readDemoTenantAiSettings = (): TenantAiSettings => {
  if (typeof window === 'undefined') return { ...DEFAULT_TENANT_AI_SETTINGS };
  try {
    const raw = window.localStorage.getItem(DEMO_TENANT_AI_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TENANT_AI_SETTINGS };
    return normalizeTenantAiSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_TENANT_AI_SETTINGS };
  }
};

export const writeDemoTenantAiSettings = (settings: TenantAiSettings): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEMO_TENANT_AI_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage error
  }
};

let cachedTenantAiSettings: TenantAiSettings = normalizeTenantAiSettings(DEFAULT_TENANT_AI_SETTINGS);

export const getCachedTenantAiSettings = (isDemoMode = false): TenantAiSettings => {
  if (isDemoMode) {
    return readDemoTenantAiSettings();
  }
  return cachedTenantAiSettings;
};

export const setCachedTenantAiSettings = (settings: TenantAiSettings): void => {
  cachedTenantAiSettings = normalizeTenantAiSettings(settings);
};

export const buildLockedOnlineOrderAccessFallback = (
  lockReason: OnlineOrderLockReason = 'NOT_ENABLED',
  lockMessage = 'Fitur Online Order belum aktif untuk toko ini.'
): EffectiveOnlineOrderAccess => ({
  canUseOnlineOrder: false,
  enabled: false,
  isForceDisabled: lockReason === 'FORCE_DISABLED',
  forceDisabledReason: '',
  lockReason,
  lockMessage,
});

export const dispatchTenantAiSettingsChanged = (
  settings: TenantAiSettings,
  access?: EffectiveAiAccessStatus,
  onlineOrderAccess?: EffectiveOnlineOrderAccess
): void => {
  cachedTenantAiSettings = normalizeTenantAiSettings(settings);
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(TENANT_AI_SETTINGS_EVENT, {
        detail: { settings: cachedTenantAiSettings, access, onlineOrderAccess },
      })
    );
  } catch {
    // Ignore event error
  }
};

export const applyTenantAiDefaultsToClientBranchSettings = (
  branchSettings: BranchChatAiSettings,
  tenantAiSettings: TenantAiSettings
): BranchChatAiSettings => {
  const labels = deriveTenantAiLabels(tenantAiSettings.baseName);
  return {
    ...branchSettings,
    botName: isDefaultBranchBotName(branchSettings.botName)
      ? labels.assistantDisplayName
      : branchSettings.botName,
    botHandle: isDefaultBranchBotHandle(branchSettings.botHandle)
      ? labels.mentionHandle
      : branchSettings.botHandle,
  };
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
  const schedules = Array.isArray(incoming.schedules)
    ? incoming.schedules.map((slot, idx) => normalizeClientScheduleSlot(slot, `slot-${idx + 1}`))
    : defaults.schedules;
  return {
    ...defaults,
    ...incoming,
    tenantId: incoming.tenantId || tenantId,
    branchId: incoming.branchId || branchId,
    schedules,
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
      const demoDefaults = buildDefaultDemoAiSettings();
      const schedules = Array.isArray(parsed.schedules)
        ? parsed.schedules.map((slot, idx) => normalizeClientScheduleSlot(slot, `slot-${idx + 1}`))
        : demoDefaults.schedules;
      return {
        ...demoDefaults,
        ...parsed,
        tenantId: 'demo-tenant',
        branchId: 'demo-branch',
        schedules,
        allowedTopics: {
          ...demoDefaults.allowedTopics,
          ...(parsed.allowedTopics || {}),
        },
        workHours: {
          ...demoDefaults.workHours,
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

const DEMO_PAYMENT_ALLOWED_ROOMS = new Set<string>(['Admin', 'Kasir', 'Office']);
const DEMO_PAYMENT_OR_PRICE_RE =
  /\b(harga|harganya|biaya|biayanya|tarif|ongkos|total(?:nya)?|nominal|piutang|hutang|utang|tagihan|belum\s+lunas|lunas|sudah\s+bayar|udah\s+bayar|belum\s+bayar|sisa(?:nya)?\s+(?:bayar|tagihan|piutang|berapa)|kurang(?:nya)?\s+(?:bayar|berapa)|pembayaran|pelunasan|bayar(?:nya)?|tempo|dp|uang\s+muka|cicil(?:an)?|diskon|potongan|omzet|omset)\b/i;

const isDemoPaymentBlockedInRoom = (message: string, roomTag: string): boolean => {
  return !DEMO_PAYMENT_ALLOWED_ROOMS.has(roomTag) && DEMO_PAYMENT_OR_PRICE_RE.test(message);
};

const simulateDemoAiReplyText = (
  message: string,
  settings: BranchChatAiSettings,
  roomTag = 'Semua'
): string => {
  const low = message.toLowerCase();
  const lang = settings.chatPreferences.languageStyle;
  const canRevealPaymentInRoom = DEMO_PAYMENT_ALLOWED_ROOMS.has(roomTag);

  if (/(coding|koding|source\s*code|supabase|postgres|react|typescript|system\s*prompt|hpp|modal|gaji|prive)/i.test(low)) {
    return 'Maaf, informasi teknis sistem maupun data sensitif tidak dapat diakses melalui chat tim.';
  }

  if (!canRevealPaymentInRoom && DEMO_PAYMENT_OR_PRICE_RE.test(low)) {
    return 'Informasi harga, tagihan, dan status pembayaran hanya dapat diakses di ruang Admin, Kasir, atau Office.';
  }

  if (/\bbudi\b/i.test(low) && !/santoso|pratama/i.test(low)) {
    return 'Ada beberapa nama cocok untuk "Budi":\n1. Budi Santoso\n2. Budi Pratama\nSebutkan nama lengkapnya.';
  }

  if (/budi\s+santoso/i.test(low)) {
    if (!settings.allowedTopics.orders) {
      return 'Akses info order sedang dinonaktifkan di pengaturan cabang ini.';
    }
    const wantsPay = DEMO_PAYMENT_OR_PRICE_RE.test(low);
    const payPart =
      canRevealPaymentInRoom && wantsPay && settings.allowedTopics.receivables
        ? ' · Bayar: DP (Sisa Rp150.000)'
        : '';
    const prodPart = settings.allowedTopics.production ? ' · Produksi: Proses Cetak' : '';
    return `#INV-104 | Budi Santoso | Spanduk Flexi 340 (3x1m)${prodPart}${payPart}`;
  }

  if (/budi\s+pratama/i.test(low)) {
    if (!settings.allowedTopics.orders) {
      return 'Akses info order sedang dinonaktifkan di pengaturan cabang ini.';
    }
    const wantsPay = DEMO_PAYMENT_OR_PRICE_RE.test(low);
    const payPart =
      canRevealPaymentInRoom && wantsPay && settings.allowedTopics.receivables
        ? ' · Bayar: Lunas'
        : '';
    const prodPart = settings.allowedTopics.production ? ' · Produksi: Siap Ambil' : '';
    return `#INV-109 | Budi Pratama | X-Banner 60x160cm (2 pcs)${prodPart}${payPart}`;
  }

  if (/(piutang|tagihan|belum\s+lunas|tempo)/i.test(low)) {
    if (!canRevealPaymentInRoom) {
      return 'Informasi harga, tagihan, dan status pembayaran hanya dapat diakses di ruang Admin, Kasir, atau Office.';
    }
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

  const isEntertainmentQuery =
    /\b(pantun|puisi|sajak|syair|tebak(?:-?tebakan)?|tebakan|lagu(?:\s+viral)?|musik|music|lirik|nyanyi|penyanyi|band|album|playlist|sound\s+viral|lagi\s+viral|yang\s+viral|trending|fyp|tiktok|spotify|youtube|hiburan|film|drakor|series|nonton|gosip|artis|seleb|komedi|stand\s*up|meme|bercanda|becanda|candaan|candain|jokes?|lawak|hibur)\b/i.test(
      low
    );

  if (isEntertainmentQuery) {
    if (!settings.chatPreferences.entertainmentEnabled) {
      if (lang === 'id_jawa') {
        return 'Mode hiburan & lagu viral lagi dinonaktifkan di pengaturan cabang ini, jadi kita fokus obrolan kerja dulu ya Mas/Mbak.';
      }
      if (lang === 'id_sunda') {
        return 'Mode hiburan & lagu viral nuju dinonaktipkeun di pangaturan cabang ieu, janten urang fokus obrolan kerja heula nya Kang/Teh.';
      }
      if (lang === 'id_betawi') {
        return 'Mode hiburan & lagu viral lagi dimatiin di pengaturan cabang ini, kita fokus obrolan kerja dulu ya Bang/Mpok.';
      }
      return 'Mode hiburan & lagu viral sedang dinonaktifkan di pengaturan cabang ini, jadi kita fokus ke obrolan kerja dulu ya.';
    }

    if (/\b(pantun|puisi|sajak|syair|tebak(?:-?tebakan)?|tebakan)\b/i.test(low)) {
      return 'Beli tinta ke pasar lama,\nSpanduk rapi pelanggan ceria.\nKerja bareng penuh irama,\nRezeki lancar sepanjang masa!';
    }

    if (/\b(lagu|musik|music|lirik|nyanyi|playlist|sound\s+viral|viral|trending|fyp|tiktok|spotify)\b/i.test(low)) {
      if (lang === 'id_jawa') {
        return 'Wah aku belum punya daftar lagu viral terbaru hari ini Mas/Mbak, jadi gak berani ngarang hehe. Putar playlist pop santai atau akustik biasanya pas tenan buat nemenin cetak!';
      }
      if (lang === 'id_sunda') {
        return 'Wah abdi teu acan gaduh daptar lagu viral panganyarna dinten ieu Kang/Teh, janten moal ngarang hehe. Putar playlist pop santai atanapi akustik biasana cocok pisan kanggo marengan cetak!';
      }
      if (lang === 'id_betawi') {
        return 'Wah saya belum punya daftar lagu viral terbaru hari ini Bang/Mpok, jadi gak berani ngarang hehe. Putar playlist pop santai atau akustik biasanya mantap banget buat nemenin cetak!';
      }
      return 'Wah saya belum punya daftar tangga lagu viral terbaru hari ini jadi gak berani ngarang hehe. Kalau mau suasana kerja makin asyik, playlist pop santai atau akustik biasanya pas banget buat nemenin cetak!';
    }

    return 'Hahaha siap, biar kerja gak tegang boleh banget diselingi obrolan ringan bentar—tetap semangat gas terus ya tim!';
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

export const fetchTenantAiSettings = async (params: {
  isDemoMode: boolean;
  getAccessToken?: () => Promise<string | null>;
}): Promise<TenantAiSettingsResponse> => {
  if (params.isDemoMode) {
    const demoSettings = readDemoTenantAiSettings();
    return {
      ok: true,
      settings: demoSettings,
      labels: deriveTenantAiLabels(demoSettings.baseName),
      access: buildDemoAccessStatus(),
      onlineOrderAccess: buildLockedOnlineOrderAccessFallback(
        'DEMO_MODE',
        'Fitur Online Order dinonaktifkan pada Mode Demo.'
      ),
      canEdit: true,
    };
  }

  const fallback = normalizeTenantAiSettings(DEFAULT_TENANT_AI_SETTINGS);
  const lockedOnlineOrder = buildLockedOnlineOrderAccessFallback();
  const token = await resolveBearerToken(params.getAccessToken);
  if (!token) {
    return {
      ok: false,
      settings: fallback,
      labels: deriveTenantAiLabels(fallback.baseName),
      access: buildLockedAccessFallback(),
      onlineOrderAccess: lockedOnlineOrder,
      canEdit: false,
    };
  }

  try {
    const res = await fetch('/api/tenant-ai/settings', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        settings: fallback,
        labels: deriveTenantAiLabels(fallback.baseName),
        access: buildLockedAccessFallback(),
        onlineOrderAccess: lockedOnlineOrder,
        canEdit: false,
        error: json?.error || 'Gagal memuat pengaturan Tenant Artificial Intelligence Assistant.',
      };
    }

    const normalized = normalizeTenantAiSettings(json.settings);
    const onlineOrderAccess: EffectiveOnlineOrderAccess =
      json.onlineOrderAccess && typeof json.onlineOrderAccess === 'object'
        ? {
            canUseOnlineOrder: Boolean(json.onlineOrderAccess.canUseOnlineOrder),
            enabled: Boolean(json.onlineOrderAccess.enabled),
            isForceDisabled: Boolean(json.onlineOrderAccess.isForceDisabled),
            forceDisabledReason: String(json.onlineOrderAccess.forceDisabledReason || ''),
            lockReason: json.onlineOrderAccess.lockReason ?? null,
            lockMessage: String(json.onlineOrderAccess.lockMessage || ''),
          }
        : lockedOnlineOrder;
    return {
      ok: true,
      settings: normalized,
      labels: deriveTenantAiLabels(normalized.baseName),
      access: json.access || buildLockedAccessFallback(),
      onlineOrderAccess,
      addons: json.addons && typeof json.addons === 'object' ? (json.addons as TenantAddonsAccessMap) : undefined,
      addonsSchemaNotReady: Boolean(json.addonsSchemaNotReady),
      canEdit: Boolean(json.canEdit),
    };
  } catch {
    return {
      ok: false,
      settings: fallback,
      labels: deriveTenantAiLabels(fallback.baseName),
      access: buildLockedAccessFallback(),
      onlineOrderAccess: lockedOnlineOrder,
      canEdit: false,
      error: 'Gagal menghubungi layanan pengaturan Tenant Artificial Intelligence Assistant.',
    };
  }
};

export const saveTenantAiSettingsClient = async (params: {
  settings: Pick<TenantAiSettings, 'baseName' | 'modules'>;
  isDemoMode: boolean;
  getAccessToken?: () => Promise<string | null>;
}): Promise<TenantAiSettingsResponse> => {
  const normalizedInput = normalizeTenantAiSettings(params.settings);
  if (params.isDemoMode) {
    const savedDemo: TenantAiSettings = {
      ...normalizedInput,
      updatedAt: new Date().toISOString(),
      updatedByName: 'Owner Demo',
    };
    const demoAccess = buildDemoAccessStatus();
    const demoOnlineOrder = buildLockedOnlineOrderAccessFallback(
      'DEMO_MODE',
      'Fitur Online Order dinonaktifkan pada Mode Demo.'
    );
    writeDemoTenantAiSettings(savedDemo);
    dispatchTenantAiSettingsChanged(savedDemo, demoAccess, demoOnlineOrder);
    return {
      ok: true,
      settings: savedDemo,
      labels: deriveTenantAiLabels(savedDemo.baseName),
      access: demoAccess,
      onlineOrderAccess: demoOnlineOrder,
      canEdit: true,
    };
  }

  const lockedOnlineOrder = buildLockedOnlineOrderAccessFallback();
  const token = await resolveBearerToken(params.getAccessToken);
  if (!token) {
    return {
      ok: false,
      settings: normalizedInput,
      labels: deriveTenantAiLabels(normalizedInput.baseName),
      access: buildLockedAccessFallback(),
      onlineOrderAccess: lockedOnlineOrder,
      canEdit: false,
      error: 'Sesi login tidak ditemukan. Silakan masuk ulang.',
    };
  }

  try {
    const res = await fetch('/api/tenant-ai/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ settings: normalizedInput }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        settings: normalizedInput,
        labels: deriveTenantAiLabels(normalizedInput.baseName),
        access: buildLockedAccessFallback(),
        onlineOrderAccess: lockedOnlineOrder,
        canEdit: false,
        error: json?.error || 'Gagal menyimpan pengaturan Tenant Artificial Intelligence Assistant.',
      };
    }

    const saved = normalizeTenantAiSettings(json.settings);
    const access = json.access || buildLockedAccessFallback();
    const onlineOrderAccess: EffectiveOnlineOrderAccess =
      json.onlineOrderAccess && typeof json.onlineOrderAccess === 'object'
        ? {
            canUseOnlineOrder: Boolean(json.onlineOrderAccess.canUseOnlineOrder),
            enabled: Boolean(json.onlineOrderAccess.enabled),
            isForceDisabled: Boolean(json.onlineOrderAccess.isForceDisabled),
            forceDisabledReason: String(json.onlineOrderAccess.forceDisabledReason || ''),
            lockReason: json.onlineOrderAccess.lockReason ?? null,
            lockMessage: String(json.onlineOrderAccess.lockMessage || ''),
          }
        : lockedOnlineOrder;
    dispatchTenantAiSettingsChanged(saved, access, onlineOrderAccess);
    return {
      ok: true,
      settings: saved,
      labels: deriveTenantAiLabels(saved.baseName),
      access,
      onlineOrderAccess,
      addons: json.addons && typeof json.addons === 'object' ? (json.addons as TenantAddonsAccessMap) : undefined,
      addonsSchemaNotReady: Boolean(json.addonsSchemaNotReady),
      canEdit: true,
    };
  } catch {
    return {
      ok: false,
      settings: normalizedInput,
      labels: deriveTenantAiLabels(normalizedInput.baseName),
      access: buildLockedAccessFallback(),
      onlineOrderAccess: lockedOnlineOrder,
      canEdit: false,
      error: 'Gagal menghubungi layanan saat menyimpan pengaturan Tenant Artificial Intelligence Assistant.',
    };
  }
};

export const fetchBranchChatAiConfig = async (params: {
  tenantId: string;
  branchId: string;
  isDemoMode: boolean;
  getAccessToken?: () => Promise<string | null>;
}): Promise<BranchChatAiConfigResponse> => {
  if (params.isDemoMode) {
    const demoTenantAi = readDemoTenantAiSettings();
    const demoBranchSettings = applyTenantAiDefaultsToClientBranchSettings(
      readDemoAiSettings(),
      demoTenantAi
    );
    return {
      ok: true,
      settings: demoBranchSettings,
      tenantAiSettings: demoTenantAi,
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

    const parsedTenantAi = json.tenantAiSettings
      ? normalizeTenantAiSettings(json.tenantAiSettings)
      : undefined;

    return {
      ok: true,
      schemaNotReady: Boolean(json.schemaNotReady),
      settings: mergeClientSettingsWithDefaults(params.tenantId, params.branchId, json.settings),
      ...(parsedTenantAi ? { tenantAiSettings: parsedTenantAi } : {}),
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
    const demoTenantAi = readDemoTenantAiSettings();
    if (!demoTenantAi.modules.chatAndReminder) {
      return {
        ok: false,
        code: 'MODULE_DISABLED_BY_OWNER',
        error: 'Fitur Pengingat Otomatis & Asisten AI Chat Tim sedang dinonaktifkan oleh Owner.',
      };
    }
    const settings = applyTenantAiDefaultsToClientBranchSettings(
      readDemoAiSettings(),
      demoTenantAi
    );
    const demoLabels = deriveTenantAiLabels(demoTenantAi.baseName);
    if (!settings.aiEnabled) {
      return {
        ok: false,
        code: 'AI_DISABLED_IN_BRANCH',
        error: `Maaf, fitur ${settings.botName || demoLabels.assistantDisplayName} belum diaktifkan.`,
      };
    }

    const utcYmd = getCurrentUtcDateYmd();
    const prefs = normalizeClientChatPreferences(settings.chatPreferences);
    const limits = prefs.mentionLimits;
    const nowMs = Date.now();
    const timestamps = readDemoMentionTimestamps(utcYmd);

    const strippedForLen = params.message
      .replace(new RegExp(`@${escapeRegExp(sanitizeClientBotHandle(settings.botHandle))}`, 'gi'), '')
      .replace(new RegExp(`@${escapeRegExp(demoLabels.mentionHandle)}`, 'gi'), '')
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
    const safeDemoRoomTag = params.roomTag || 'Semua';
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
      const cleanSimulated = stripRawHtmlTags(
        simulateDemoAiReplyText(params.message, settings, safeDemoRoomTag)
      );
      const lines = cleanSimulated.split('\n').slice(0, limits.maxReplyLines).join('\n');
      replyText = stripRawHtmlTags(
        lines.length > limits.maxReplyChars
          ? `${lines.slice(0, Math.max(20, limits.maxReplyChars - 3))}...`
          : lines
      );
      if (!isDemoPaymentBlockedInRoom(strippedForLen, safeDemoRoomTag)) {
        writeDemoMentionTimestamps(utcYmd, [...timestamps, nowMs]);
      }
    }

    const botMsg: BranchDailyChatMessage = {
      id: `demo-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tenantId: 'demo-tenant',
      branchId: 'demo-branch',
      chatDateUtc: utcYmd,
      senderUserId: '00000000-0000-4000-a000-000000000001',
      senderName: settings.botName,
      senderRole: 'AI Bot',
      roomTag: safeDemoRoomTag,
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

    for (const rawSlot of settings.schedules) {
      const slot = normalizeClientScheduleSlot(rawSlot);
      if (!slot.enabled || !slot.daysOfWeek.includes(dayOfWeek)) continue;
      const [sh, sm] = slot.time.split(':').map(Number);
      const slotMins = (Number.isFinite(sh) ? sh : 0) * 60 + (Number.isFinite(sm) ? sm : 0);
      const diff = nowMins - slotMins;
      if (diff < 0 || diff > 15) continue;

      const key = `${utcYmd}:${slot.id}`;
      if (sentMap[key]) continue;
      sentMap[key] = true;

      const demoWeather: BranchWeatherSnapshot | null =
        settings.chatPreferences.weatherEnabled && slot.includeWeather && settings.cityRegion.trim()
          ? {
              conditionText: 'mendung',
              temperatureC: 26,
              locationLabel: settings.cityRegion.trim(),
            }
          : null;

      const text = buildLocalSchedulePreviewText({
        slot,
        branchName: 'Cabang Demo',
        cityRegion: settings.cityRegion,
        timezone: settings.timezone,
        weatherEnabled: settings.chatPreferences.weatherEnabled,
        weather: demoWeather,
      });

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

const demoScheduleTestCooldownMap = new Map<string, number>();

export const previewBranchScheduleSlot = async (params: {
  branchId: string;
  branchName: string;
  slot: BranchAiScheduleSlot;
  cityRegion: string;
  timezone: BranchTimezone;
  weatherEnabled: boolean;
  aiEnabled: boolean;
  isDemoMode: boolean;
  getAccessToken?: () => Promise<string | null>;
}): Promise<BranchSchedulePreviewResult> => {
  const normalizedSlot = normalizeClientScheduleSlot(params.slot);

  if (params.isDemoMode) {
    const demoWeather: BranchWeatherSnapshot | null =
      params.weatherEnabled && normalizedSlot.includeWeather && params.cityRegion.trim()
        ? {
            conditionText: 'mendung',
            temperatureC: 26,
            locationLabel: params.cityRegion.trim(),
          }
        : null;
    const message = buildLocalSchedulePreviewText({
      slot: normalizedSlot,
      branchName: params.branchName || 'Cabang Demo',
      cityRegion: params.cityRegion,
      timezone: params.timezone,
      weatherEnabled: params.weatherEnabled,
      weather: demoWeather,
    });
    return {
      ok: true,
      message,
      weather: demoWeather,
      usedAi: normalizedSlot.mode === 'ai_natural' && params.aiEnabled,
      effectiveMode: normalizedSlot.mode,
    };
  }

  const token = await resolveBearerToken(params.getAccessToken);
  if (!token || !params.branchId) {
    return {
      ok: false,
      error: 'Sesi login tidak ditemukan. Silakan muat ulang halaman.',
    };
  }

  try {
    const res = await fetch('/api/branch-chat/ai-schedule-preview', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        branchId: params.branchId,
        slot: normalizedSlot,
        cityRegion: params.cityRegion,
        timezone: params.timezone,
        weatherEnabled: params.weatherEnabled,
        aiEnabled: params.aiEnabled,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        error: json?.error || 'Gagal memuat pratinjau pesan jadwal.',
      };
    }
    return {
      ok: true,
      message: String(json.message || ''),
      weather: json.weather || null,
      usedAi: Boolean(json.usedAi),
      effectiveMode: json.effectiveMode || normalizedSlot.mode,
    };
  } catch {
    return {
      ok: false,
      error: 'Gagal terhubung ke layanan pratinjau jadwal.',
    };
  }
};

export const sendTestBranchScheduleSlot = async (params: {
  branchId: string;
  branchName: string;
  slot: BranchAiScheduleSlot;
  cityRegion: string;
  timezone: BranchTimezone;
  weatherEnabled: boolean;
  aiEnabled: boolean;
  botName: string;
  isDemoMode: boolean;
  getAccessToken?: () => Promise<string | null>;
}): Promise<BranchScheduleTestSendResult> => {
  const normalizedSlot = normalizeClientScheduleSlot(params.slot);

  if (params.isDemoMode) {
    const cooldownKey = `demo:${normalizedSlot.id}`;
    const nowMs = Date.now();
    const lastMs = demoScheduleTestCooldownMap.get(cooldownKey) || 0;
    const remMs = 15_000 - (nowMs - lastMs);
    if (remMs > 0) {
      return {
        ok: false,
        error: `Tunggu ${Math.max(1, Math.ceil(remMs / 1000))} detik lagi sebelum mengirim tes ulang untuk jadwal ini.`,
      };
    }
    demoScheduleTestCooldownMap.set(cooldownKey, nowMs);

    const demoWeather: BranchWeatherSnapshot | null =
      params.weatherEnabled && normalizedSlot.includeWeather && params.cityRegion.trim()
        ? {
            conditionText: 'mendung',
            temperatureC: 26,
            locationLabel: params.cityRegion.trim(),
          }
        : null;
    const rendered = buildLocalSchedulePreviewText({
      slot: normalizedSlot,
      branchName: params.branchName || 'Cabang Demo',
      cityRegion: params.cityRegion,
      timezone: params.timezone,
      weatherEnabled: params.weatherEnabled,
      weather: demoWeather,
    });
    const testMessage = rendered.startsWith('[Tes]') ? rendered : `[Tes] ${rendered}`;
    const utcYmd = getCurrentUtcDateYmd();
    const usedAi = normalizedSlot.mode === 'ai_natural' && params.aiEnabled;
    const msg: BranchDailyChatMessage = {
      id: `demo-sched-test-${Date.now()}-${normalizedSlot.id}`,
      tenantId: 'demo-tenant',
      branchId: 'demo-branch',
      chatDateUtc: utcYmd,
      senderUserId: usedAi
        ? '00000000-0000-4000-a000-000000000001'
        : '00000000-0000-4000-a000-000000000002',
      senderName: usedAi ? params.botName || 'Nala Bot' : `${params.botName || 'Nala Bot'} · Pengingat`,
      senderRole: usedAi ? 'AI Bot' : 'Pengingat',
      roomTag: normalizedSlot.roomTag || 'Semua',
      message: testMessage,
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
    return {
      ok: true,
      chatMessage: msg,
      weather: demoWeather,
      usedAi,
      effectiveMode: normalizedSlot.mode,
    };
  }

  const token = await resolveBearerToken(params.getAccessToken);
  if (!token || !params.branchId) {
    return {
      ok: false,
      error: 'Sesi login tidak ditemukan. Silakan muat ulang halaman.',
    };
  }

  try {
    const res = await fetch('/api/branch-chat/ai-schedule-test-send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        branchId: params.branchId,
        slot: normalizedSlot,
        cityRegion: params.cityRegion,
        timezone: params.timezone,
        weatherEnabled: params.weatherEnabled,
        aiEnabled: params.aiEnabled,
        botName: params.botName,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        error: json?.error || 'Gagal mengirim pesan tes ke Chat Tim.',
      };
    }
    return {
      ok: true,
      chatMessage: json.chatMessage ? mapDbRowToBranchChatMessage(json.chatMessage) : undefined,
      weather: json.weather || null,
      usedAi: Boolean(json.usedAi),
      effectiveMode: json.effectiveMode || normalizedSlot.mode,
    };
  } catch {
    return {
      ok: false,
      error: 'Gagal terhubung ke layanan Chat Tim untuk mengirim tes.',
    };
  }
};
