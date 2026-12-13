import { isSupabaseConfigured, supabase as prodSupabase } from '../../supabaseClient';
import type { Profile } from '../../types';

export const CHAT_DIVISION_TARGETS = [
  'Semua',
  'Admin',
  'Kasir',
  'Office',
  'Produksi',
] as const;

export type ChatDivisionTarget = (typeof CHAT_DIVISION_TARGETS)[number];

export interface BranchChatSettings {
  enabled: boolean;
  showClosedToast: boolean;
  allowAllStaffPin: boolean;
}

export const DEFAULT_BRANCH_CHAT_SETTINGS: BranchChatSettings = {
  enabled: true,
  showClosedToast: true,
  allowAllStaffPin: true,
};

export const BRANCH_CHAT_SETTINGS_KEY = 'branchChatSettings';
export const BRANCH_CHAT_SETTINGS_EVENT = 'nala:branch-chat-settings-changed';

export interface BranchDailyChatMessage {
  id: string;
  tenantId: string;
  branchId: string;
  chatDateUtc: string;
  senderUserId: string;
  senderName: string;
  senderRole: string;
  roomTag: string;
  message: string;
  isPinned: boolean;
  pinnedAt: string | null;
  pinnedByUserId: string | null;
  pinnedByName: string | null;
  isDeleted: boolean;
  deletedAt: string | null;
  deletedByUserId: string | null;
  deletedByName: string | null;
  deletedByRole: string | null;
  createdAt: string;
}

export interface BranchChatFetchResult {
  messages: BranchDailyChatMessage[];
  schemaNotReady?: boolean;
  error?: string;
}

export interface BranchChatActionResult {
  ok: boolean;
  message?: BranchDailyChatMessage;
  schemaNotReady?: boolean;
  error?: string;
}

export interface BranchChatSettingsSaveResult {
  ok: boolean;
  settings?: BranchChatSettings;
  error?: string;
}

export interface ManualCleanupResult {
  ok: boolean;
  deletedCount: number;
  message: string;
}

const ACTIVE_ROOM_STORAGE_KEY = 'nala_branch_chat_active_room_v2';
const LAST_READ_STORAGE_PREFIX = 'nala_branch_chat_last_read_v1';
const CLEANUP_STORAGE_PREFIX = 'nala_branch_chat_cleanup_v1';
const DEMO_CHAT_STORAGE_KEY = 'nala_demo_branch_daily_chats_v2';
const DEMO_CHAT_SETTINGS_STORAGE_KEY = 'nala_demo_branch_chat_settings_v1';

const VALID_DIVISION_SET = new Set<string>(CHAT_DIVISION_TARGETS);
const CANONICAL_ROOM_MAP: Record<string, ChatDivisionTarget> = {
  semua: 'Semua',
  admin: 'Admin',
  kasir: 'Kasir',
  office: 'Office',
  produksi: 'Produksi',
};

export const normalizeBranchChatSettings = (raw: unknown): BranchChatSettings => {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BRANCH_CHAT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_BRANCH_CHAT_SETTINGS.enabled,
    showClosedToast:
      typeof obj.showClosedToast === 'boolean'
        ? obj.showClosedToast
        : DEFAULT_BRANCH_CHAT_SETTINGS.showClosedToast,
    allowAllStaffPin:
      typeof obj.allowAllStaffPin === 'boolean'
        ? obj.allowAllStaffPin
        : DEFAULT_BRANCH_CHAT_SETTINGS.allowAllStaffPin,
  };
};

export const getCurrentUtcDateYmd = (date: Date = new Date()): string => {
  return date.toISOString().slice(0, 10);
};

export const formatChatTimeWib = (isoTimestamp: string): string => {
  try {
    const dt = new Date(isoTimestamp);
    if (Number.isNaN(dt.getTime())) return '--:--';
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    }).format(dt);
  } catch {
    return '--:--';
  }
};

export const formatUtcDayWibHint = (utcYmd: string): string => {
  try {
    const [yr, mo, dy] = utcYmd.split('-').map(Number);
    if (!yr || !mo || !dy) return 'Reset 07:00 WIB';
    const dt = new Date(Date.UTC(yr, mo - 1, dy, 0, 0, 0));
    const dateLabel = new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      timeZone: 'Asia/Jakarta',
    }).format(dt);
    return `${dateLabel} · Reset 07:00 WIB`;
  } catch {
    return 'Reset 07:00 WIB';
  }
};

