export interface PlatformDomainConfig {
  /** Origin aplikasi POS & autentikasi tenant (mis. https://app.nalamedia.com) */
  appUrl?: string;
  /** Origin etalase publik Add-on Online Store (mis. https://order.nalamedia.com) */
  orderUrl?: string;
  /** Origin website utama / landing page platform (mis. https://nalamedia.com) */
  marketingUrl?: string;
  /** Opsional: base URL khusus QR & tautan /cek-order (fallback ke appUrl / origin) */
  trackingBaseUrl?: string;
  /** Opsional: URL tujuan tombol Prompt Generator di menu Penjualan (fallback ke marketingUrl) */
  promptGeneratorUrl?: string;
}

export const DEFAULT_PLATFORM_APP_URL = 'https://app.nalamedia.com';
export const DEFAULT_PLATFORM_ADMIN_URL = 'https://admin.nalamedia.com';
export const DEFAULT_PLATFORM_ORDER_URL = 'https://order.nalamedia.com';
export const DEFAULT_PLATFORM_MARKETING_URL = 'https://nalamedia.com';

const DOMAIN_URL_MAX_LENGTH = 240;

function readProcessEnv(key: string): string {
  try {
    if (typeof process !== 'undefined' && process.env && typeof process.env[key] === 'string') {
      return process.env[key].trim();
    }
  } catch {
    // ignore
  }
  return '';
}

function readViteOrProcessEnv(viteVal: unknown, envKey: string): string {
  if (typeof viteVal === 'string' && viteVal.trim()) {
    return viteVal.trim();
  }
  return readProcessEnv(envKey);
}

// Akses literal import.meta.env.VITE_* agar Vite selalu melakukan static replacement saat production build
function getEnvAppUrlRaw(): string {
  const v = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_APP_URL : undefined;
  return readViteOrProcessEnv(v, 'VITE_APP_URL');
}

function getEnvAdminUrlRaw(): string {
  const v = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_ADMIN_URL : undefined;
  return readViteOrProcessEnv(v, 'VITE_ADMIN_URL');
}

function getEnvOrderUrlRaw(): string {
  const v = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_ORDER_URL : undefined;
  return readViteOrProcessEnv(v, 'VITE_ORDER_URL');
}

function getEnvMarketingUrlRaw(): string {
  const v = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_MARKETING_URL : undefined;
  return readViteOrProcessEnv(v, 'VITE_MARKETING_URL');
}

function getEnvLandingPageUrlRaw(): string {
  const v = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_LANDING_PAGE_URL : undefined;
  return readViteOrProcessEnv(v, 'VITE_LANDING_PAGE_URL');
}

function getEnvPromptGeneratorUrlRaw(): string {
  const v = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_PROMPT_GENERATOR_URL : undefined;
  return readViteOrProcessEnv(v, 'VITE_PROMPT_GENERATOR_URL');
}

function getEnvAppHostsRaw(): string {
  const v = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_APP_HOSTS : undefined;
  return readViteOrProcessEnv(v, 'VITE_APP_HOSTS');
}

function getEnvAdminHostsRaw(): string {
  const v = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_ADMIN_HOSTS : undefined;
  return readViteOrProcessEnv(v, 'VITE_ADMIN_HOSTS');
}

function getEnvOrderHostsRaw(): string {
  const v = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_ORDER_HOSTS : undefined;
  return readViteOrProcessEnv(v, 'VITE_ORDER_HOSTS');
}

function isLocalDevHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]';
}

function isValidHostnameFormat(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase();
  if (!clean || clean.length > 253) return false;
  if (isLocalDevHostname(clean)) return true;
  if (!clean.includes('.')) return false;
  if (clean.startsWith('.') || clean.endsWith('.') || clean.includes('..')) return false;
  return /^[a-z0-9.-]+$/.test(clean);
}

