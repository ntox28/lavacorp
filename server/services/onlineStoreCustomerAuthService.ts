import crypto from 'crypto';
import type { Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ONLINE_STORE_CUSTOMER_PRICE_LEVELS,
  buildOnlineStorePublicUrl,
  formatOnlineStoreMemberId,
  isValidOnlineStoreSlug,
  normalizeOnlineStoreCustomerPriceLevel,
  normalizeStorefrontCustomerPhone,
  type OnlineStoreCustomerAccountAdminItem,
  type OnlineStoreCustomerAccountCounts,
  type OnlineStoreCustomerAccountStatus,
  type OnlineStoreCustomerPriceLevel,
  type OnlineStoreOfflineCustomerCandidate,
  type OnlineStoreOfflineMatchStatus,
  type OnlineStoreOrderItemSnapshot,
  type OnlineStoreOrderStatus,
  type OnlineStorePaymentMode,
  type OnlineStorePaymentStatus,
  type OnlineStoreTempPasswordDelivery,
  type PublicCustomerAccountOrderItem,
  type PublicStorefrontCustomerSession,
  type PublicStorefrontLoginLookupResult,
  type PublicStorefrontMemberCheckResult,
} from '../../shared/onlineStoreTypes.js';
import {
  evaluateAddonAccess,
  loadTenantAddonsRows,
  type TenantSubscriptionSnapshot,
} from './addonEntitlementService.js';
import { evaluateTenantOnlineStoreAccess } from './onlineStoreService.js';

const CUSTOMER_ACCOUNT_TABLES = [
  'online_store_customer_accounts',
  'online_store_customer_sessions',
];

export const STOREFRONT_CUSTOMER_COOKIE_NAME = 'nala_os_csess';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 hari
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 30 * 60 * 1000; // 30 menit (ketat untuk proteksi 4 digit acak Nomor ID)

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

// Dummy hash untuk menyamakan waktu komputasi ketika akun tidak ditemukan
const DUMMY_PASSWORD_HASH =
  'scrypt$16384$8$1$00112233445566778899aabbccddeeff$00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';

export function isMissingCustomerAccountsSchemaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string; details?: string };
  const code = String(errObj.code || '').toUpperCase();
  const text = `${errObj.message || ''} ${errObj.details || ''}`.toLowerCase();
  if (code === '42P01' || code === 'PGRST205') {
    return CUSTOMER_ACCOUNT_TABLES.some((t) => text.includes(t)) || text.includes('customer_accounts');
  }
  if (code === '42703' || code === 'PGRST204') {
    return (
      text.includes('customer_accounts_enabled') ||
      text.includes('customer_account_id') ||
      text.includes('applied_price_level')
    );
  }
  return (
    CUSTOMER_ACCOUNT_TABLES.some((t) => text.includes(t)) &&
    (text.includes('does not exist') ||
      text.includes('could not find') ||
      text.includes('schema cache') ||
      text.includes('relation'))
  );
}

function sanitizePlainText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function hashTokenSha256(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function hashIpForScope(clientIp: string, tenantId: string): string {
  return crypto
    .createHash('sha256')
    .update(`${clientIp || 'unknown'}:${tenantId}`)
    .digest('hex')
    .slice(0, 32);
}

async function hashPasswordScrypt(password: string): Promise<string> {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      saltHex,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${saltHex}$${derived.toString('hex')}`;
}

async function verifyPasswordScrypt(password: string, storedHash: string | null | undefined): Promise<boolean> {
  const candidate = String(storedHash || '').trim();
  const parts = candidate.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const expectedHex = parts[5];
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || !saltHex || !expectedHex) {
    return false;
  }

  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(password, saltHex, expectedBuf.length, { N, r, p }, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

/**
 * Fungsi masking nama terpusat di backend (dipakai bersama oleh Cek Data Member & Login Langkah 1)
 * agar nama asli tidak pernah keluar ke respons JSON publik.
 * Contoh: "Antok Sugiyanto" -> "An*** Su*******"
 */
export function maskCustomerNameForPublic(rawName: unknown): string {
  const cleaned = sanitizePlainText(rawName, 80);
  if (!cleaned) return '***';
  const tokens = cleaned.split(' ').filter(Boolean);
  return tokens
    .map((token) => {
      if (token.length <= 1) return '*';
      if (token.length === 2) return `${token.slice(0, 1)}*`;
      const visible = token.slice(0, 2);
      const maskedLen = Math.min(Math.max(token.length - 2, 2), 8);
      return `${visible}${'*'.repeat(maskedLen)}`;
    })
    .join(' ');
}

/**
 * Fungsi masking nomor HP publik (contoh: 6281234560012 -> 62812****0012).
 */
export function maskPhoneForPublic(rawPhoneNormalized: unknown): string {
  const digits = String(rawPhoneNormalized ?? '').replace(/[^0-9]+/g, '');
  if (!digits) return '****';
  if (digits.length <= 6) {
    return `${digits.slice(0, 2)}****`;
  }
  const prefix = digits.slice(0, Math.min(5, digits.length - 4));
  const suffix = digits.slice(-4);
  const starCount = Math.max(4, digits.length - prefix.length - suffix.length);
  return `${prefix}${'*'.repeat(starCount)}${suffix}`;
}

function getCurrentJakartaYear(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
    }).format(new Date());
  } catch {
    return String(new Date().getFullYear());
  }
}

function extractRegistrationYear4(rawDate: unknown): string {
  const raw = String(rawDate ?? '').trim();
  if (raw) {
    const ymdMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (ymdMatch) {
      const y = Number(ymdMatch[1]);
      if (y >= 2000 && y <= 2100) return String(y);
    }
    const dmyMatch = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (dmyMatch) {
      const y = Number(dmyMatch[3]);
      if (y >= 2000 && y <= 2100) return String(y);
    }
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      const y = parsed.getUTCFullYear();
      if (y >= 2000 && y <= 2100) return String(y);
    }
  }
  return getCurrentJakartaYear();
}

function formatDateDdMmYyyy(rawDate: unknown): string {
  const raw = String(rawDate ?? '').trim();
  if (!raw) return '-';
  const ymdMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (ymdMatch) {
    return `${ymdMatch[3].padStart(2, '0')}/${ymdMatch[2].padStart(2, '0')}/${ymdMatch[1]}`;
  }
  const dmyMatch = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[1].padStart(2, '0')}/${dmyMatch[2].padStart(2, '0')}/${dmyMatch[3]}`;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '-';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
  return parts;
}

/**
 * Generator Nomor ID Member 12 digit:
 * [4 digit acak via crypto.randomInt] + [4 digit tahun daftar] + [4 digit terakhir nomor HP]
 * Contoh: 123420250012
 */
function generateMemberIdCode(params: {
  joinDate?: string | null;
  phoneNormalized: string;
}): string {
  const random4 = String(crypto.randomInt(0, 10000)).padStart(4, '0');
  const year4 = extractRegistrationYear4(params.joinDate);
  const digits = params.phoneNormalized.replace(/[^0-9]+/g, '');
  const last4 = digits.slice(-4).padStart(4, '0');
  return `${random4}${year4}${last4}`;
}

function validateNewCustomerPassword(password: string): { ok: true } | { ok: false; error: string } {
  if (password.length < 8) {
    return { ok: false, error: 'Kata sandi baru minimal 8 karakter.' };
  }
  if (password.length > 72) {
    return { ok: false, error: 'Kata sandi baru maksimal 72 karakter.' };
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return { ok: false, error: 'Kata sandi baru wajib mengandung kombinasi huruf dan angka.' };
  }
  return { ok: true };
}

function buildMemberIdDelivery(params: {
  accountId: string;
  displayName: string;
  phoneNormalized: string;
  approvedLevel: OnlineStoreCustomerPriceLevel;
  memberId: string;
  storeDisplayName: string;
  storeSlug: string;
  isReset?: boolean;
}): OnlineStoreTempPasswordDelivery {
  const storeUrl = buildOnlineStorePublicUrl(params.storeSlug);
  const storeName = params.storeDisplayName || 'Toko Online';
  const formattedMemberId = formatOnlineStoreMemberId(params.memberId, ' ') || params.memberId;
  const heading = params.isReset
    ? `Halo Kak ${params.displayName}, Nomor ID akses member Online Store *${storeName}* Anda telah diperbarui.`
    : `Halo Kak ${params.displayName}, akses member Online Store *${storeName}* Anda sudah aktif (Level: *${params.approvedLevel}*).`;

  const lines = [
    heading,
    '',
    `Link Etalase: ${storeUrl}`,
    `Nomor HP Terdaftar: ${params.phoneNormalized}`,
    `Nomor ID Member: ${formattedMemberId}`,
    '',
    'Cara Masuk (2 Langkah):',
    '1. Buka etalase & klik menu Akun, lalu masukkan Nomor HP terdaftar Anda.',
    '2. Setelah nama cocok, masukkan Nomor ID Member di atas untuk membuka harga khusus member & mulai memesan.',
    '',
    'Mohon jaga kerahasiaan Nomor ID ini. Terima kasih.',
  ];

  return {
    accountId: params.accountId,
    displayName: params.displayName,
    phoneNormalized: params.phoneNormalized,
    approvedLevel: params.approvedLevel,
    tempPassword: params.memberId,
    memberId: params.memberId,
    expiresAt: null,
    storeUrl,
    whatsappMessageText: lines.join('\n'),
    // Penting: JANGAN menaruh Nomor ID mentah di parameter URL wa.me
    whatsappDirectUrl: `https://wa.me/${params.phoneNormalized}`,
  };
}

// ============================================================================
// COOKIE & CSRF HELPERS (Terisolasi per slug `/api/public/store/<slug>`)
// ============================================================================

export function parseCookiesFromRequest(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  if (!raw || typeof raw !== 'string') return {};
  const map: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      map[key] = decodeURIComponent(val);
    } catch {
      map[key] = val;
    }
  }
  return map;
}

export function extractStorefrontCustomerCookie(req: Request): string | null {
  const cookies = parseCookiesFromRequest(req);
  const val = cookies[STOREFRONT_CUSTOMER_COOKIE_NAME];
  if (!val || val.length < 24 || val.length > 160) return null;
  return val;
}

