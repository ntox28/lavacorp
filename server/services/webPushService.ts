import type * as WebPushModule from 'web-push';
import type { SupabaseClient } from '@supabase/supabase-js';
import { PROTECTED_TENANT_MENU_KEY_SET } from '../../shared/menuPermissionKeys.js';
import type { MenuKey, MenuPermissions, TenantMenuOverrides } from '../../types.js';

type WebPushRuntime = typeof WebPushModule;
let cachedWebPush: WebPushRuntime | null = null;

async function loadWebPush(): Promise<WebPushRuntime> {
  if (cachedWebPush) return cachedWebPush;
  const mod = (await import('web-push')) as WebPushRuntime & {
    default?: WebPushRuntime;
  };
  const resolved =
    typeof mod.sendNotification === 'function'
      ? mod
      : mod.default && typeof mod.default.sendNotification === 'function'
        ? mod.default
        : mod;
  cachedWebPush = resolved;
  return resolved;
}

const TRIAL_ALLOWED_MENUS = new Set<string>([
  'dashboard',
  'sales',
  'production',
  'receivables',
  'expenses',
  'masterData',
  'settings',
]);

const BASIC_ALLOWED_MENUS = new Set<string>([
  'dashboard',
  'sales',
  'production',
  'receivables',
  'expenses',
  'inventory',
  'masterData',
  'settings',
]);

const PRO_LOCKED_MENUS = new Set<string>(['ownerFinance', 'managementData']);

function isMenuAllowedForServer(
  menuKey: string,
  plan?: string | null,
  menuOverrides?: TenantMenuOverrides | null
): boolean {
  const key = String(menuKey) as MenuKey;
  if (menuOverrides && typeof menuOverrides === 'object') {
    if (!PROTECTED_TENANT_MENU_KEY_SET.has(key) && menuOverrides[key] === false) {
      return false;
    }
    if (menuOverrides[key] === true) {
      return true;
    }
  }
  if (key === 'allBranchesReport') return true;
  const normalizedPlan = (plan || '').trim().toLowerCase();
  if (normalizedPlan === 'enterprise') return true;
  if (normalizedPlan === 'pro') return !PRO_LOCKED_MENUS.has(key);
  if (normalizedPlan === 'basic') return BASIC_ALLOWED_MENUS.has(key);
  return TRIAL_ALLOWED_MENUS.has(key);
}

export type OperationalPushEventType = 'new_order' | 'payment_received' | 'order_ready';

export interface PushEventPrefs {
  new_order?: boolean;
  payment_received?: boolean;
  order_ready?: boolean;
  low_stock?: boolean;
  bill_due?: boolean;
}

export interface ValidatedPushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
  deviceLabel?: string | null;
  eventPrefs: PushEventPrefs;
}

const DEFAULT_ROLE_MENUS: Record<string, string[]> = {
  Admin: [
    'dashboard',
    'cashFlow',
    'ownerFinance',
    'sales',
    'receivables',
    'expenses',
    'purchases',
    'payroll',
    'masterData',
    'managementData',
    'inventory',
    'production',
    'printLayout',
    'reports',
    'settings',
  ],
  Kasir: ['dashboard', 'cashFlow', 'sales', 'receivables', 'expenses', 'production'],
  Office: ['dashboard', 'sales', 'masterData', 'inventory', 'production', 'printLayout'],
  Produksi: ['dashboard', 'production', 'inventory', 'printLayout'],
};

const PUSH_VIBRATION_PATTERNS: Record<OperationalPushEventType, number[]> = {
  new_order: [120, 60, 120],
  payment_received: [80, 50, 80, 50, 180],
  order_ready: [200, 80, 100],
};

// Allowlist of standard browser Web Push service host suffixes (SSRF protection)
const ALLOWED_PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com',
  '.googleapis.com',
  '.push.apple.com',
  '.push.services.mozilla.com',
  '.notify.windows.com',
  '.wns.windows.com',
  '.push.samsungosp.com',
  '.push.hicloud.com',
  '.push.oppomobile.com',
  '.push.vivoglobal.com',
  '.push.xiaomi.com',
];

function cleanEnv(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getVapidConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = cleanEnv(process.env.VAPID_PUBLIC_KEY);
  const privateKey = cleanEnv(process.env.VAPID_PRIVATE_KEY);
  const subject = cleanEnv(process.env.VAPID_SUBJECT) || 'mailto:admin@nalamedia.com';
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject };
}

let vapidConfiguredKey = '';

async function ensureVapidConfigured(): Promise<
  { ok: true; publicKey: string; webpush: WebPushRuntime } | { ok: false }
