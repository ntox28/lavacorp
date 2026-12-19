import {
  DEFAULT_PLATFORM_ACCENT_COLOR,
  isValidLoginHexColor,
} from './loginBackgroundConfig.js';

export type PlatformBrandingAssetKey =
  | 'appleTouchIcon'
  | 'favicon'
  | 'logoFull'
  | 'logoSquare'
  | 'pwa192'
  | 'pwa512'
  | 'pwaBadgeMonochrome96'
  | 'pwaMaskable512';

export interface PlatformBrandingAssetEntry {
  url: string;
  storagePath?: string;
  mimeType?: string;
  updatedAt?: string;
}

export type PlatformBrandingAssets = Partial<
  Record<PlatformBrandingAssetKey, PlatformBrandingAssetEntry>
>;

export interface PlatformBrandingAssetSpec {
  key: PlatformBrandingAssetKey;
  label: string;
  filename: string;
  defaultPath: string;
  defaultMimeType: string;
  recommendedSize: string;
  accept: string;
  purpose: string;
  defaultPreviewBg: 'light' | 'dark' | 'checker';
  manifestSize?: string;
  manifestPurpose?: 'any' | 'maskable' | 'monochrome';
}

export const PLATFORM_BRANDING_ASSET_STORAGE_BUCKET = 'landing-assets';
export const PLATFORM_BRANDING_ASSET_STORAGE_PREFIX = 'platform-branding/';
export const PLATFORM_BRANDING_ASSET_MAX_BINARY_BYTES = 600 * 1024; // 600 KB
export const PLATFORM_BRANDING_ASSET_MAX_SVG_BYTES = 250 * 1024; // 250 KB

export const DEFAULT_PLATFORM_APP_NAME = 'NALAMEDIA';
export const DEFAULT_PLATFORM_SHORT_NAME = 'NALA';
export const DEFAULT_PLATFORM_SLOGAN = 'Digital Printing Management';
export const DEFAULT_PLATFORM_PAGE_TITLE = `${DEFAULT_PLATFORM_APP_NAME} - ${DEFAULT_PLATFORM_SLOGAN}`;