/**
 * Validasi & normalisasi URL origin (`https://domain.tld` atau `http://localhost:3000`).
 * Menerima input domain polos (`app.domain.com`) dengan otomatis menambahkan `https://`.
 * Menolak protokol berbahaya (`javascript:`, `data:`, `blob:`, `//`), kredensial URL, dan karakter kontrol.
 */
export function normalizeSafeOriginUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > DOMAIN_URL_MAX_LENGTH) return null;
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) return null;
  if (trimmed.startsWith('//')) return null;

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
      ? null
      : `https://${trimmed}`;

  if (!withScheme) return null;

  try {
    const parsed = new URL(withScheme);
    if (parsed.username || parsed.password) return null;
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalDevHostname(parsed.hostname))) {
      return null;
    }
    if (!isValidHostnameFormat(parsed.hostname)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Validasi & normalisasi base URL (origin + path opsional tanpa query/hash/trailing slash).
 * Cocok untuk `trackingBaseUrl` seperti `https://app.domain.com` atau `https://domain.com`.
 */
export function normalizeSafeBasePathUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > DOMAIN_URL_MAX_LENGTH) return null;
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) return null;
  if (trimmed.startsWith('//')) return null;

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
      ? null
      : `https://${trimmed}`;

  if (!withScheme) return null;

  try {
    const parsed = new URL(withScheme);
    if (parsed.username || parsed.password) return null;
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalDevHostname(parsed.hostname))) {
      return null;
    }
    if (!isValidHostnameFormat(parsed.hostname)) return null;
    if (parsed.search || parsed.hash) return null;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

/**
 * Validasi & normalisasi URL tujuan penuh (`https://...`, boleh punya path & query aman).
 * Cocok untuk tautan eksternal seperti `promptGeneratorUrl`.
 */
