import type { StoreInfo } from '../types';

export const DEFAULT_STORE_FULL_NAME = 'Percetakan Anda';
export const DEFAULT_STORE_SHORT_TITLE = 'Toko Cetak';
export const DEFAULT_STORE_SLOGAN = 'Slogan Percetakan Anda';
export const MAX_STORE_SHORT_TITLE_LENGTH = 15;

export function escapeHtml(raw?: string | number | null): string {
  const s = raw === undefined || raw === null ? '' : String(raw);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSafeImageUrl(url?: string | null): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed || trimmed.startsWith('storage:')) return false;
  if (trimmed.startsWith('/')) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml)(;|,)/i.test(trimmed)) return true;
  return false;
}

export interface ResolvedStoreBranding {
  displayName: string;
  displayShortTitle: string;
  receiptHeaderTitle: string;
  slogan: string;
  customSlogan: string;
  logoUrl: string;
  address: string;
  phone: string;
  email: string;
  openHours: string;
}

export function resolveStoreBranding(
  storeInfo?: StoreInfo | null,
  tenantName?: string | null
): ResolvedStoreBranding {
  const rawName = (storeInfo?.name || '').trim();
  const rawShort = (storeInfo?.shortTitle || '').trim();
  const rawTenant = (tenantName || '').trim();

  const hasCustomName = Boolean(rawName) && rawName.toLowerCase() !== DEFAULT_STORE_FULL_NAME.toLowerCase();
  const hasCustomShort = Boolean(rawShort) && rawShort.toLowerCase() !== DEFAULT_STORE_SHORT_TITLE.toLowerCase();
  const hasCustomTenant = Boolean(rawTenant) && rawTenant.toLowerCase() !== DEFAULT_STORE_FULL_NAME.toLowerCase();

  const displayName = hasCustomName
    ? rawName
    : hasCustomShort
      ? rawShort
      : hasCustomTenant
        ? rawTenant
        : rawName || DEFAULT_STORE_FULL_NAME;

  const displayShortTitle = (
    hasCustomShort
      ? rawShort
      : hasCustomName
        ? rawName
        : hasCustomTenant
          ? rawTenant
          : rawShort || DEFAULT_STORE_SHORT_TITLE
  ).slice(0, MAX_STORE_SHORT_TITLE_LENGTH);

  const receiptHeaderTitle = (
    hasCustomShort ? rawShort.slice(0, MAX_STORE_SHORT_TITLE_LENGTH) : displayName
  ).toUpperCase();

  const rawSlogan = (storeInfo?.slogan || '').trim();
  const customSlogan = rawSlogan.toLowerCase() === DEFAULT_STORE_SLOGAN.toLowerCase() ? '' : rawSlogan;

  const rawLogo = (storeInfo?.logoUrl || '').trim();
  const logoUrl = isSafeImageUrl(rawLogo) ? rawLogo : '';

  return {
    displayName,
    displayShortTitle,
    receiptHeaderTitle,
    slogan: rawSlogan,
    customSlogan,
    logoUrl,
    address: (storeInfo?.address || '').trim(),
    phone: (storeInfo?.phone || '').trim(),
    email: (storeInfo?.email || '').trim(),
    openHours: (storeInfo?.openHours || '').trim(),
  };
}