export const PLATFORM_BRANDING_ASSET_SPECS: readonly PlatformBrandingAssetSpec[] = [
  {
    key: 'logoFull',
    label: 'Logo Full',
    filename: 'logo-full.svg',
    defaultPath: '/logo-full.svg',
    defaultMimeType: 'image/svg+xml',
    recommendedSize: 'SVG / PNG transparan ~400×120 px',
    accept: 'image/svg+xml,image/png,image/webp,image/jpeg',
    purpose: 'Logo utama layar Login, Pilih Toko, Daftar & fallback',
    defaultPreviewBg: 'checker',
  },
  {
    key: 'logoSquare',
    label: 'Logo Square',
    filename: 'logo-square.svg',
    defaultPath: '/logo-square.svg',
    defaultMimeType: 'image/svg+xml',
    recommendedSize: 'SVG / PNG 1:1 (mis. 512×512 px)',
    accept: 'image/svg+xml,image/png,image/webp,image/jpeg',
    purpose: 'Ikon kompak sidebar Portal Developer & layar pemuatan',
    defaultPreviewBg: 'checker',
  },
  {
    key: 'favicon',
    label: 'Favicon',
    filename: 'favicon.svg',
    defaultPath: '/favicon.svg',
    defaultMimeType: 'image/svg+xml',
    recommendedSize: 'SVG / PNG / ICO 32×32 atau 64×64 px',
    accept: 'image/svg+xml,image/png,image/x-icon,image/vnd.microsoft.icon,image/webp',
    purpose: 'Ikon kecil pada tab browser',
    defaultPreviewBg: 'checker',
  },
  {
    key: 'appleTouchIcon',
    label: 'Apple Touch Icon',
    filename: 'apple-touch-icon.png',
    defaultPath: '/apple-touch-icon.png',
    defaultMimeType: 'image/png',
    recommendedSize: '180 × 180 px (PNG)',
    accept: 'image/png,image/webp,image/jpeg',
    purpose: 'Ikon homescreen iOS / Safari',
    defaultPreviewBg: 'light',
  },
  {
    key: 'pwa192',
    label: 'PWA 192×192',
    filename: 'pwa-192x192.png',
    defaultPath: '/pwa-192x192.png',
    defaultMimeType: 'image/png',
    recommendedSize: '192 × 192 px (PNG)',
    accept: 'image/png,image/webp',
    purpose: 'Ikon PWA standar & ikon notifikasi perangkat',
    defaultPreviewBg: 'checker',
    manifestSize: '192x192',
    manifestPurpose: 'any',
  },
  {
    key: 'pwa512',
    label: 'PWA 512×512',
    filename: 'pwa-512x512.png',
    defaultPath: '/pwa-512x512.png',
    defaultMimeType: 'image/png',
    recommendedSize: '512 × 512 px (PNG)',
    accept: 'image/png,image/webp',
    purpose: 'Ikon resolusi tinggi PWA & splash screen TWA',
    defaultPreviewBg: 'checker',
    manifestSize: '512x512',
    manifestPurpose: 'any',
  },
  {
    key: 'pwaMaskable512',
    label: 'PWA Maskable 512×512',
    filename: 'pwa-maskable-512x512.png',
    defaultPath: '/pwa-maskable-512x512.png',
    defaultMimeType: 'image/png',
    recommendedSize: '512 × 512 px (PNG safe-zone 80%)',
    accept: 'image/png,image/webp',
    purpose: 'Ikon adaptif Android / TWA (bulat / squircle)',
    defaultPreviewBg: 'checker',
    manifestSize: '512x512',
    manifestPurpose: 'maskable',
  },
  {
    key: 'pwaBadgeMonochrome96',
    label: 'PWA Badge Monochrome 96×96',
    filename: 'pwa-badge-monochrome-96x96.png',
    defaultPath: '/pwa-badge-monochrome-96x96.png',
    defaultMimeType: 'image/png',
    recommendedSize: '96 × 96 px (PNG putih transparan)',
    accept: 'image/png,image/webp',
    purpose: 'Badge monokrom notifikasi & status bar Android',
    defaultPreviewBg: 'dark',
    manifestSize: '96x96',
    manifestPurpose: 'monochrome',
  },
] as const;

export const PLATFORM_BRANDING_ASSET_SPEC_MAP: Record<
  PlatformBrandingAssetKey,
  PlatformBrandingAssetSpec
> = PLATFORM_BRANDING_ASSET_SPECS.reduce(
  (acc, spec) => {
    acc[spec.key] = spec;
    return acc;
  },
  {} as Record<PlatformBrandingAssetKey, PlatformBrandingAssetSpec>
);

export const PLATFORM_BRANDING_ASSET_KEYS: readonly PlatformBrandingAssetKey[] =
  PLATFORM_BRANDING_ASSET_SPECS.map((spec) => spec.key);

export function isPlatformBrandingAssetKey(
  value: unknown
): value is PlatformBrandingAssetKey {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(PLATFORM_BRANDING_ASSET_SPEC_MAP, value)
  );
}

export function isSafePlatformBrandingStoragePath(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 260) return false;
  if (!trimmed.startsWith(PLATFORM_BRANDING_ASSET_STORAGE_PREFIX)) return false;
  if (trimmed.includes('..') || trimmed.includes('\\') || /\s/.test(trimmed)) return false;
  return /^[a-zA-Z0-9/_\-.]+$/.test(trimmed);
}

export function isSafeSvgMarkup(svgText: string): boolean {
  if (!svgText || typeof svgText !== 'string') return false;
  const trimmed = svgText.trim();
  if (!/<svg[\s>]/i.test(trimmed)) return false;
  if (
    /<script\b|<foreignObject\b|<iframe\b|<object\b|<embed\b|\son[a-z]+\s*=|javascript:|vbscript:/i.test(
      trimmed
    )
  ) {
    return false;
  }
  return true;
}

export function isSafePlatformBrandingAssetUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 400_000) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif|x-icon|vnd\.microsoft\.icon);base64,/i.test(trimmed)) {
    return true;
  }
  if (/^data:image\/svg\+xml(;charset=utf-8)?[,;]/i.test(trimmed)) {
    const decoded = (() => {
      try {
        return decodeURIComponent(trimmed);
      } catch {
        return trimmed;
      }
    })();
    if (
      /<script\b|<foreignObject\b|<iframe\b|<object\b|<embed\b|\son[a-z]+\s*=|javascript:|vbscript:/i.test(
        decoded
      )
    ) {
      return false;
    }
    return true;
  }
  return false;
}

export function sanitizePlatformBrandingAssets(raw: unknown): PlatformBrandingAssets {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const src = raw as Record<string, unknown>;
  const result: PlatformBrandingAssets = {};

  for (const key of PLATFORM_BRANDING_ASSET_KEYS) {
    const rawEntry = src[key];
    if (!rawEntry) continue;

    if (typeof rawEntry === 'string') {
      const url = rawEntry.trim();
      if (url && isSafePlatformBrandingAssetUrl(url)) {
        result[key] = { url };
      }
      continue;
    }

    if (typeof rawEntry === 'object' && !Array.isArray(rawEntry)) {
      const entryObj = rawEntry as Record<string, unknown>;
      const url = typeof entryObj.url === 'string' ? entryObj.url.trim() : '';
      if (!url || !isSafePlatformBrandingAssetUrl(url)) continue;

      const entry: PlatformBrandingAssetEntry = { url };
      if (isSafePlatformBrandingStoragePath(entryObj.storagePath)) {
        entry.storagePath = entryObj.storagePath.trim();
      }
      if (typeof entryObj.mimeType === 'string' && entryObj.mimeType.trim().length <= 64) {
        entry.mimeType = entryObj.mimeType.trim();
      }
      if (typeof entryObj.updatedAt === 'string' && entryObj.updatedAt.trim().length <= 40) {
        entry.updatedAt = entryObj.updatedAt.trim();
      }
      result[key] = entry;
    }
  }

  return result;
}

export function validatePlatformBrandingAssetsPayload(
  raw: unknown
): { ok: true; value: PlatformBrandingAssets } | { ok: false; error: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: {} };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Format konfigurasi 8 aset branding tidak valid.' };
  }
  const src = raw as Record<string, unknown>;
  const result: PlatformBrandingAssets = {};

  for (const key of PLATFORM_BRANDING_ASSET_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
    const rawEntry = src[key];
    if (rawEntry === null || rawEntry === undefined || rawEntry === '') continue;

    const spec = PLATFORM_BRANDING_ASSET_SPEC_MAP[key];
    if (typeof rawEntry === 'string') {
      const url = rawEntry.trim();
      if (!url) continue;
      if (!isSafePlatformBrandingAssetUrl(url)) {
        return { ok: false, error: `URL aset "${spec.label}" tidak valid atau tidak diizinkan.` };
      }
      result[key] = { url };
      continue;
    }

    if (typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      return { ok: false, error: `Format entri aset "${spec.label}" tidak valid.` };
    }

    const entryObj = rawEntry as Record<string, unknown>;
    const url = typeof entryObj.url === 'string' ? entryObj.url.trim() : '';
    if (!url) continue;
    if (!isSafePlatformBrandingAssetUrl(url)) {
      return { ok: false, error: `URL aset "${spec.label}" tidak valid atau melebihi batas ukuran.` };
    }

    const entry: PlatformBrandingAssetEntry = { url };
    if (entryObj.storagePath !== undefined && entryObj.storagePath !== null && entryObj.storagePath !== '') {
      if (!isSafePlatformBrandingStoragePath(entryObj.storagePath)) {
        return { ok: false, error: `Path penyimpanan aset "${spec.label}" tidak valid.` };
      }
      entry.storagePath = entryObj.storagePath.trim();
    }
    if (typeof entryObj.mimeType === 'string' && entryObj.mimeType.trim()) {
      entry.mimeType = entryObj.mimeType.trim().slice(0, 64);
    }
    if (typeof entryObj.updatedAt === 'string' && entryObj.updatedAt.trim()) {
      entry.updatedAt = entryObj.updatedAt.trim().slice(0, 40);
    }
    result[key] = entry;
  }

  return { ok: true, value: result };
}