export function normalizeSafeExternalHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > DOMAIN_URL_MAX_LENGTH) return null;
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) return null;
  if (trimmed.startsWith('//')) return null;

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
      ? null
      : `https://${trimmed}`;

  if (!withScheme) return null;

  try {
    const parsed = new URL(withScheme);
    if (parsed.username || parsed.password) return null;
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalDevHostname(parsed.hostname))) {
      return null;
    }
    if (!isValidHostnameFormat(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractHostnameFromUrl(urlOrHost: unknown): string {
  if (typeof urlOrHost !== 'string') return '';
  const trimmed = urlOrHost.trim();
  if (!trimmed) return '';
  const normalized = normalizeSafeOriginUrl(trimmed);
  if (normalized) {
    try {
      return new URL(normalized).hostname.toLowerCase();
    } catch {
      return '';
    }
  }
  const bare = trimmed.replace(/^https?:\/\//i, '').split(/[/?#:]/)[0]?.toLowerCase() || '';
  return isValidHostnameFormat(bare) ? bare : '';
}

function buildHostnameSet(primaryUrl: string, defaultUrl: string, extraHostsCsv: string): Set<string> {
  const hosts = new Set<string>();
  const resolvedPrimary = normalizeSafeOriginUrl(primaryUrl) || defaultUrl;
  const primaryHost = extractHostnameFromUrl(resolvedPrimary);
  if (primaryHost) {
    hosts.add(primaryHost);
  }
  if (extraHostsCsv) {
    for (const part of extraHostsCsv.split(',')) {
      const h = extractHostnameFromUrl(part);
      if (h) hosts.add(h);
    }
  }
  return hosts;
}

/**
 * Daftar hostname boot-time (sinkron dari env VITE_* + dukungan alias migrasi dipisahkan koma).
 * Dipakai oleh App.tsx dan authStorageAdapter.ts SEBELUM fetch API dimulai.
 */
export function getConfiguredAdminHostnames(): Set<string> {
  return buildHostnameSet(getEnvAdminUrlRaw(), DEFAULT_PLATFORM_ADMIN_URL, getEnvAdminHostsRaw());
}

export function getConfiguredAppHostnames(): Set<string> {
  return buildHostnameSet(getEnvAppUrlRaw(), DEFAULT_PLATFORM_APP_URL, getEnvAppHostsRaw());
}

export function getConfiguredOrderHostnames(): Set<string> {
  return buildHostnameSet(getEnvOrderUrlRaw(), DEFAULT_PLATFORM_ORDER_URL, getEnvOrderHostsRaw());
}

export function isAdminHostname(hostname: string): boolean {
  const clean = (hostname || '').trim().toLowerCase();
  if (!clean) return false;
  return getConfiguredAdminHostnames().has(clean);
}

export function isAppHostname(hostname: string): boolean {
  const clean = (hostname || '').trim().toLowerCase();
  if (!clean) return false;
  return getConfiguredAppHostnames().has(clean);
}

export function isOrderHostname(hostname: string): boolean {
  const clean = (hostname || '').trim().toLowerCase();
  if (!clean) return false;
  return getConfiguredOrderHostnames().has(clean);
}

export function sanitizePlatformDomainConfig(raw: unknown): PlatformDomainConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const src = raw as Record<string, unknown>;
  const result: PlatformDomainConfig = {};

  const appUrl = normalizeSafeOriginUrl(src.appUrl);
  if (appUrl) result.appUrl = appUrl;

  const orderUrl = normalizeSafeOriginUrl(src.orderUrl);
  if (orderUrl) result.orderUrl = orderUrl;

  const marketingUrl = normalizeSafeOriginUrl(src.marketingUrl);
  if (marketingUrl) result.marketingUrl = marketingUrl;

  const trackingBaseUrl = normalizeSafeBasePathUrl(src.trackingBaseUrl);
  if (trackingBaseUrl) result.trackingBaseUrl = trackingBaseUrl;

  const promptGeneratorUrl = normalizeSafeExternalHttpUrl(src.promptGeneratorUrl);
  if (promptGeneratorUrl) result.promptGeneratorUrl = promptGeneratorUrl;

  return result;
}

export function validatePlatformDomainConfigPayload(
  raw: unknown
): { ok: true; value: PlatformDomainConfig } | { ok: false; error: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: {} };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Format konfigurasi domain platform tidak valid.' };
  }

  const src = raw as Record<string, unknown>;
  const result: PlatformDomainConfig = {};

  const originFields: Array<{ key: 'appUrl' | 'orderUrl' | 'marketingUrl'; label: string }> = [
    { key: 'appUrl', label: 'URL Aplikasi POS (appUrl)' },
    { key: 'orderUrl', label: 'URL Online Store (orderUrl)' },
    { key: 'marketingUrl', label: 'URL Website Utama (marketingUrl)' },
  ];

  for (const field of originFields) {
    if (!Object.prototype.hasOwnProperty.call(src, field.key)) continue;
    const rawVal = src[field.key];
    if (rawVal === null || rawVal === undefined || rawVal === '') continue;
    if (typeof rawVal !== 'string') {
      return { ok: false, error: `${field.label} harus berupa teks URL yang valid.` };
    }
    const trimmed = rawVal.trim();
    if (!trimmed) continue;
    const normalized = normalizeSafeOriginUrl(trimmed);
    if (!normalized) {
      return {
        ok: false,
        error: `${field.label} tidak valid. Gunakan domain atau URL HTTPS yang valid (contoh: https://app.domainanda.com).`,
      };
    }
    result[field.key] = normalized;
  }

  if (Object.prototype.hasOwnProperty.call(src, 'trackingBaseUrl')) {
    const rawVal = src.trackingBaseUrl;
    if (rawVal !== null && rawVal !== undefined && rawVal !== '') {
      if (typeof rawVal !== 'string') {
        return { ok: false, error: 'URL Base QR Cek Order harus berupa teks URL yang valid.' };
      }
      const trimmed = rawVal.trim();
      if (trimmed) {
        const normalized = normalizeSafeBasePathUrl(trimmed);
        if (!normalized) {
          return {
            ok: false,
            error: 'URL Base QR Cek Order tidak valid. Gunakan URL HTTPS tanpa query string (contoh: https://app.domainanda.com).',
          };
        }
        result.trackingBaseUrl = normalized;
      }
    }
  }

  if (Object.prototype.hasOwnProperty.call(src, 'promptGeneratorUrl')) {
    const rawVal = src.promptGeneratorUrl;
    if (rawVal !== null && rawVal !== undefined && rawVal !== '') {
      if (typeof rawVal !== 'string') {
        return { ok: false, error: 'URL Prompt Generator harus berupa teks URL yang valid.' };
      }
      const trimmed = rawVal.trim();
      if (trimmed) {
        const normalized = normalizeSafeExternalHttpUrl(trimmed);
        if (!normalized) {
          return {
            ok: false,
            error: 'URL Prompt Generator tidak valid. Gunakan tautan HTTPS yang valid.',
          };
        }
        result.promptGeneratorUrl = normalized;
      }
    }
  }

  return { ok: true, value: result };
}

