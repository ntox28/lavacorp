import { supabase, isSupabaseConfigured } from '../../supabaseClient';
import { isSafeImageUrl } from '../../components/storeBrandingUtils';

export interface SelectedTenant {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
}

export const SELECTED_TENANT_STORAGE_KEY = 'nalamedia_selected_tenant';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIVE_TENANT_STATUSES = new Set(['active', 'trial', 'past_due']);

/**
 * Normalisasi string untuk pencarian tenant anti-typo:
 * ubah ke huruf kecil semua, lalu hapus spasi, underscore (_), dan tanda strip (-).
 */
export function normalizeTenantIdentifier(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

export function sanitizeTenantLogoUrl(url?: string | null): string | null {
  const trimmed = typeof url === 'string' ? url.trim() : '';
  if (!trimmed) return null;
  if (trimmed.startsWith('//')) return null;
  if (!isSafeImageUrl(trimmed)) return null;
  if (/^data:image\/svg\+xml/i.test(trimmed)) {
    const decoded = (() => {
      try {
        return decodeURIComponent(trimmed);
      } catch {
        return trimmed;
      }
    })();
    if (/<script\b|\son[a-z]+\s*=|javascript:/i.test(decoded)) {
      return null;
    }
  }
  return trimmed;
}

export function getStoredSelectedTenant(): SelectedTenant | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SELECTED_TENANT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SelectedTenant> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const id = typeof parsed.id === 'string' ? parsed.id.trim() : '';
    const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
    const slug = typeof parsed.slug === 'string' ? parsed.slug.trim() : '';
    if (!id || !UUID_REGEX.test(id) || !name) return null;
    return {
      id,
      name,
      slug,
      logo_url: sanitizeTenantLogoUrl(parsed.logo_url),
    };
  } catch {
    return null;
  }
}

export function saveSelectedTenant(tenant: SelectedTenant): void {
  if (typeof window === 'undefined') return;
  try {
    const safeTenant: SelectedTenant = {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug || '',
      logo_url: sanitizeTenantLogoUrl(tenant.logo_url),
    };
    window.localStorage.setItem(SELECTED_TENANT_STORAGE_KEY, JSON.stringify(safeTenant));
  } catch {
    // Abaikan jika storage penuh / mode privat terbatas
  }
}

export function clearSelectedTenant(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SELECTED_TENANT_STORAGE_KEY);
  } catch {
    // Abaikan kegagalan hapus storage
  }
}

export type ResolveTenantResult =
  | { ok: true; tenant: SelectedTenant }
  | { ok: false; error: string };

/**
 * Verifikasi tenant melalui backend `/api/public/resolve-tenant` (mendukung RLS ketat & private logo bucket),
 * dengan fallback pembacaan langsung tabel `tenants` bila endpoint server belum terkonfigurasi.
 */
export async function resolveTenantByQuery(rawInput: string): Promise<ResolveTenantResult> {
  const trimmed = rawInput.trim();
  const normalizedInput = normalizeTenantIdentifier(trimmed);

  if (!normalizedInput) {
    return {
      ok: false,
      error: 'Masukkan kode atau nama toko percetakan terlebih dahulu.',
    };
  }

  try {
    const res = await fetch('/api/public/resolve-tenant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: trimmed }),
    });

    const data = await res.json().catch(() => ({}));

    if (res.ok && data?.tenant?.id) {
      return {
        ok: true,
        tenant: {
          id: String(data.tenant.id),
          name: String(data.tenant.name || trimmed),
          slug: String(data.tenant.slug || ''),
          logo_url: sanitizeTenantLogoUrl(data.tenant.logo_url),
        },
      };
    }

    // Jika status 503 (mis. service role key belum diset di lokal), coba fallback client query
    if (res.status !== 503) {
      const explicitError =
        typeof data?.error === 'string' && data.error.trim() ? data.error.trim() : '';
      if (res.status >= 500) {
        return {
          ok: false,
          error:
            explicitError ||
            'Layanan verifikasi toko sedang mengalami gangguan server. Silakan coba lagi beberapa saat.',
        };
      }
      return {
        ok: false,
        error:
          explicitError ||
          'Toko percetakan tidak ditemukan. Periksa kembali kode atau nama toko Anda.',
      };
    }
  } catch {
    // Lanjut ke fallback Supabase client bila jaringan /api belum tersedia
  }

  // Fallback langsung ke tabel `tenants` (hanya berjalan jika policy anon/select diizinkan)
  if (!isSupabaseConfigured || !supabase) {
    return {
      ok: false,
      error: 'Layanan verifikasi toko belum tersedia. Silakan coba lagi beberapa saat.',
    };
  }

  try {
    const { data: rows, error } = await supabase.from('tenants').select('*');
    if (error || !Array.isArray(rows)) {
      return {
        ok: false,
        error: 'Gagal memverifikasi toko percetakan. Silakan hubungi tim support.',
      };
    }

    const matched = rows.find((row: Record<string, unknown>) => {
      const candidates = [row.public_slug, row.slug, row.code, row.name];
      return candidates.some(
        (candidate) =>
          typeof candidate === 'string' &&
          candidate.trim() !== '' &&
          normalizeTenantIdentifier(candidate) === normalizedInput
      );
    }) as Record<string, unknown> | undefined;

    if (!matched || typeof matched.id !== 'string') {
      return {
        ok: false,
        error: 'Toko percetakan tidak ditemukan. Periksa kembali kode atau nama toko Anda.',
      };
    }

    const status = String(matched.status || 'trial').trim().toLowerCase();
    if (!ACTIVE_TENANT_STATUSES.has(status)) {
      return {
        ok: false,
        error: 'Status toko percetakan sedang tidak aktif. Silakan hubungi pengelola toko atau CS.',
      };
    }

    const resolvedName = String(matched.name || trimmed).trim();
    const resolvedSlug = String(matched.public_slug || matched.slug || matched.code || '').trim();
    const resolvedLogo = sanitizeTenantLogoUrl(
      typeof matched.logo_url === 'string' ? matched.logo_url : null
    );

    return {
      ok: true,
      tenant: {
        id: matched.id,
        name: resolvedName,
        slug: resolvedSlug,
        logo_url: resolvedLogo,
      },
    };
  } catch {
    return {
      ok: false,
      error: 'Terjadi gangguan koneksi saat mencari toko percetakan. Silakan coba lagi.',
    };
  }
}