export function appendCacheBustQuery(url: string, versionTag?: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed || !versionTag) return trimmed;
  if (trimmed.startsWith('data:')) return trimmed;
  const cleanTag = versionTag.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  if (!cleanTag) return trimmed;
  if (/[?&]v=/.test(trimmed)) return trimmed;
  const separator = trimmed.includes('?') ? '&' : '?';
  return `${trimmed}${separator}v=${cleanTag}`;
}

function versionStampFromIso(iso?: string): string | undefined {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  if (Number.isFinite(ms) && ms > 0) {
    return String(ms);
  }
  return iso.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || undefined;
}

export interface LoginTopbarConfig {
  /** URL logo khusus topbar halaman Masuk Toko (opsional; fallback ke loginLogoUrl -> logoFull) */
  logoUrl?: string;
  /** Path Supabase Storage (platform-branding/...) untuk pembersihan file yatim saat diganti/direset */
  logoStoragePath?: string;
  /** Tampilkan tautan website utama (marketingUrl) di topbar Masuk Toko */
  showMarketingLink: boolean;
  /** Label kustom tautan website utama (opsional; fallback ke domain marketingUrl) */
  marketingLinkLabel?: string;
  /** Tampilkan tautan Daftar di topbar Masuk Toko */
  showRegisterLink: boolean;
  /** Label kustom tautan Daftar (opsional; default "Daftar") */
  registerLinkLabel?: string;
  /** Opsional: URL tujuan tautan Daftar (/registrasi, /register, atau https://... yang valid) */
  registerUrl?: string;
}

export const LOGIN_TOPBAR_LABEL_MAX_LENGTH = 40;
export const LOGIN_TOPBAR_URL_MAX_LENGTH = 240;

export const DEFAULT_LOGIN_TOPBAR_CONFIG: LoginTopbarConfig = {
  logoUrl: '',
  showMarketingLink: true,
  marketingLinkLabel: '',
  showRegisterLink: true,
  registerLinkLabel: 'Daftar',
  registerUrl: '',
};

/**
 * Validasi & normalisasi URL tujuan tombol/tautan Daftar.
 * Mengizinkan path relatif aman diawali `/` (mis. `/registrasi` atau `/register`)
 * atau URL `https://` valid (serta `http://localhost` saat pengembangan lokal).
 * Menolak protokol berbahaya (`javascript:`, `data:`, `blob:`, `vbscript:`, `//`, kredensial URL).
 */
export function normalizeSafeRegisterTargetUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > LOGIN_TOPBAR_URL_MAX_LENGTH) return null;
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) return null;
  if (trimmed.startsWith('//')) return null;

  if (trimmed.startsWith('/')) {
    if (trimmed.includes('..') || trimmed.includes('\\')) return null;
    return trimmed;
  }

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
      ? null
      : `https://${trimmed}`;

  if (!withScheme) return null;

  try {
    const parsed = new URL(withScheme);
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
      return null;
    }
    if (!host || (!isLocal && !host.includes('.'))) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeLoginTopbarConfig(raw: unknown): LoginTopbarConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_LOGIN_TOPBAR_CONFIG };
  }
  const src = raw as Record<string, unknown>;

  const rawLogoUrl = typeof src.logoUrl === 'string' ? src.logoUrl.trim() : '';
  const logoUrl = rawLogoUrl && isSafePlatformBrandingAssetUrl(rawLogoUrl) ? rawLogoUrl : '';
  const logoStoragePath =
    logoUrl && isSafePlatformBrandingStoragePath(src.logoStoragePath)
      ? src.logoStoragePath.trim()
      : undefined;

  const marketingLinkLabel =
    typeof src.marketingLinkLabel === 'string'
      ? src.marketingLinkLabel.trim().slice(0, LOGIN_TOPBAR_LABEL_MAX_LENGTH)
      : '';
  const registerLinkLabel =
    typeof src.registerLinkLabel === 'string'
      ? src.registerLinkLabel.trim().slice(0, LOGIN_TOPBAR_LABEL_MAX_LENGTH)
      : DEFAULT_LOGIN_TOPBAR_CONFIG.registerLinkLabel || 'Daftar';

  const registerUrl = normalizeSafeRegisterTargetUrl(src.registerUrl) || '';

  return {
    logoUrl,
    ...(logoStoragePath ? { logoStoragePath } : {}),
    showMarketingLink: src.showMarketingLink !== false,
    marketingLinkLabel,
    showRegisterLink: src.showRegisterLink !== false,
    registerLinkLabel,
    registerUrl,
  };
}