> {
  const cfg = getVapidConfig();
  if (!cfg) return { ok: false };
  try {
    const wp = await loadWebPush();
    const cacheKey = `${cfg.subject}|${cfg.publicKey}`;
    if (vapidConfiguredKey !== cacheKey) {
      wp.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
      vapidConfiguredKey = cacheKey;
    }
    return { ok: true, publicKey: cfg.publicKey, webpush: wp };
  } catch {
    return { ok: false };
  }
}

export function getWebPushPublicConfig(): { configured: boolean; publicKey: string | null } {
  const cfg = getVapidConfig();
  if (!cfg) return { configured: false, publicKey: null };
  return { configured: true, publicKey: cfg.publicKey };
}

export function isPushSchemaMissingError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('push_subscriptions') && (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('not find the table'))
  );
}

export function isAllowedPushEndpointUrl(rawEndpoint: string): boolean {
  if (!rawEndpoint || typeof rawEndpoint !== 'string') return false;
  const trimmed = rawEndpoint.trim();
  if (trimmed.length < 16 || trimmed.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
    return false;
  }
  return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) =>
    suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix
  );
}

export function sanitizePushEventPrefs(raw: unknown): PushEventPrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      new_order: true,
      payment_received: true,
      order_ready: true,
    };
  }
  const src = raw as Record<string, unknown>;
  return {
    new_order: src.new_order !== false,
    payment_received: src.payment_received !== false,
    order_ready: src.order_ready !== false,
    low_stock: src.low_stock !== false,
    bill_due: src.bill_due !== false,
  };
}

export function validatePushSubscriptionPayload(
  body: Record<string, unknown>
): { ok: true; value: ValidatedPushSubscriptionInput } | { ok: false; error: string } {
  const sub =
    body.subscription && typeof body.subscription === 'object' && !Array.isArray(body.subscription)
      ? (body.subscription as Record<string, unknown>)
      : body;

  const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint.trim() : '';
  const keysObj =
    sub.keys && typeof sub.keys === 'object' && !Array.isArray(sub.keys)
      ? (sub.keys as Record<string, unknown>)
      : {};
  const p256dh = typeof keysObj.p256dh === 'string' ? keysObj.p256dh.trim() : '';
  const auth = typeof keysObj.auth === 'string' ? keysObj.auth.trim() : '';

  if (!isAllowedPushEndpointUrl(endpoint)) {
    return { ok: false, error: 'Endpoint langganan Web Push tidak valid atau tidak didukung.' };
  }
  if (p256dh.length < 16 || p256dh.length > 512 || auth.length < 8 || auth.length > 256) {
    return { ok: false, error: 'Kunci enkripsi langganan Web Push tidak lengkap.' };
  }

  const userAgent =
    typeof body.userAgent === 'string' ? body.userAgent.trim().slice(0, 300) : null;
  const deviceLabel =
    typeof body.deviceLabel === 'string' ? body.deviceLabel.trim().slice(0, 120) : null;

  return {
    ok: true,
    value: {
      endpoint,
      p256dh,
      auth,
      userAgent,
      deviceLabel,
      eventPrefs: sanitizePushEventPrefs(body.eventPrefs),
    },
  };
}

export async function checkPushSchemaStatus(
  adminClient: SupabaseClient
): Promise<{ schemaNotReady: boolean }> {
  const { error } = await adminClient
    .from('push_subscriptions')
    .select('id')
    .limit(1);
  return { schemaNotReady: isPushSchemaMissingError(error) };
}

export async function upsertPushSubscription(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    branchId: string;
    userId: string;
    userLevel: string;
    input: ValidatedPushSubscriptionInput;
  }
): Promise<{ ok: boolean; schemaNotReady?: boolean; error?: string }> {
  const nowIso = new Date().toISOString();
  const { error } = await adminClient
    .from('push_subscriptions')
    .upsert(
      {
        tenant_id: params.tenantId,
        branch_id: params.branchId,
        user_id: params.userId,
        user_level: params.userLevel,
        endpoint: params.input.endpoint,
        p256dh: params.input.p256dh,
        auth: params.input.auth,
        user_agent: params.input.userAgent || null,
        device_label: params.input.deviceLabel || null,
        event_prefs: params.input.eventPrefs,
        is_active: true,
        failure_count: 0,
        last_error: null,
        updated_at: nowIso,
      },
      { onConflict: 'endpoint' }
    );

  if (error) {
    if (isPushSchemaMissingError(error)) {
      return { ok: false, schemaNotReady: true, error: 'Tabel push_subscriptions belum dimigrasi.' };
    }
    return { ok: false, error: error.message || 'Gagal menyimpan langganan Web Push.' };
  }
  return { ok: true };
}

