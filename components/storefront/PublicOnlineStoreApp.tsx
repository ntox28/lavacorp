import React, { Suspense, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { supabase } from '../../supabaseClient';
import type { PlatformBranding } from '../../types';
import {
  isSafePlatformBrandingAssetUrl,
  resolvePlatformAssetMimeType,
  resolvePlatformAssetUrl,
} from '../../shared/platformBrandingConfig';
import {
  DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG,
  ONLINE_STORE_THEME_PRESET_MAP,
  computeStorefrontItemEstimate,
  formatOnlineStoreMemberId,
  formatOnlineStoreOrderForWhatsapp,
  getOnlineStoreExclusiveTier,
  normalizeOnlineStoreThemePreset,
  normalizeStorefrontCustomerPhone,
  type OnlineStoreMemberCardConfig,
  type OnlineStoreOrderItemSnapshot,
  type OnlineStoreOrderStatus,
  type OnlineStorePaymentMode,
  type OnlineStorePaymentStatus,
  type OnlineStoreTemplateCode,
  type PublicCustomerAccountOrderItem,
  type PublicOrderStatusSnapshot,
  type PublicStorefrontCustomerSession,
  type PublicStorefrontLoginLookupResult,
  type PublicStorefrontMemberCheckResult,
  type PublicStorefrontPayload,
  type PublicStorefrontProduct,
} from '../../shared/onlineStoreTypes';
import { MemberCardView } from '../shared/MemberCardView';
import {
  TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS,
  calculateCustomerMidtransSurcharge,
  type TenantMidtransEnvironment,
  type TenantMidtransPaymentMethodCode,
} from '../../shared/tenantAiTypes';
import {
  isSafeMidtransRedirectUrl,
  loadMidtransSnapScript,
} from '../../src/utils/midtransSnap';
import {
  buildWhatsappDirectHref,
  formatRupiah,
  formatUnitShort,
  type StorefrontCartItem,
  type StorefrontTemplateProps,
} from './storefrontTypes';

const KatalogBersihTemplate = React.lazy(() => import('./KatalogBersihTemplate'));
const StudioCetakTemplate = React.lazy(() => import('./StudioCetakTemplate'));
const EtalaseCepatTemplate = React.lazy(() => import('./EtalaseCepatTemplate'));

function resolveTemplateComponent(
  code: OnlineStoreTemplateCode
): React.LazyExoticComponent<React.ComponentType<StorefrontTemplateProps>> {
  switch (code) {
    case 'studio-cetak':
      return StudioCetakTemplate;
    case 'etalase-cepat':
      return EtalaseCepatTemplate;
    case 'katalog-bersih':
    default:
      return KatalogBersihTemplate;
  }
}

function extractSlugFromLocation(): { slug: string; isPreview: boolean } {
  if (typeof window === 'undefined') return { slug: '', isPreview: false };
  const pathname = window.location.pathname.replace(/\/+$/, '');
  const search = new URLSearchParams(window.location.search);
  const isPreview = search.get('preview') === '1';

  if (pathname.startsWith('/store/')) {
    const rest = pathname.slice('/store/'.length).split('/')[0] || '';
    return { slug: rest.trim().toLowerCase(), isPreview };
  }

  const segment = pathname.replace(/^\/+/, '').split('/')[0] || '';
  return { slug: segment.trim().toLowerCase(), isPreview };
}

interface SubmittedOrderPaymentInfo {
  provider: 'midtrans';
  environment: TenantMidtransEnvironment;
  clientKey: string;
  snapToken: string;
  redirectUrl: string;
  externalOrderId: string;
  selectedChannel: TenantMidtransPaymentMethodCode;
  principalAmount: number;
  customerFeeAmount: number;
  totalChargedAmount: number;
  expiresAt: string;
}

interface SubmittedOrderResult {
  orderCode: string;
  estimatedTotal: number;
  customerName: string;
  customerPhone: string;
  deliveryMethod: 'pickup' | 'delivery';
  deliveryAddress: string;
  designLink: string;
  generalNote: string;
  items: OnlineStoreOrderItemSnapshot[];
  whatsappText: string;
  paymentMode: OnlineStorePaymentMode;
  paymentStatus: OnlineStorePaymentStatus;
  payment: SubmittedOrderPaymentInfo | null;
  linkedPosOrderId: string | null;
}

interface StoredBuyerOrderHistoryEntry extends SubmittedOrderResult {
  orderStatus: OnlineStoreOrderStatus;
  posProductionStatus: string | null;
  posPaymentStatus: string | null;
  createdAt: string;
  updatedAt: string;
}

const MAX_LOCAL_ORDER_HISTORY = 15;
const WA_COOLDOWN_SECONDS = 15;

function formatHistoryTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function inferStorefrontIconMimeType(url: string): string | null {
  const lower = url.trim().toLowerCase();
  if (!lower) return null;
  if (lower.startsWith('data:image/svg+xml')) return 'image/svg+xml';
  if (lower.startsWith('data:image/png')) return 'image/png';
  if (lower.startsWith('data:image/webp')) return 'image/webp';
  if (lower.startsWith('data:image/jpeg') || lower.startsWith('data:image/jpg')) {
    return 'image/jpeg';
  }
  if (lower.startsWith('data:image/x-icon') || lower.startsWith('data:image/vnd.microsoft.icon')) {
    return 'image/x-icon';
  }

  let pathname = lower;
  try {
    pathname = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'https://localhost').pathname.toLowerCase();
  } catch {
    pathname = lower.split(/[?#]/)[0] || lower;
  }

  if (pathname.endsWith('.svg')) return 'image/svg+xml';
  if (pathname.endsWith('.png')) return 'image/png';
  if (pathname.endsWith('.webp')) return 'image/webp';
  if (pathname.endsWith('.jpg') || pathname.endsWith('.jpeg')) return 'image/jpeg';
  if (pathname.endsWith('.ico')) return 'image/x-icon';
  return null;
}

function isSafeStorefrontIconUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return isSafePlatformBrandingAssetUrl(trimmed);
}

function applyDocumentTabIcons(params: {
  iconHref: string;
  iconType: string | null;
  appleTouchHref: string;
}): void {
  if (typeof document === 'undefined') return;

  let faviconLink = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
  if (!faviconLink) {
    faviconLink = document.createElement('link');
    faviconLink.rel = 'icon';
    document.head.appendChild(faviconLink);
  }
  if (params.iconType) {
    faviconLink.type = params.iconType;
  } else {
    faviconLink.removeAttribute('type');
  }
  if (faviconLink.getAttribute('href') !== params.iconHref) {
    faviconLink.href = params.iconHref;
  }

  let appleTouchLink = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
  if (!appleTouchLink) {
    appleTouchLink = document.createElement('link');
    appleTouchLink.rel = 'apple-touch-icon';
    appleTouchLink.setAttribute('sizes', '180x180');
    document.head.appendChild(appleTouchLink);
  }
  if (appleTouchLink.getAttribute('href') !== params.appleTouchHref) {
    appleTouchLink.href = params.appleTouchHref;
  }
}

function verifyImageLoads(url: string): Promise<boolean> {
  if (typeof Image === 'undefined') return Promise.resolve(true);
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };
    img.onload = () => finish(img.naturalWidth > 0);
    img.onerror = () => finish(false);
    img.src = url;
  });
}

interface PublicOnlineStoreAppProps {
  platformBranding?: PlatformBranding;
}

