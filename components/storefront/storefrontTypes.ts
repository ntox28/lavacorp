import type {
  OnlineStoreThemePreset,
  PublicStorefrontCustomerSession,
  PublicStorefrontFinishing,
  PublicStorefrontPayload,
  PublicStorefrontProduct,
} from '../../shared/onlineStoreTypes';

export interface StorefrontCartItem {
  cartKey: string;
  productId: number;
  title: string;
  originalName: string;
  category: string;
  unitType: string;
  isAreaBased: boolean;
  unitPrice: number;
  qty: number;
  minQty: number;
  lengthCm: number | null;
  widthCm: number | null;
  finishingId: number | null;
  finishingName: string;
  finishingPrice: number;
  itemDescription: string;
  itemNote: string;
  lineSubtotal: number;
}

export interface StorefrontTemplateProps {
  payload: PublicStorefrontPayload;
  theme: OnlineStoreThemePreset;
  categories: string[];
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  filteredProducts: PublicStorefrontProduct[];
  finishings: PublicStorefrontFinishing[];
  cartCount: number;
  cartTotal: number;
  historyCount: number;
  isPreviewMode: boolean;
  onOpenProduct: (product: PublicStorefrontProduct) => void;
  onQuickAddProduct: (product: PublicStorefrontProduct) => void;
  onOpenCart: () => void;
  onOpenHistory: () => void;
  customerAccountsEnabled?: boolean;
  customerSession?: PublicStorefrontCustomerSession | null;
  hasPendingAccountRegistration?: boolean;
  onOpenAccount?: () => void;
}

export function formatRupiah(amount: number): string {
  return `Rp ${Math.round(Number.isFinite(amount) ? amount : 0).toLocaleString('id-ID')}`;
}

export function formatUnitShort(unitType: string, isAreaBased: boolean): string {
  if (isAreaBased) return '/ m²';
  const clean = String(unitType || '').trim();
  if (!clean) return '/ pcs';
  if (/^per\s+/i.test(clean)) {
    return `/ ${clean.replace(/^per\s+/i, '').toLowerCase()}`;
  }
  return `/ ${clean.toLowerCase()}`;
}

export function buildWhatsappDirectHref(rawNumber: string, text?: string): string {
  const digits = String(rawNumber || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  let intl = digits;
  if (intl.startsWith('0')) {
    intl = `62${intl.slice(1)}`;
  } else if (!intl.startsWith('62')) {
    intl = `62${intl}`;
  }
  if (text) {
    return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
  }
  return `https://wa.me/${intl}`;
}