export function validateLoginTopbarConfigPayload(
  raw: unknown
): { ok: true; value: LoginTopbarConfig } | { ok: false; error: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: { ...DEFAULT_LOGIN_TOPBAR_CONFIG } };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Format pengaturan topbar halaman Masuk Toko tidak valid.' };
  }

  const src = raw as Record<string, unknown>;

  if (src.showMarketingLink !== undefined && typeof src.showMarketingLink !== 'boolean') {
    return { ok: false, error: 'Status tampil tautan website utama topbar harus berupa ya/tidak.' };
  }
  if (src.showRegisterLink !== undefined && typeof src.showRegisterLink !== 'boolean') {
    return { ok: false, error: 'Status tampil tautan Daftar topbar harus berupa ya/tidak.' };
  }

  let logoUrl = '';
  if (src.logoUrl !== undefined && src.logoUrl !== null && src.logoUrl !== '') {
    if (typeof src.logoUrl !== 'string') {
      return { ok: false, error: 'Format URL logo topbar tidak valid.' };
    }
    const trimmed = src.logoUrl.trim();
    if (trimmed && !isSafePlatformBrandingAssetUrl(trimmed)) {
      return {
        ok: false,
        error: 'URL atau data gambar logo topbar tidak valid atau melebihi batas ukuran.',
      };
    }
    logoUrl = trimmed;
  }

  let logoStoragePath: string | undefined;
  if (logoUrl && src.logoStoragePath !== undefined && src.logoStoragePath !== null && src.logoStoragePath !== '') {
    if (!isSafePlatformBrandingStoragePath(src.logoStoragePath)) {
      return { ok: false, error: 'Path penyimpanan logo topbar tidak valid.' };
    }
    logoStoragePath = src.logoStoragePath.trim();
  }

  let marketingLinkLabel = '';
  if (src.marketingLinkLabel !== undefined && src.marketingLinkLabel !== null) {
    if (typeof src.marketingLinkLabel !== 'string') {
      return { ok: false, error: 'Label tautan website utama topbar harus berupa teks.' };
    }
    marketingLinkLabel = src.marketingLinkLabel.trim();
    if (marketingLinkLabel.length > LOGIN_TOPBAR_LABEL_MAX_LENGTH) {
      return {
        ok: false,
        error: `Label tautan website utama maksimal ${LOGIN_TOPBAR_LABEL_MAX_LENGTH} karakter.`,
      };
    }
  }

  let registerLinkLabel = DEFAULT_LOGIN_TOPBAR_CONFIG.registerLinkLabel || 'Daftar';
  if (src.registerLinkLabel !== undefined && src.registerLinkLabel !== null) {
    if (typeof src.registerLinkLabel !== 'string') {
      return { ok: false, error: 'Label tautan Daftar topbar harus berupa teks.' };
    }
    const trimmed = src.registerLinkLabel.trim();
    if (trimmed.length > LOGIN_TOPBAR_LABEL_MAX_LENGTH) {
      return {
        ok: false,
        error: `Label tautan Daftar maksimal ${LOGIN_TOPBAR_LABEL_MAX_LENGTH} karakter.`,
      };
    }
    registerLinkLabel = trimmed || 'Daftar';
  }

  let registerUrl = '';
  if (src.registerUrl !== undefined && src.registerUrl !== null && src.registerUrl !== '') {
    if (typeof src.registerUrl !== 'string') {
      return { ok: false, error: 'URL tujuan tautan Daftar harus berupa teks yang valid.' };
    }
    const trimmed = src.registerUrl.trim();
    if (trimmed) {
      const normalized = normalizeSafeRegisterTargetUrl(trimmed);
      if (!normalized) {
        return {
          ok: false,
          error:
            'URL tujuan tautan Daftar tidak valid. Gunakan jalur /registrasi, /register, atau URL HTTPS yang aman.',
        };
      }
      registerUrl = normalized;
    }
  }

  return {
    ok: true,
    value: {
      logoUrl,
      ...(logoStoragePath ? { logoStoragePath } : {}),
      showMarketingLink: src.showMarketingLink !== false,
      marketingLinkLabel,
      showRegisterLink: src.showRegisterLink !== false,
      registerLinkLabel,
      registerUrl,
    },
  };
}