export const matchValidChatRoom = (raw: string | null | undefined): ChatDivisionTarget | null => {
  const key = String(raw || '').trim().toLowerCase();
  return CANONICAL_ROOM_MAP[key] || null;
};

export const normalizeChatRoomTag = (raw: string | null | undefined): ChatDivisionTarget => {
  return matchValidChatRoom(raw) || 'Semua';
};

export const getAllowedChatRoomsForUser = (
  currentUser: Profile | null | undefined,
  isTenantOwner: boolean
): ChatDivisionTarget[] => {
  if (isTenantOwner || currentUser?.level === 'Admin') {
    return [...CHAT_DIVISION_TARGETS];
  }
  const userRoom = matchValidChatRoom(currentUser?.level);
  if (userRoom && userRoom !== 'Semua') {
    return ['Semua', userRoom];
  }
  return ['Semua'];
};

export const canAccessChatRoom = (
  roomTag: string | null | undefined,
  currentUser: Profile | null | undefined,
  isTenantOwner: boolean
): boolean => {
  const matched = matchValidChatRoom(roomTag);
  if (!matched) return false;
  return getAllowedChatRoomsForUser(currentUser, isTenantOwner).includes(matched);
};

export const loadSavedActiveChatRoom = (
  allowedRooms: readonly ChatDivisionTarget[]
): ChatDivisionTarget => {
  if (typeof window === 'undefined' || allowedRooms.length === 0) return 'Semua';
  try {
    const saved = matchValidChatRoom(window.localStorage.getItem(ACTIVE_ROOM_STORAGE_KEY));
    if (saved && allowedRooms.includes(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return allowedRooms[0] || 'Semua';
};

export const saveActiveChatRoomPreference = (room: ChatDivisionTarget): void => {
  if (!VALID_DIVISION_SET.has(room) || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACTIVE_ROOM_STORAGE_KEY, room);
  } catch {
    // Ignore storage access errors
  }
};

const getLastReadStorageKey = (tenantId: string, branchId: string, utcYmd: string): string =>
  `${LAST_READ_STORAGE_PREFIX}:${tenantId}:${branchId}:${utcYmd}`;

export const loadLastReadTimestamp = (
  tenantId: string,
  branchId: string,
  utcYmd: string
): number => {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(getLastReadStorageKey(tenantId, branchId, utcYmd));
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
};

export const saveLastReadTimestamp = (
  tenantId: string,
  branchId: string,
  utcYmd: string,
  timestampMs: number
): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getLastReadStorageKey(tenantId, branchId, utcYmd),
      String(timestampMs)
    );
  } catch {
    // Ignore storage access errors
  }
};

export const canPinBranchChatMessage = (
  msg: BranchDailyChatMessage,
  currentUser: Profile | null,
  isTenantOwner: boolean,
  settings: BranchChatSettings = DEFAULT_BRANCH_CHAT_SETTINGS
): boolean => {
  if (!currentUser || msg.isDeleted) return false;
  if (settings.allowAllStaffPin) return true;
  return isTenantOwner || currentUser.level === 'Admin';
};

export const canDeleteBranchChatMessage = (
  msg: BranchDailyChatMessage,
  currentUser: Profile | null,
  isTenantOwner: boolean
): boolean => {
  if (!currentUser || msg.isDeleted) return false;
  return (
    msg.senderUserId === currentUser.id ||
    isTenantOwner ||
    currentUser.level === 'Admin'
  );
};