function isRequestSecure(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function buildStorefrontCookiePath(slug: string): string {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  return `/api/public/store/${encodeURIComponent(cleanSlug)}`;
}

export function setStorefrontCustomerSessionCookie(
  req: Request,
  res: Response,
  slug: string,
  rawToken: string
): void {
  const secure = isRequestSecure(req);
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${STOREFRONT_CUSTOMER_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    `Path=${buildStorefrontCookiePath(slug)}`,
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearStorefrontCustomerSessionCookie(
  req: Request,
  res: Response,
  slug: string
): void {
  const secure = isRequestSecure(req);
  const parts = [
    `${STOREFRONT_CUSTOMER_COOKIE_NAME}=`,
    `Path=${buildStorefrontCookiePath(slug)}`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

/**
 * Validasi Origin/Host untuk mencegah CSRF pada endpoint mutasi berbasis cookie.
 */
export function verifySameOriginForStorefrontMutation(req: Request): boolean {
  const originHeader = String(req.headers.origin || '').trim();
  const requestedWith = String(req.headers['x-requested-with'] || '').trim();
  if (!originHeader) {
    // Non-browser / same-origin fetch yang tidak membawa Origin wajib membawa X-Requested-With bila ada cookie
    const hasCookie = Boolean(extractStorefrontCustomerCookie(req));
    return !hasCookie || requestedWith === 'XMLHttpRequest';
  }
  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const hostHeader = String(req.headers.host || '').trim().toLowerCase();
    return Boolean(
      (forwardedHost && originHost === forwardedHost) ||
      (hostHeader && originHost === hostHeader)
    );
  } catch {
    return false;
  }
}

// ============================================================================
// STORE CONTEXT & OFFLINE DUPLICATE AUDIT HELPERS
// ============================================================================

interface ActiveStoreContext {
  id: string;
  tenantId: string;
  targetBranchId: string;
  slug: string;
  displayName: string;
  isPublished: boolean;
  customerAccountsEnabled: boolean;
}

async function resolvePublicStoreForAuth(
  adminClient: SupabaseClient,
  rawSlug: string
): Promise<
  | { ok: true; store: ActiveStoreContext }
  | { ok: false; status: number; code: string; error: string }
> {
  const cleanSlug = String(rawSlug || '').trim().toLowerCase();
  if (!isValidOnlineStoreSlug(cleanSlug)) {
    return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Toko online tidak ditemukan.' };
  }

  const { data: storeRow, error: storeErr } = await adminClient
    .from('tenant_online_stores')
    .select('id, tenant_id, target_branch_id, slug, store_display_name, is_published, customer_accounts_enabled')
    .ilike('slug', cleanSlug)
    .maybeSingle();

  if (storeErr) {
    if (isMissingCustomerAccountsSchemaError(storeErr)) {
      return {
        ok: false,
        status: 503,
        code: 'FEATURE_SCHEMA_NOT_READY',
        error: 'Fitur akun pelanggan sedang disiapkan oleh pengelola toko.',
      };
    }
    return { ok: false, status: 500, code: 'DB_ERROR', error: 'Gagal memuat konfigurasi toko.' };
  }

  if (!storeRow) {
    return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Toko online tidak ditemukan.' };
  }

  const r = storeRow as Record<string, unknown>;
  const tenantId = String(r.tenant_id || '');
  const { data: tenantRow } = await adminClient
    .from('tenants')
    .select('id, name, plan, status, trial_ends_at, current_period_end')
    .eq('id', tenantId)
    .maybeSingle();

  if (!tenantRow) {
    return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Toko online tidak ditemukan.' };
  }

  const tenantSnapshot: TenantSubscriptionSnapshot = {
    id: String(tenantRow.id),
    plan: tenantRow.plan,
    status: tenantRow.status,
    trial_ends_at: (tenantRow as Record<string, unknown>).trial_ends_at as string | null | undefined,
    current_period_end: (tenantRow as Record<string, unknown>).current_period_end as string | null | undefined,
  };

  const addonsRes = await loadTenantAddonsRows(adminClient, tenantSnapshot.id);
  const access = evaluateAddonAccess({
    addonCode: 'online_store',
    tenant: tenantSnapshot,
    record: addonsRes.records.online_store,
  });

  if (!access.canAccess || !r.is_published) {
    return {
      ok: false,
      status: 404,
      code: 'UNAVAILABLE',
      error: 'Toko online ini sedang tidak tersedia saat ini.',
    };
  }

  if (r.customer_accounts_enabled !== true) {
    return {
      ok: false,
      status: 403,
      code: 'CUSTOMER_ACCOUNTS_DISABLED',
      error: 'Fitur akun pelanggan belum diaktifkan pada toko ini.',
    };
  }

  return {
    ok: true,
    store: {
      id: String(r.id),
      tenantId,
      targetBranchId: String(r.target_branch_id),
      slug: String(r.slug).toLowerCase(),
      displayName: String(r.store_display_name || tenantRow.name || 'Toko Online'),
      isPublished: Boolean(r.is_published),
      customerAccountsEnabled: true,
    },
  };
}

/**
 * Audit seluruh data `public.customers` cabang untuk mencocokkan nomor HP offline
 * yang masih memakai format lama (`08...`, `+62...`, `(628)...`, `6208...`, `8...`).
 */
export async function findOfflineCustomersByPhone62(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  branchId: string;
  phoneNormalized: string;
}): Promise<OnlineStoreOfflineCustomerCandidate[]> {
  const { data, error } = await params.adminClient
    .from('customers')
    .select('id, name, contact, level, joinDate')
    .eq('tenant_id', params.tenantId)
    .eq('branch_id', params.branchId)
    .order('id', { ascending: true })
    .limit(5000);

  if (error || !Array.isArray(data)) return [];

  const matches: OnlineStoreOfflineCustomerCandidate[] = [];
  for (const row of data as Array<Record<string, unknown>>) {
    const parsed = normalizeStorefrontCustomerPhone(row.contact);
    if (parsed.valid && parsed.whatsapp62 === params.phoneNormalized) {
      matches.push({
        id: Number(row.id),
        name: String(row.name || '').trim(),
        contact: String(row.contact || '').trim(),
        level: normalizeOnlineStoreCustomerPriceLevel(row.level),
        joinDate: String(row.joinDate || ''),
      });
    }
  }
  return matches;
}

function buildMaskedMemberIdDisplay(params: {
  joinDate?: string | null;
  phoneNormalized: string;
}): string {
  const year4 = extractRegistrationYear4(params.joinDate);
  const digits = String(params.phoneNormalized || '').replace(/[^0-9]+/g, '');
  const last4 = digits.slice(-4).padStart(4, '0');
  return `•••• • ${year4} • ${last4}`;
}

async function resolveAuthoritativeMemberMeta(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  branchId: string;
  approvedLevel: unknown;
  linkedCustomerId: number | null;
}): Promise<{
  effectivePriceLevel: OnlineStoreCustomerPriceLevel;
  posJoinDate: string | null;
}> {
  const fallbackLevel = normalizeOnlineStoreCustomerPriceLevel(params.approvedLevel);
  if (!params.linkedCustomerId || !Number.isInteger(params.linkedCustomerId)) {
    return { effectivePriceLevel: fallbackLevel, posJoinDate: null };
  }
  const { data } = await params.adminClient
    .from('customers')
    .select('level, joinDate')
    .eq('id', params.linkedCustomerId)
    .eq('tenant_id', params.tenantId)
    .eq('branch_id', params.branchId)
    .maybeSingle();

  if (!data) return { effectivePriceLevel: fallbackLevel, posJoinDate: null };
  const row = data as Record<string, unknown>;
  return {
    effectivePriceLevel: normalizeOnlineStoreCustomerPriceLevel(row.level),
    posJoinDate: typeof row.joinDate === 'string' && row.joinDate.trim() ? row.joinDate.trim() : null,
  };
}

async function resolveAuthoritativeEffectiveLevel(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  branchId: string;
  approvedLevel: unknown;
  linkedCustomerId: number | null;
}): Promise<OnlineStoreCustomerPriceLevel> {
  const meta = await resolveAuthoritativeMemberMeta(params);
  return meta.effectivePriceLevel;
}

// ============================================================================
// PUBLIC STOREFRONT SESSION RESOLUTION (Server-Side Authoritative)
// ============================================================================

export interface ResolvedStorefrontCustomerAuth {
  sessionId: string;
  accountId: string;
  tenantId: string;
  branchId: string;
  storeId: string;
  displayName: string;
  phoneNormalized: string;
  phoneDisplay: string;
  status: OnlineStoreCustomerAccountStatus;
  approvedLevel: OnlineStoreCustomerPriceLevel;
  effectivePriceLevel: OnlineStoreCustomerPriceLevel;
  linkedCustomerId: number | null;
  mustChangePassword: boolean;
  tempPasswordExpiresAt: string | null;
  joinedDateLabel: string | null;
  memberIdMasked: string | null;
  sessionVersion: number;
}

export async function resolveAuthenticatedStorefrontCustomer(params: {
  adminClient: SupabaseClient;
  req: Request;
  storeId: string;
  tenantId: string;
  branchId: string;
  customerAccountsEnabled: boolean;
}): Promise<ResolvedStorefrontCustomerAuth | null> {
  if (!params.customerAccountsEnabled) return null;
  const rawToken = extractStorefrontCustomerCookie(params.req);
  if (!rawToken) return null;

  const tokenHash = hashTokenSha256(rawToken);
  const { data: sessionRow, error: sessErr } = await params.adminClient
    .from('online_store_customer_sessions')
    .select('id, account_id, tenant_id, branch_id, store_id, session_version, expires_at, revoked_at')
    .eq('token_hash', tokenHash)
    .eq('store_id', params.storeId)
    .eq('tenant_id', params.tenantId)
    .eq('branch_id', params.branchId)
    .is('revoked_at', null)
    .maybeSingle();

  if (sessErr || !sessionRow) return null;

  const s = sessionRow as Record<string, unknown>;
  const expiresMs = Date.parse(String(s.expires_at || ''));
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    return null;
  }

  const { data: accRow, error: accErr } = await params.adminClient
    .from('online_store_customer_accounts')
    .select(
      'id, tenant_id, branch_id, store_id, phone_normalized, phone_display, display_name, status, approved_level, linked_customer_id, must_change_password, temp_password_expires_at, session_version, created_at'
    )
    .eq('id', String(s.account_id))
    .eq('tenant_id', params.tenantId)
    .eq('branch_id', params.branchId)
    .eq('store_id', params.storeId)
    .maybeSingle();

  if (accErr || !accRow) return null;

  const a = accRow as Record<string, unknown>;
  const status = String(a.status || 'pending') as OnlineStoreCustomerAccountStatus;
  const accountSessionVersion = Number(a.session_version || 1);
  if (status !== 'active' || accountSessionVersion !== Number(s.session_version || 0)) {
    return null;
  }

  const linkedCustomerId =
    a.linked_customer_id !== null && a.linked_customer_id !== undefined
      ? Number(a.linked_customer_id)
      : null;

  const approvedLevel = normalizeOnlineStoreCustomerPriceLevel(a.approved_level);
  // Mode Nomor ID tetap: harga langsung mengikuti level POS otoritatif tanpa wajib ganti sandi
  const memberMeta = await resolveAuthoritativeMemberMeta({
    adminClient: params.adminClient,
    tenantId: params.tenantId,
    branchId: params.branchId,
    approvedLevel,
    linkedCustomerId,
  });
  const effectivePriceLevel = memberMeta.effectivePriceLevel;
  const rawJoinSource = memberMeta.posJoinDate || (typeof a.created_at === 'string' ? a.created_at : null);
  const joinedDateLabel = formatDateDdMmYyyy(rawJoinSource);
  const memberIdMasked = buildMaskedMemberIdDisplay({
    joinDate: rawJoinSource,
    phoneNormalized: String(a.phone_normalized || ''),
  });

  // Update last_seen_at ringan secara non-blocking
  void params.adminClient
    .from('online_store_customer_sessions')
    .update({ last_seen_at: new Date().toISOString() })
    .eq('id', String(s.id));

  return {
    sessionId: String(s.id),
    accountId: String(a.id),
    tenantId: String(a.tenant_id),
    branchId: String(a.branch_id),
    storeId: String(a.store_id),
    displayName: String(a.display_name || ''),
    phoneNormalized: String(a.phone_normalized || ''),
    phoneDisplay: String(a.phone_display || a.phone_normalized || ''),
    status,
    approvedLevel,
    effectivePriceLevel,
    linkedCustomerId,
    mustChangePassword: false,
    tempPasswordExpiresAt: null,
    joinedDateLabel: joinedDateLabel === '-' ? null : joinedDateLabel,
    memberIdMasked,
    sessionVersion: accountSessionVersion,
  };
}

export function toPublicCustomerSessionDto(
  auth: ResolvedStorefrontCustomerAuth | null
): PublicStorefrontCustomerSession | null {
  if (!auth) return null;
  return {
    authenticated: true,
    accountId: auth.accountId,
    displayName: auth.displayName,
    phoneNormalized: auth.phoneNormalized,
    phoneDisplay: auth.phoneDisplay,
    status: auth.status,
    effectivePriceLevel: auth.effectivePriceLevel,
    mustChangePassword: auth.mustChangePassword,
    tempPasswordExpiresAt: auth.tempPasswordExpiresAt,
    joinedDateLabel: auth.joinedDateLabel,
    memberIdMasked: auth.memberIdMasked,
  };
}