export interface BrandingLikeForResolve {
  platformName?: string;
  platformSlogan?: string;
  platformLogoUrl?: string;
  loginLogoUrl?: string;
  loginTopbar?: Partial<LoginTopbarConfig> | null;
  pageTitle?: string;
  appName?: string;
  shortName?: string;
  visibility?: {
    showPlatformName?: boolean;
    showPlatformSlogan?: boolean;
  };
  assets?: PlatformBrandingAssets;
  loginBackground?: {
    accentColor?: string | null;
  } | null;
}

export function resolvePlatformAssetUrl(
  branding: BrandingLikeForResolve | null | undefined,
  key: PlatformBrandingAssetKey
): string {
  const spec = PLATFORM_BRANDING_ASSET_SPEC_MAP[key];
  const entry = branding?.assets?.[key];
  if (entry?.url && isSafePlatformBrandingAssetUrl(entry.url)) {
    return appendCacheBustQuery(entry.url.trim(), versionStampFromIso(entry.updatedAt));
  }
  // Backward compatibility: logoFull falls back to legacy platformLogoUrl before static default
  if (key === 'logoFull') {
    const legacyLogo = (branding?.platformLogoUrl || '').trim();
    if (legacyLogo && isSafePlatformBrandingAssetUrl(legacyLogo)) {
      return legacyLogo;
    }
  }
  return spec.defaultPath;
}

/**
 * Resolve logo khusus untuk Layar Login (/) di atas latar belakang foto gelap.
 * Opsi A: hanya gunakan `loginLogoUrl` saat latar foto aktif (`hasBackgroundImage = true`).
 * Jika latar foto nonaktif atau `loginLogoUrl` kosong/tidak valid, otomatis fallback ke `logoFull`.
 */
export function resolvePlatformLoginLogoUrl(
  branding: BrandingLikeForResolve | null | undefined,
  options?: { hasBackgroundImage?: boolean }
): string {
  const hasBackgroundImage = options?.hasBackgroundImage === true;
  if (hasBackgroundImage) {
    const customLoginLogo = (branding?.loginLogoUrl || '').trim();
    if (customLoginLogo && isSafePlatformBrandingAssetUrl(customLoginLogo)) {
      return customLoginLogo;
    }
  }
  return resolvePlatformAssetUrl(branding, 'logoFull');
}

/**
 * Resolve logo untuk Topbar Masuk Toko & fallback logo latar gelap pada halaman Login Aplikasi.
 * Urutan prioritas aman: `loginTopbar.logoUrl` -> `loginLogoUrl` -> `assets.logoFull` -> `/logo-full.svg`.
 */
export function resolvePlatformTopbarLogoUrl(
  branding: BrandingLikeForResolve | null | undefined
): string {
  const customTopbarLogo = (branding?.loginTopbar?.logoUrl || '').trim();
  if (customTopbarLogo && isSafePlatformBrandingAssetUrl(customTopbarLogo)) {
    return customTopbarLogo;
  }
  const customLoginLogo = (branding?.loginLogoUrl || '').trim();
  if (customLoginLogo && isSafePlatformBrandingAssetUrl(customLoginLogo)) {
    return customLoginLogo;
  }
  return resolvePlatformAssetUrl(branding, 'logoFull');
}

/**
 * Resolve tujuan tautan/tombol Daftar pada Masuk Toko dengan validasi protokol aman.
 * Default ke jalur internal `/registrasi` (yang ditangani langsung oleh RegisterPage).
 */
export function resolveLoginTopbarRegisterTarget(
  branding: BrandingLikeForResolve | null | undefined
): { href: string; isExternal: boolean } {
  const configured = normalizeSafeRegisterTargetUrl(branding?.loginTopbar?.registerUrl);
  if (configured) {
    return {
      href: configured,
      isExternal: /^https?:\/\//i.test(configured),
    };
  }
  return {
    href: '/registrasi',
    isExternal: false,
  };
}