export const mapDbRowToBranchChatMessage = (row: Record<string, any>): BranchDailyChatMessage => ({
  id: String(row.id ?? ''),
  tenantId: String(row.tenant_id ?? ''),
  branchId: String(row.branch_id ?? ''),
  chatDateUtc: String(row.chat_date_utc ?? ''),
  senderUserId: String(row.sender_user_id ?? ''),
  senderName: String(row.sender_name ?? 'Anggota Tim'),
  senderRole: String(row.sender_role ?? 'Staf'),
  roomTag: normalizeChatRoomTag(row.room_tag),
  message: String(row.message ?? ''),
  isPinned: Boolean(row.is_pinned),
  pinnedAt: row.pinned_at ? String(row.pinned_at) : null,
  pinnedByUserId: row.pinned_by_user_id ? String(row.pinned_by_user_id) : null,
  pinnedByName: row.pinned_by_name ? String(row.pinned_by_name) : null,
  isDeleted: Boolean(row.is_deleted),
  deletedAt: row.deleted_at ? String(row.deleted_at) : null,
  deletedByUserId: row.deleted_by_user_id ? String(row.deleted_by_user_id) : null,
  deletedByName: row.deleted_by_name ? String(row.deleted_by_name) : null,
  deletedByRole: row.deleted_by_role ? String(row.deleted_by_role) : null,
  createdAt: row.created_at ? String(row.created_at) : new Date().toISOString(),
});

const isMissingTableError = (error: any): boolean => {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('branch_daily_chats') &&
      (msg.includes('does not exist') || msg.includes('schema cache')))
  );
};

// --- Branch Chat Settings Operations (Per-Branch app_settings / Demo sessionStorage) ---

const dispatchBranchChatSettingsChanged = (
  tenantId: string,
  branchId: string,
  settings: BranchChatSettings
): void => {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(BRANCH_CHAT_SETTINGS_EVENT, {
        detail: { tenantId, branchId, settings },
      })
    );
  } catch {
    // Ignore event errors
  }
};

export const fetchBranchChatSettings = async (params: {
  tenantId: string;
  branchId: string;
  isDemoMode: boolean;
}): Promise<BranchChatSettings> => {
  if (params.isDemoMode) {
    if (typeof window === 'undefined') return { ...DEFAULT_BRANCH_CHAT_SETTINGS };
    try {
      const raw = window.sessionStorage.getItem(DEMO_CHAT_SETTINGS_STORAGE_KEY);
      if (raw) return normalizeBranchChatSettings(JSON.parse(raw));
    } catch {
      // Fallback to default
    }
    return { ...DEFAULT_BRANCH_CHAT_SETTINGS };
  }

  if (!isSupabaseConfigured || !prodSupabase || !params.tenantId || !params.branchId) {
    return { ...DEFAULT_BRANCH_CHAT_SETTINGS };
  }

  try {
    const { data, error } = await prodSupabase
      .from('app_settings')
      .select('value')
      .eq('tenant_id', params.tenantId)
      .eq('branch_id', params.branchId)
      .eq('key', BRANCH_CHAT_SETTINGS_KEY)
      .maybeSingle();

    if (error || !data) {
      return { ...DEFAULT_BRANCH_CHAT_SETTINGS };
    }
    return normalizeBranchChatSettings(data.value);
  } catch {
    return { ...DEFAULT_BRANCH_CHAT_SETTINGS };
  }
};

export const saveBranchChatSettings = async (params: {
  tenantId: string;
  branchId: string;
  settings: BranchChatSettings;
  isDemoMode: boolean;
}): Promise<BranchChatSettingsSaveResult> => {
  const normalized = normalizeBranchChatSettings(params.settings);

  if (params.isDemoMode) {
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(
          DEMO_CHAT_SETTINGS_STORAGE_KEY,
          JSON.stringify(normalized)
        );
      } catch {
        // Ignore storage errors
      }
    }
    dispatchBranchChatSettingsChanged('demo-tenant', 'demo-branch', normalized);
    return { ok: true, settings: normalized };
  }

  if (!isSupabaseConfigured || !prodSupabase) {
    return { ok: false, error: 'Koneksi Supabase tidak tersedia.' };
  }
  if (!params.tenantId || !params.branchId) {
    return { ok: false, error: 'Cabang aktif belum ditemukan.' };
  }

  // Select -> Update / Insert agar 100% cocok dengan partial unique index app_settings per cabang
  const { data: existingRow, error: findErr } = await prodSupabase
    .from('app_settings')
    .select('id')
    .eq('tenant_id', params.tenantId)
    .eq('branch_id', params.branchId)
    .eq('key', BRANCH_CHAT_SETTINGS_KEY)
    .maybeSingle();

  if (findErr) {
    return { ok: false, error: findErr.message || 'Gagal membaca pengaturan chat cabang.' };
  }

  if (existingRow && existingRow.id !== undefined && existingRow.id !== null) {
    const { error: updateErr } = await prodSupabase
      .from('app_settings')
      .update({ value: normalized })
      .eq('id', existingRow.id);

    if (updateErr) {
      return { ok: false, error: updateErr.message || 'Gagal menyimpan pengaturan chat cabang.' };
    }
  } else {
    const { error: insertErr } = await prodSupabase
      .from('app_settings')
      .insert({
        tenant_id: params.tenantId,
        branch_id: params.branchId,
        key: BRANCH_CHAT_SETTINGS_KEY,
        value: normalized,
      });

    if (insertErr) {
      return { ok: false, error: insertErr.message || 'Gagal menyimpan pengaturan chat cabang.' };
    }
  }

  dispatchBranchChatSettingsChanged(params.tenantId, params.branchId, normalized);
  return { ok: true, settings: normalized };
};