export async function resolveAuthenticatedStorefrontCustomerBySlug(params: {
  adminClient: SupabaseClient;
  req: Request;
  slug: string;
}): Promise<ResolvedStorefrontCustomerAuth | null> {
  const cleanSlug = String(params.slug || '').trim().toLowerCase();
  if (!isValidOnlineStoreSlug(cleanSlug)) return null;
  // Fast-path: jangan query DB jika request tidak membawa cookie sesi pelanggan
  if (!extractStorefrontCustomerCookie(params.req)) return null;

  try {
    const { data: storeRow, error } = await params.adminClient
      .from('tenant_online_stores')
      .select('id, tenant_id, target_branch_id, customer_accounts_enabled')
      .ilike('slug', cleanSlug)
      .maybeSingle();

    if (error || !storeRow) return null;
    const r = storeRow as Record<string, unknown>;
    if (r.customer_accounts_enabled !== true) return null;

    return await resolveAuthenticatedStorefrontCustomer({
      adminClient: params.adminClient,
      req: params.req,
      storeId: String(r.id),
      tenantId: String(r.tenant_id),
      branchId: String(r.target_branch_id),
      customerAccountsEnabled: true,
    });
  } catch {
    return null;
  }
}

// ============================================================================
// PUBLIC ENDPOINT HANDLERS: MEMBER CHECK, 2-STEP LOGIN, LOGOUT, MY ORDERS
// ============================================================================

export async function registerPublicStorefrontCustomer(_params: {
  adminClient: SupabaseClient;
  slug: string;
  displayName: unknown;
  phone: unknown;
}): Promise<
  | { ok: true; message: string; phoneNormalized: string }
  | { ok: false; status: number; code: string; error: string }
> {
  return {
    ok: false,
    status: 410,
    code: 'REGISTRATION_DISABLED',
    error:
      'Pendaftaran mandiri di etalase publik tidak tersedia. Silakan cek data member Anda lalu hubungi Admin toko untuk mendapatkan Nomor ID.',
  };
}

/**
 * Tab "Cek Data Member": hanya menerima nomor HP, mencocokkan ke member Online Store /
 * pelanggan POS cabang, dan hanya mengembalikan data tersamar (tanpa nama asli / level harga).
 */
export async function checkPublicStorefrontMember(params: {
  adminClient: SupabaseClient;
  slug: string;
  phone: unknown;
}): Promise<
  | { ok: true; result: PublicStorefrontMemberCheckResult }
  | { ok: false; status: number; code: string; error: string }
> {
  const storeRes = await resolvePublicStoreForAuth(params.adminClient, params.slug);
  if (storeRes.ok === false) return storeRes;
  const { store } = storeRes;

  const phoneNorm = normalizeStorefrontCustomerPhone(params.phone);
  if (!phoneNorm.valid || !/^62[0-9]{8,13}$/.test(phoneNorm.whatsapp62)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      error: phoneNorm.error || 'Nomor WhatsApp tidak valid (gunakan format 08... atau 628...).',
    };
  }

  const maskedPhone = maskPhoneForPublic(phoneNorm.whatsapp62);

  const [accRes, offlineMatches] = await Promise.all([
    params.adminClient
      .from('online_store_customer_accounts')
      .select('id, display_name, status, password_hash, linked_customer_id, created_at')
      .eq('tenant_id', store.tenantId)
      .eq('branch_id', store.targetBranchId)
      .eq('store_id', store.id)
      .eq('phone_normalized', phoneNorm.whatsapp62)
      .maybeSingle(),
    findOfflineCustomersByPhone62({
      adminClient: params.adminClient,
      tenantId: store.tenantId,
      branchId: store.targetBranchId,
      phoneNormalized: phoneNorm.whatsapp62,
    }),
  ]);

  const acc = (accRes.data as Record<string, unknown> | null) || null;
  let linkedOffline: OnlineStoreOfflineCustomerCandidate | null = offlineMatches[0] || null;
  const linkedId =
    acc && acc.linked_customer_id !== null && acc.linked_customer_id !== undefined
      ? Number(acc.linked_customer_id)
      : null;

  if (!linkedOffline && linkedId && Number.isInteger(linkedId)) {
    const { data: linkedRow } = await params.adminClient
      .from('customers')
      .select('id, name, contact, level, joinDate')
      .eq('id', linkedId)
      .eq('tenant_id', store.tenantId)
      .eq('branch_id', store.targetBranchId)
      .maybeSingle();
    if (linkedRow) {
      const r = linkedRow as Record<string, unknown>;
      linkedOffline = {
        id: Number(r.id),
        name: String(r.name || '').trim(),
        contact: String(r.contact || '').trim(),
        level: normalizeOnlineStoreCustomerPriceLevel(r.level),
        joinDate: String(r.joinDate || ''),
      };
    }
  }

  if (!linkedOffline && (!acc || String(acc.status || '') === 'rejected')) {
    return {
      ok: true,
      result: {
        found: false,
        maskedName: '',
        maskedPhone,
        joinedDateLabel: '',
        hasOnlineAccess: false,
        notice:
          'Nomor ini belum terdaftar pada data member toko. Silakan hubungi admin toko untuk informasi pendaftaran member.',
      },
    };
  }

  const rawName = linkedOffline?.name || String(acc?.display_name || 'Member');
  const rawJoinDate = linkedOffline?.joinDate || String(acc?.created_at || '');
  const hasOnlineAccess = Boolean(
    acc &&
      String(acc.status || '') === 'active' &&
      typeof acc.password_hash === 'string' &&
      acc.password_hash.length > 0
  );

  return {
    ok: true,
    result: {
      found: true,
      maskedName: maskCustomerNameForPublic(rawName),
      maskedPhone,
      joinedDateLabel: formatDateDdMmYyyy(rawJoinDate),
      hasOnlineAccess,
      notice: 'Silahkan hubungi admin untuk melakukan pemesanan Online.',
    },
  };
}

/**
 * Login Langkah 1: validasi nomor HP pada akun member Online Store aktif toko ini
 * dan kembalikan nama tersamar + kalimat konfirmasi sebelum input Nomor ID.
 */
export async function lookupPublicStorefrontLoginPhone(params: {
  adminClient: SupabaseClient;
  slug: string;
  phone: unknown;
}): Promise<
  | { ok: true; result: PublicStorefrontLoginLookupResult }
  | { ok: false; status: number; code: string; error: string }
> {
  const storeRes = await resolvePublicStoreForAuth(params.adminClient, params.slug);
  if (storeRes.ok === false) return storeRes;
  const { store } = storeRes;

  const phoneNorm = normalizeStorefrontCustomerPhone(params.phone);
  if (!phoneNorm.valid || !/^62[0-9]{8,13}$/.test(phoneNorm.whatsapp62)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      error: phoneNorm.error || 'Nomor WhatsApp tidak valid (gunakan format 08... atau 628...).',
    };
  }

  const { data: accRow, error: accErr } = await params.adminClient
    .from('online_store_customer_accounts')
    .select('id, display_name, phone_display, status, password_hash, locked_until')
    .eq('tenant_id', store.tenantId)
    .eq('branch_id', store.targetBranchId)
    .eq('store_id', store.id)
    .eq('phone_normalized', phoneNorm.whatsapp62)
    .maybeSingle();

  if (accErr) {
    if (isMissingCustomerAccountsSchemaError(accErr)) {
      return {
        ok: false,
        status: 503,
        code: 'FEATURE_SCHEMA_NOT_READY',
        error: 'Fitur akun member sedang disiapkan oleh pengelola toko.',
      };
    }
    return { ok: false, status: 500, code: 'DB_ERROR', error: 'Gagal memeriksa akun member.' };
  }

  const maskedPhone = maskPhoneForPublic(phoneNorm.whatsapp62);
  const a = (accRow as Record<string, unknown> | null) || null;

  if (a) {
    const lockedUntilMs = a.locked_until ? Date.parse(String(a.locked_until)) : 0;
    if (Number.isFinite(lockedUntilMs) && lockedUntilMs > Date.now()) {
      return {
        ok: false,
        status: 429,
        code: 'ACCOUNT_LOCKED',
        error:
          'Akun sedang dikunci sementara karena terlalu banyak percobaan Nomor ID salah. Coba lagi dalam 30 menit atau hubungi Admin toko.',
      };
    }
  }

  const isActiveWithId = Boolean(
    a &&
      String(a.status || '') === 'active' &&
      typeof a.password_hash === 'string' &&
      a.password_hash.length > 0
  );

  if (!isActiveWithId || !a) {
    return {
      ok: true,
      result: {
        found: false,
        maskedName: '',
        maskedPhone,
        phoneDisplay: phoneNorm.canonicalLocal,
        confirmationMessage:
          'Nomor ini belum memiliki akses masuk Online Store. Gunakan menu Cek Data Member lalu hubungi Admin toko untuk mendapatkan Nomor ID.',
      },
    };
  }

  const maskedName = maskCustomerNameForPublic(a.display_name);
  const displayPhoneForPrompt = phoneNorm.canonicalLocal;
  const confirmationMessage = `Akun terdaftar di nomor ${displayPhoneForPrompt} adalah ${maskedName}. Silahkan masukkan Nomor ID Anda. Jika nama di atas bukan nama Anda, silahkan kembali ke login dan memasukkan ulang nomor Anda.`;

  return {
    ok: true,
    result: {
      found: true,
      maskedName,
      maskedPhone,
      phoneDisplay: displayPhoneForPrompt,
      confirmationMessage,
    },
  };
}

export async function loginPublicStorefrontCustomer(params: {
  adminClient: SupabaseClient;
  req: Request;
  res: Response;
  slug: string;
  phone: unknown;
  password: unknown;
  clientIp: string;
}): Promise<
  | { ok: true; session: PublicStorefrontCustomerSession }
  | { ok: false; status: number; code: string; error: string }