export function resolvePlatformAssetMimeType(
  branding: BrandingLikeForResolve | null | undefined,
  key: PlatformBrandingAssetKey
): string {
  const spec = PLATFORM_BRANDING_ASSET_SPEC_MAP[key];
  const entry = branding?.assets?.[key];
  if (entry?.mimeType && /^image\/[a-z0-9.+-]+$/i.test(entry.mimeType)) {
    return entry.mimeType;
  }
  const resolvedUrl = resolvePlatformAssetUrl(branding, key).split('?')[0].toLowerCase();
  if (resolvedUrl.endsWith('.svg') || resolvedUrl.startsWith('data:image/svg+xml')) {
    return 'image/svg+xml';
  }
  if (resolvedUrl.endsWith('.webp') || resolvedUrl.startsWith('data:image/webp')) {
    return 'image/webp';
  }
  if (resolvedUrl.endsWith('.jpg') || resolvedUrl.endsWith('.jpeg') || resolvedUrl.startsWith('data:image/jpeg')) {
    return 'image/jpeg';
  }
  if (resolvedUrl.endsWith('.ico') || resolvedUrl.startsWith('data:image/x-icon')) {
    return 'image/x-icon';
  }
  if (resolvedUrl.endsWith('.png') || resolvedUrl.startsWith('data:image/png')) {
    return 'image/png';
  }
  return spec.defaultMimeType;
}

export function resolvePlatformPageTitle(
  branding: BrandingLikeForResolve | null | undefined
): string {
  const explicit = (branding?.pageTitle || '').trim();
  if (explicit) return explicit;
  const showName = branding?.visibility?.showPlatformName !== false;
  const showSlogan = branding?.visibility?.showPlatformSlogan !== false;
  const parts: string[] = [];
  if (showName && branding?.platformName?.trim()) parts.push(branding.platformName.trim());
  if (showSlogan && branding?.platformSlogan?.trim()) parts.push(branding.platformSlogan.trim());
  return parts.length > 0 ? parts.join(' - ') : DEFAULT_PLATFORM_APP_NAME;
}

export function resolvePlatformAppName(
  branding: BrandingLikeForResolve | null | undefined
): string {
  return (
    (branding?.appName || '').trim() ||
    (branding?.platformName || '').trim() ||
    DEFAULT_PLATFORM_APP_NAME
  );
}

export function resolvePlatformShortName(
  branding: BrandingLikeForResolve | null | undefined
): string {
  return (branding?.shortName || '').trim() || DEFAULT_PLATFORM_SHORT_NAME;
}

export function resolvePlatformTagline(
  branding: BrandingLikeForResolve | null | undefined
): string {
  return (branding?.platformSlogan || '').trim() || DEFAULT_PLATFORM_SLOGAN;
}

export function buildDynamicWebManifest(
  branding: BrandingLikeForResolve | null | undefined
) {
  const name = resolvePlatformAppName(branding);
  const shortName = resolvePlatformShortName(branding);
  const description = resolvePlatformTagline(branding);
  const rawAccent = branding?.loginBackground?.accentColor;
  const themeColor = isValidLoginHexColor(rawAccent)
    ? rawAccent.trim().toLowerCase()
    : DEFAULT_PLATFORM_ACCENT_COLOR;

  const pwaIconKeys: PlatformBrandingAssetKey[] = [
    'pwa192',
    'pwa512',
    'pwaMaskable512',
    'pwaBadgeMonochrome96',
  ];

  const icons = pwaIconKeys.map((key) => {
    const spec = PLATFORM_BRANDING_ASSET_SPEC_MAP[key];
    return {
      src: resolvePlatformAssetUrl(branding, key),
      sizes: spec.manifestSize || '512x512',
      type: resolvePlatformAssetMimeType(branding, key),
      purpose: spec.manifestPurpose || 'any',
    };
  });

  return {
    id: '/',
    name,
    short_name: shortName,
    description,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: themeColor,
    icons,
  };
}