// --- Isolated Demo Mode Store (sessionStorage only, zero production access) ---

const buildInitialDemoMessages = (utcYmd: string): BranchDailyChatMessage[] => {
  const now = Date.now();
  return [
    {
      id: 'demo-chat-1',
      tenantId: 'demo-tenant',
      branchId: 'demo-branch',
      chatDateUtc: utcYmd,
      senderUserId: 'demo-owner',
      senderName: 'Owner Nala',
      senderRole: 'Owner',
      roomTag: 'Semua',
      message: 'Prioritaskan order banner event sekolah dulu ya, ambil sore jam 16.30 WIB.',
      isPinned: true,
      pinnedAt: new Date(now - 90 * 60 * 1000).toISOString(),
      pinnedByUserId: 'demo-owner',
      pinnedByName: 'Owner Nala',
      isDeleted: false,
      deletedAt: null,
      deletedByUserId: null,
      deletedByName: null,
      deletedByRole: null,
      createdAt: new Date(now - 95 * 60 * 1000).toISOString(),
    },
    {
      id: 'demo-chat-2',
      tenantId: 'demo-tenant',
      branchId: 'demo-branch',
      chatDateUtc: utcYmd,
      senderUserId: 'demo-kasir',
      senderName: 'Sinta',
      senderRole: 'Kasir',
      roomTag: 'Kasir',
      message: 'Nota #INV-104 Budi Santoso sudah DP, sisa tagihan siap ditagih saat pengambilan sore.',
      isPinned: false,
      pinnedAt: null,
      pinnedByUserId: null,
      pinnedByName: null,
      isDeleted: false,
      deletedAt: null,
      deletedByUserId: null,
      deletedByName: null,
      deletedByRole: null,
      createdAt: new Date(now - 60 * 60 * 1000).toISOString(),
    },
    {
      id: 'demo-chat-3',
      tenantId: 'demo-tenant',
      branchId: 'demo-branch',
      chatDateUtc: utcYmd,
      senderUserId: 'demo-desain',
      senderName: 'Raka',
      senderRole: 'Office',
      roomTag: 'Office',
      message: 'File siap cetak nota #INV-104 sudah masuk folder RIP Mesin A. Warna sudah di-cek.',
      isPinned: false,
      pinnedAt: null,
      pinnedByUserId: null,
      pinnedByName: null,
      isDeleted: false,
      deletedAt: null,
      deletedByUserId: null,
      deletedByName: null,
      deletedByRole: null,
      createdAt: new Date(now - 45 * 60 * 1000).toISOString(),
    },
    {
      id: 'demo-chat-4',
      tenantId: 'demo-tenant',
      branchId: 'demo-branch',
      chatDateUtc: utcYmd,
      senderUserId: 'demo-mesin-a',
      senderName: 'Deni (Shift Pagi)',
      senderRole: 'Produksi',
      roomTag: 'Produksi',
      message:
        'Estafet ke Shift Sore: bahan Flexi 340 tinggal 1 roll lagi di rak bawah, mohon lanjutkan finishing mata ayam nota #INV-104.',
      isPinned: true,
      pinnedAt: new Date(now - 15 * 60 * 1000).toISOString(),
      pinnedByUserId: 'demo-mesin-a',
      pinnedByName: 'Deni (Shift Pagi)',
      isDeleted: false,
      deletedAt: null,
      deletedByUserId: null,
      deletedByName: null,
      deletedByRole: null,
      createdAt: new Date(now - 18 * 60 * 1000).toISOString(),
    },
  ];
};