> {
  const storeRes = await resolvePublicStoreForAuth(params.adminClient, params.slug);
  if (storeRes.ok === false) return storeRes;
  const { store } = storeRes;

  const phoneNorm = normalizeStorefrontCustomerPhone(params.phone);
  const rawCredential = typeof params.password === 'string' ? params.password.trim() : '';
  if (!phoneNorm.valid || !rawCredential) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_CREDENTIALS',
      error: 'Nomor WhatsApp dan Nomor ID wajib diisi.',
    };
  }

  const genericAuthErr = {
    ok: false as const,
    status: 401,
    code: 'INVALID_CREDENTIALS',
    error: 'Nomor WhatsApp atau Nomor ID tidak sesuai.',
  };

  const { data: accRow, error: accErr } = await params.adminClient
    .from('online_store_customer_accounts')
    .select(
      'id, tenant_id, branch_id, store_id, phone_normalized, phone_display, display_name, status, approved_level, linked_customer_id, password_hash, session_version, failed_login_count, locked_until, created_at'
    )
    .eq('tenant_id', store.tenantId)
    .eq('branch_id', store.targetBranchId)
    .eq('store_id', store.id)
    .eq('phone_normalized', phoneNorm.whatsapp62)
    .maybeSingle();

  if (accErr || !accRow) {
    // Samakan timing komputasi
    await verifyPasswordScrypt(rawCredential, DUMMY_PASSWORD_HASH);
    return genericAuthErr;
  }

  const a = accRow as Record<string, unknown>;
  const lockedUntilMs = a.locked_until ? Date.parse(String(a.locked_until)) : 0;
  if (Number.isFinite(lockedUntilMs) && lockedUntilMs > Date.now()) {
    return {
      ok: false,
      status: 429,
      code: 'ACCOUNT_LOCKED',
      error:
        'Terlalu banyak percobaan Nomor ID salah. Akun dikunci sementara selama 30 menit atau hubungi Admin toko.',
    };
  }

  const status = String(a.status || 'pending') as OnlineStoreCustomerAccountStatus;
  const passwordHash = typeof a.password_hash === 'string' ? a.password_hash : null;

  if (status !== 'active' || !passwordHash) {
    await verifyPasswordScrypt(rawCredential, DUMMY_PASSWORD_HASH);
    return genericAuthErr;
  }

  const credentialValid = await verifyPasswordScrypt(rawCredential, passwordHash);
  if (!credentialValid) {
    const nextFailed = Number(a.failed_login_count || 0) + 1;
    const isNowLocked = nextFailed >= MAX_FAILED_LOGIN_ATTEMPTS;
    const lockUntilIso = isNowLocked
      ? new Date(Date.now() + LOGIN_LOCKOUT_MS).toISOString()
      : null;
    await params.adminClient
      .from('online_store_customer_accounts')
      .update({
        failed_login_count: nextFailed,
        locked_until: lockUntilIso,
      })
      .eq('id', String(a.id));

    if (isNowLocked) {
      return {
        ok: false,
        status: 429,
        code: 'ACCOUNT_LOCKED',
        error:
          'Terlalu banyak percobaan Nomor ID salah (5x). Akun dikunci sementara selama 30 menit.',
      };
    }
    return genericAuthErr;
  }

  const rawSessionToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashTokenSha256(rawSessionToken);
  const sessionVersion = Number(a.session_version || 1);
  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const uaSnippet = sanitizePlainText(params.req.headers['user-agent'] || '', 160);

  const { error: sessInsertErr } = await params.adminClient
    .from('online_store_customer_sessions')
    .insert({
      account_id: String(a.id),
      tenant_id: store.tenantId,
      branch_id: store.targetBranchId,
      store_id: store.id,
      token_hash: tokenHash,
      session_version: sessionVersion,
      ip_hash: hashIpForScope(params.clientIp, store.tenantId),
      user_agent_snippet: uaSnippet || null,
      expires_at: expiresAtIso,
      last_seen_at: nowIso,
    });

  if (sessInsertErr) {
    return { ok: false, status: 500, code: 'SESSION_CREATE_FAILED', error: 'Gagal membuat sesi login.' };
  }

  await params.adminClient
    .from('online_store_customer_accounts')
    .update({
      failed_login_count: 0,
      locked_until: null,
      last_login_at: nowIso,
    })
    .eq('id', String(a.id));

  setStorefrontCustomerSessionCookie(params.req, params.res, store.slug, rawSessionToken);

  const linkedCustomerId =
    a.linked_customer_id !== null && a.linked_customer_id !== undefined
      ? Number(a.linked_customer_id)
      : null;

  const memberMeta = await resolveAuthoritativeMemberMeta({
    adminClient: params.adminClient,
    tenantId: store.tenantId,
    branchId: store.targetBranchId,
    approvedLevel: a.approved_level,
    linkedCustomerId,
  });
  const effectivePriceLevel = memberMeta.effectivePriceLevel;
  const rawJoinSource = memberMeta.posJoinDate || (typeof a.created_at === 'string' ? a.created_at : null);
  const joinedDateLabel = formatDateDdMmYyyy(rawJoinSource);
  const memberIdMasked = buildMaskedMemberIdDisplay({
    joinDate: rawJoinSource,
    phoneNormalized: String(a.phone_normalized || ''),
  });

  return {
    ok: true,
    session: {
      authenticated: true,
      accountId: String(a.id),
      displayName: String(a.display_name || ''),
      phoneNormalized: String(a.phone_normalized || ''),
      phoneDisplay: String(a.phone_display || a.phone_normalized || ''),
      status,
      effectivePriceLevel,
      mustChangePassword: false,
      tempPasswordExpiresAt: null,
      joinedDateLabel: joinedDateLabel === '-' ? null : joinedDateLabel,
      memberIdMasked,
    },
  };
}

export async function changePublicStorefrontCustomerPassword(params: {
  adminClient: SupabaseClient;
  req: Request;
  res: Response;
  slug: string;
  currentPassword: unknown;
  newPassword: unknown;
  clientIp: string;
}): Promise<
  | { ok: true; session: PublicStorefrontCustomerSession }
  | { ok: false; status: number; code: string; error: string }
> {
  const storeRes = await resolvePublicStoreForAuth(params.adminClient, params.slug);
  if (storeRes.ok === false) return storeRes;
  const { store } = storeRes;

  const auth = await resolveAuthenticatedStorefrontCustomer({
    adminClient: params.adminClient,
    req: params.req,
    storeId: store.id,
    tenantId: store.tenantId,
    branchId: store.targetBranchId,
    customerAccountsEnabled: store.customerAccountsEnabled,
  });

  if (!auth) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      error: 'Sesi masuk tidak ditemukan atau telah berakhir. Silakan masuk ulang.',
    };
  }

  const currentPassword = typeof params.currentPassword === 'string' ? params.currentPassword : '';
  const newPassword = typeof params.newPassword === 'string' ? params.newPassword : '';
  if (!currentPassword) {
    return { ok: false, status: 400, code: 'INVALID_INPUT', error: 'Kata sandi saat ini wajib diisi.' };
  }

  const pwValidation = validateNewCustomerPassword(newPassword);
  if (pwValidation.ok === false) {
    return { ok: false, status: 400, code: 'WEAK_PASSWORD', error: pwValidation.error };
  }

  if (currentPassword === newPassword) {
    return {
      ok: false,
      status: 400,
      code: 'SAME_PASSWORD',
      error: 'Kata sandi baru harus berbeda dari kata sandi sebelumnya.',
    };
  }

  const { data: accRow } = await params.adminClient
    .from('online_store_customer_accounts')
    .select('id, password_hash, session_version, approved_level, linked_customer_id')
    .eq('id', auth.accountId)
    .eq('tenant_id', store.tenantId)
    .eq('branch_id', store.targetBranchId)
    .maybeSingle();

  if (!accRow) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', error: 'Akun tidak ditemukan.' };
  }

  const currentValid = await verifyPasswordScrypt(
    currentPassword,
    typeof (accRow as Record<string, unknown>).password_hash === 'string'
      ? String((accRow as Record<string, unknown>).password_hash)
      : null
  );
  if (!currentValid) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_CURRENT_PASSWORD',
      error: 'Kata sandi saat ini tidak sesuai.',
    };
  }

  const newHash = await hashPasswordScrypt(newPassword);
  const nextSessionVersion = Number((accRow as Record<string, unknown>).session_version || 1) + 1;
  const nowIso = new Date().toISOString();

  const { error: updErr } = await params.adminClient
    .from('online_store_customer_accounts')
    .update({
      password_hash: newHash,
      must_change_password: false,
      temp_password_expires_at: null,
      password_updated_at: nowIso,
      session_version: nextSessionVersion,
      failed_login_count: 0,
      locked_until: null,
      updated_at: nowIso,
    })
    .eq('id', auth.accountId);

  if (updErr) {
    return { ok: false, status: 500, code: 'UPDATE_FAILED', error: 'Gagal menyimpan kata sandi baru.' };
  }

  // Cabut seluruh sesi lama lalu terbitkan sesi baru dengan session_version terbaru
  await params.adminClient
    .from('online_store_customer_sessions')
    .update({ revoked_at: nowIso })
    .eq('account_id', auth.accountId)
    .is('revoked_at', null);

  const rawNewToken = crypto.randomBytes(32).toString('base64url');
  const expiresAtIso = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await params.adminClient.from('online_store_customer_sessions').insert({
    account_id: auth.accountId,
    tenant_id: store.tenantId,
    branch_id: store.targetBranchId,
    store_id: store.id,
    token_hash: hashTokenSha256(rawNewToken),
    session_version: nextSessionVersion,
    ip_hash: hashIpForScope(params.clientIp, store.tenantId),
    user_agent_snippet: sanitizePlainText(params.req.headers['user-agent'] || '', 160) || null,
    expires_at: expiresAtIso,
    last_seen_at: nowIso,
  });

  setStorefrontCustomerSessionCookie(params.req, params.res, store.slug, rawNewToken);

  const effectivePriceLevel = await resolveAuthoritativeEffectiveLevel({
    adminClient: params.adminClient,
    tenantId: store.tenantId,
    branchId: store.targetBranchId,
    approvedLevel: (accRow as Record<string, unknown>).approved_level,
    linkedCustomerId: auth.linkedCustomerId,
  });

  return {
    ok: true,
    session: {
      authenticated: true,
      accountId: auth.accountId,
      displayName: auth.displayName,
      phoneNormalized: auth.phoneNormalized,
      phoneDisplay: auth.phoneDisplay,
      status: 'active',
      effectivePriceLevel,
      mustChangePassword: false,
      tempPasswordExpiresAt: null,
    },
  };
}

export async function logoutPublicStorefrontCustomer(params: {
  adminClient: SupabaseClient;
  req: Request;
  res: Response;
  slug: string;
}): Promise<{ ok: true }> {
  const cleanSlug = String(params.slug || '').trim().toLowerCase();
  const rawToken = extractStorefrontCustomerCookie(params.req);
  if (rawToken) {
    try {
      await params.adminClient
        .from('online_store_customer_sessions')
        .update({ revoked_at: new Date().toISOString() })
        .eq('token_hash', hashTokenSha256(rawToken))
        .is('revoked_at', null);
    } catch {
      // Non-blocking
    }
  }
  if (isValidOnlineStoreSlug(cleanSlug)) {
    clearStorefrontCustomerSessionCookie(params.req, params.res, cleanSlug);
  }
  return { ok: true };
}

export async function getPublicStorefrontCustomerMe(params: {
  adminClient: SupabaseClient;
  req: Request;
  slug: string;
}): Promise<
  | { ok: true; customerAccountsEnabled: boolean; session: PublicStorefrontCustomerSession | null }
  | { ok: false; status: number; error: string }
> {
  const cleanSlug = String(params.slug || '').trim().toLowerCase();
  if (!isValidOnlineStoreSlug(cleanSlug)) {
    return { ok: false, status: 404, error: 'Toko online tidak ditemukan.' };
  }

  const { data: storeRow, error: storeErr } = await params.adminClient
    .from('tenant_online_stores')
    .select('id, tenant_id, target_branch_id, is_published, customer_accounts_enabled')
    .ilike('slug', cleanSlug)
    .maybeSingle();

  if (storeErr) {
    if (isMissingCustomerAccountsSchemaError(storeErr)) {
      return { ok: true, customerAccountsEnabled: false, session: null };
    }
    return { ok: false, status: 500, error: 'Gagal memeriksa sesi akun.' };
  }
  if (!storeRow) {
    return { ok: false, status: 404, error: 'Toko online tidak ditemukan.' };
  }

  const r = storeRow as Record<string, unknown>;
  const enabled = r.customer_accounts_enabled === true;
  if (!enabled) {
    return { ok: true, customerAccountsEnabled: false, session: null };
  }

  const auth = await resolveAuthenticatedStorefrontCustomer({
    adminClient: params.adminClient,
    req: params.req,
    storeId: String(r.id),
    tenantId: String(r.tenant_id),
    branchId: String(r.target_branch_id),
    customerAccountsEnabled: true,
  });

  return {
    ok: true,
    customerAccountsEnabled: true,
    session: toPublicCustomerSessionDto(auth),
  };
}

/**
 * Riwayat & detail order milik pembeli terautentikasi (Least Privilege):
 * - Hanya order milik `store_id + tenant_id + branch_id` + akun/nomor HP sendiri.
 * - Tidak pernah mengembalikan data internal POS, catatan kasir, payment_raw_response,
 *   client_ip_hash, handled_by_email, maupun data pelanggan lain.
 */
export async function listPublicStorefrontCustomerOrders(params: {
  adminClient: SupabaseClient;
  req: Request;
  slug: string;
}): Promise<
  | { ok: true; orders: PublicCustomerAccountOrderItem[] }
  | { ok: false; status: number; code: string; error: string }