// Runtime store sinkron yang diisi dari App.tsx saat platformBranding dimuat / diperbarui
let runtimePlatformDomains: PlatformDomainConfig = {};

export function setRuntimePlatformDomains(domains?: PlatformDomainConfig | null): void {
  runtimePlatformDomains = sanitizePlatformDomainConfig(domains);
}

export function getRuntimePlatformDomains(): PlatformDomainConfig {
  return runtimePlatformDomains;
}

function pickDomains(override?: PlatformDomainConfig | null): PlatformDomainConfig {
  if (override && typeof override === 'object') {
    return sanitizePlatformDomainConfig(override);
  }
  return runtimePlatformDomains;
}

/** Origin aplikasi POS terkonfigurasi (Runtime Developer -> VITE_APP_URL -> bawaan) */
export function getPlatformAppOrigin(override?: PlatformDomainConfig | null): string {
  const cfg = pickDomains(override);
  return (
    cfg.appUrl ||
    normalizeSafeOriginUrl(getEnvAppUrlRaw()) ||
    DEFAULT_PLATFORM_APP_URL
  );
}

/** Origin Online Store terkonfigurasi (Runtime Developer -> VITE_ORDER_URL -> bawaan) */
export function getPlatformOrderOrigin(override?: PlatformDomainConfig | null): string {
  const cfg = pickDomains(override);
  return (
    cfg.orderUrl ||
    normalizeSafeOriginUrl(getEnvOrderUrlRaw()) ||
    DEFAULT_PLATFORM_ORDER_URL
  );
}

/** Hostname Online Store tanpa skema (mis. order.nalamedia.com) */
export function getPlatformOrderDomain(override?: PlatformDomainConfig | null): string {
  return extractHostnameFromUrl(getPlatformOrderOrigin(override)) || 'order.nalamedia.com';
}

/** Origin website utama / landing page (Runtime Developer -> VITE_MARKETING_URL -> bawaan) */
export function getPlatformMarketingOrigin(override?: PlatformDomainConfig | null): string {
  const cfg = pickDomains(override);
  return (
    cfg.marketingUrl ||
    normalizeSafeOriginUrl(getEnvMarketingUrlRaw()) ||
    DEFAULT_PLATFORM_MARKETING_URL
  );
}

/** Hostname website utama tanpa www. dan tanpa skema (mis. nalamedia.com) */
export function getPlatformMarketingDomain(override?: PlatformDomainConfig | null): string {
  const host = extractHostnameFromUrl(getPlatformMarketingOrigin(override)) || 'nalamedia.com';
  return host.replace(/^www\./i, '');
}

/**
 * Base URL QR & tautan publik /cek-order dengan urutan fallback aman:
 * 1. trackingBaseUrl (Developer Portal)
 * 2. VITE_LANDING_PAGE_URL (backward-compatibility env existing)
 * 3. appUrl terkonfigurasi (Developer Portal / VITE_APP_URL)
 * 4. window.location.origin (selama bukan di domain admin.* atau order.*)
 * 5. bawaan https://app.nalamedia.com
 */