const readDemoMessages = (utcYmd: string): BranchDailyChatMessage[] => {
  if (typeof window === 'undefined') return buildInitialDemoMessages(utcYmd);
  try {
    const raw = window.sessionStorage.getItem(DEMO_CHAT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { utcYmd?: string; messages?: BranchDailyChatMessage[] };
      if (parsed?.utcYmd === utcYmd && Array.isArray(parsed.messages)) {
        return parsed.messages;
      }
    }
  } catch {
    // Fallback to initial seed
  }
  const seeded = buildInitialDemoMessages(utcYmd);
  writeDemoMessages(utcYmd, seeded);
  return seeded;
};

const writeDemoMessages = (utcYmd: string, messages: BranchDailyChatMessage[]): void => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      DEMO_CHAT_STORAGE_KEY,
      JSON.stringify({ utcYmd, messages })
    );
  } catch {
    // Ignore storage errors
  }
};

// --- Public Chat Data Operations ---

export const runLazyExpiredChatCleanup = async (
  tenantId: string,
  branchId: string,
  utcYmd: string,
  isDemoMode: boolean
): Promise<void> => {
  if (isDemoMode || !isSupabaseConfigured || !prodSupabase || !tenantId || !branchId) return;
  const throttleKey = `${CLEANUP_STORAGE_PREFIX}:${tenantId}:${branchId}`;
  try {
    if (typeof window !== 'undefined' && window.localStorage.getItem(throttleKey) === utcYmd) {
      return;
    }
    const { error } = await prodSupabase.rpc('cleanup_expired_branch_daily_chats', {
      p_branch_id: branchId,
    });
    if (!error && typeof window !== 'undefined') {
      window.localStorage.setItem(throttleKey, utcYmd);
    }
  } catch {
    // Cleanup is strictly opportunistic; never block chat UI
  }
};

export const triggerManualExpiredChatCleanup = async (params: {
  tenantId: string;
  branchId: string;
  isDemoMode: boolean;
}): Promise<ManualCleanupResult> => {
  if (params.isDemoMode) {
    return {
      ok: true,
      deletedCount: 0,
      message: 'Mode Demo: tidak ada pesan hari sebelumnya yang perlu dibersihkan.',
    };
  }
  if (!isSupabaseConfigured || !prodSupabase || !params.tenantId || !params.branchId) {
    return {
      ok: false,
      deletedCount: 0,
      message: 'Koneksi Supabase atau cabang aktif tidak tersedia.',
    };
  }

  try {
    const { data, error } = await prodSupabase.rpc('cleanup_expired_branch_daily_chats', {
      p_branch_id: params.branchId,
    });

    if (error) {
      return {
        ok: false,
        deletedCount: 0,
        message: error.message || 'Gagal membersihkan pesan hari sebelumnya.',
      };
    }

    const deletedCount = Number(data || 0);
    const utcYmd = getCurrentUtcDateYmd();
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          `${CLEANUP_STORAGE_PREFIX}:${params.tenantId}:${params.branchId}`,
          utcYmd
        );
      } catch {
        // Ignore storage error
      }
    }

    return {
      ok: true,
      deletedCount,
      message:
        deletedCount > 0
          ? `Berhasil membersihkan ${deletedCount} pesan dari hari UTC sebelumnya.`
          : 'Sudah bersih — tidak ada pesan dari hari UTC sebelumnya.',
    };
  } catch {
    return {
      ok: false,
      deletedCount: 0,
      message: 'Gagal menghubungi server untuk membersihkan chat lama.',
    };
  }
};