export async function removePushSubscription(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    userId: string;
    endpoint?: string;
  }
): Promise<{ ok: boolean; schemaNotReady?: boolean; error?: string }> {
  let query = adminClient
    .from('push_subscriptions')
    .delete()
    .eq('tenant_id', params.tenantId)
    .eq('user_id', params.userId);

  if (params.endpoint && params.endpoint.trim()) {
    query = query.eq('endpoint', params.endpoint.trim());
  }

  const { error } = await query;
  if (error) {
    if (isPushSchemaMissingError(error)) {
      return { ok: true, schemaNotReady: true };
    }
    return { ok: false, error: error.message || 'Gagal menghapus langganan Web Push.' };
  }
  return { ok: true };
}

interface PushSubscriptionRow {
  id: string;
  user_id: string;
  user_level: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  event_prefs: PushEventPrefs | null;
  failure_count: number | null;
}

async function deliverSinglePush(
  adminClient: SupabaseClient,
  wp: WebPushRuntime,
  sub: PushSubscriptionRow,
  payloadObj: Record<string, unknown>
): Promise<'sent' | 'expired' | 'failed'> {
  try {
    await wp.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      },
      JSON.stringify(payloadObj),
      { TTL: 3600 }
    );

    await adminClient
      .from('push_subscriptions')
      .update({
        failure_count: 0,
        last_error: null,
        last_success_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', sub.id);

    return 'sent';
  } catch (err: unknown) {
    const statusCode =
      err && typeof err === 'object' && 'statusCode' in err
        ? Number((err as { statusCode?: number }).statusCode)
        : 0;
    const message =
      err instanceof Error
        ? err.message.slice(0, 240)
        : 'Push delivery failed';

    // 404 Not Found / 410 Gone -> subscription expired/uninstalled; deactivate & clean up
    if (statusCode === 404 || statusCode === 410) {
      await adminClient
        .from('push_subscriptions')
        .delete()
        .eq('id', sub.id);
      return 'expired';
    }

    const nextFailure = Math.max(0, Number(sub.failure_count || 0)) + 1;
    await adminClient
      .from('push_subscriptions')
      .update({
        failure_count: nextFailure,
        is_active: nextFailure < 10,
        last_error: `HTTP ${statusCode || 'ERR'}: ${message}`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', sub.id);

    return 'failed';
  }
}

export async function sendTestPushForUser(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    branchId: string;
    branchName: string;
    userId: string;
    endpoint?: string;
  }
): Promise<{
  ok: boolean;
  configured: boolean;
  schemaNotReady?: boolean;
  sentCount: number;
  expiredCount: number;
  error?: string;
}> {
  const vapid = await ensureVapidConfigured();
  if (!('webpush' in vapid)) {
    return {
      ok: false,
      configured: false,
      sentCount: 0,
      expiredCount: 0,
      error: 'Kunci VAPID Web Push belum dikonfigurasi di server.',
    };
  }

  let query = adminClient
    .from('push_subscriptions')
    .select('id, user_id, user_level, endpoint, p256dh, auth, event_prefs, failure_count')
    .eq('tenant_id', params.tenantId)
    .eq('user_id', params.userId)
    .eq('is_active', true);

  if (params.endpoint && params.endpoint.trim()) {
    query = query.eq('endpoint', params.endpoint.trim());
  }

  const { data, error } = await query;
  if (error) {
    if (isPushSchemaMissingError(error)) {
      return {
        ok: false,
        configured: true,
        schemaNotReady: true,
        sentCount: 0,
        expiredCount: 0,
        error: 'Tabel push_subscriptions belum tersedia (jalankan migrasi SQL 19).',
      };
    }
    return {
      ok: false,
      configured: true,
      sentCount: 0,
      expiredCount: 0,
      error: error.message || 'Gagal membaca langganan Web Push.',
    };
  }

  const rows = (data || []) as PushSubscriptionRow[];
  if (rows.length === 0) {
    return {
      ok: false,
      configured: true,
      sentCount: 0,
      expiredCount: 0,
      error: 'Perangkat ini belum terdaftar untuk menerima Web Push.',
    };
  }

  const payload = {
    title: `Tes Web Push · ${params.branchName}`,
    body: 'Koneksi Web Push aktif. Notifikasi akan tetap masuk walau aplikasi ditutup.',
    tag: `nala-webpush-test-${Date.now()}`,
    url: '/',
    vibrate: [120, 60, 120],
    forceShow: true,
    silentIfVisible: false,
  };

  const results = await Promise.all(
    rows.map((sub) => deliverSinglePush(adminClient, vapid.webpush, sub, payload))
  );
  const sentCount = results.filter((r) => r === 'sent').length;
  const expiredCount = results.filter((r) => r === 'expired').length;

  return {
    ok: sentCount > 0,
    configured: true,
    sentCount,
    expiredCount,
    error: sentCount === 0 ? 'Pengiriman uji Web Push gagal atau langganan sudah kedaluwarsa.' : undefined,
  };
}

function canRoleViewBilling(userLevel: string, isOwner: boolean): boolean {
  return Boolean(isOwner || userLevel === 'Admin' || userLevel === 'Kasir');
}

function isRecipientAllowedForEvent(params: {
  eventType: OperationalPushEventType;
  userLevel: string;
  isOwner: boolean;
  menuPermissions: MenuPermissions;
  plan?: string | null;
  menuOverrides?: TenantMenuOverrides;
  eventPrefs?: PushEventPrefs | null;
}): boolean {
  const { eventType, userLevel, isOwner, menuPermissions, plan, menuOverrides, eventPrefs } = params;

  // Hormati preferensi kejadian per perangkat
  if (eventPrefs && eventPrefs[eventType] === false) {
    return false;
  }

  const rawPerms =
    (menuPermissions as Record<string, string[] | undefined>)[userLevel] ||
    DEFAULT_ROLE_MENUS[userLevel] ||
    [];

  const allowedPerms = rawPerms.filter((perm) => {
    const mainKey = perm.split('/')[0];
    if (mainKey === 'ownerFinance' && !isOwner) return false;
    return isMenuAllowedForServer(mainKey, plan, menuOverrides);
  });

  const hasMenu = (menuKey: string): boolean =>
    allowedPerms.includes(menuKey) || allowedPerms.some((p) => p.startsWith(`${menuKey}/`));

  const canBilling = canRoleViewBilling(userLevel, isOwner);

  if (eventType === 'new_order') {
    return hasMenu('production') || hasMenu('sales');
  }
  if (eventType === 'order_ready') {
    return hasMenu('production') || hasMenu('sales') || hasMenu('receivables');
  }
  if (eventType === 'payment_received') {
    return canBilling && hasMenu('receivables');
  }
  return false;
}

export async function dispatchOperationalWebPush(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    tenantOwnerUserId: string | null;
    tenantPlan: string | null;
    tenantMenuOverrides?: TenantMenuOverrides;
    branchId: string;
    branchName: string;
    callerUserId: string;
    callerLevel: string;
    callerIsOwner: boolean;
    eventType: OperationalPushEventType;
    orderId: string;
    customerName: string;
    paymentAmount?: number;
    dedupeKey?: string;
    excludeCaller?: boolean;
  }
): Promise<{
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  sentCount: number;
  expiredCount: number;
}> {
  const vapid = await ensureVapidConfigured();
  if (!('webpush' in vapid)) {
    return { ok: true, skipped: true, reason: 'vapid_not_configured', sentCount: 0, expiredCount: 0 };
  }

  // Penjagaan pemanggil: hanya peran billing yang boleh memicu event payment_received
  if (
    params.eventType === 'payment_received' &&
    !canRoleViewBilling(params.callerLevel, params.callerIsOwner)
  ) {
    return { ok: false, skipped: true, reason: 'caller_not_allowed', sentCount: 0, expiredCount: 0 };
  }

  // Ambil subscription aktif KHUSUS cabang ini
  const { data: subRows, error: subErr } = await adminClient
    .from('push_subscriptions')
    .select('id, user_id, user_level, endpoint, p256dh, auth, event_prefs, failure_count')
    .eq('tenant_id', params.tenantId)
    .eq('branch_id', params.branchId)
    .eq('is_active', true);

  if (subErr) {
    if (isPushSchemaMissingError(subErr)) {
      return { ok: true, skipped: true, reason: 'schema_not_ready', sentCount: 0, expiredCount: 0 };
    }
    return { ok: false, reason: subErr.message, sentCount: 0, expiredCount: 0 };
  }

  const allSubs = (subRows || []) as PushSubscriptionRow[];
  const candidateSubs = params.excludeCaller
    ? allSubs.filter((s) => s.user_id !== params.callerUserId)
    : allSubs;

  if (candidateSubs.length === 0) {
    return { ok: true, skipped: true, reason: 'no_recipients', sentCount: 0, expiredCount: 0 };
  }

  // Verifikasi ulang profil & app_settings (menuPermissions + notificationSettings) secara server-side
  const uniqueUserIds = Array.from(new Set(candidateSubs.map((s) => s.user_id)));
  const [profilesRes, settingsRes] = await Promise.all([
    adminClient
      .from('profiles')
      .select('uuid, level, branch_id, tenant_id')
      .eq('tenant_id', params.tenantId)
      .in('uuid', uniqueUserIds),
    adminClient
      .from('app_settings')
      .select('key, value')
      .eq('tenant_id', params.tenantId)
      .eq('branch_id', params.branchId)
      .in('key', ['menuPermissions', 'notificationSettings']),
  ]);

  const settingsMap = new Map<string, unknown>();
  (settingsRes.data || []).forEach((row: { key: string; value: unknown }) => {
    settingsMap.set(row.key, row.value);
  });

  const notifSettings =
    settingsMap.get('notificationSettings') &&
    typeof settingsMap.get('notificationSettings') === 'object'
      ? (settingsMap.get('notificationSettings') as Record<string, unknown>)
      : {};

  if (params.eventType === 'new_order' && notifSettings.newOrderInQueueAlert === false) {
    return { ok: true, skipped: true, reason: 'branch_setting_disabled', sentCount: 0, expiredCount: 0 };
  }

  const menuPermissions = (
    settingsMap.get('menuPermissions') && typeof settingsMap.get('menuPermissions') === 'object'
      ? settingsMap.get('menuPermissions')
      : DEFAULT_ROLE_MENUS
  ) as MenuPermissions;

  const profileByUid = new Map<
    string,
    { uuid: string; level: string; branch_id: string | null }
  >();
  (profilesRes.data || []).forEach(
    (p: { uuid: string; level: string; branch_id: string | null }) => {
      profileByUid.set(p.uuid, p);
    }
  );

  const cleanOrderId = (params.orderId || '-').trim().slice(0, 60);
  const cleanCustomer = (params.customerName || 'Pelanggan').trim().slice(0, 80);

  let title = 'Notifikasi Operasional';
  let body = `Nota ${cleanOrderId} — ${cleanCustomer}`;
  let tag = `nala-${params.eventType}-${params.dedupeKey || cleanOrderId}`;

  if (params.eventType === 'new_order') {
    title = `Order Baru Masuk · ${params.branchName}`;
    // Bebas nominal rupiah (aman untuk Produksi & seluruh peran operasional)
    body = `Nota ${cleanOrderId} — ${cleanCustomer}`;
    tag = `nala-new-order-${cleanOrderId}`;
  } else if (params.eventType === 'order_ready') {
    title = `Order Siap Ambil · ${params.branchName}`;
    // Bebas nominal rupiah
    body = `Nota ${cleanOrderId} — ${cleanCustomer}`;
    tag = `nala-ready-${cleanOrderId}`;
  } else if (params.eventType === 'payment_received') {
    const amount = Math.max(0, Math.round(Number(params.paymentAmount || 0)));
    const formattedAmt = new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(amount);
    title = `Pembayaran Masuk · ${params.branchName}`;
    body = `Nota ${cleanOrderId} — ${cleanCustomer} (${formattedAmt})`;
    tag = `nala-payment-${params.dedupeKey || `${cleanOrderId}-${amount}`}`;
  }

  const eligibleSubs = candidateSubs.filter((sub) => {
    const prof = profileByUid.get(sub.user_id);
    if (!prof) return false;
    const isOwner = Boolean(
      params.tenantOwnerUserId && params.tenantOwnerUserId === prof.uuid
    );
    // Isolasi cabang ketat: staf non-owner harus memang terdaftar di cabang ini
    if (!isOwner && prof.branch_id && prof.branch_id !== params.branchId) {
      return false;
    }
    return isRecipientAllowedForEvent({
      eventType: params.eventType,
      userLevel: prof.level,
      isOwner,
      menuPermissions,
      plan: params.tenantPlan,
      menuOverrides: params.tenantMenuOverrides,
      eventPrefs: sub.event_prefs,
    });
  });

  if (eligibleSubs.length === 0) {
    return { ok: true, skipped: true, reason: 'no_eligible_recipients', sentCount: 0, expiredCount: 0 };
  }

  const pushPayload = {
    title,
    body,
    tag,
    url: '/',
    vibrate: PUSH_VIBRATION_PATTERNS[params.eventType],
    silentIfVisible: true,
    forceShow: false,
  };

  const results = await Promise.all(
    eligibleSubs.map((sub) => deliverSinglePush(adminClient, vapid.webpush, sub, pushPayload))
  );

  return {
    ok: true,
    sentCount: results.filter((r) => r === 'sent').length,
    expiredCount: results.filter((r) => r === 'expired').length,
  };
}