export function getPlatformTrackingBaseUrl(override?: PlatformDomainConfig | null): string {
  const cfg = pickDomains(override);
  if (cfg.trackingBaseUrl) return cfg.trackingBaseUrl;

  const envLanding = normalizeSafeBasePathUrl(getEnvLandingPageUrlRaw());
  if (envLanding) return envLanding;

  const explicitAppUrl = cfg.appUrl || normalizeSafeOriginUrl(getEnvAppUrlRaw());
  if (explicitAppUrl) return explicitAppUrl;

  if (typeof window !== 'undefined' && window.location) {
    const currentHost = (window.location.hostname || '').toLowerCase();
    const currentOrigin = normalizeSafeOriginUrl(window.location.origin);
    if (currentOrigin && !isAdminHostname(currentHost) && !isOrderHostname(currentHost)) {
      return currentOrigin;
    }
  }

  return DEFAULT_PLATFORM_APP_URL;
}

/** URL tujuan tombol Prompt Generator di menu Penjualan (fallback ke marketingUrl) */
export function getPlatformPromptGeneratorUrl(override?: PlatformDomainConfig | null): string {
  const cfg = pickDomains(override);
  if (cfg.promptGeneratorUrl) return cfg.promptGeneratorUrl;

  const envPrompt = normalizeSafeExternalHttpUrl(getEnvPromptGeneratorUrlRaw());
  if (envPrompt) return envPrompt;

  return `${getPlatformMarketingOrigin(override)}/`;
}

/** Subtitle bawaan footer struk diturunkan dari domain marketing aktif (mis. www.nalamedia.com) */
export function getPlatformDefaultReceiptSubtitle(override?: PlatformDomainConfig | null): string {
  const host = extractHostnameFromUrl(getPlatformMarketingOrigin(override)) || 'nalamedia.com';
  if (host.startsWith('www.') || host.split('.').length >= 3 || isLocalDevHostname(host)) {
    return host;
  }
  return `www.${host}`;
}

/** URL halaman login untuk dibagikan ke tenant/owner */
export function buildPlatformLoginUrl(override?: PlatformDomainConfig | null): string {
  const cfg = pickDomains(override);
  if (typeof window !== 'undefined' && window.location) {
    const currentHost = (window.location.hostname || '').toLowerCase();
    if (!isAdminHostname(currentHost) && !isOrderHostname(currentHost)) {
      const currentOrigin = normalizeSafeOriginUrl(window.location.origin);
      if (currentOrigin) {
        return `${currentOrigin}/login`;
      }
    }
  }
  return `${getPlatformAppOrigin(cfg)}/login`;
}

export function buildPlatformRegisterUrl(override?: PlatformDomainConfig | null): string {
  return `${getPlatformAppOrigin(override)}/register`;
}

export function buildPlatformMarketingAppUrl(override?: PlatformDomainConfig | null): string {
  return `${getPlatformMarketingOrigin(override)}/aplikasi`;
}

export function buildPlatformCekOrderRedirectConfig(override?: PlatformDomainConfig | null): {
  primaryUrl: string;
  fallbackUrl: string;
  marketingHost: string;
  appHost: string;
} {
  const marketingOrigin = getPlatformMarketingOrigin(override);
  const appOrigin = getPlatformAppOrigin(override);
  return {
    primaryUrl: `${marketingOrigin}/cek-order`,
    fallbackUrl: `${appOrigin}/register`,
    marketingHost: getPlatformMarketingDomain(override),
    appHost: extractHostnameFromUrl(appOrigin) || 'app.nalamedia.com',
  };
}

export function getPlatformPlaceholderEmail(
  localPart: string,
  override?: PlatformDomainConfig | null
): string {
  const safeLocal = (localPart || 'admin').replace(/[^a-zA-Z0-9._-]/g, '') || 'admin';
  const domain = getPlatformMarketingDomain(override);
  return `${safeLocal}@${domain}`;
}