export const fetchTodayBranchChats = async (params: {
  tenantId: string;
  branchId: string;
  utcYmd: string;
  isDemoMode: boolean;
  allowedRooms?: readonly ChatDivisionTarget[];
}): Promise<BranchChatFetchResult> => {
  const { tenantId, branchId, utcYmd, isDemoMode, allowedRooms } = params;
  const normalizedAllowedRooms =
    Array.isArray(allowedRooms) && allowedRooms.length > 0
      ? Array.from(new Set(allowedRooms.map((r) => normalizeChatRoomTag(r))))
      : null;

  if (isDemoMode) {
    const allDemo = readDemoMessages(utcYmd);
    if (!normalizedAllowedRooms) {
      return { messages: allDemo };
    }
    const allowedSet = new Set<string>(normalizedAllowedRooms);
    return {
      messages: allDemo.filter((msg) => allowedSet.has(normalizeChatRoomTag(msg.roomTag))),
    };
  }
  if (!isSupabaseConfigured || !prodSupabase || !tenantId || !branchId) {
    return { messages: [] };
  }

  let query = prodSupabase
    .from('branch_daily_chats')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('branch_id', branchId)
    .eq('chat_date_utc', utcYmd);

  if (normalizedAllowedRooms && normalizedAllowedRooms.length < CHAT_DIVISION_TARGETS.length) {
    query = query.in('room_tag', normalizedAllowedRooms);
  }

  const { data, error } = await query
    .order('created_at', { ascending: true })
    .limit(500);

  if (error) {
    if (isMissingTableError(error)) {
      return {
        messages: [],
        schemaNotReady: true,
        error: 'Tabel chat cabang belum dipasang. Jalankan migrasi SQL 14 di Supabase SQL Editor.',
      };
    }
    return {
      messages: [],
      error: error.message || 'Gagal memuat pesan chat tim.',
    };
  }

  const mapped = (data || []).map(mapDbRowToBranchChatMessage);
  if (normalizedAllowedRooms) {
    const allowedSet = new Set<string>(normalizedAllowedRooms);
    return {
      messages: mapped.filter((msg) => allowedSet.has(normalizeChatRoomTag(msg.roomTag))),
    };
  }

  return {
    messages: mapped,
  };
};