const PublicOnlineStoreApp: React.FC<PublicOnlineStoreAppProps> = ({ platformBranding }) => {
  const [{ slug, isPreview }] = useState(() => extractSlugFromLocation());
  const [payload, setPayload] = useState<PublicStorefrontPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [unavailableMessage, setUnavailableMessage] = useState<string | null>(null);

  // Catalog filter state
  const [selectedCategory, setSelectedCategory] = useState<string>('Semua');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Product detail / spec modal state
  const [activeProduct, setActiveProduct] = useState<PublicStorefrontProduct | null>(null);
  const [modalQty, setModalQty] = useState<number>(1);
  const [modalLengthCm, setModalLengthCm] = useState<string>('100');
  const [modalWidthCm, setModalWidthCm] = useState<string>('100');
  const [modalFinishingId, setModalFinishingId] = useState<number | null>(null);
  const [modalItemDescription, setModalItemDescription] = useState<string>('');
  const [modalItemNote, setModalItemNote] = useState<string>('');
  const [modalFormError, setModalFormError] = useState<string | null>(null);
  const [modalImageFailed, setModalImageFailed] = useState(false);

  // Cart & Checkout drawer state (isolated per slug in localStorage)
  const cartStorageKey = slug ? `nala_store_cart_v1:${slug}` : '';
  const historyStorageKey = slug ? `nala_store_orders_v1:${slug}` : '';
  const [cart, setCart] = useState<StorefrontCartItem[]>(() => {
    if (!cartStorageKey || typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(cartStorageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.map((item) => ({
            ...item,
            itemDescription: typeof item?.itemDescription === 'string' ? item.itemDescription : '',
          }))
        : [];
    } catch {
      return [];
    }
  });
  const [orderHistory, setOrderHistory] = useState<StoredBuyerOrderHistoryEntry[]>(() => {
    if (!historyStorageKey || typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(historyStorageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item) => item && typeof item.orderCode === 'string' && item.orderCode.trim() !== '')
        .slice(0, MAX_LOCAL_ORDER_HISTORY);
    } catch {
      return [];
    }
  });
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isRefreshingHistory, setIsRefreshingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [copiedHistoryCode, setCopiedHistoryCode] = useState<string | null>(null);
  const [syncingHistoryCode, setSyncingHistoryCode] = useState<string | null>(null);
  const [waCooldownUntil, setWaCooldownUntil] = useState<number>(0);
  const [waCooldownRemaining, setWaCooldownRemaining] = useState<number>(0);
  const [toastText, setToastText] = useState<string | null>(null);

  // Checkout form state
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [designLink, setDesignLink] = useState('');
  const [generalNote, setGeneralNote] = useState('');
  const [honeypotWebsite, setHoneypotWebsite] = useState('');
  const [paymentMode, setPaymentMode] = useState<OnlineStorePaymentMode>('whatsapp');
  const [selectedMidtransChannel, setSelectedMidtransChannel] =
    useState<TenantMidtransPaymentMethodCode>('qris');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [submittedOrder, setSubmittedOrder] = useState<SubmittedOrderResult | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [isOpeningSnap, setIsOpeningSnap] = useState(false);
  const [isSyncingPayment, setIsSyncingPayment] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  // Customer Account Modal state (Mode Member dengan Nomor ID)
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [accountTab, setAccountTab] = useState<'login' | 'member-check'>('login');
  const [loginPhone, setLoginPhone] = useState('');
  const [loginMemberId, setLoginMemberId] = useState('');
  const [showMemberIdInput, setShowMemberIdInput] = useState(false);
  const [loginLookupResult, setLoginLookupResult] =
    useState<PublicStorefrontLoginLookupResult | null>(null);
  const [isLoginLocked, setIsLoginLocked] = useState(false);
  const [sessionEnteredMemberId, setSessionEnteredMemberId] = useState<string | null>(null);
  const [revealProfileMemberId, setRevealProfileMemberId] = useState(true);
  const [memberCheckPhone, setMemberCheckPhone] = useState('');
  const [memberCheckResult, setMemberCheckResult] =
    useState<PublicStorefrontMemberCheckResult | null>(null);
  const [isAccountBusy, setIsAccountBusy] = useState(false);
  const [accountFeedback, setAccountFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [accountOrders, setAccountOrders] = useState<PublicCustomerAccountOrderItem[]>([]);
  const [isLoadingAccountOrders, setIsLoadingAccountOrders] = useState(false);
  const [accountOrdersError, setAccountOrdersError] = useState<string | null>(null);

  // Lazy Digital Member Card Config (fetched ONLY when authenticated member opens Account Drawer)
  const [memberCardConfig, setMemberCardConfig] = useState<OnlineStoreMemberCardConfig>(() => ({
    ...DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG,
  }));
  const [memberCardLoadedSlug, setMemberCardLoadedSlug] = useState<string | null>(null);

  useEffect(() => {
    if (
      !isAccountOpen ||
      !payload?.store.customerAccountsEnabled ||
      !payload?.customerSession?.authenticated ||
      !slug ||
      memberCardLoadedSlug === slug
    ) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/public/store/${encodeURIComponent(slug)}/member-card-config`,
          { method: 'GET', credentials: 'same-origin' }
        );
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok && data?.ok && data.config) {
          setMemberCardConfig(data.config as OnlineStoreMemberCardConfig);
          setMemberCardLoadedSlug(slug);
        }
      } catch {
        // Fallback silently to DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    isAccountOpen,
    memberCardLoadedSlug,
    payload?.customerSession?.authenticated,
    payload?.store.customerAccountsEnabled,
    slug,
  ]);

  // Persist cart per slug
  useEffect(() => {
    if (!cartStorageKey || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(cartStorageKey, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart, cartStorageKey]);

  // Persist buyer order history per slug
  useEffect(() => {
    if (!historyStorageKey || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        historyStorageKey,
        JSON.stringify(orderHistory.slice(0, MAX_LOCAL_ORDER_HISTORY))
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [historyStorageKey, orderHistory]);

  // 15-second WhatsApp send button cooldown ticker
  useEffect(() => {
    if (waCooldownUntil <= Date.now()) {
      setWaCooldownRemaining(0);
      return;
    }
    const updateRemaining = () => {
      const left = Math.ceil((waCooldownUntil - Date.now()) / 1000);
      if (left <= 0) {
        setWaCooldownRemaining(0);
        setWaCooldownUntil(0);
      } else {
        setWaCooldownRemaining(left);
      }
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 500);
    return () => window.clearInterval(timer);
  }, [waCooldownUntil]);

  const triggerWaCooldown = useCallback(() => {
    setWaCooldownUntil(Date.now() + WA_COOLDOWN_SECONDS * 1000);
    setWaCooldownRemaining(WA_COOLDOWN_SECONDS);
  }, []);

  // Fetch public storefront payload (termasuk sesi akun & harga level server-side)
  const loadStorefront = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!slug) {
        setIsLoading(false);
        setUnavailableMessage('Alamat toko online tidak ditemukan.');
        return;
      }

      if (!opts?.silent) {
        setIsLoading(true);
      }
      setUnavailableMessage(null);
      try {
        const headers: Record<string, string> = {};
        if (isPreview) {
          try {
            const { data } = await supabase.auth.getSession();
            if (data?.session?.access_token) {
              headers.Authorization = `Bearer ${data.session.access_token}`;
            }
          } catch {
            // Public fallback
          }
        }

        const url = `/api/public/store/${encodeURIComponent(slug)}${isPreview ? '?preview=1' : ''}`;
        const res = await fetch(url, {
          headers,
          credentials: 'include',
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data?.ok || !data.store) {
          setUnavailableMessage('Toko online tidak ditemukan atau sedang tidak aktif.');
          setPayload(null);
          return;
        }

        const nextProducts: PublicStorefrontProduct[] = Array.isArray(data.products)
          ? data.products
          : [];
        const nextSession: PublicStorefrontCustomerSession | null =
          data.customerSession && typeof data.customerSession === 'object'
            ? (data.customerSession as PublicStorefrontCustomerSession)
            : null;

        const loaded: PublicStorefrontPayload = {
          store: data.store,
          categories: Array.isArray(data.categories) ? data.categories : [],
          products: nextProducts,
          finishings: Array.isArray(data.finishings) ? data.finishings : [],
          customerSession: nextSession,
        };
        setPayload(loaded);

        // Sinkronkan harga item di keranjang dengan harga level terbaru dari server
        if (nextProducts.length > 0) {
          const priceMap = new Map(nextProducts.map((p) => [p.productId, p.unitPrice]));
          setCart((prev) =>
            prev.map((item) => {
              const latestUnitPrice = priceMap.get(item.productId);
              if (latestUnitPrice === undefined || latestUnitPrice === item.unitPrice) {
                return item;
              }
              return {
                ...item,
                unitPrice: latestUnitPrice,
                lineSubtotal: computeStorefrontItemEstimate({
                  unitPrice: latestUnitPrice,
                  isAreaBased: item.isAreaBased,
                  qty: item.qty,
                  lengthCm: item.lengthCm,
                  widthCm: item.widthCm,
                  finishingPrice: item.finishingPrice,
                }),
              };
            })
          );
        }

        if (nextSession?.authenticated) {
          setCustomerName((prev) => (prev.trim() ? prev : nextSession.displayName));
          setCustomerPhone(nextSession.phoneDisplay || nextSession.phoneNormalized);
        } else if (loaded.store.customerAccountsEnabled) {
          setIsCartOpen(false);
          setIsHistoryOpen(false);
        }

        if (!opts?.silent) {
          if (!loaded.store.allowPickup && loaded.store.allowDelivery) {
            setDeliveryMethod('delivery');
          } else {
            setDeliveryMethod('pickup');
          }
          if (loaded.store.midtransAvailable) {
            setPaymentMode('midtrans');
            const firstChannel = loaded.store.midtransAllowedChannels?.[0];
            if (firstChannel) setSelectedMidtransChannel(firstChannel);
          } else {
            setPaymentMode('whatsapp');
          }
        }

        if (typeof document !== 'undefined') {
          document.title = `${loaded.store.displayName} — Katalog Online`;
        }
      } catch {
        if (!opts?.silent) {
          setUnavailableMessage('Gagal memuat katalog toko. Periksa koneksi internet Anda.');
        }
      } finally {
        if (!opts?.silent) setIsLoading(false);
      }
    },
    [slug, isPreview]
  );

  useEffect(() => {
    void loadStorefront({ silent: false });
  }, [loadStorefront]);

  const loadAccountOrders = useCallback(async () => {
    if (!slug) return;
    setIsLoadingAccountOrders(true);
    setAccountOrdersError(null);
    try {
      const res = await fetch(`/api/public/store/${encodeURIComponent(slug)}/me/orders`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setAccountOrdersError(data?.error || 'Gagal memuat riwayat pesanan akun.');
        return;
      }
      setAccountOrders(Array.isArray(data.orders) ? data.orders : []);
    } catch {
      setAccountOrdersError('Koneksi bermasalah saat memuat riwayat pesanan akun.');
    } finally {
      setIsLoadingAccountOrders(false);
    }
  }, [slug]);

  const handleOpenAccountModal = useCallback(() => {
    setAccountFeedback(null);
    setIsAccountOpen(true);
    const sess = payload?.customerSession;
    if (sess?.authenticated) {
      void loadAccountOrders();
    }
  }, [loadAccountOrders, payload?.customerSession]);

  const handleAccountLoginLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug || isAccountBusy) return;
    setIsAccountBusy(true);
    setAccountFeedback(null);
    setIsLoginLocked(false);
    try {
      const res = await fetch(
        `/api/public/store/${encodeURIComponent(slug)}/auth/login-lookup`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            phone: loginPhone,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        if (data?.code === 'ACCOUNT_LOCKED' || res.status === 429) {
          setIsLoginLocked(true);
        }
        setAccountFeedback({
          type: 'error',
          text: data?.error || 'Gagal memeriksa nomor terdaftar.',
        });
        return;
      }

      const result = (data.result || null) as PublicStorefrontLoginLookupResult | null;
      if (!result || !result.found) {
        setLoginLookupResult(null);
        setAccountFeedback({
          type: 'info',
          text:
            result?.confirmationMessage ||
            'Nomor ini belum memiliki Nomor ID aktif. Silakan cek data member terlebih dahulu dan hubungi Admin toko.',
        });
        return;
      }

      setLoginLookupResult(result);
      setIsLoginLocked(Boolean(result.isLocked));
      setLoginMemberId('');
      setShowMemberIdInput(false);
      setAccountFeedback(null);
    } catch {
      setAccountFeedback({
        type: 'error',
        text: 'Koneksi bermasalah saat memeriksa nomor akun. Silakan coba lagi.',
      });
    } finally {
      setIsAccountBusy(false);
    }
  };

  const handleAccountLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug || isAccountBusy) return;
    const cleanMemberId = loginMemberId.replace(/[^0-9]/g, '');
    setIsAccountBusy(true);
    setAccountFeedback(null);
    try {
      const res = await fetch(`/api/public/store/${encodeURIComponent(slug)}/auth/login`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          phone: loginPhone,
          memberId: cleanMemberId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        if (data?.code === 'ACCOUNT_LOCKED' || res.status === 429) {
          setIsLoginLocked(true);
          setAccountFeedback({
            type: 'error',
            text:
              data?.error ||
              'Demi keamanan akun Anda, akses masuk dikunci sementara selama 30 menit karena beberapa kali percobaan Nomor ID salah.',
          });
        } else {
          setAccountFeedback({
            type: 'error',
            text: data?.error || 'Nomor HP atau Nomor ID tidak sesuai. Periksa kembali angka 12 digit Anda.',
          });
        }
        return;
      }

      const nextSess = data.session as PublicStorefrontCustomerSession;
      setSessionEnteredMemberId(cleanMemberId.length === 12 ? cleanMemberId : null);
      setRevealProfileMemberId(true);
      setIsLoginLocked(false);
      setLoginMemberId('');
      setLoginLookupResult(null);
      setShowMemberIdInput(false);
      setAccountFeedback({
        type: 'success',
        text: `Selamat datang kembali, ${nextSess.displayName}. Harga katalog kini menyesuaikan tier ${getOnlineStoreExclusiveTier(nextSess.effectivePriceLevel).label}.`,
      });
      await loadStorefront({ silent: true });
      void loadAccountOrders();
    } catch {
      setAccountFeedback({
        type: 'error',
        text: 'Koneksi bermasalah saat masuk akun. Silakan coba lagi.',
      });
    } finally {
      setIsAccountBusy(false);
    }
  };

  const handleMemberCheckSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug || isAccountBusy) return;
    setIsAccountBusy(true);
    setAccountFeedback(null);
    setMemberCheckResult(null);
    try {
      const res = await fetch(
        `/api/public/store/${encodeURIComponent(slug)}/auth/member-check`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            phone: memberCheckPhone,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setAccountFeedback({
          type: 'error',
          text: data?.error || 'Gagal memeriksa data member.',
        });
        return;
      }
      setMemberCheckResult((data.result || null) as PublicStorefrontMemberCheckResult | null);
    } catch {
      setAccountFeedback({
        type: 'error',
        text: 'Koneksi bermasalah saat mengecek data member. Silakan coba lagi.',
      });
    } finally {
      setIsAccountBusy(false);
    }
  };

  const handleAccountLogout = async () => {
    if (!slug || isAccountBusy) return;
    setIsAccountBusy(true);
    setAccountFeedback(null);
    try {
      await fetch(`/api/public/store/${encodeURIComponent(slug)}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      setAccountOrders([]);
      setSessionEnteredMemberId(null);
      setRevealProfileMemberId(false);
      setIsLoginLocked(false);
      setLoginMemberId('');
      setLoginLookupResult(null);
      setMemberCheckResult(null);
      setIsCartOpen(false);
      setIsHistoryOpen(false);
      await loadStorefront({ silent: true });
      setIsAccountOpen(false);
      showToast('Anda telah keluar dari akun member');
    } catch {
      setAccountFeedback({
        type: 'error',
        text: 'Gagal keluar dari sesi akun.',
      });
    } finally {
      setIsAccountBusy(false);
    }
  };

  const platformFaviconHref = useMemo(
    () => resolvePlatformAssetUrl(platformBranding, 'favicon'),
    [platformBranding]
  );
  const platformFaviconType = useMemo(
    () => resolvePlatformAssetMimeType(platformBranding, 'favicon'),
    [platformBranding]
  );
  const platformAppleTouchHref = useMemo(
    () => resolvePlatformAssetUrl(platformBranding, 'appleTouchIcon'),
    [platformBranding]
  );

  const platformIconFallbackRef = useRef({
    iconHref: platformFaviconHref,
    iconType: platformFaviconType as string | null,
    appleTouchHref: platformAppleTouchHref,
  });
  platformIconFallbackRef.current = {
    iconHref: platformFaviconHref,
    iconType: platformFaviconType,
    appleTouchHref: platformAppleTouchHref,
  };

  // Sinkronkan ikon tab browser & apple-touch-icon dari satu sumber logo tenant dengan fallback bertingkat
  useEffect(() => {
    let cancelled = false;
    const candidates: string[] = [];
    const primaryLogo = payload?.store.logoUrl?.trim() || '';
    const fallbackPosLogo = payload?.store.fallbackLogoUrl?.trim() || '';

    if (isSafeStorefrontIconUrl(primaryLogo)) {
      candidates.push(primaryLogo);
    }
    if (isSafeStorefrontIconUrl(fallbackPosLogo) && !candidates.includes(fallbackPosLogo)) {
      candidates.push(fallbackPosLogo);
    }

    const syncIcons = async () => {
      for (const candidate of candidates) {
        const loaded = await verifyImageLoads(candidate);
        if (cancelled) return;
        if (loaded) {
          applyDocumentTabIcons({
            iconHref: candidate,
            iconType: inferStorefrontIconMimeType(candidate),
            appleTouchHref: candidate,
          });
          return;
        }
      }
      if (cancelled) return;
      applyDocumentTabIcons({
        iconHref: platformFaviconHref,
        iconType: platformFaviconType,
        appleTouchHref: platformAppleTouchHref,
      });
    };

    void syncIcons();
    return () => {
      cancelled = true;
    };
  }, [
    payload?.store.logoUrl,
    payload?.store.fallbackLogoUrl,
    platformFaviconHref,
    platformFaviconType,
    platformAppleTouchHref,
  ]);

  // Pulihkan ikon tab browser & apple-touch-icon ke ikon bawaan/global platform saat keluar dari etalase
  useEffect(() => {
    return () => {
      applyDocumentTabIcons(platformIconFallbackRef.current);
    };
  }, []);

  const theme = useMemo(
    () =>
      ONLINE_STORE_THEME_PRESET_MAP[
        normalizeOnlineStoreThemePreset(payload?.store.themePreset)
      ],
    [payload?.store.themePreset]
  );

  const filteredProducts = useMemo(() => {
    if (!payload) return [];
    const q = searchQuery.trim().toLowerCase();
    return payload.products.filter((product) => {
      if (selectedCategory !== 'Semua' && product.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        product.title.toLowerCase().includes(q) ||
        product.category.toLowerCase().includes(q) ||
        product.description.toLowerCase().includes(q)
      );
    });
  }, [payload, searchQuery, selectedCategory]);

  const cartCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.qty, 0),
    [cart]
  );

  const cartTotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.lineSubtotal, 0),
    [cart]
  );

  const showToast = useCallback((msg: string) => {
    setToastText(msg);
    window.setTimeout(() => {
      setToastText((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  const handleOpenProduct = useCallback((product: PublicStorefrontProduct) => {
    setActiveProduct(product);
    setModalImageFailed(false);
    setModalQty(Math.max(1, product.minQty || 1));
    setModalLengthCm('100');
    setModalWidthCm('100');
    setModalFinishingId(null);
    setModalItemDescription('');
    setModalItemNote('');
    setModalFormError(null);
  }, []);

  // Pastikan setiap item selalu melewati modal spesifikasi (termasuk Deskripsi Cetak wajib)
  const handleQuickAddProduct = useCallback(
    (product: PublicStorefrontProduct) => {
      handleOpenProduct(product);
    },
    [handleOpenProduct]
  );

  const applicableModalFinishings = useMemo(() => {
    if (!activeProduct || !payload) return [];
    return payload.finishings.filter(
      (f) =>
        f.categoryIds.length === 0 ||
        (activeProduct.categoryId !== null && f.categoryIds.includes(activeProduct.categoryId))
    );
  }, [activeProduct, payload]);

  const selectedModalFinishing = useMemo(
    () => applicableModalFinishings.find((f) => f.id === modalFinishingId) || null,
    [applicableModalFinishings, modalFinishingId]
  );

  const modalEstimatedSubtotal = useMemo(() => {
    if (!activeProduct) return 0;
    const lenCm = activeProduct.isAreaBased
      ? Math.max(1, Number(modalLengthCm) || 100)
      : null;
    const widCm = activeProduct.isAreaBased
      ? Math.max(1, Number(modalWidthCm) || 100)
      : null;
    return computeStorefrontItemEstimate({
      unitPrice: activeProduct.unitPrice,
      isAreaBased: activeProduct.isAreaBased,
      qty: Math.max(activeProduct.minQty || 1, modalQty),
      lengthCm: lenCm,
      widthCm: widCm,
      finishingPrice: selectedModalFinishing?.price || 0,
    });
  }, [activeProduct, modalLengthCm, modalQty, modalWidthCm, selectedModalFinishing]);

  const handleConfirmAddModalProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProduct) return;
    if (payload?.store.customerAccountsEnabled && !payload.customerSession?.authenticated) {
      return;
    }
    const cleanDescription = modalItemDescription.trim().slice(0, 160);
    if (cleanDescription.length < 2) {
      setModalFormError('Deskripsi cetak / judul orderan wajib diisi (minimal 2 karakter).');
      return;
    }
    setModalFormError(null);
    const safeQty = Math.max(activeProduct.minQty || 1, Math.floor(modalQty || 1));
    const lenCm = activeProduct.isAreaBased
      ? Math.min(10000, Math.max(1, Number(modalLengthCm) || 100))
      : null;
    const widCm = activeProduct.isAreaBased
      ? Math.min(10000, Math.max(1, Number(modalWidthCm) || 100))
      : null;
    const finId = selectedModalFinishing?.id ?? null;
    const finName = selectedModalFinishing?.name ?? 'Tanpa Finishing';
    const finPrice = selectedModalFinishing?.price ?? 0;
    const cleanNote = modalItemNote.trim().slice(0, 200);
    const cartKey = `${activeProduct.productId}::${lenCm ?? 's'}x${widCm ?? 's'}::${finId ?? 'none'}::${cleanDescription}::${cleanNote}`;

    const lineSubtotal = computeStorefrontItemEstimate({
      unitPrice: activeProduct.unitPrice,
      isAreaBased: activeProduct.isAreaBased,
      qty: safeQty,
      lengthCm: lenCm,
      widthCm: widCm,
      finishingPrice: finPrice,
    });

    setCart((prev) => {
      const existing = prev.find((it) => it.cartKey === cartKey);
      if (existing) {
        const nextQty = existing.qty + safeQty;
        return prev.map((it) =>
          it.cartKey === cartKey
            ? {
                ...it,
                qty: nextQty,
                lineSubtotal: computeStorefrontItemEstimate({
                  unitPrice: it.unitPrice,
                  isAreaBased: it.isAreaBased,
                  qty: nextQty,
                  lengthCm: it.lengthCm,
                  widthCm: it.widthCm,
                  finishingPrice: it.finishingPrice,
                }),
              }
            : it
        );
      }
      return [
        ...prev,
        {
          cartKey,
          productId: activeProduct.productId,
          title: activeProduct.title,
          originalName: activeProduct.originalName,
          category: activeProduct.category,
          unitType: activeProduct.unitType,
          isAreaBased: activeProduct.isAreaBased,
          unitPrice: activeProduct.unitPrice,
          qty: safeQty,
          minQty: Math.max(1, activeProduct.minQty || 1),
          lengthCm: lenCm,
          widthCm: widCm,
          finishingId: finId,
          finishingName: finName,
          finishingPrice: finPrice,
          itemDescription: cleanDescription,
          itemNote: cleanNote,
          lineSubtotal,
        },
      ];
    });

    const addedTitle = activeProduct.title;
    setActiveProduct(null);
    showToast(`${addedTitle} masuk ke keranjang`);
  };

  const handleUpdateCartQty = (cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((it) => {
          if (it.cartKey !== cartKey) return it;
          const nextQty = it.qty + delta;
          if (nextQty < it.minQty) return null;
          return {
            ...it,
            qty: nextQty,
            lineSubtotal: computeStorefrontItemEstimate({
              unitPrice: it.unitPrice,
              isAreaBased: it.isAreaBased,
              qty: nextQty,
              lengthCm: it.lengthCm,
              widthCm: it.widthCm,
              finishingPrice: it.finishingPrice,
            }),
          };
        })
        .filter((it): it is StorefrontCartItem => it !== null)
    );
  };

  const handleRemoveCartItem = (cartKey: string) => {
    setCart((prev) => prev.filter((it) => it.cartKey !== cartKey));
  };

  const handleUpdateCartItemDescription = (cartKey: string, nextDesc: string) => {
    setCart((prev) =>
      prev.map((it) =>
        it.cartKey === cartKey ? { ...it, itemDescription: nextDesc.slice(0, 160) } : it
      )
    );
  };

  const midtransSurchargePreview = useMemo(() => {
    if (!payload?.store.midtransAvailable || paymentMode !== 'midtrans' || cartTotal <= 0) {
      return null;
    }
    return calculateCustomerMidtransSurcharge({
      principalAmount: cartTotal,
      selectedChannel: selectedMidtransChannel,
      feeConfig: payload.store.midtransFeeConfig,
    });
  }, [cartTotal, payload?.store.midtransAvailable, payload?.store.midtransFeeConfig, paymentMode, selectedMidtransChannel]);

  const handleSyncSubmittedPayment = useCallback(
    async (targetOrder?: SubmittedOrderResult | null) => {
      const target = targetOrder ?? submittedOrder;
      if (!payload || !target || !target.payment?.externalOrderId) return;
      setIsSyncingPayment(true);
      try {
        const res = await fetch(
          `/api/public/store/${encodeURIComponent(payload.store.slug)}/orders/${encodeURIComponent(target.orderCode)}/payment-sync`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              externalOrderId: target.payment.externalOrderId,
            }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          setPaymentNotice({
            type: 'error',
            text: data?.error || 'Status pembayaran belum dapat diperiksa. Silakan coba lagi.',
          });
          return;
        }

        const nextStatus = (data.paymentStatus || target.paymentStatus) as OnlineStorePaymentStatus;
        const nextOrderStatus = (data.orderStatus ||
          (nextStatus === 'paid' ? 'converted_to_pos' : 'pending_review')) as OnlineStoreOrderStatus;
        const nextNota =
          typeof data.linkedPosOrderId === 'string' && data.linkedPosOrderId.trim()
            ? data.linkedPosOrderId.trim()
            : target.linkedPosOrderId;

        setSubmittedOrder((prev) =>
          prev && prev.orderCode === target.orderCode
            ? {
                ...prev,
                paymentStatus: nextStatus,
                linkedPosOrderId: nextNota,
              }
            : prev
        );

        setOrderHistory((prev) =>
          prev.map((entry) =>
            entry.orderCode === target.orderCode
              ? {
                  ...entry,
                  paymentStatus: nextStatus,
                  orderStatus: nextOrderStatus,
                  linkedPosOrderId: nextNota,
                  posProductionStatus:
                    nextStatus === 'paid' && !entry.posProductionStatus
                      ? 'Dalam Antrian'
                      : entry.posProductionStatus,
                  updatedAt: new Date().toISOString(),
                }
              : entry
          )
        );

        setPaymentNotice({
          type: nextStatus === 'paid' ? 'success' : nextStatus === 'pending' ? 'info' : 'error',
          text:
            data.message ||
            (nextStatus === 'paid'
              ? 'Pembayaran lunas terverifikasi dan pesanan sudah masuk antrian POS!'
              : 'Menunggu penyelesaian pembayaran.'),
        });
      } catch {
        setPaymentNotice({
          type: 'error',
          text: 'Koneksi bermasalah saat memeriksa status pembayaran.',
        });
      } finally {
        setIsSyncingPayment(false);
        setSyncingHistoryCode(null);
      }
    },
    [payload, submittedOrder]
  );

  const handleRefreshOrderHistory = useCallback(
    async (sourceList?: StoredBuyerOrderHistoryEntry[]) => {
      const list = sourceList ?? orderHistory;
      if (!payload || list.length === 0) return;
      setIsRefreshingHistory(true);
      setHistoryError(null);
      try {
        const res = await fetch(
          `/api/public/store/${encodeURIComponent(payload.store.slug)}/orders/status-check`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              orders: list.slice(0, MAX_LOCAL_ORDER_HISTORY).map((o) => ({
                orderCode: o.orderCode,
                customerPhone: o.customerPhone,
                externalOrderId: o.payment?.externalOrderId || undefined,
              })),
            }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          setHistoryError(data?.error || 'Status riwayat pesanan belum dapat diperbarui.');
          return;
        }
        const snapshots = Array.isArray(data.statuses)
          ? (data.statuses as PublicOrderStatusSnapshot[])
          : [];
        if (snapshots.length === 0) return;
        const snapMap = new Map(snapshots.map((s) => [s.orderCode, s]));
        setOrderHistory((prev) =>
          prev.map((entry) => {
            const snap = snapMap.get(entry.orderCode);
            if (!snap) return entry;
            return {
              ...entry,
              orderStatus: snap.status,
              paymentMode: snap.paymentMode,
              paymentStatus: snap.paymentStatus,
              linkedPosOrderId: snap.linkedPosOrderId || entry.linkedPosOrderId,
              posProductionStatus: snap.posProductionStatus ?? entry.posProductionStatus,
              posPaymentStatus: snap.posPaymentStatus ?? entry.posPaymentStatus,
              updatedAt: snap.updatedAt || entry.updatedAt,
            };
          })
        );
      } catch {
        setHistoryError('Koneksi bermasalah saat menyegarkan status riwayat pesanan.');
      } finally {
        setIsRefreshingHistory(false);
      }
    },
    [orderHistory, payload]
  );

  const handleOpenHistoryDrawer = useCallback(() => {
    setIsHistoryOpen(true);
    setHistoryError(null);
    if (orderHistory.length > 0) {
      void handleRefreshOrderHistory(orderHistory);
    }
  }, [handleRefreshOrderHistory, orderHistory]);

  const handleRemoveHistoryItem = useCallback((orderCode: string) => {
    setOrderHistory((prev) => prev.filter((item) => item.orderCode !== orderCode));
  }, []);

  const handleOpenMidtransSnapPopup = useCallback(
    async (targetOrder?: SubmittedOrderResult | null) => {
      const target = targetOrder ?? submittedOrder;
      if (!target?.payment?.snapToken || !target.payment.clientKey) return;
      setIsOpeningSnap(true);
      setPaymentNotice(null);
      try {
        const snap = await loadMidtransSnapScript({
          environment: target.payment.environment,
          clientKey: target.payment.clientKey,
        });
        snap.pay(target.payment.snapToken, {
          onSuccess: () => {
            setPaymentNotice({
              type: 'info',
              text: 'Pembayaran diterima! Memverifikasi status lunas & membuat nota POS...',
            });
            void handleSyncSubmittedPayment(target);
          },
          onPending: () => {
            setPaymentNotice({
              type: 'info',
              text: 'Tagihan pembayaran sudah dibuat. Silakan selesaikan pembayaran lalu klik "Cek Status Pembayaran".',
            });
            void handleSyncSubmittedPayment(target);
          },
          onError: () => {
            setPaymentNotice({
              type: 'error',
              text: 'Pembayaran belum berhasil. Anda dapat mencoba lagi atau gunakan tombol Halaman Pembayaran.',
            });
          },
          onClose: () => {
            void handleSyncSubmittedPayment(target);
          },
        });
      } catch (err: unknown) {
        setPaymentNotice({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Popup pembayaran belum dapat dibuka. Gunakan tombol Buka Halaman Pembayaran.',
        });
      } finally {
        setIsOpeningSnap(false);
      }
    },
    [handleSyncSubmittedPayment, submittedOrder]
  );

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payload || cart.length === 0 || isSubmittingOrder) return;

    setCheckoutError(null);
    setPaymentNotice(null);

    const missingDescItem = cart.find((it) => String(it.itemDescription || '').trim().length < 2);
    if (missingDescItem) {
      setCheckoutError(
        `Mohon isi Deskripsi Cetak untuk item "${missingDescItem.title}" (minimal 2 karakter).`
      );
      return;
    }

    if (!customerName.trim() || customerName.trim().length < 2) {
      setCheckoutError('Nama pemesan wajib diisi (minimal 2 karakter).');
      return;
    }

    const phoneValidation = normalizeStorefrontCustomerPhone(customerPhone);
    if (!phoneValidation.valid) {
      setCheckoutError(
        phoneValidation.error ||
          'Nomor WhatsApp tidak valid. Masukkan minimal 10 digit angka (contoh: 081234567890).'
      );
      return;
    }

    if (deliveryMethod === 'delivery' && deliveryAddress.trim().length < 6) {
      setCheckoutError('Alamat pengiriman wajib diisi lengkap untuk pengiriman kurir.');
      return;
    }
    if (designLink.trim() && !designLink.trim().startsWith('https://')) {
      setCheckoutError('Link file desain harus diawali https:// (mis. Google Drive / Canva).');
      return;
    }

    const effectivePaymentMode: OnlineStorePaymentMode =
      payload.store.midtransAvailable && paymentMode === 'midtrans' ? 'midtrans' : 'whatsapp';

    setIsSubmittingOrder(true);
    try {
      const res = await fetch(`/api/public/store/${encodeURIComponent(payload.store.slug)}/orders`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPhone: phoneValidation.canonicalLocal,
          deliveryMethod,
          deliveryAddress: deliveryMethod === 'delivery' ? deliveryAddress.trim() : '',
          designLink: designLink.trim(),
          generalNote: generalNote.trim(),
          paymentMode: effectivePaymentMode,
          selectedChannel: effectivePaymentMode === 'midtrans' ? selectedMidtransChannel : undefined,
          website: honeypotWebsite,
          items: cart.map((item) => ({
            productId: item.productId,
            qty: item.qty,
            lengthCm: item.lengthCm,
            widthCm: item.widthCm,
            finishingId: item.finishingId,
            itemDescription: item.itemDescription.trim(),
            itemNote: item.itemNote,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      const resultOrder = data?.order || (data?.orderCode ? data : null);
      if (!res.ok || !data?.ok || !resultOrder?.orderCode) {
        if (data?.code === 'PASSWORD_CHANGE_REQUIRED') {
          setIsCartOpen(false);
          setIsAccountOpen(true);
        }
        setCheckoutError(data?.error || 'Gagal mengirim pesanan. Silakan coba lagi.');
        return;
      }

      const serverItems: OnlineStoreOrderItemSnapshot[] = Array.isArray(resultOrder.items)
        ? resultOrder.items
        : [];
      const orderCode = String(resultOrder.orderCode);
      const estimatedTotal = Number(resultOrder.estimatedTotal || 0);
      const finalPhone = phoneValidation.canonicalLocal;
      const whatsappText =
        typeof resultOrder.whatsappText === 'string' && resultOrder.whatsappText.trim()
          ? resultOrder.whatsappText
          : formatOnlineStoreOrderForWhatsapp({
              storeName: payload.store.displayName,
              orderCode,
              customerName: customerName.trim(),
              customerPhone: finalPhone,
              deliveryMethod,
              deliveryAddress: deliveryMethod === 'delivery' ? deliveryAddress.trim() : '',
              designLink: designLink.trim(),
              generalNote: generalNote.trim(),
              items: serverItems,
              estimatedTotal,
            });

      const nextSubmitted: SubmittedOrderResult = {
        orderCode,
        estimatedTotal,
        customerName: customerName.trim(),
        customerPhone: finalPhone,
        deliveryMethod,
        deliveryAddress: deliveryMethod === 'delivery' ? deliveryAddress.trim() : '',
        designLink: designLink.trim(),
        generalNote: generalNote.trim(),
        items: serverItems,
        whatsappText,
        paymentMode: (resultOrder.paymentMode || effectivePaymentMode) as OnlineStorePaymentMode,
        paymentStatus: (resultOrder.paymentStatus ||
          (effectivePaymentMode === 'midtrans' ? 'pending' : 'unpaid')) as OnlineStorePaymentStatus,
        payment: resultOrder.payment || null,
        linkedPosOrderId: null,
      };

      const nowIso = new Date().toISOString();
      const historyEntry: StoredBuyerOrderHistoryEntry = {
        ...nextSubmitted,
        orderStatus: 'pending_review',
        posProductionStatus: null,
        posPaymentStatus: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setOrderHistory((prev) => [
        historyEntry,
        ...prev.filter((item) => item.orderCode !== historyEntry.orderCode),
      ].slice(0, MAX_LOCAL_ORDER_HISTORY));

      setSubmittedOrder(nextSubmitted);
      setCart([]);

      if (nextSubmitted.paymentMode === 'midtrans' && nextSubmitted.payment?.snapToken) {
        void handleOpenMidtransSnapPopup(nextSubmitted);
      }
    } catch {
      setCheckoutError('Koneksi bermasalah saat mengirim pesanan. Silakan coba lagi.');
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 rounded-full border-2 border-stone-300 border-t-slate-800 animate-spin mx-auto" />
          <p className="text-xs font-medium text-slate-500">Memuat etalase toko...</p>
        </div>
      </div>
    );
  }

  if (!payload || unavailableMessage) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-2xl p-7 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-stone-100 text-slate-700 font-bold text-lg flex items-center justify-center mx-auto">
            !
          </div>
          <h1 className="text-base font-bold text-slate-900">
            Toko Online Tidak Tersedia
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            {unavailableMessage ||
              'Pastikan alamat tautan toko sudah benar atau hubungi pemilik toko untuk tautan terbaru.'}
          </p>
        </div>
      </div>
    );
  }

  const ActiveTemplate = resolveTemplateComponent(payload.store.templateCode);
  const canOrder =
    !payload.store.customerAccountsEnabled || Boolean(payload.customerSession?.authenticated);
  const storeAdminWaHref = buildWhatsappDirectHref(
    payload.store.whatsappNumber,
    `Halo Admin ${payload.store.displayName}, saya ingin menanyakan akses Nomor ID member untuk pemesanan online.`
  );
  const storeAdminUnlockWaHref = buildWhatsappDirectHref(
    payload.store.whatsappNumber,
    `Halo Admin ${payload.store.displayName}, akun member Online Store saya sedang terkunci sementara. Mohon bantuan untuk Buka Kunci atau Reset Nomor ID.`
  );
  const waConfirmHref = submittedOrder
    ? buildWhatsappDirectHref(payload.store.whatsappNumber, submittedOrder.whatsappText)
    : '';

  return (
    <>
      <Suspense
        fallback={
          <div className="min-h-screen bg-stone-50 flex items-center justify-center p-6">
            <div className="w-8 h-8 rounded-full border-2 border-stone-300 border-t-slate-800 animate-spin" />
          </div>
        }
      >
        <ActiveTemplate
          payload={payload}
          theme={theme}
          categories={payload.categories}
          selectedCategory={selectedCategory}
          onSelectCategory={setSelectedCategory}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          filteredProducts={filteredProducts}
          finishings={payload.finishings}
          cartCount={cartCount}
          cartTotal={cartTotal}
          historyCount={orderHistory.length}
          isPreviewMode={isPreview}
          onOpenProduct={handleOpenProduct}
          onQuickAddProduct={handleQuickAddProduct}
          onOpenCart={() => {
            if (!canOrder) return;
            setCheckoutError(null);
            setIsCartOpen(true);
          }}
          onOpenHistory={() => {
            if (!canOrder) return;
            handleOpenHistoryDrawer();
          }}
          canOrder={canOrder}
          customerAccountsEnabled={Boolean(payload.store.customerAccountsEnabled)}
          customerSession={payload.customerSession ?? null}
          onOpenAccount={handleOpenAccountModal}
        />
      </Suspense>

      {/* Lightweight Toast */}
      {toastText && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-lg">
          {toastText}
        </div>
      )}

      {/* Product Detail & Specification Modal */}
      {activeProduct && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="sticky top-0 bg-white border-b border-stone-200 px-5 py-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] text-slate-500">{activeProduct.category}</p>
                <h3 className="text-base font-bold text-slate-900 truncate">
                  {activeProduct.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveProduct(null)}
                className="px-2.5 py-1 rounded-lg border border-stone-200 text-xs font-semibold text-slate-600 hover:bg-stone-50"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={handleConfirmAddModalProduct} className="p-5 space-y-4">
              {activeProduct.imageUrl && !modalImageFailed ? (
                <div className="aspect-[16/9] rounded-xl overflow-hidden bg-stone-100 border border-stone-200">
                  <img
                    src={activeProduct.imageUrl}
                    alt={activeProduct.title}
                    onError={() => setModalImageFailed(true)}
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="rounded-xl bg-stone-100 border border-stone-200 px-4 py-5 text-center">
                  <p
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: theme.accentHex }}
                  >
                    {activeProduct.category}
                  </p>
                  <p className="text-sm font-bold text-slate-800 mt-0.5">{activeProduct.title}</p>
                </div>
              )}

              <div>
                {payload.customerSession?.authenticated &&
                  typeof activeProduct.regularPrice === 'number' &&
                  activeProduct.regularPrice > activeProduct.unitPrice && (
                    <div className="flex flex-wrap items-center gap-x-2 mb-0.5">
                      <span className="text-xs text-slate-400 line-through tabular-nums">
                        {formatRupiah(activeProduct.regularPrice)}
                      </span>
                      <span className="text-[11px] font-semibold text-emerald-700">
                        Harga Member Anda · {getOnlineStoreExclusiveTier(payload.customerSession.effectivePriceLevel).label}
                      </span>
                    </div>
                  )}
                <p className="text-lg font-extrabold text-slate-900 tabular-nums">
                  {formatRupiah(activeProduct.unitPrice)}{' '}
                  <span className="text-xs font-medium text-slate-500">
                    {formatUnitShort(activeProduct.unitType, activeProduct.isAreaBased)}
                  </span>
                </p>
                {activeProduct.description && (
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    {activeProduct.description}
                  </p>
                )}
              </div>

              {!canOrder ? (
                <div className="space-y-4">
                  {applicableModalFinishings.length > 0 && (
                    <div className="rounded-xl bg-stone-50 border border-stone-200 p-3.5 space-y-1.5">
                      <p className="text-xs font-semibold text-slate-700">
                        Opsi Finishing Tersedia
                      </p>
                      <ul className="space-y-1 text-xs text-slate-600">
                        {applicableModalFinishings.map((f) => (
                          <li key={f.id} className="flex items-center justify-between gap-2">
                            <span>{f.name}</span>
                            <span className="font-semibold tabular-nums text-slate-700">
                              {f.price > 0 ? `+${formatRupiah(f.price)}` : 'Gratis'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 space-y-2.5">
                    <p className="text-xs text-slate-700 leading-relaxed">
                      Harga yang tampil adalah harga umum. Masuk sebagai Member untuk akses harga
                      khusus &amp; pemesanan online di <strong>{payload.store.displayName}</strong>.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveProduct(null);
                          handleOpenAccountModal();
                        }}
                        className="px-4 py-2 rounded-lg text-xs font-bold text-white"
                        style={{ backgroundColor: theme.accentHex }}
                      >
                        Masuk Member / Cek Data
                      </button>
                      {storeAdminWaHref && (
                        <a
                          href={storeAdminWaHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-slate-700 hover:bg-stone-100"
                        >
                          Hubungi Admin WA
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {/* Area dimensions if applicable */}
                  {activeProduct.isAreaBased && activeProduct.allowCustomSize && (
                    <div className="grid grid-cols-2 gap-3 rounded-xl bg-stone-50 border border-stone-200 p-3.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Panjang (cm)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={10000}
                          step="any"
                          required
                          value={modalLengthCm}
                          onChange={(e) => setModalLengthCm(e.target.value)}
                          className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Lebar (cm)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={10000}
                          step="any"
                          required
                          value={modalWidthCm}
                          onChange={(e) => setModalWidthCm(e.target.value)}
                          className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm tabular-nums"
                        />
                      </div>
                      <p className="col-span-2 text-[11px] text-slate-500 tabular-nums">
                        Luas:{' '}
                        {(
                          (Math.max(1, Number(modalLengthCm) || 100) / 100) *
                          (Math.max(1, Number(modalWidthCm) || 100) / 100)
                        ).toFixed(2)}{' '}
                        m²
                      </p>
                    </div>
                  )}

                  {/* Finishing selector */}
                  {applicableModalFinishings.length > 0 && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Opsi Finishing
                      </label>
                      <select
                        value={modalFinishingId ?? ''}
                        onChange={(e) =>
                          setModalFinishingId(e.target.value ? Number(e.target.value) : null)
                        }
                        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="">Tanpa Finishing (+Rp 0)</option>
                        {applicableModalFinishings.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                            {f.price > 0 ? ` (+${formatRupiah(f.price)})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Qty stepper */}
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Jumlah</label>
                      {activeProduct.minQty > 1 && (
                        <p className="text-[11px] text-slate-500">
                          Minimal order: {activeProduct.minQty}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setModalQty((q) => Math.max(activeProduct.minQty || 1, q - 1))
                        }
                        className="w-8 h-8 rounded-lg border border-stone-300 font-bold text-slate-700 hover:bg-stone-50"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min={activeProduct.minQty || 1}
                        max={10000}
                        value={modalQty}
                        onChange={(e) =>
                          setModalQty(
                            Math.max(
                              activeProduct.minQty || 1,
                              Math.floor(Number(e.target.value) || 1)
                            )
                          )
                        }
                        className="w-16 text-center rounded-lg border border-stone-300 py-1.5 text-sm font-bold tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setModalQty((q) => Math.min(10000, q + 1))}
                        className="w-8 h-8 rounded-lg border border-stone-300 font-bold text-slate-700 hover:bg-stone-50"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Deskripsi Cetak / Judul Orderan <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={160}
                      value={modalItemDescription}
                      onChange={(e) => {
                        setModalItemDescription(e.target.value);
                        if (modalFormError) setModalFormError(null);
                      }}
                      placeholder="Contoh: Spanduk Grand Opening Warung Bakso / Stiker Label 5x5cm"
                      className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Wajib diisi agar tim produksi & kasir mengenali nama cetakan Anda.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Catatan Tambahan Item (Opsional)
                    </label>
                    <input
                      type="text"
                      maxLength={200}
                      value={modalItemNote}
                      onChange={(e) => setModalItemNote(e.target.value)}
                      placeholder="Contoh: Warna dominan biru, lipat pinggir + mata ayam"
                      className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>

                  {modalFormError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                      {modalFormError}
                    </div>
                  )}

                  <div className="pt-3 border-t border-stone-200 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] text-slate-500">Estimasi Subtotal</p>
                      <p className="text-lg font-extrabold text-slate-900 tabular-nums">
                        {formatRupiah(modalEstimatedSubtotal)}
                      </p>
                    </div>
                    <button
                      type="submit"
                      disabled={!payload.store.isOpen}
                      className="px-5 py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-40"
                      style={{ backgroundColor: theme.accentHex }}
                    >
                      Tambah ke Keranjang
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Cart & Checkout Slide-Over Drawer */}
      {isCartOpen && canOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="bg-white w-full max-w-md h-full flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {submittedOrder ? 'Pesanan Berhasil Dikirim' : 'Keranjang & Checkout'}
                </h3>
                <p className="text-xs text-slate-500">
                  {payload.store.displayName}
                  {payload.customerSession?.authenticated &&
                  !payload.customerSession.mustChangePassword
                    ? ` · Harga Member ${getOnlineStoreExclusiveTier(payload.customerSession.effectivePriceLevel).label}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCartOpen(false);
                  if (submittedOrder) setSubmittedOrder(null);
                }}
                className="px-2.5 py-1 rounded-lg border border-stone-200 text-xs font-semibold text-slate-600 hover:bg-stone-50"
              >
                Tutup
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {submittedOrder ? (
                <div className="space-y-4">
                  {submittedOrder.paymentMode === 'midtrans' ? (
                    submittedOrder.paymentStatus === 'paid' ? (
                      <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 space-y-2">
                        <p className="text-xs font-bold text-emerald-800 uppercase tracking-wider">
                          Pembayaran Lunas · Masuk Antrian POS
                        </p>
                        <div className="flex items-baseline justify-between gap-2 flex-wrap">
                          <p className="text-xl font-extrabold font-mono text-emerald-950">
                            {submittedOrder.linkedPosOrderId
                              ? `#${submittedOrder.linkedPosOrderId}`
                              : `#${submittedOrder.orderCode}`}
                          </p>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-200 text-emerald-900">
                            LUNAS (Midtrans)
                          </span>
                        </div>
                        <p className="text-xs text-emerald-900 leading-relaxed">
                          Terima kasih! Pembayaran Anda sudah lunas terverifikasi dan pesanan otomatis
                          masuk ke antrian produksi <strong>{payload.store.displayName}</strong>.
                          {submittedOrder.linkedPosOrderId && (
                            <>
                              {' '}
                              Simpan nomor nota resmi{' '}
                              <strong className="font-mono">{submittedOrder.linkedPosOrderId}</strong>{' '}
                              untuk pelacakan di halaman Cek Order.
                            </>
                          )}
                        </p>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2">
                        <p className="text-xs font-bold text-amber-800 uppercase tracking-wider">
                          Menunggu Pembayaran Online (Midtrans)
                        </p>
                        <p className="text-xl font-extrabold font-mono text-amber-950">
                          #{submittedOrder.orderCode}
                        </p>
                        <p className="text-xs text-amber-900 leading-relaxed">
                          Selesaikan pembayaran melalui Midtrans agar pesanan otomatis masuk ke
                          antrian produksi POS. Pesanan belum masuk nota POS sebelum pembayaran lunas.
                        </p>
                      </div>
                    )
                  ) : (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-1.5">
                      <p className="text-xs font-semibold text-emerald-800 uppercase tracking-wider">
                        Kode Referensi Pesanan
                      </p>
                      <p className="text-xl font-extrabold font-mono text-emerald-950">
                        #{submittedOrder.orderCode}
                      </p>
                      <p className="text-xs text-emerald-900 leading-relaxed">
                        Rincian pesanan sudah tercatat untuk konfirmasi ke kasir{' '}
                        <strong>{payload.store.displayName}</strong>. Pesanan akan dibuatkan nota
                        POS setelah Anda mengirim & mengonfirmasi via WhatsApp toko.
                      </p>
                    </div>
                  )}

                  {paymentNotice && (
                    <div
                      className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                        paymentNotice.type === 'success'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : paymentNotice.type === 'error'
                            ? 'border-red-200 bg-red-50 text-red-700'
                            : 'border-sky-200 bg-sky-50 text-sky-800'
                      }`}
                    >
                      {paymentNotice.text}
                    </div>
                  )}

                  <div className="rounded-xl border border-stone-200 p-4 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Pemesan</span>
                      <span className="font-semibold text-slate-900">
                        {submittedOrder.customerName}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">WhatsApp</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {submittedOrder.customerPhone}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Pengambilan</span>
                      <span className="font-semibold text-slate-900">
                        {submittedOrder.deliveryMethod === 'delivery'
                          ? 'Kirim Kurir'
                          : 'Ambil di Workshop'}
                      </span>
                    </div>
                    <div className="pt-2 border-t border-stone-100 space-y-1.5">
                      {submittedOrder.items.map((item, idx) => (
                        <div key={idx} className="flex justify-between gap-2">
                          <div className="text-slate-700 min-w-0">
                            <p className="font-semibold text-slate-900">
                              {item.qty}× {item.publicTitle || item.productName}
                              {item.isAreaBased && item.lengthCm && item.widthCm
                                ? ` (${item.lengthCm}×${item.widthCm} cm)`
                                : ''}
                            </p>
                            {item.itemDescription && (
                              <p className="text-[11px] text-slate-500">
                                Deskripsi: {item.itemDescription}
                              </p>
                            )}
                          </div>
                          <span className="font-semibold tabular-nums flex-shrink-0">
                            {formatRupiah(item.lineSubtotal)}
                          </span>
                        </div>
                      ))}
                    </div>
                    {submittedOrder.payment ? (
                      <div className="pt-2 border-t border-stone-200 space-y-1">
                        <div className="flex justify-between text-slate-600">
                          <span>Subtotal Pesanan</span>
                          <span className="tabular-nums">
                            {formatRupiah(submittedOrder.payment.principalAmount)}
                          </span>
                        </div>
                        {submittedOrder.payment.customerFeeAmount > 0 && (
                          <div className="flex justify-between text-slate-600">
                            <span>Biaya Layanan Pembayaran</span>
                            <span className="tabular-nums">
                              {formatRupiah(submittedOrder.payment.customerFeeAmount)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between text-sm font-bold text-slate-900 pt-1">
                          <span>Total Tagihan</span>
                          <span className="tabular-nums">
                            {formatRupiah(submittedOrder.payment.totalChargedAmount)}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-stone-200 flex justify-between text-sm font-bold text-slate-900">
                        <span>Estimasi Total</span>
                        <span className="tabular-nums">
                          {formatRupiah(submittedOrder.estimatedTotal)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    {submittedOrder.paymentMode === 'midtrans' &&
                      submittedOrder.paymentStatus !== 'paid' &&
                      submittedOrder.payment && (
                        <>
                          <button
                            type="button"
                            disabled={isOpeningSnap}
                            onClick={() => void handleOpenMidtransSnapPopup(submittedOrder)}
                            className="w-full px-4 py-3 rounded-xl text-sm font-bold text-white disabled:opacity-50"
                            style={{ backgroundColor: theme.accentHex }}
                          >
                            {isOpeningSnap
                              ? 'Membuka Halaman Pembayaran...'
                              : 'Bayar Sekarang via Midtrans'}
                          </button>
                          {isSafeMidtransRedirectUrl(submittedOrder.payment.redirectUrl) && (
                            <a
                              href={submittedOrder.payment.redirectUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-stone-300 text-xs font-semibold text-slate-800 hover:bg-stone-50"
                            >
                              Buka Halaman Pembayaran di Tab Baru
                            </a>
                          )}
                          <button
                            type="button"
                            disabled={isSyncingPayment}
                            onClick={() => void handleSyncSubmittedPayment(submittedOrder)}
                            className="w-full px-4 py-2.5 rounded-xl border border-emerald-300 bg-emerald-50 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                          >
                            {isSyncingPayment
                              ? 'Memeriksa Status Pembayaran...'
                              : 'Cek Status Pembayaran'}
                          </button>
                        </>
                      )}

                    {waConfirmHref &&
                      (waCooldownRemaining > 0 ? (
                        <button
                          type="button"
                          disabled
                          className="w-full inline-flex items-center justify-center px-4 py-3 rounded-xl text-sm font-bold text-white bg-emerald-600/60 cursor-not-allowed tabular-nums"
                        >
                          Tunggu {waCooldownRemaining} dtk sebelum kirim WhatsApp lagi
                        </button>
                      ) : (
                        <a
                          href={waConfirmHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={triggerWaCooldown}
                          className="w-full inline-flex items-center justify-center px-4 py-3 rounded-xl text-sm font-bold text-white"
                          style={{ backgroundColor: '#16a34a' }}
                        >
                          {submittedOrder.paymentStatus === 'paid'
                            ? 'Kirim Bukti / File Desain via WhatsApp'
                            : 'Kirim & Konfirmasi via WhatsApp Toko'}
                        </a>
                      ))}
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(submittedOrder.whatsappText);
                          setCopiedSummary(true);
                          window.setTimeout(() => setCopiedSummary(false), 2000);
                        } catch {
                          // Ignore clipboard failure
                        }
                      }}
                      className="w-full px-4 py-2.5 rounded-xl border border-stone-300 text-xs font-semibold text-slate-700 hover:bg-stone-50"
                    >
                      {copiedSummary ? 'Format Pesanan Tersalin!' : 'Salin Pesanan'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCartOpen(false);
                        setSubmittedOrder(null);
                        handleOpenHistoryDrawer();
                      }}
                      className="w-full px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-stone-50"
                    >
                      Lihat di Riwayat Pesanan Saya
                    </button>
                  </div>
                </div>
              ) : cart.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-800">Keranjang masih kosong</p>
                  <p className="text-xs text-slate-500">
                    Pilih produk dari katalog untuk mulai menyusun pesanan.
                  </p>
                </div>
              ) : (
                <>
                  {/* Cart Items */}
                  <div className="space-y-2.5">
                    {cart.map((item) => (
                      <div
                        key={item.cartKey}
                        className="rounded-xl border border-stone-200 p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-slate-900 truncate">
                              {item.title}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {item.isAreaBased && item.lengthCm && item.widthCm
                                ? `${item.lengthCm} × ${item.widthCm} cm`
                                : item.category}
                              {item.finishingName !== 'Tanpa Finishing'
                                ? ` · ${item.finishingName}`
                                : ''}
                            </p>
                            {item.itemDescription ? (
                              <p className="text-[11px] font-medium text-slate-700 mt-0.5">
                                Deskripsi: {item.itemDescription}
                              </p>
                            ) : (
                              <div className="mt-1.5">
                                <input
                                  type="text"
                                  required
                                  maxLength={160}
                                  value={item.itemDescription}
                                  onChange={(e) =>
                                    handleUpdateCartItemDescription(item.cartKey, e.target.value)
                                  }
                                  placeholder="Wajib isi deskripsi cetak item ini..."
                                  className="w-full rounded border border-amber-400 bg-amber-50 px-2 py-1 text-xs text-slate-900"
                                />
                              </div>
                            )}
                            {item.itemNote && (
                              <p className="text-[11px] text-slate-500 italic mt-0.5">
                                Catatan: {item.itemNote}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveCartItem(item.cartKey)}
                            className="text-[11px] text-red-600 hover:underline flex-shrink-0"
                          >
                            Hapus
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleUpdateCartQty(item.cartKey, -1)}
                              className="w-7 h-7 rounded-md border border-stone-300 text-xs font-bold"
                            >
                              −
                            </button>
                            <span className="w-8 text-center text-xs font-bold tabular-nums">
                              {item.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleUpdateCartQty(item.cartKey, 1)}
                              className="w-7 h-7 rounded-md border border-stone-300 text-xs font-bold"
                            >
                              +
                            </button>
                          </div>
                          <span className="text-sm font-bold text-slate-900 tabular-nums">
                            {formatRupiah(item.lineSubtotal)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Checkout Form */}
                  <form id="storefront-checkout-form" onSubmit={handleSubmitOrder} className="space-y-3 pt-3 border-t border-stone-200">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Data Pemesan
                    </h4>

                    {payload.store.checkoutNote && (
                      <div className="rounded-lg bg-stone-50 border border-stone-200 px-3 py-2 text-xs text-slate-600">
                        {payload.store.checkoutNote}
                      </div>
                    )}

                    {/* Honeypot field (hidden from real users) */}
                    <input
                      type="text"
                      name="website"
                      tabIndex={-1}
                      autoComplete="off"
                      value={honeypotWebsite}
                      onChange={(e) => setHoneypotWebsite(e.target.value)}
                      className="hidden"
                      aria-hidden="true"
                    />

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nama Lengkap *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Nama pemesan / perusahaan"
                        className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nomor WhatsApp Aktif *
                      </label>
                      <input
                        type="tel"
                        required
                        minLength={10}
                        maxLength={24}
                        readOnly={Boolean(
                          payload.store.customerAccountsEnabled &&
                            payload.customerSession?.authenticated
                        )}
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="Contoh: 081234567890"
                        className={`w-full rounded-lg border border-stone-300 px-3 py-2 text-sm ${
                          payload.store.customerAccountsEnabled &&
                          payload.customerSession?.authenticated
                            ? 'bg-stone-50 text-slate-600'
                            : ''
                        }`}
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        {payload.store.customerAccountsEnabled &&
                        payload.customerSession?.authenticated
                          ? 'Mengikuti nomor WhatsApp akun member terdaftar.'
                          : 'Minimal 10 digit angka aktif untuk konfirmasi & pelacakan pesanan.'}
                      </p>
                    </div>

                    {/* Delivery Method */}
                    {(payload.store.allowPickup || payload.store.allowDelivery) && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Metode Pengambilan
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          {payload.store.allowPickup && (
                            <button
                              type="button"
                              onClick={() => setDeliveryMethod('pickup')}
                              className={`py-2 px-3 rounded-lg border text-xs font-semibold ${
                                deliveryMethod === 'pickup'
                                  ? 'text-white border-transparent'
                                  : 'bg-white text-slate-700 border-stone-300'
                              }`}
                              style={
                                deliveryMethod === 'pickup'
                                  ? { backgroundColor: theme.accentHex }
                                  : undefined
                              }
                            >
                              Ambil di Workshop
                            </button>
                          )}
                          {payload.store.allowDelivery && (
                            <button
                              type="button"
                              onClick={() => setDeliveryMethod('delivery')}
                              className={`py-2 px-3 rounded-lg border text-xs font-semibold ${
                                deliveryMethod === 'delivery'
                                  ? 'text-white border-transparent'
                                  : 'bg-white text-slate-700 border-stone-300'
                              }`}
                              style={
                                deliveryMethod === 'delivery'
                                  ? { backgroundColor: theme.accentHex }
                                  : undefined
                              }
                            >
                              Kirim Kurir
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {deliveryMethod === 'delivery' && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Alamat Pengiriman *
                        </label>
                        <textarea
                          rows={2}
                          required
                          maxLength={280}
                          value={deliveryAddress}
                          onChange={(e) => setDeliveryAddress(e.target.value)}
                          placeholder="Alamat lengkap + patokan"
                          className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Link File Desain (Opsional, diawali https://)
                      </label>
                      <input
                        type="url"
                        maxLength={400}
                        value={designLink}
                        onChange={(e) => setDesignLink(e.target.value)}
                        placeholder="https://drive.google.com/..."
                        className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Catatan Tambahan (Opsional)
                      </label>
                      <textarea
                        rows={2}
                        maxLength={300}
                        value={generalNote}
                        onChange={(e) => setGeneralNote(e.target.value)}
                        placeholder="Deadline, permintaan khusus, dll."
                        className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                      />
                    </div>

                    {/* Pilihan Metode Checkout (Opsi A saat Midtrans Aktif) */}
                    {payload.store.midtransAvailable && (
                      <div className="pt-2 border-t border-stone-200 space-y-2.5">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                          Metode Pembayaran & Konfirmasi
                        </label>
                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={() => setPaymentMode('midtrans')}
                            className={`w-full text-left rounded-xl border p-3 transition-colors ${
                              paymentMode === 'midtrans'
                                ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                                : 'border-stone-200 bg-white hover:border-stone-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900">
                                1. Bayar Online Sekarang (Midtrans)
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                Otomatis Antrian POS
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                              Bayar via QRIS / Virtual Account / E-Wallet. Begitu lunas, pesanan
                              langsung tercatat resmi di antrian produksi toko.
                            </p>
                          </button>

                          {paymentMode === 'midtrans' &&
                            Array.isArray(payload.store.midtransAllowedChannels) &&
                            payload.store.midtransAllowedChannels.length > 0 && (
                              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 space-y-2">
                                <p className="text-[11px] font-semibold text-slate-700">
                                  Pilih Kanal Pembayaran
                                </p>
                                <div className="grid grid-cols-2 gap-1.5">
                                  {payload.store.midtransAllowedChannels.map((ch) => {
                                    const meta = TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS.find(
                                      (opt) => opt.code === ch
                                    );
                                    const active = selectedMidtransChannel === ch;
                                    return (
                                      <button
                                        key={ch}
                                        type="button"
                                        onClick={() => setSelectedMidtransChannel(ch)}
                                        className={`px-2.5 py-2 rounded-lg border text-xs font-semibold text-left ${
                                          active
                                            ? 'text-white border-transparent'
                                            : 'bg-white text-slate-700 border-stone-200 hover:border-stone-300'
                                        }`}
                                        style={
                                          active ? { backgroundColor: theme.accentHex } : undefined
                                        }
                                      >
                                        {meta?.label || ch.toUpperCase()}
                                      </button>
                                    );
                                  })}
                                </div>
                                {midtransSurchargePreview && (
                                  <div className="pt-2 border-t border-stone-200 text-[11px] space-y-0.5 text-slate-600">
                                    <div className="flex justify-between">
                                      <span>Subtotal Pesanan</span>
                                      <span className="tabular-nums font-medium text-slate-800">
                                        {formatRupiah(midtransSurchargePreview.principalAmount)}
                                      </span>
                                    </div>
                                    {midtransSurchargePreview.customerFeeAmount > 0 && (
                                      <div className="flex justify-between">
                                        <span>Biaya Layanan Pembayaran</span>
                                        <span className="tabular-nums font-medium text-slate-800">
                                          +{formatRupiah(midtransSurchargePreview.customerFeeAmount)}
                                        </span>
                                      </div>
                                    )}
                                    <div className="flex justify-between font-bold text-slate-900 pt-0.5">
                                      <span>Total Bayar Midtrans</span>
                                      <span className="tabular-nums">
                                        {formatRupiah(midtransSurchargePreview.totalChargedAmount)}
                                      </span>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                          <button
                            type="button"
                            onClick={() => setPaymentMode('whatsapp')}
                            className={`w-full text-left rounded-xl border p-3 transition-colors ${
                              paymentMode === 'whatsapp'
                                ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                                : 'border-stone-200 bg-white hover:border-stone-300'
                            }`}
                          >
                            <span className="text-xs font-bold text-slate-900">
                              2. Pesan & Konfirmasi via WhatsApp
                            </span>
                            <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                              Konsultasi dulu atau bayar manual ke kasir toko. Dapatkan kode
                              referensi pesanan untuk dikirim ke WhatsApp toko.
                            </p>
                          </button>
                        </div>
                      </div>
                    )}

                    {checkoutError && (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                        {checkoutError}
                      </div>
                    )}
                  </form>
                </>
              )}
            </div>

            {/* Sticky Checkout Footer */}
            {!submittedOrder && cart.length > 0 && (
              <div className="p-4 border-t border-stone-200 bg-white space-y-2.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-600">
                    {midtransSurchargePreview
                      ? `Total Bayar (${cartCount} item)`
                      : `Estimasi Total (${cartCount} item)`}
                  </span>
                  <span className="text-lg font-extrabold text-slate-900 tabular-nums">
                    {formatRupiah(
                      midtransSurchargePreview
                        ? midtransSurchargePreview.totalChargedAmount
                        : cartTotal
                    )}
                  </span>
                </div>
                <button
                  type="submit"
                  form="storefront-checkout-form"
                  disabled={!payload.store.isOpen || isSubmittingOrder}
                  className="w-full py-3 rounded-xl text-sm font-bold text-white disabled:opacity-40"
                  style={{ backgroundColor: theme.accentHex }}
                >
                  {isSubmittingOrder
                    ? 'Memproses Pesanan...'
                    : payload.store.midtransAvailable && paymentMode === 'midtrans'
                      ? 'Lanjut Bayar via Midtrans'
                      : 'Buat Pesanan & Konfirmasi WhatsApp'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Buyer Local Order History Drawer */}
      {isHistoryOpen && canOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="bg-white w-full max-w-md h-full flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">Riwayat Pesanan Saya</h3>
                <p className="text-xs text-slate-500 truncate">
                  Tersimpan di perangkat ini · {payload.store.displayName}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {orderHistory.length > 0 && (
                  <button
                    type="button"
                    disabled={isRefreshingHistory}
                    onClick={() => void handleRefreshOrderHistory()}
                    className="px-2.5 py-1 rounded-lg border border-stone-200 text-xs font-semibold text-slate-700 hover:bg-stone-50 disabled:opacity-50"
                  >
                    {isRefreshingHistory ? 'Memuat...' : 'Segarkan'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsHistoryOpen(false)}
                  className="px-2.5 py-1 rounded-lg border border-stone-200 text-xs font-semibold text-slate-600 hover:bg-stone-50"
                >
                  Tutup
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3.5">
              {historyError && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                  {historyError}
                </div>
              )}

              {orderHistory.length === 0 ? (
                <div className="py-14 text-center space-y-2">
                  <p className="text-sm font-bold text-slate-800">Belum ada riwayat pesanan</p>
                  <p className="text-xs text-slate-500 leading-relaxed max-w-xs mx-auto">
                    Setelah Anda mengirim pesanan di toko ini, kode pesanan dan status terbarunya
                    akan otomatis tersimpan di sini agar mudah dipantau kembali.
                  </p>
                </div>
              ) : (
                orderHistory.map((entry) => {
                  const isPaidOrPos =
                    entry.paymentStatus === 'paid' ||
                    entry.orderStatus === 'converted_to_pos' ||
                    Boolean(entry.linkedPosOrderId);
                  const isMidtransPending =
                    entry.paymentMode === 'midtrans' &&
                    !isPaidOrPos &&
                    (entry.paymentStatus === 'pending' || entry.paymentStatus === 'unpaid');
                  const isCancelledOrFailed =
                    entry.orderStatus === 'cancelled' ||
                    entry.paymentStatus === 'cancelled' ||
                    entry.paymentStatus === 'expired' ||
                    entry.paymentStatus === 'failed';

                  const badgeInfo = isPaidOrPos
                    ? {
                        label: entry.linkedPosOrderId
                          ? `Masuk POS · ${entry.linkedPosOrderId}`
                          : 'Lunas · Masuk POS',
                        cls: 'border-emerald-200 bg-emerald-50 text-emerald-800',
                      }
                    : isCancelledOrFailed
                      ? {
                          label:
                            entry.paymentStatus === 'expired'
                              ? 'Pembayaran Kedaluwarsa'
                              : entry.paymentStatus === 'failed'
                                ? 'Pembayaran Gagal'
                                : 'Dibatalkan',
                          cls: 'border-rose-200 bg-rose-50 text-rose-700',
                        }
                      : isMidtransPending
                        ? {
                            label: 'Menunggu Bayar Midtrans',
                            cls: 'border-amber-200 bg-amber-50 text-amber-800',
                          }
                        : entry.orderStatus === 'confirmed'
                          ? {
                              label: 'Dikonfirmasi Toko',
                              cls: 'border-sky-200 bg-sky-50 text-sky-800',
                            }
                          : {
                              label: 'Menunggu Konfirmasi WA',
                              cls: 'border-slate-200 bg-slate-100 text-slate-700',
                            };

                  const entryWaHref = buildWhatsappDirectHref(
                    payload.store.whatsappNumber,
                    entry.whatsappText
                  );
                  const totalDisplay =
                    entry.payment?.totalChargedAmount || entry.estimatedTotal;

                  return (
                    <div
                      key={entry.orderCode}
                      className="rounded-xl border border-stone-200 bg-white p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold font-mono text-slate-900">
                            #{entry.orderCode}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {formatHistoryTimestamp(entry.createdAt)} · {entry.customerName}
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md border whitespace-nowrap ${badgeInfo.cls}`}
                        >
                          {badgeInfo.label}
                        </span>
                      </div>

                      {entry.posProductionStatus && (
                        <div className="rounded-lg bg-emerald-50/70 border border-emerald-200 px-2.5 py-1.5 text-[11px] text-emerald-900 flex items-center justify-between gap-2">
                          <span>Status Produksi POS</span>
                          <span className="font-bold">{entry.posProductionStatus}</span>
                        </div>
                      )}

                      <div className="text-xs text-slate-700 space-y-1 border-t border-stone-100 pt-2">
                        {entry.items.slice(0, 3).map((it, i) => (
                          <p key={i} className="truncate">
                            <span className="font-semibold">{it.qty}×</span>{' '}
                            {it.publicTitle || it.productName}
                            {it.itemDescription ? ` — ${it.itemDescription}` : ''}
                          </p>
                        ))}
                        {entry.items.length > 3 && (
                          <p className="text-[11px] text-slate-500">
                            +{entry.items.length - 3} item lainnya
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-xs pt-1 border-t border-stone-100">
                        <span className="text-slate-500">
                          {entry.paymentMode === 'midtrans' ? 'Total Tagihan' : 'Estimasi Total'}
                        </span>
                        <span className="font-extrabold text-slate-900 tabular-nums">
                          {formatRupiah(totalDisplay)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {isMidtransPending && entry.payment && (
                          <>
                            <button
                              type="button"
                              disabled={isOpeningSnap}
                              onClick={() => void handleOpenMidtransSnapPopup(entry)}
                              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-white disabled:opacity-50"
                              style={{ backgroundColor: theme.accentHex }}
                            >
                              Bayar Midtrans
                            </button>
                            <button
                              type="button"
                              disabled={syncingHistoryCode === entry.orderCode}
                              onClick={() => {
                                setSyncingHistoryCode(entry.orderCode);
                                void handleSyncSubmittedPayment(entry);
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                            >
                              {syncingHistoryCode === entry.orderCode
                                ? 'Memeriksa...'
                                : 'Cek Bayar'}
                            </button>
                          </>
                        )}

                        {entryWaHref &&
                          (waCooldownRemaining > 0 ? (
                            <button
                              type="button"
                              disabled
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600/50 text-[11px] font-semibold text-white cursor-not-allowed tabular-nums"
                            >
                              WA ({waCooldownRemaining} dtk)
                            </button>
                          ) : (
                            <a
                              href={entryWaHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={triggerWaCooldown}
                              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-white"
                              style={{ backgroundColor: '#16a34a' }}
                            >
                              Kirim WA
                            </a>
                          ))}

                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(entry.whatsappText);
                              setCopiedHistoryCode(entry.orderCode);
                              window.setTimeout(
                                () =>
                                  setCopiedHistoryCode((prev) =>
                                    prev === entry.orderCode ? null : prev
                                  ),
                                1800
                              );
                            } catch {
                              // Ignore clipboard failure
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-stone-200 text-[11px] font-semibold text-slate-700 hover:bg-stone-50"
                        >
                          {copiedHistoryCode === entry.orderCode ? 'Tersalin!' : 'Salin Pesanan'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRemoveHistoryItem(entry.orderCode)}
                          className="ml-auto text-[11px] font-medium text-slate-400 hover:text-rose-600"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Akun Member Online Store (Login 2-Langkah & Cek Data Member) */}
      {isAccountOpen && payload.store.customerAccountsEnabled && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 truncate">
                  {payload.customerSession?.authenticated
                    ? 'Akun Member'
                    : 'Akses Member Online Store'}
                </h3>
                <p className="text-xs text-slate-500 truncate">{payload.store.displayName}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsAccountOpen(false)}
                className="px-2.5 py-1 rounded-lg border border-stone-200 text-xs font-semibold text-slate-600 hover:bg-stone-50"
              >
                Tutup
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {accountFeedback && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium leading-relaxed ${
                    accountFeedback.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : accountFeedback.type === 'info'
                        ? 'border-sky-200 bg-sky-50 text-sky-900'
                        : 'border-rose-200 bg-rose-50 text-rose-700'
                  }`}
                >
                  {accountFeedback.text}
                </div>
              )}

              {payload.customerSession?.authenticated ? (
                /* Mode 1: Kartu Member Digital 2-Sisi (View-Only) & Riwayat Pesanan Terverifikasi */
                <div className="space-y-4">
                  <MemberCardView
                    tenantOrStoreName={payload.store.displayName}
                    branchName={payload.store.branchName}
                    logoUrl={payload.store.logoUrl || payload.store.fallbackLogoUrl || ''}
                    memberName={payload.customerSession.displayName}
                    memberPhone={
                      payload.customerSession.phoneDisplay ||
                      payload.customerSession.phoneNormalized
                    }
                    posLevel={payload.customerSession.effectivePriceLevel}
                    memberIdDisplay={
                      sessionEnteredMemberId && revealProfileMemberId
                        ? formatOnlineStoreMemberId(sessionEnteredMemberId, ' • ')
                        : payload.customerSession.memberIdMasked || '•••• • •••• • ••••'
                    }
                    joinedDateLabel={payload.customerSession.joinedDateLabel || '-'}
                    statusLabel="Aktif"
                    cardConfig={memberCardConfig}
                    storeSlug={payload.store.slug}
                    whatsappNumber={payload.store.whatsappNumber}
                    pickupAddress={payload.store.pickupAddress}
                    openHours={payload.store.openHours}
                    canToggleRevealId={Boolean(sessionEnteredMemberId)}
                    isIdRevealed={Boolean(sessionEnteredMemberId && revealProfileMemberId)}
                    onToggleRevealId={() => setRevealProfileMemberId((v) => !v)}
                    enableExport={false}
                  />

                  <div className="rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 text-slate-600">
                      <span className="font-semibold text-slate-800">
                        Tier {getOnlineStoreExclusiveTier(payload.customerSession.effectivePriceLevel).label}
                      </span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="font-mono text-slate-700 tabular-nums">
                        {payload.customerSession.phoneDisplay ||
                          payload.customerSession.phoneNormalized}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isAccountBusy}
                      onClick={() => void handleAccountLogout()}
                      className="px-3 py-1 rounded-lg border border-stone-300 bg-white text-[11px] font-semibold text-slate-700 hover:bg-stone-100 disabled:opacity-50"
                    >
                      Keluar Akun
                    </button>
                  </div>

                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3.5 py-2.5 text-xs text-emerald-950 leading-relaxed">
                    Hak akses member aktif: seluruh harga katalog &amp; pemesanan online sudah
                    otomatis menyesuaikan tier{' '}
                    <strong>
                      {getOnlineStoreExclusiveTier(payload.customerSession.effectivePriceLevel).label}
                    </strong>{' '}
                    Anda.
                  </div>

                  {/* Riwayat Pesanan Akun (Server-Side Least Privilege) */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                        Riwayat Pesanan Akun Saya
                      </h4>
                      <button
                        type="button"
                        disabled={isLoadingAccountOrders}
                        onClick={() => void loadAccountOrders()}
                        className="text-xs font-semibold text-slate-600 hover:text-slate-900 disabled:opacity-50"
                      >
                        {isLoadingAccountOrders ? 'Memuat...' : 'Segarkan'}
                      </button>
                    </div>

                    {accountOrdersError && (
                      <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                        {accountOrdersError}
                      </p>
                    )}

                    {isLoadingAccountOrders && accountOrders.length === 0 ? (
                      <p className="text-xs text-slate-500 py-6 text-center">
                        Memuat pesanan akun Anda...
                      </p>
                    ) : accountOrders.length === 0 ? (
                      <div className="rounded-xl border border-stone-200 bg-stone-50 p-5 text-center text-xs text-slate-500">
                        Belum ada pesanan tercatat untuk akun ini.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {accountOrders.map((ord) => (
                          <div
                            key={ord.orderCode}
                            className="rounded-xl border border-stone-200 bg-white p-3.5 space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-xs font-extrabold text-slate-900">
                                  #{ord.orderCode}
                                </span>
                                {ord.linkedPosOrderId && (
                                  <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                                    Nota #{ord.linkedPosOrderId}
                                  </span>
                                )}
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-stone-100 text-slate-700">
                                  {getOnlineStoreExclusiveTier(ord.appliedPriceLevel).label}
                                </span>
                              </div>
                              <span className="text-[11px] text-slate-500">
                                {formatHistoryTimestamp(ord.createdAt)}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                                {ord.posProductionStatus ||
                                  (ord.status === 'converted_to_pos'
                                    ? 'Masuk Produksi'
                                    : ord.status === 'confirmed'
                                      ? 'Dikonfirmasi'
                                      : ord.status === 'cancelled'
                                        ? 'Dibatalkan'
                                        : 'Menunggu Konfirmasi')}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded font-semibold ${
                                  ord.paymentStatus === 'paid' ||
                                  ord.posPaymentStatus === 'Lunas'
                                    ? 'bg-emerald-50 text-emerald-800'
                                    : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {ord.posPaymentStatus ||
                                  (ord.paymentStatus === 'paid'
                                    ? 'Lunas'
                                    : ord.paymentMode === 'midtrans'
                                      ? 'Menunggu Pembayaran'
                                      : 'Konfirmasi WA')}
                              </span>
                              {ord.deliveryDate && (
                                <span className="text-slate-500">
                                  Estimasi selesai: {ord.deliveryDate}
                                </span>
                              )}
                            </div>

                            <div className="border-t border-stone-100 pt-2 space-y-1">
                              {ord.items.map((it, idx) => (
                                <div
                                  key={`${ord.orderCode}-${idx}`}
                                  className="flex items-start justify-between gap-2 text-xs text-slate-700"
                                >
                                  <span className="min-w-0">
                                    <span className="font-semibold">
                                      {it.publicTitle || it.productName}
                                    </span>
                                    {' × '}
                                    {it.qty}
                                    {it.isAreaBased && it.lengthCm && it.widthCm
                                      ? ` (${it.lengthCm}×${it.widthCm} cm)`
                                      : ''}
                                  </span>
                                  <span className="font-semibold tabular-nums shrink-0">
                                    {formatRupiah(it.lineSubtotal)}
                                  </span>
                                </div>
                              ))}
                            </div>

                            <div className="border-t border-stone-100 pt-2 flex items-center justify-between text-xs">
                              <span className="text-slate-500">
                                Total
                                {ord.customerFeeAmount > 0
                                  ? ` (termasuk biaya layanan ${formatRupiah(
                                      ord.customerFeeAmount
                                    )})`
                                  : ''}
                              </span>
                              <span className="font-extrabold text-slate-900 tabular-nums">
                                {formatRupiah(ord.totalChargedAmount || ord.estimatedTotal)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Mode 2: Guest — Hanya 2 Opsi: Login & Cek Data Member */
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-stone-100 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAccountTab('login');
                        setAccountFeedback(null);
                      }}
                      className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                        accountTab === 'login'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Login Member
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountTab('member-check');
                        setAccountFeedback(null);
                      }}
                      className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                        accountTab === 'member-check'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Cek Data Member
                    </button>
                  </div>

                  {accountTab === 'login' ? (
                    <div className="space-y-3.5">
                      <div className="rounded-xl border border-stone-200 bg-stone-50/90 p-3.5 text-xs text-slate-700 leading-relaxed space-y-1.5">
                        <p className="font-semibold text-slate-900">
                          Selamat datang di Layanan Member {payload.store.displayName}
                        </p>
                        <p className="text-slate-600">
                          Masuk dengan Nomor HP &amp; Nomor ID untuk menikmati harga khusus member
                          serta pemesanan online. Sudah pernah bertransaksi di toko kami? Periksa
                          status Anda di{' '}
                          <button
                            type="button"
                            onClick={() => {
                              setAccountTab('member-check');
                              setAccountFeedback(null);
                              setIsLoginLocked(false);
                            }}
                            className="font-bold underline text-slate-900"
                          >
                            Cek Data Member
                          </button>{' '}
                          lalu hubungi Admin untuk aktivasi <strong>Nomor ID</strong>.
                        </p>
                      </div>

                      {!loginLookupResult ? (
                        /* Langkah 1: Input Nomor HP / WhatsApp */
                        <form onSubmit={handleAccountLoginLookup} className="space-y-3">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Langkah 1 · Nomor HP / WhatsApp Terdaftar
                            </label>
                            <input
                              type="tel"
                              required
                              value={loginPhone}
                              onChange={(e) => setLoginPhone(e.target.value)}
                              placeholder="Contoh: 081234567890"
                              className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm"
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={isAccountBusy}
                            className="w-full py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-50"
                            style={{ backgroundColor: theme.accentHex }}
                          >
                            {isAccountBusy ? 'Memeriksa Nomor...' : 'Lanjutkan'}
                          </button>
                        </form>
                      ) : (
                        /* Langkah 2: Konfirmasi Nama Tersamar & Input Nomor ID */
                        <form onSubmit={handleAccountLogin} className="space-y-3.5">
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 text-xs text-emerald-950 leading-relaxed space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                                Langkah 2 · Konfirmasi Akun
                              </span>
                              <button
                                type="button"
                                disabled={isAccountBusy}
                                onClick={() => {
                                  setLoginLookupResult(null);
                                  setLoginMemberId('');
                                  setAccountFeedback(null);
                                  setIsLoginLocked(false);
                                }}
                                className="text-[11px] font-bold text-emerald-800 underline hover:text-emerald-950"
                              >
                                Ganti Nomor
                              </button>
                            </div>
                            <p>
                              {loginLookupResult.confirmationMessage ||
                                `Akun terdaftar di nomor ${loginLookupResult.maskedPhone} atas nama ${loginLookupResult.maskedName}. Masukkan 12 digit Nomor ID Anda di bawah, atau klik Ganti Nomor jika nama tidak sesuai.`}
                            </p>
                          </div>

                          {isLoginLocked && (
                            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 leading-relaxed space-y-2">
                              <p className="font-bold text-amber-900">
                                Akun Terkunci Sementara (30 Menit)
                              </p>
                              <p className="text-amber-900/90">
                                Demi melindungi akses member Anda, login ditangguhkan sementara
                                setelah beberapa kali percobaan Nomor ID salah. Anda dapat mencoba
                                lagi setelah 30 menit atau hubungi Admin untuk{' '}
                                <strong>Buka Kunci / Reset Nomor ID</strong>.
                              </p>
                              {storeAdminUnlockWaHref && (
                                <a
                                  href={storeAdminUnlockWaHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center justify-center w-full py-2 rounded-lg bg-amber-700 text-white text-xs font-bold hover:bg-amber-800"
                                >
                                  Hubungi Admin WA (Buka Kunci / Reset ID)
                                </a>
                              )}
                            </div>
                          )}

                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-xs font-semibold text-slate-700">
                                Nomor ID Member (12 Digit)
                              </label>
                              <span className="text-[11px] text-slate-500 tabular-nums">
                                {loginMemberId.length}/12 digit
                              </span>
                            </div>
                            <div className="relative">
                              <input
                                type={showMemberIdInput ? 'text' : 'password'}
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                required
                                maxLength={24}
                                value={
                                  showMemberIdInput
                                    ? formatOnlineStoreMemberId(loginMemberId, ' ')
                                    : loginMemberId
                                }
                                onChange={(e) =>
                                  setLoginMemberId(e.target.value.replace(/[^0-9]/g, '').slice(0, 12))
                                }
                                placeholder="1234 2025 0012"
                                className="w-full rounded-lg border border-stone-300 px-3 py-2.5 pr-20 text-sm font-mono tracking-wider tabular-nums"
                              />
                              <button
                                type="button"
                                onClick={() => setShowMemberIdInput((v) => !v)}
                                className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900"
                              >
                                {showMemberIdInput ? 'Sembunyi' : 'Lihat'}
                              </button>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-1">
                              Bisa langsung ditempel (paste) dari pesan WhatsApp Admin, termasuk jika
                              ada spasi.
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isAccountBusy}
                              onClick={() => {
                                setLoginLookupResult(null);
                                setLoginMemberId('');
                                setAccountFeedback(null);
                                setIsLoginLocked(false);
                              }}
                              className="px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-xs font-semibold text-slate-700 hover:bg-stone-50 whitespace-nowrap"
                            >
                              Ganti Nomor
                            </button>
                            <button
                              type="submit"
                              disabled={isAccountBusy || loginMemberId.trim().length < 6}
                              className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-50"
                              style={{ backgroundColor: theme.accentHex }}
                            >
                              {isAccountBusy ? 'Memverifikasi...' : 'Masuk Member'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  ) : (
                    /* Tab 2: Cek Data Member (Kartu Verifikasi Read-Only Tersamar) */
                    <div className="space-y-3.5">
                      <form onSubmit={handleMemberCheckSubmit} className="space-y-3">
                        <p className="text-xs text-slate-600 leading-relaxed">
                          Masukkan Nomor HP / WhatsApp yang biasa Anda gunakan saat transaksi di{' '}
                          <strong>{payload.store.displayName}</strong> untuk mengecek status
                          keanggotaan Anda.
                        </p>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Nomor HP / WhatsApp
                          </label>
                          <input
                            type="tel"
                            required
                            value={memberCheckPhone}
                            onChange={(e) => setMemberCheckPhone(e.target.value)}
                            placeholder="Contoh: 081234567890"
                            className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={isAccountBusy}
                          className="w-full py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-50"
                          style={{ backgroundColor: theme.accentHex }}
                        >
                          {isAccountBusy ? 'Mencari Data...' : 'Cek Data Member'}
                        </button>
                      </form>

                      {memberCheckResult && (
                        memberCheckResult.found ? (
                          <div className="rounded-2xl border border-emerald-200 bg-white overflow-hidden shadow-xs">
                            <div className="bg-emerald-50/80 border-b border-emerald-200/80 px-4 py-3 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">
                                  Kartu Verifikasi Member
                                </p>
                                <p className="text-xs font-bold text-slate-900 truncate">
                                  {payload.store.displayName}
                                </p>
                              </div>
                              <span className="text-[11px] font-bold text-emerald-800 whitespace-nowrap">
                                Terdaftar
                              </span>
                            </div>

                            <div className="p-4 space-y-3">
                              <div className="divide-y divide-stone-100 text-xs">
                                <div className="py-2 flex items-center justify-between gap-3">
                                  <span className="text-slate-500">Nama Terdaftar</span>
                                  <span className="font-bold text-slate-900 text-right">
                                    {memberCheckResult.maskedName || '-'}
                                  </span>
                                </div>
                                <div className="py-2 flex items-center justify-between gap-3">
                                  <span className="text-slate-500">Nomor Terdaftar</span>
                                  <span className="font-mono font-bold text-slate-900 tabular-nums text-right">
                                    {memberCheckResult.maskedPhone || '-'}
                                  </span>
                                </div>
                                <div className="py-2 flex items-center justify-between gap-3">
                                  <span className="text-slate-500">Bergabung sejak</span>
                                  <span className="font-semibold text-slate-900 tabular-nums text-right">
                                    {memberCheckResult.joinedDateLabel || '-'}
                                  </span>
                                </div>
                              </div>

                              <p className="rounded-lg bg-stone-50 border border-stone-200/80 px-3 py-2 text-xs text-slate-700 leading-relaxed">
                                {memberCheckResult.notice ||
                                  'Data Anda tercatat di sistem toko. Hubungi Admin kami untuk memperoleh Nomor ID dan mulai memesan online.'}
                              </p>

                              <div className="flex flex-col gap-2">
                                {memberCheckResult.hasOnlineAccess && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLoginPhone(memberCheckPhone);
                                      setAccountTab('login');
                                      setLoginLookupResult(null);
                                      setAccountFeedback(null);
                                    }}
                                    className="w-full py-2.5 rounded-lg text-white text-xs font-bold"
                                    style={{ backgroundColor: theme.accentHex }}
                                  >
                                    Sudah Punya Nomor ID? Lanjut Login →
                                  </button>
                                )}
                                {storeAdminWaHref && (
                                  <a
                                    href={storeAdminWaHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`inline-flex items-center justify-center w-full py-2 rounded-lg text-xs font-bold ${
                                      memberCheckResult.hasOnlineAccess
                                        ? 'border border-stone-300 bg-white text-slate-700 hover:bg-stone-50'
                                        : 'bg-emerald-600 text-white hover:bg-emerald-700'
                                    }`}
                                  >
                                    Hubungi Admin via WhatsApp
                                  </a>
                                )}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 space-y-2.5 text-xs text-slate-700">
                            <p className="font-bold text-slate-900">Data Member Belum Ditemukan</p>
                            <p className="leading-relaxed text-slate-600">
                              {memberCheckResult.notice ||
                                'Nomor ini belum terdaftar dalam data member toko kami. Hubungi Admin untuk pendaftaran member & aktivasi pemesanan online.'}
                            </p>
                            {storeAdminWaHref && (
                              <a
                                href={storeAdminWaHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center w-full py-2 rounded-lg border border-stone-300 bg-white text-xs font-bold text-slate-800 hover:bg-stone-100"
                              >
                                Hubungi Admin via WhatsApp
                              </a>
                            )}
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default PublicOnlineStoreApp;