> {
  const storeRes = await resolvePublicStoreForAuth(params.adminClient, params.slug);
  if (storeRes.ok === false) return storeRes;
  const { store } = storeRes;

  const auth = await resolveAuthenticatedStorefrontCustomer({
    adminClient: params.adminClient,
    req: params.req,
    storeId: store.id,
    tenantId: store.tenantId,
    branchId: store.targetBranchId,
    customerAccountsEnabled: store.customerAccountsEnabled,
  });

  if (!auth) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      error: 'Silakan masuk ke akun Anda untuk melihat riwayat pesanan.',
    };
  }

  if (auth.mustChangePassword) {
    return {
      ok: false,
      status: 403,
      code: 'PASSWORD_CHANGE_REQUIRED',
      error: 'Ganti kata sandi sementara Anda terlebih dahulu untuk mengakses riwayat pesanan.',
    };
  }

  const localPhone = normalizeStorefrontCustomerPhone(auth.phoneNormalized).canonicalLocal;
  const phoneVariants = Array.from(
    new Set([auth.phoneNormalized, localPhone, `+${auth.phoneNormalized}`].filter(Boolean))
  );

  // Query aman berbasis filter server (tidak pernah menerima phone/accountId dari klien)
  const [byAccountRes, byPhoneRes] = await Promise.all([
    params.adminClient
      .from('online_store_orders')
      .select(
        'id, order_code, created_at, updated_at, status, applied_price_level, delivery_method, delivery_address, design_link, general_note, items_snapshot, estimated_total, principal_amount, customer_fee_amount, total_charged_amount, paid_amount, payment_mode, payment_status, payment_channel, paid_at, payment_expires_at, linked_pos_order_id'
      )
      .eq('tenant_id', store.tenantId)
      .eq('branch_id', store.targetBranchId)
      .eq('store_id', store.id)
      .eq('customer_account_id', auth.accountId)
      .order('created_at', { ascending: false })
      .limit(30),
    phoneVariants.length > 0
      ? params.adminClient
          .from('online_store_orders')
          .select(
            'id, order_code, created_at, updated_at, status, applied_price_level, delivery_method, delivery_address, design_link, general_note, items_snapshot, estimated_total, principal_amount, customer_fee_amount, total_charged_amount, paid_amount, payment_mode, payment_status, payment_channel, paid_at, payment_expires_at, linked_pos_order_id'
          )
          .eq('tenant_id', store.tenantId)
          .eq('branch_id', store.targetBranchId)
          .eq('store_id', store.id)
          .in('customer_phone', phoneVariants)
          .order('created_at', { ascending: false })
          .limit(30)
      : Promise.resolve({ data: [] as unknown[], error: null }),
  ]);

  const mergedMap = new Map<string, Record<string, unknown>>();
  for (const row of [...(byAccountRes.data || []), ...(byPhoneRes.data || [])]) {
    const r = row as Record<string, unknown>;
    const id = String(r.id || '');
    if (id && !mergedMap.has(id)) {
      mergedMap.set(id, r);
    }
  }

  const rows = Array.from(mergedMap.values())
    .sort((a, b) => Date.parse(String(b.created_at || '')) - Date.parse(String(a.created_at || '')))
    .slice(0, 30);

  const linkedNotaIds = Array.from(
    new Set(
      rows
        .map((r) => (typeof r.linked_pos_order_id === 'string' ? r.linked_pos_order_id.trim() : ''))
        .filter(Boolean)
    )
  );

  // Ambil HANYA kolom status produksi/pembayaran/diskon/tanggal kirim yang aman (TANPA deliveryNote/payments internal)
  const receivableMap = new Map<
    string,
    { productionStatus: string | null; paymentStatus: string | null; discount: number; deliveryDate: string | null }
  >();
  if (linkedNotaIds.length > 0) {
    const { data: recRows } = await params.adminClient
      .from('receivables')
      .select('id, productionStatus, paymentStatus, discount, deliveryDate')
      .eq('tenant_id', store.tenantId)
      .eq('branch_id', store.targetBranchId)
      .in('id', linkedNotaIds);
    for (const rec of (recRows || []) as Array<Record<string, unknown>>) {
      const id = String(rec.id || '').trim();
      if (!id) continue;
      receivableMap.set(id, {
        productionStatus:
          typeof rec.productionStatus === 'string' && rec.productionStatus.trim()
            ? rec.productionStatus.trim()
            : null,
        paymentStatus:
          typeof rec.paymentStatus === 'string' && rec.paymentStatus.trim()
            ? rec.paymentStatus.trim()
            : null,
        discount: Math.max(0, Number(rec.discount || 0)),
        deliveryDate:
          typeof rec.deliveryDate === 'string' && rec.deliveryDate.trim()
            ? rec.deliveryDate.trim()
            : null,
      });
    }
  }

  const orders: PublicCustomerAccountOrderItem[] = rows.map((raw) => {
    const rawItems = Array.isArray(raw.items_snapshot) ? raw.items_snapshot : [];
    const items: OnlineStoreOrderItemSnapshot[] = rawItems
      .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
      .map((it) => ({
        productId: Number(it.productId || 0),
        productName: String(it.productName || ''),
        publicTitle: String(it.publicTitle || it.productName || ''),
        category: String(it.category || ''),
        unitType: String(it.unitType || 'Per Buah'),
        isAreaBased: Boolean(it.isAreaBased),
        qty: Number(it.qty || 1),
        lengthCm: it.lengthCm !== null && it.lengthCm !== undefined ? Number(it.lengthCm) : null,
        widthCm: it.widthCm !== null && it.widthCm !== undefined ? Number(it.widthCm) : null,
        finishingId: it.finishingId !== null && it.finishingId !== undefined ? Number(it.finishingId) : null,
        finishingName: String(it.finishingName || 'Tanpa Finishing'),
        finishingPrice: Number(it.finishingPrice || 0),
        unitPrice: Number(it.unitPrice || 0),
        lineSubtotal: Number(it.lineSubtotal || 0),
        itemDescription: String(it.itemDescription || it.description || ''),
        itemNote: String(it.itemNote || ''),
      }));

    const linkedPosOrderId =
      typeof raw.linked_pos_order_id === 'string' && raw.linked_pos_order_id.trim()
        ? raw.linked_pos_order_id.trim()
        : null;
    const posMeta = linkedPosOrderId ? receivableMap.get(linkedPosOrderId) : undefined;

    const estimatedTotal = Number(raw.estimated_total || 0);
    const principalAmount = Number(raw.principal_amount || 0) || estimatedTotal;
    const customerFeeAmount = Number(raw.customer_fee_amount || 0);
    const totalChargedAmount = Number(raw.total_charged_amount || 0) || principalAmount + customerFeeAmount;

    const rawStatus = String(raw.status || 'pending_review');
    const status: OnlineStoreOrderStatus =
      rawStatus === 'confirmed' || rawStatus === 'converted_to_pos' || rawStatus === 'cancelled'
        ? rawStatus
        : 'pending_review';
    const paymentMode: OnlineStorePaymentMode =
      String(raw.payment_mode || '').toLowerCase() === 'midtrans' ? 'midtrans' : 'whatsapp';
    const rawPaySt = String(raw.payment_status || 'unpaid').toLowerCase();
    const paymentStatus: OnlineStorePaymentStatus =
      rawPaySt === 'pending' ||
      rawPaySt === 'paid' ||
      rawPaySt === 'failed' ||
      rawPaySt === 'expired' ||
      rawPaySt === 'cancelled'
        ? rawPaySt
        : 'unpaid';

    return {
      orderCode: String(raw.order_code || ''),
      createdAt: String(raw.created_at || ''),
      updatedAt: String(raw.updated_at || ''),
      status,
      appliedPriceLevel: normalizeOnlineStoreCustomerPriceLevel(raw.applied_price_level),
      deliveryMethod: raw.delivery_method === 'delivery' ? 'delivery' : 'pickup',
      deliveryAddress: String(raw.delivery_address || ''),
      designLink: String(raw.design_link || ''),
      generalNote: String(raw.general_note || ''),
      items,
      estimatedTotal,
      principalAmount,
      customerFeeAmount,
      totalChargedAmount,
      paidAmount: Number(raw.paid_amount || 0),
      discountAmount: posMeta?.discount ?? 0,
      paymentMode,
      paymentStatus,
      paymentChannel:
        typeof raw.payment_channel === 'string' && raw.payment_channel.trim()
          ? raw.payment_channel.trim()
          : null,
      paidAt: typeof raw.paid_at === 'string' ? raw.paid_at : null,
      paymentExpiresAt: typeof raw.payment_expires_at === 'string' ? raw.payment_expires_at : null,
      linkedPosOrderId,
      posProductionStatus: posMeta?.productionStatus ?? null,
      posPaymentStatus: posMeta?.paymentStatus ?? null,
      deliveryDate: posMeta?.deliveryDate ?? null,
    };
  });

  return { ok: true, orders };
}

// ============================================================================
// TENANT RBAC & ADMIN VERIFICATION / APPROVAL SERVICES
// ============================================================================

export async function evaluateOnlineStoreCustomerApprovalRbac(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  isOwner: boolean;
  userLevel: string;
}): Promise<{ canView: boolean; canManage: boolean }> {
  if (params.isOwner) {
    return { canView: true, canManage: true };
  }

  const level = String(params.userLevel || '').trim();

  // Muat `menuPermissions` global tenant bila ada untuk menghormati konfigurasi RBAC tenant
  let rolePerms: string[] | null = null;
  try {
    const { data } = await params.adminClient
      .from('app_settings')
      .select('value')
      .eq('tenant_id', params.tenantId)
      .is('branch_id', null)
      .eq('key', 'menuPermissions')
      .maybeSingle();
    if (data?.value && typeof data.value === 'object' && !Array.isArray(data.value)) {
      const permsObj = data.value as Record<string, unknown>;
      if (Array.isArray(permsObj[level])) {
        rolePerms = permsObj[level].map((k) => String(k));
      }
    }
  } catch {
    // Fallback ke default role
  }

  const hasOnlineStoreAccess = rolePerms
    ? rolePerms.includes('onlineStore') || rolePerms.includes('sales')
    : level === 'Admin' || level === 'Office' || level === 'Kasir';

  if (!hasOnlineStoreAccess) {
    return { canView: false, canManage: false };
  }

  return { canView: true, canManage: true };
}

async function loadTenantStoreForAdmin(
  adminClient: SupabaseClient,
  tenant: TenantSubscriptionSnapshot & { name?: string | null },
  callerBranchId: string | null,
  isOwner: boolean
): Promise<
  | {
      ok: true;
      store: {
        id: string;
        tenantId: string;
        targetBranchId: string;
        slug: string;
        displayName: string;
        customerAccountsEnabled: boolean;
      };
    }
  | { ok: false; status: number; error: string; schemaNotReady?: boolean }
> {
  const { access } = await evaluateTenantOnlineStoreAccess(adminClient, tenant, {
    bypassCache: false,
    allowStaleFallbackOnError: true,
  });
  if (!access.canAccess) {
    return {
      ok: false,
      status: 403,
      error: access.lockMessage || 'Add-on Online Store sedang tidak aktif untuk workspace ini.',
    };
  }

  const { data: storeRow, error: storeErr } = await adminClient
    .from('tenant_online_stores')
    .select('id, tenant_id, target_branch_id, slug, store_display_name, customer_accounts_enabled')
    .eq('tenant_id', tenant.id)
    .maybeSingle();

  if (storeErr) {
    if (isMissingCustomerAccountsSchemaError(storeErr)) {
      return {
        ok: false,
        status: 503,
        schemaNotReady: true,
        error:
          'Migrasi database akun pelanggan belum dijalankan (supabase_stage3_31_online_store_customer_accounts.sql).',
      };
    }
    return { ok: false, status: 500, error: storeErr.message };
  }

  if (!storeRow) {
    return { ok: false, status: 404, error: 'Toko Online belum diinisialisasi.' };
  }

  const r = storeRow as Record<string, unknown>;
  const targetBranchId = String(r.target_branch_id || '');
  if (!isOwner && callerBranchId && callerBranchId !== targetBranchId) {
    return {
      ok: false,
      status: 403,
      error: 'Akses ditolak: akun Anda terikat pada cabang berbeda dari cabang Online Store.',
    };
  }

  return {
    ok: true,
    store: {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      targetBranchId,
      slug: String(r.slug || '').toLowerCase(),
      displayName: String(r.store_display_name || tenant.name || 'Toko Online'),
      customerAccountsEnabled: r.customer_accounts_enabled === true,
    },
  };
}

export async function listTenantOnlineStoreCustomerAccounts(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot & { name?: string | null };
  callerBranchId: string | null;
  isOwner: boolean;
  userLevel: string;
  statusFilter?: string | null;
  search?: string | null;
}): Promise<
  | {
      ok: true;
      schemaNotReady: boolean;
      customerAccountsEnabled: boolean;
      canManage: boolean;
      counts: OnlineStoreCustomerAccountCounts;
      accounts: OnlineStoreCustomerAccountAdminItem[];
    }
  | { ok: false; status: number; error: string }