export const sendBranchChatMessage = async (params: {
  tenantId: string;
  branchId: string;
  utcYmd: string;
  roomTag: string;
  message: string;
  currentUser: Profile;
  isTenantOwner: boolean;
  isDemoMode: boolean;
}): Promise<BranchChatActionResult> => {
  const cleanedMessage = params.message.trim();
  const matchedRoom = matchValidChatRoom(params.roomTag);

  if (!matchedRoom) {
    return { ok: false, error: 'Ruang chat tujuan tidak valid.' };
  }
  if (!canAccessChatRoom(matchedRoom, params.currentUser, params.isTenantOwner)) {
    return { ok: false, error: `Anda tidak memiliki akses untuk mengirim pesan ke ruang ${matchedRoom}.` };
  }
  const cleanedRoomTag = matchedRoom;

  if (!cleanedMessage) {
    return { ok: false, error: 'Pesan tidak boleh kosong.' };
  }
  if (cleanedMessage.length > 1000) {
    return { ok: false, error: 'Pesan maksimal 1000 karakter.' };
  }

  if (params.isDemoMode) {
    const existing = readDemoMessages(params.utcYmd);
    const created: BranchDailyChatMessage = {
      id: `demo-chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      tenantId: 'demo-tenant',
      branchId: 'demo-branch',
      chatDateUtc: params.utcYmd,
      senderUserId: params.currentUser.id,
      senderName: params.currentUser.name || 'Pengguna Demo',
      senderRole: params.isTenantOwner ? 'Owner' : params.currentUser.level,
      roomTag: cleanedRoomTag,
      message: cleanedMessage,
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
    writeDemoMessages(params.utcYmd, [...existing, created]);
    return { ok: true, message: created };
  }

  if (!isSupabaseConfigured || !prodSupabase) {
    return { ok: false, error: 'Koneksi Supabase tidak tersedia.' };
  }

  const { data, error } = await prodSupabase
    .from('branch_daily_chats')
    .insert({
      tenant_id: params.tenantId,
      branch_id: params.branchId,
      sender_user_id: params.currentUser.id,
      sender_name: params.currentUser.name || 'Anggota Tim',
      sender_role: params.isTenantOwner ? 'Owner' : params.currentUser.level,
      room_tag: cleanedRoomTag,
      message: cleanedMessage,
    })
    .select('*')
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      return {
        ok: false,
        schemaNotReady: true,
        error: 'Tabel chat cabang belum dipasang. Jalankan migrasi SQL 14 di Supabase SQL Editor.',
      };
    }
    return { ok: false, error: error.message || 'Gagal mengirim pesan.' };
  }

  return {
    ok: true,
    message: data ? mapDbRowToBranchChatMessage(data) : undefined,
  };
};

export const toggleBranchChatPin = async (params: {
  messageId: string;
  nextPinned: boolean;
  utcYmd: string;
  currentUser: Profile;
  isDemoMode: boolean;
}): Promise<BranchChatActionResult> => {
  if (params.isDemoMode) {
    const existing = readDemoMessages(params.utcYmd);
    let updatedMsg: BranchDailyChatMessage | undefined;
    const nextList = existing.map((item) => {
      if (item.id !== params.messageId || item.isDeleted) return item;
      updatedMsg = {
        ...item,
        isPinned: params.nextPinned,
        pinnedAt: params.nextPinned ? new Date().toISOString() : null,
        pinnedByUserId: params.nextPinned ? params.currentUser.id : null,
        pinnedByName: params.nextPinned ? params.currentUser.name || 'Pengguna Demo' : null,
      };
      return updatedMsg;
    });
    writeDemoMessages(params.utcYmd, nextList);
    return updatedMsg
      ? { ok: true, message: updatedMsg }
      : { ok: false, error: 'Pesan tidak ditemukan.' };
  }

  if (!isSupabaseConfigured || !prodSupabase) {
    return { ok: false, error: 'Koneksi Supabase tidak tersedia.' };
  }

  const { data, error } = await prodSupabase
    .from('branch_daily_chats')
    .update({ is_pinned: params.nextPinned })
    .eq('id', params.messageId)
    .select('*')
    .single();

  if (error) {
    return { ok: false, error: error.message || 'Gagal memperbarui status sematan.' };
  }

  return {
    ok: true,
    message: data ? mapDbRowToBranchChatMessage(data) : undefined,
  };
};

export const softDeleteBranchChatMessage = async (params: {
  messageId: string;
  utcYmd: string;
  currentUser: Profile;
  isTenantOwner: boolean;
  isDemoMode: boolean;
}): Promise<BranchChatActionResult> => {
  if (params.isDemoMode) {
    const existing = readDemoMessages(params.utcYmd);
    let updatedMsg: BranchDailyChatMessage | undefined;
    const nextList = existing.map((item) => {
      if (item.id !== params.messageId || item.isDeleted) return item;
      if (!canDeleteBranchChatMessage(item, params.currentUser, params.isTenantOwner)) {
        return item;
      }
      updatedMsg = {
        ...item,
        message: '',
        isPinned: false,
        pinnedAt: null,
        pinnedByUserId: null,
        pinnedByName: null,
        isDeleted: true,
        deletedAt: new Date().toISOString(),
        deletedByUserId: params.currentUser.id,
        deletedByName: params.currentUser.name || 'Pengguna Demo',
        deletedByRole: params.isTenantOwner ? 'Owner' : params.currentUser.level,
      };
      return updatedMsg;
    });
    if (!updatedMsg) {
      return { ok: false, error: 'Anda tidak memiliki izin menghapus pesan ini.' };
    }
    writeDemoMessages(params.utcYmd, nextList);
    return { ok: true, message: updatedMsg };
  }

  if (!isSupabaseConfigured || !prodSupabase) {
    return { ok: false, error: 'Koneksi Supabase tidak tersedia.' };
  }

  const { data, error } = await prodSupabase
    .from('branch_daily_chats')
    .update({ is_deleted: true })
    .eq('id', params.messageId)
    .select('*')
    .single();

  if (error) {
    return { ok: false, error: error.message || 'Gagal menghapus pesan.' };
  }

  return {
    ok: true,
    message: data ? mapDbRowToBranchChatMessage(data) : undefined,
  };
};