> {
  const rbac = await evaluateOnlineStoreCustomerApprovalRbac({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    isOwner: params.isOwner,
    userLevel: params.userLevel,
  });
  if (!rbac.canView) {
    return { ok: false, status: 403, error: 'Anda tidak memiliki akses ke verifikasi pelanggan Online Store.' };
  }

  const storeRes = await loadTenantStoreForAdmin(
    params.adminClient,
    params.tenant,
    params.callerBranchId,
    params.isOwner
  );
  if (storeRes.ok === false) {
    if (storeRes.schemaNotReady) {
      return {
        ok: true,
        schemaNotReady: true,
        customerAccountsEnabled: false,
        canManage: rbac.canManage,
        counts: { total: 0, pending: 0, active: 0, rejected: 0, suspended: 0 },
        accounts: [],
      };
    }
    return { ok: false, status: storeRes.status, error: storeRes.error };
  }
  const { store } = storeRes;

  const { data: allRows, error: accErr } = await params.adminClient
    .from('online_store_customer_accounts')
    .select(
      'id, tenant_id, branch_id, store_id, phone_normalized, phone_display, display_name, status, approved_level, linked_customer_id, matched_offline_customer_id, offline_match_status, password_hash, must_change_password, temp_password_expires_at, failed_login_count, locked_until, last_login_at, rejection_reason, admin_note, reviewed_by_email, reviewed_at, created_at, updated_at'
    )
    .eq('tenant_id', store.tenantId)
    .eq('branch_id', store.targetBranchId)
    .order('created_at', { ascending: false })
    .limit(500);

  if (accErr) {
    if (isMissingCustomerAccountsSchemaError(accErr)) {
      return {
        ok: true,
        schemaNotReady: true,
        customerAccountsEnabled: store.customerAccountsEnabled,
        canManage: rbac.canManage,
        counts: { total: 0, pending: 0, active: 0, rejected: 0, suspended: 0 },
        accounts: [],
      };
    }
    return { ok: false, status: 500, error: accErr.message };
  }

  const rawAccounts = (allRows || []) as Array<Record<string, unknown>>;
  const counts: OnlineStoreCustomerAccountCounts = {
    total: rawAccounts.length,
    pending: 0,
    active: 0,
    rejected: 0,
    suspended: 0,
  };
  for (const r of rawAccounts) {
    const st = String(r.status || 'pending');
    if (st === 'pending') counts.pending += 1;
    else if (st === 'active') counts.active += 1;
    else if (st === 'rejected') counts.rejected += 1;
    else if (st === 'suspended') counts.suspended += 1;
  }

  // Muat seluruh pelanggan cabang sekali untuk pencocokan live nomor 628... & detail linked_customer
  const { data: branchCustomers } = await params.adminClient
    .from('customers')
    .select('id, name, contact, level, joinDate')
    .eq('tenant_id', store.tenantId)
    .eq('branch_id', store.targetBranchId)
    .order('id', { ascending: true })
    .limit(5000);

  const customerById = new Map<number, OnlineStoreOfflineCustomerCandidate>();
  const customersByPhone62 = new Map<string, OnlineStoreOfflineCustomerCandidate[]>();

  for (const c of (branchCustomers || []) as Array<Record<string, unknown>>) {
    const item: OnlineStoreOfflineCustomerCandidate = {
      id: Number(c.id),
      name: String(c.name || '').trim(),
      contact: String(c.contact || '').trim(),
      level: normalizeOnlineStoreCustomerPriceLevel(c.level),
      joinDate: String(c.joinDate || ''),
    };
    customerById.set(item.id, item);
    const parsed = normalizeStorefrontCustomerPhone(item.contact);
    if (parsed.valid && parsed.whatsapp62) {
      const list = customersByPhone62.get(parsed.whatsapp62) || [];
      list.push(item);
      customersByPhone62.set(parsed.whatsapp62, list);
    }
  }

  const statusFilter = String(params.statusFilter || 'all').trim().toLowerCase();
  const search = String(params.search || '').trim().toLowerCase();

  const accounts: OnlineStoreCustomerAccountAdminItem[] = [];
  for (const r of rawAccounts) {
    const status = String(r.status || 'pending') as OnlineStoreCustomerAccountStatus;
    if (
      statusFilter !== 'all' &&
      ['pending', 'active', 'rejected', 'suspended'].includes(statusFilter) &&
      status !== statusFilter
    ) {
      continue;
    }

    const phoneNormalized = String(r.phone_normalized || '');
    const phoneDisplay = String(r.phone_display || phoneNormalized);
    const displayName = String(r.display_name || '');
    const linkedCustomerId =
      r.linked_customer_id !== null && r.linked_customer_id !== undefined
        ? Number(r.linked_customer_id)
        : null;
    const linkedCustomer = linkedCustomerId ? customerById.get(linkedCustomerId) || null : null;
    const offlineCandidates = customersByPhone62.get(phoneNormalized) || [];

    if (search) {
      const hay = [
        displayName,
        phoneNormalized,
        phoneDisplay,
        linkedCustomer?.name || '',
        ...offlineCandidates.map((c) => `${c.name} ${c.contact}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(search)) continue;
    }

    const approvedLevel = normalizeOnlineStoreCustomerPriceLevel(r.approved_level);
    const effectivePosLevel = linkedCustomer ? linkedCustomer.level : approvedLevel;
    const offlineMatchStatus: OnlineStoreOfflineMatchStatus = linkedCustomer
      ? 'linked'
      : offlineCandidates.length === 0
        ? 'none'
        : offlineCandidates.length === 1
          ? 'matched_existing'
          : 'multiple_candidates';

    accounts.push({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      branchId: String(r.branch_id),
      storeId: String(r.store_id),
      phoneNormalized,
      phoneDisplay,
      displayName,
      status,
      approvedLevel,
      effectivePosLevel,
      linkedCustomerId,
      linkedCustomer,
      matchedOfflineCustomerId:
        r.matched_offline_customer_id !== null && r.matched_offline_customer_id !== undefined
          ? Number(r.matched_offline_customer_id)
          : offlineCandidates[0]?.id ?? null,
      offlineMatchStatus,
      offlineCandidates,
      mustChangePassword: Boolean(r.must_change_password),
      tempPasswordExpiresAt:
        typeof r.temp_password_expires_at === 'string' ? r.temp_password_expires_at : null,
      hasPassword: Boolean(typeof r.password_hash === 'string' && r.password_hash.length > 0),
      failedLoginCount: Math.max(0, Number(r.failed_login_count || 0)),
      lockedUntil: typeof r.locked_until === 'string' ? r.locked_until : null,
      lastLoginAt: typeof r.last_login_at === 'string' ? r.last_login_at : null,
      rejectionReason: String(r.rejection_reason || ''),
      adminNote: String(r.admin_note || ''),
      reviewedByEmail: typeof r.reviewed_by_email === 'string' ? r.reviewed_by_email : null,
      reviewedAt: typeof r.reviewed_at === 'string' ? r.reviewed_at : null,
      createdAt: String(r.created_at || ''),
      updatedAt: String(r.updated_at || ''),
    });
  }

  return {
    ok: true,
    schemaNotReady: false,
    customerAccountsEnabled: store.customerAccountsEnabled,
    canManage: rbac.canManage,
    counts,
    accounts,
  };
}

export async function searchTenantBranchCustomersForLinking(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot & { name?: string | null };
  callerBranchId: string | null;
  isOwner: boolean;
  userLevel: string;
  query: string;
}): Promise<
  | { ok: true; customers: OnlineStoreOfflineCustomerCandidate[] }
  | { ok: false; status: number; error: string }
> {
  const rbac = await evaluateOnlineStoreCustomerApprovalRbac({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    isOwner: params.isOwner,
    userLevel: params.userLevel,
  });
  if (!rbac.canView) {
    return { ok: false, status: 403, error: 'Akses ditolak.' };
  }

  const storeRes = await loadTenantStoreForAdmin(
    params.adminClient,
    params.tenant,
    params.callerBranchId,
    params.isOwner
  );
  if (storeRes.ok === false) {
    return { ok: false, status: storeRes.status, error: storeRes.error };
  }

  const q = sanitizePlainText(params.query, 80).toLowerCase();
  const qDigits = q.replace(/[^0-9]+/g, '');
  const qPhone62 = normalizeStorefrontCustomerPhone(q).whatsapp62;

  const [{ data, error }, { data: existingAccRows }] = await Promise.all([
    params.adminClient
      .from('customers')
      .select('id, name, contact, level, joinDate')
      .eq('tenant_id', storeRes.store.tenantId)
      .eq('branch_id', storeRes.store.targetBranchId)
      .order('name', { ascending: true })
      .limit(5000),
    params.adminClient
      .from('online_store_customer_accounts')
      .select('id, status, linked_customer_id, phone_normalized')
      .eq('tenant_id', storeRes.store.tenantId)
      .eq('branch_id', storeRes.store.targetBranchId)
      .limit(2000),
  ]);

  if (error) {
    return { ok: false, status: 500, error: error.message };
  }

  const accByLinkedId = new Map<
    number,
    { id: string; status: OnlineStoreCustomerAccountStatus }
  >();
  const accByPhone62 = new Map<
    string,
    { id: string; status: OnlineStoreCustomerAccountStatus }
  >();
  for (const row of (existingAccRows || []) as Array<Record<string, unknown>>) {
    const entry = {
      id: String(row.id || ''),
      status: String(row.status || 'active') as OnlineStoreCustomerAccountStatus,
    };
    const cid =
      row.linked_customer_id !== null && row.linked_customer_id !== undefined
        ? Number(row.linked_customer_id)
        : null;
    if (cid && Number.isInteger(cid)) accByLinkedId.set(cid, entry);
    const p62 = String(row.phone_normalized || '').trim();
    if (p62) accByPhone62.set(p62, entry);
  }

  const out: OnlineStoreOfflineCustomerCandidate[] = [];
  for (const row of (data || []) as Array<Record<string, unknown>>) {
    const id = Number(row.id);
    const name = String(row.name || '').trim();
    const contact = String(row.contact || '').trim();
    const contactNorm62 = normalizeStorefrontCustomerPhone(contact).whatsapp62;
    const contactDigits = contact.replace(/[^0-9]+/g, '');

    if (q) {
      const matched =
        name.toLowerCase().includes(q) ||
        contact.toLowerCase().includes(q) ||
        (qDigits.length >= 4 && (contactDigits.includes(qDigits) || contactNorm62.includes(qDigits))) ||
        (qPhone62.length >= 8 && contactNorm62 === qPhone62);
      if (!matched) continue;
    }

    const existingAcc = accByLinkedId.get(id) || (contactNorm62 ? accByPhone62.get(contactNorm62) : undefined);

    out.push({
      id,
      name,
      contact,
      level: normalizeOnlineStoreCustomerPriceLevel(row.level),
      joinDate: String(row.joinDate || ''),
      existingAccountId: existingAcc?.id ?? null,
      existingAccountStatus: existingAcc?.status ?? null,
    });
    if (out.length >= 30) break;
  }

  return { ok: true, customers: out };
}

/**
 * Generator Nomor ID Member langsung dari data master pelanggan POS cabang (`public.customers`).
 * - Level harga selalu mengikuti `customers.level` (tidak pernah menimpa tabel `customers`).
 * - Nomor ID format `[4 digit acak crypto.randomInt][4 digit tahun daftar][4 digit terakhir HP]`.
 * - Disimpan hanya dalam bentuk hash scrypt + salt; Nomor ID mentah hanya tampil sekali.
 */
export async function issueMemberIdFromPosCustomer(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot & { name?: string | null };
  callerUserId: string;
  callerEmail: string;
  callerBranchId: string | null;
  isOwner: boolean;
  userLevel: string;
  customerId: number;
  adminNote?: string;
}): Promise<
  | {
      ok: true;
      accountId: string;
      isReset: boolean;
      delivery: OnlineStoreTempPasswordDelivery;
    }
  | { ok: false; status: number; error: string }
> {
  const rbac = await evaluateOnlineStoreCustomerApprovalRbac({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    isOwner: params.isOwner,
    userLevel: params.userLevel,
  });
  if (!rbac.canManage) {
    return {
      ok: false,
      status: 403,
      error: 'Anda tidak memiliki izin akses untuk membuat Nomor ID member Online Store.',
    };
  }

  const storeRes = await loadTenantStoreForAdmin(
    params.adminClient,
    params.tenant,
    params.callerBranchId,
    params.isOwner
  );
  if (storeRes.ok === false) {
    return { ok: false, status: storeRes.status, error: storeRes.error };
  }
  const { store } = storeRes;

  if (!Number.isInteger(params.customerId) || params.customerId <= 0) {
    return { ok: false, status: 400, error: 'Pelanggan POS cabang tidak valid.' };
  }

  const { data: custRow, error: custErr } = await params.adminClient
    .from('customers')
    .select('id, name, contact, level, joinDate')
    .eq('id', params.customerId)
    .eq('tenant_id', store.tenantId)
    .eq('branch_id', store.targetBranchId)
    .maybeSingle();

  if (custErr || !custRow) {
    return { ok: false, status: 404, error: 'Data pelanggan POS cabang tidak ditemukan.' };
  }

  const cust = custRow as Record<string, unknown>;
  const displayName = sanitizePlainText(cust.name, 80) || 'Member';
  const phoneNorm = normalizeStorefrontCustomerPhone(cust.contact);
  if (!phoneNorm.valid || !/^62[0-9]{8,13}$/.test(phoneNorm.whatsapp62)) {
    return {
      ok: false,
      status: 400,
      error: `Pelanggan "${displayName}" belum memiliki nomor WhatsApp valid di Data Master POS. Lengkapi nomor WA (min. 10 digit) di menu Data Master → Pelanggan terlebih dahulu.`,
    };
  }

  const posLevel = normalizeOnlineStoreCustomerPriceLevel(cust.level);
  const joinDateRaw = String(cust.joinDate || '');

  // Cek apakah sudah ada akun untuk nomor ini atau linked_customer_id ini pada cabang yang sama
  const { data: existingByPhone } = await params.adminClient
    .from('online_store_customer_accounts')
    .select('id, linked_customer_id, session_version, status')
    .eq('tenant_id', store.tenantId)
    .eq('branch_id', store.targetBranchId)
    .eq('phone_normalized', phoneNorm.whatsapp62)
    .maybeSingle();

  const existing = (existingByPhone as Record<string, unknown> | null) || null;
  if (
    existing &&
    existing.linked_customer_id !== null &&
    existing.linked_customer_id !== undefined &&
    Number(existing.linked_customer_id) !== params.customerId
  ) {
    return {
      ok: false,
      status: 409,
      error: `Nomor ${phoneNorm.whatsapp62} sudah tertaut ke akun pelanggan POS lain di cabang ini. Periksa duplikat nomor di Data Master → Pelanggan.`,
    };
  }

  const memberId = generateMemberIdCode({
    joinDate: joinDateRaw,
    phoneNormalized: phoneNorm.whatsapp62,
  });
  const passwordHash = await hashPasswordScrypt(memberId);
  const nowIso = new Date().toISOString();
  const cleanNote =
    typeof params.adminNote === 'string' ? sanitizePlainText(params.adminNote, 300) : undefined;

  let accountId = '';
  let isReset = false;

  if (existing) {
    accountId = String(existing.id);
    isReset = String(existing.status || '') === 'active';
    const nextSessionVersion = Number(existing.session_version || 1) + 1;

    const { error: updErr } = await params.adminClient
      .from('online_store_customer_accounts')
      .update({
        store_id: store.id,
        display_name: displayName,
        phone_display: phoneNorm.canonicalLocal,
        status: 'active',
        approved_level: posLevel,
        linked_customer_id: params.customerId,
        matched_offline_customer_id: params.customerId,
        offline_match_status: 'linked',
        password_hash: passwordHash,
        must_change_password: false,
        temp_password_expires_at: null,
        password_updated_at: nowIso,
        session_version: nextSessionVersion,
        failed_login_count: 0,
        locked_until: null,
        rejection_reason: '',
        ...(cleanNote !== undefined ? { admin_note: cleanNote } : {}),
        reviewed_by_user_id: params.callerUserId,
        reviewed_by_email: params.callerEmail || null,
        reviewed_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', accountId);

    if (updErr) {
      return { ok: false, status: 500, error: updErr.message || 'Gagal memperbarui Nomor ID member.' };
    }

    await params.adminClient
      .from('online_store_customer_sessions')
      .update({ revoked_at: nowIso })
      .eq('account_id', accountId)
      .is('revoked_at', null);
  } else {
    const { data: inserted, error: insErr } = await params.adminClient
      .from('online_store_customer_accounts')
      .insert({
        tenant_id: store.tenantId,
        branch_id: store.targetBranchId,
        store_id: store.id,
        phone_normalized: phoneNorm.whatsapp62,
        phone_display: phoneNorm.canonicalLocal,
        display_name: displayName,
        status: 'active',
        approved_level: posLevel,
        linked_customer_id: params.customerId,
        matched_offline_customer_id: params.customerId,
        offline_match_status: 'linked',
        password_hash: passwordHash,
        must_change_password: false,
        temp_password_expires_at: null,
        password_updated_at: nowIso,
        session_version: 1,
        failed_login_count: 0,
        locked_until: null,
        rejection_reason: '',
        admin_note: cleanNote || '',
        reviewed_by_user_id: params.callerUserId,
        reviewed_by_email: params.callerEmail || null,
        reviewed_at: nowIso,
      })
      .select('id')
      .single();

    if (insErr || !inserted) {
      return { ok: false, status: 500, error: insErr?.message || 'Gagal membuat akun member Online Store.' };
    }
    accountId = String((inserted as Record<string, unknown>).id);
  }

  return {
    ok: true,
    accountId,
    isReset,
    delivery: buildMemberIdDelivery({
      accountId,
      displayName,
      phoneNormalized: phoneNorm.whatsapp62,
      approvedLevel: posLevel,
      memberId,
      storeDisplayName: store.displayName,
      storeSlug: store.slug,
      isReset,
    }),
  };
}

export async function approveTenantOnlineStoreCustomerAccount(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot & { name?: string | null };
  callerUserId: string;
  callerEmail: string;
  callerBranchId: string | null;
  isOwner: boolean;
  userLevel: string;
  accountId: string;
  approvedLevel: unknown;
  linkMode: 'existing' | 'create_new' | 'none';
  linkedCustomerId?: number | null;
  syncLevelToPosCustomer?: boolean;
  adminNote?: string;
}): Promise<
  | {
      ok: true;
      delivery: OnlineStoreTempPasswordDelivery;
      linkedCustomerId: number | null;
      createdCustomer?: OnlineStoreOfflineCustomerCandidate | null;
    }
  | { ok: false; status: number; error: string }
> {
  const rbac = await evaluateOnlineStoreCustomerApprovalRbac({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    isOwner: params.isOwner,
    userLevel: params.userLevel,
  });
  if (!rbac.canManage) {
    return {
      ok: false,
      status: 403,
      error: 'Anda tidak memiliki izin akses untuk menyetujui akun pelanggan Online Store.',
    };
  }

  const storeRes = await loadTenantStoreForAdmin(
    params.adminClient,
    params.tenant,
    params.callerBranchId,
    params.isOwner
  );
  if (storeRes.ok === false) {
    return { ok: false, status: storeRes.status, error: storeRes.error };
  }
  const { store } = storeRes;

  let approvedLevel: OnlineStoreCustomerPriceLevel = 'End Customer';
  if (params.linkMode !== 'existing') {
    const rawLevel = String(params.approvedLevel || '').trim();
    if (!ONLINE_STORE_CUSTOMER_PRICE_LEVELS.includes(rawLevel as OnlineStoreCustomerPriceLevel)) {
      return {
        ok: false,
        status: 400,
        error: 'Level harga tidak valid. Pilih salah satu level resmi POS.',
      };
    }
    approvedLevel = rawLevel as OnlineStoreCustomerPriceLevel;
  }

  const { data: accRow, error: accErr } = await params.adminClient
    .from('online_store_customer_accounts')
    .select('*')
    .eq('id', params.accountId)
    .eq('tenant_id', store.tenantId)
    .eq('branch_id', store.targetBranchId)
    .maybeSingle();

  if (accErr || !accRow) {
    return { ok: false, status: 404, error: 'Pengajuan akun pelanggan tidak ditemukan.' };
  }

  const acc = accRow as Record<string, unknown>;
  const phoneNormalized = String(acc.phone_normalized || '');
  const phoneDisplay =
    String(acc.phone_display || '') || normalizeStorefrontCustomerPhone(phoneNormalized).canonicalLocal;
  const displayName = String(acc.display_name || 'Pelanggan');

  let finalLinkedCustomerId: number | null = null;
  let finalOfflineMatchStatus: OnlineStoreOfflineMatchStatus = 'none';
  let createdCustomer: OnlineStoreOfflineCustomerCandidate | null = null;

  if (params.linkMode === 'existing') {
    const cid = Number(params.linkedCustomerId);
    if (!Number.isInteger(cid) || cid <= 0) {
      return { ok: false, status: 400, error: 'Pilih pelanggan cabang yang akan ditautkan.' };
    }
    const { data: custRow } = await params.adminClient
      .from('customers')
      .select('id, level')
      .eq('id', cid)
      .eq('tenant_id', store.tenantId)
      .eq('branch_id', store.targetBranchId)
      .maybeSingle();
    if (!custRow) {
      return { ok: false, status: 404, error: 'Data pelanggan cabang tidak ditemukan.' };
    }
    // Kunci level harga mengikuti data master pelanggan POS (tidak menimpa public.customers)
    approvedLevel = normalizeOnlineStoreCustomerPriceLevel(
      (custRow as Record<string, unknown>).level
    );
    finalLinkedCustomerId = cid;
    finalOfflineMatchStatus = 'linked';
  } else if (params.linkMode === 'create_new') {
    // Audit ulang sebelum insert ke `customers` agar tidak menciptakan duplikat ganda
    const existingOffline = await findOfflineCustomersByPhone62({
      adminClient: params.adminClient,
      tenantId: store.tenantId,
      branchId: store.targetBranchId,
      phoneNormalized,
    });
    if (existingOffline.length > 0) {
      return {
        ok: false,
        status: 409,
        error: `Nomor ini sudah terdaftar di data pelanggan POS atas nama "${existingOffline[0].name}". Pilih opsi Tautkan ke Pelanggan Lama agar tidak duplikat.`,
      };
    }

    const todayJakarta = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const { data: createdCust, error: createCustErr } = await params.adminClient
      .from('customers')
      .insert({
        tenant_id: store.tenantId,
        branch_id: store.targetBranchId,
        name: displayName,
        contact: phoneDisplay || phoneNormalized,
        level: approvedLevel,
        joinDate: todayJakarta,
      })
      .select('id, name, contact, level, joinDate')
      .single();

    if (createCustErr || !createdCust) {
      return {
        ok: false,
        status: 500,
        error: createCustErr?.message || 'Gagal mendaftarkan pelanggan ke data POS cabang.',
      };
    }
    const createdRow = createdCust as Record<string, unknown>;
    finalLinkedCustomerId = Number(createdRow.id);
    finalOfflineMatchStatus = 'linked';
    createdCustomer = {
      id: finalLinkedCustomerId,
      name: String(createdRow.name || displayName),
      contact: String(createdRow.contact || phoneDisplay || phoneNormalized),
      level: normalizeOnlineStoreCustomerPriceLevel(createdRow.level || approvedLevel),
      joinDate: String(createdRow.joinDate || todayJakarta),
    };
  }

  // Ambil tanggal gabung pelanggan POS bila tertaut agar 4 digit tahun pada Nomor ID akurat
  let joinDateForMemberId = String(acc.created_at || '');
  if (createdCustomer?.joinDate) {
    joinDateForMemberId = createdCustomer.joinDate;
  } else if (finalLinkedCustomerId) {
    const { data: linkedJoinRow } = await params.adminClient
      .from('customers')
      .select('joinDate')
      .eq('id', finalLinkedCustomerId)
      .eq('tenant_id', store.tenantId)
      .eq('branch_id', store.targetBranchId)
      .maybeSingle();
    if (linkedJoinRow && (linkedJoinRow as Record<string, unknown>).joinDate) {
      joinDateForMemberId = String((linkedJoinRow as Record<string, unknown>).joinDate);
    }
  }

  const memberId = generateMemberIdCode({
    joinDate: joinDateForMemberId,
    phoneNormalized,
  });
  const passwordHash = await hashPasswordScrypt(memberId);
  const nowIso = new Date().toISOString();
  const nextSessionVersion = Number(acc.session_version || 1) + 1;

  const { error: updErr } = await params.adminClient
    .from('online_store_customer_accounts')
    .update({
      status: 'active',
      approved_level: approvedLevel,
      linked_customer_id: finalLinkedCustomerId,
      offline_match_status: finalOfflineMatchStatus,
      password_hash: passwordHash,
      must_change_password: false,
      temp_password_expires_at: null,
      password_updated_at: nowIso,
      session_version: nextSessionVersion,
      failed_login_count: 0,
      locked_until: null,
      rejection_reason: '',
      admin_note: sanitizePlainText(params.adminNote ?? acc.admin_note, 300),
      reviewed_by_user_id: params.callerUserId,
      reviewed_by_email: params.callerEmail || null,
      reviewed_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', params.accountId);

  if (updErr) {
    return { ok: false, status: 500, error: updErr.message || 'Gagal menyetujui akun pelanggan.' };
  }

  // Cabut sesi lama bila sebelumnya sempat aktif
  await params.adminClient
    .from('online_store_customer_sessions')
    .update({ revoked_at: nowIso })
    .eq('account_id', params.accountId)
    .is('revoked_at', null);

  return {
    ok: true,
    linkedCustomerId: finalLinkedCustomerId,
    createdCustomer,
    delivery: buildMemberIdDelivery({
      accountId: params.accountId,
      displayName,
      phoneNormalized,
      approvedLevel,
      memberId,
      storeDisplayName: store.displayName,
      storeSlug: store.slug,
      isReset: false,
    }),
  };
}

export async function resetTenantOnlineStoreCustomerPassword(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot & { name?: string | null };
  callerUserId: string;
  callerEmail: string;
  callerBranchId: string | null;
  isOwner: boolean;
  userLevel: string;
  accountId: string;
}): Promise<
  | { ok: true; delivery: OnlineStoreTempPasswordDelivery }
  | { ok: false; status: number; error: string }
> {
  const rbac = await evaluateOnlineStoreCustomerApprovalRbac({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    isOwner: params.isOwner,
    userLevel: params.userLevel,
  });
  if (!rbac.canManage) {
    return {
      ok: false,
      status: 403,
      error: 'Anda tidak memiliki izin akses untuk mereset sandi sementara pelanggan.',
    };
  }

  const storeRes = await loadTenantStoreForAdmin(
    params.adminClient,
    params.tenant,
    params.callerBranchId,
    params.isOwner
  );
  if (storeRes.ok === false) {
    return { ok: false, status: storeRes.status, error: storeRes.error };
  }
  const { store } = storeRes;

  const { data: accRow, error: accErr } = await params.adminClient
    .from('online_store_customer_accounts')
    .select(
      'id, display_name, phone_normalized, approved_level, linked_customer_id, status, session_version, created_at'
    )
    .eq('id', params.accountId)
    .eq('tenant_id', store.tenantId)
    .eq('branch_id', store.targetBranchId)
    .maybeSingle();

  if (accErr || !accRow) {
    return { ok: false, status: 404, error: 'Akun member tidak ditemukan.' };
  }

  const acc = accRow as Record<string, unknown>;
  if (String(acc.status || '') !== 'active') {
    return {
      ok: false,
      status: 400,
      error: 'Reset Nomor ID hanya tersedia untuk member berstatus Aktif.',
    };
  }

  const phoneNormalized = String(acc.phone_normalized || '');
  const linkedCustomerId =
    acc.linked_customer_id !== null && acc.linked_customer_id !== undefined
      ? Number(acc.linked_customer_id)
      : null;

  let joinDateRaw = String(acc.created_at || '');
  let effectiveLevel = normalizeOnlineStoreCustomerPriceLevel(acc.approved_level);
  if (linkedCustomerId && Number.isInteger(linkedCustomerId)) {
    const { data: custRow } = await params.adminClient
      .from('customers')
      .select('level, joinDate')
      .eq('id', linkedCustomerId)
      .eq('tenant_id', store.tenantId)
      .eq('branch_id', store.targetBranchId)
      .maybeSingle();
    if (custRow) {
      const c = custRow as Record<string, unknown>;
      if (c.joinDate) joinDateRaw = String(c.joinDate);
      effectiveLevel = normalizeOnlineStoreCustomerPriceLevel(c.level);
    }
  }

  const memberId = generateMemberIdCode({
    joinDate: joinDateRaw,
    phoneNormalized,
  });
  const passwordHash = await hashPasswordScrypt(memberId);
  const nowIso = new Date().toISOString();
  const nextSessionVersion = Number(acc.session_version || 1) + 1;

  const { error: updErr } = await params.adminClient
    .from('online_store_customer_accounts')
    .update({
      approved_level: effectiveLevel,
      password_hash: passwordHash,
      must_change_password: false,
      temp_password_expires_at: null,
      password_updated_at: nowIso,
      session_version: nextSessionVersion,
      failed_login_count: 0,
      locked_until: null,
      reviewed_by_user_id: params.callerUserId,
      reviewed_by_email: params.callerEmail || null,
      reviewed_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', params.accountId);

  if (updErr) {
    return { ok: false, status: 500, error: updErr.message || 'Gagal mereset Nomor ID member.' };
  }

  await params.adminClient
    .from('online_store_customer_sessions')
    .update({ revoked_at: nowIso })
    .eq('account_id', params.accountId)
    .is('revoked_at', null);

  return {
    ok: true,
    delivery: buildMemberIdDelivery({
      accountId: params.accountId,
      displayName: String(acc.display_name || 'Member'),
      phoneNormalized,
      approvedLevel: effectiveLevel,
      memberId,
      storeDisplayName: store.displayName,
      storeSlug: store.slug,
      isReset: true,
    }),
  };
}

export async function updateTenantOnlineStoreCustomerAccount(params: {
  adminClient: SupabaseClient;
  tenant: TenantSubscriptionSnapshot & { name?: string | null };
  callerUserId: string;
  callerEmail: string;
  callerBranchId: string | null;
  isOwner: boolean;
  userLevel: string;
  accountId: string;
  action: 'reject' | 'suspend' | 'reactivate' | 'unlock' | 'update_link_level';
  approvedLevel?: unknown;
  linkedCustomerId?: number | null;
  syncLevelToPosCustomer?: boolean;
  rejectionReason?: string;
  adminNote?: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const rbac = await evaluateOnlineStoreCustomerApprovalRbac({
    adminClient: params.adminClient,
    tenantId: params.tenant.id,
    isOwner: params.isOwner,
    userLevel: params.userLevel,
  });
  if (!rbac.canManage) {
    return {
      ok: false,
      status: 403,
      error: 'Anda tidak memiliki izin akses untuk mengubah status atau tautan member.',
    };
  }

  const storeRes = await loadTenantStoreForAdmin(
    params.adminClient,
    params.tenant,
    params.callerBranchId,
    params.isOwner
  );
  if (storeRes.ok === false) {
    return { ok: false, status: storeRes.status, error: storeRes.error };
  }
  const { store } = storeRes;

  const { data: accRow } = await params.adminClient
    .from('online_store_customer_accounts')
    .select('id, status, session_version, linked_customer_id, approved_level, password_hash')
    .eq('id', params.accountId)
    .eq('tenant_id', store.tenantId)
    .eq('branch_id', store.targetBranchId)
    .maybeSingle();

  if (!accRow) {
    return { ok: false, status: 404, error: 'Akun member tidak ditemukan.' };
  }

  const acc = accRow as Record<string, unknown>;
  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    reviewed_by_user_id: params.callerUserId,
    reviewed_by_email: params.callerEmail || null,
    reviewed_at: nowIso,
    updated_at: nowIso,
  };
  let revokeSessions = false;

  if (typeof params.adminNote === 'string') {
    patch.admin_note = sanitizePlainText(params.adminNote, 300);
  }

  if (params.action === 'reject') {
    patch.status = 'rejected';
    patch.rejection_reason = sanitizePlainText(params.rejectionReason || '', 240);
    patch.session_version = Number(acc.session_version || 1) + 1;
    revokeSessions = true;
  } else if (params.action === 'suspend') {
    patch.status = 'suspended';
    patch.session_version = Number(acc.session_version || 1) + 1;
    revokeSessions = true;
  } else if (params.action === 'unlock') {
    patch.failed_login_count = 0;
    patch.locked_until = null;
  } else if (params.action === 'reactivate') {
    if (!acc.password_hash) {
      return {
        ok: false,
        status: 400,
        error: 'Akun belum memiliki Nomor ID. Buat Nomor ID terlebih dahulu.',
      };
    }
    patch.status = 'active';
    patch.failed_login_count = 0;
    patch.locked_until = null;
  } else if (params.action === 'update_link_level') {
    let nextLinkedId: number | null =
      acc.linked_customer_id !== null && acc.linked_customer_id !== undefined
        ? Number(acc.linked_customer_id)
        : null;

    if (params.linkedCustomerId !== undefined) {
      if (params.linkedCustomerId === null) {
        nextLinkedId = null;
        patch.linked_customer_id = null;
        patch.offline_match_status = 'none';
      } else {
        const cid = Number(params.linkedCustomerId);
        if (!Number.isInteger(cid) || cid <= 0) {
          return { ok: false, status: 400, error: 'ID pelanggan POS tidak valid.' };
        }
        nextLinkedId = cid;
        patch.linked_customer_id = cid;
        patch.offline_match_status = 'linked';
      }
    }

    if (nextLinkedId) {
      // Kunci level mengikuti data pelanggan POS cabang (tidak mengubah tabel customers POS)
      const { data: custRow } = await params.adminClient
        .from('customers')
        .select('id, level')
        .eq('id', nextLinkedId)
        .eq('tenant_id', store.tenantId)
        .eq('branch_id', store.targetBranchId)
        .maybeSingle();
      if (!custRow) {
        return { ok: false, status: 404, error: 'Data pelanggan cabang tidak ditemukan.' };
      }
      patch.approved_level = normalizeOnlineStoreCustomerPriceLevel(
        (custRow as Record<string, unknown>).level
      );
    } else {
      const nextLevel =
        params.approvedLevel !== undefined
          ? (() => {
              const raw = String(params.approvedLevel || '').trim();
              if (!ONLINE_STORE_CUSTOMER_PRICE_LEVELS.includes(raw as OnlineStoreCustomerPriceLevel)) {
                return null;
              }
              return raw as OnlineStoreCustomerPriceLevel;
            })()
          : normalizeOnlineStoreCustomerPriceLevel(acc.approved_level);

      if (!nextLevel) {
        return { ok: false, status: 400, error: 'Level harga tidak valid.' };
      }
      patch.approved_level = nextLevel;
    }
  }

  const { error: updErr } = await params.adminClient
    .from('online_store_customer_accounts')
    .update(patch)
    .eq('id', params.accountId);

  if (updErr) {
    return { ok: false, status: 500, error: updErr.message || 'Gagal memperbarui akun pelanggan.' };
  }

  if (revokeSessions) {
    await params.adminClient
      .from('online_store_customer_sessions')
      .update({ revoked_at: nowIso })
      .eq('account_id', params.accountId)
      .is('revoked_at', null);
  }

  return { ok: true };
}
