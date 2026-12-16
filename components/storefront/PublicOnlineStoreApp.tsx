import React, { Suspense, useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../../supabaseClient';
import {
  ONLINE_STORE_THEME_PRESET_MAP,
  computeStorefrontItemEstimate,
  formatOnlineStoreOrderForWhatsapp,
  normalizeOnlineStoreThemePreset,
  type OnlineStoreOrderItemSnapshot,
  type OnlineStoreTemplateCode,
  type PublicStorefrontPayload,
  type PublicStorefrontProduct,
} from '../../shared/onlineStoreTypes';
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
}

const PublicOnlineStoreApp: React.FC = () => {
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
  const [modalItemNote, setModalItemNote] = useState<string>('');

  // Cart & Checkout drawer state (isolated per slug in localStorage)
  const cartStorageKey = slug ? `nala_store_cart_v1:${slug}` : '';
  const [cart, setCart] = useState<StorefrontCartItem[]>(() => {
    if (!cartStorageKey || typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(cartStorageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [toastText, setToastText] = useState<string | null>(null);

  // Checkout form state
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [designLink, setDesignLink] = useState('');
  const [generalNote, setGeneralNote] = useState('');
  const [honeypotWebsite, setHoneypotWebsite] = useState('');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [submittedOrder, setSubmittedOrder] = useState<SubmittedOrderResult | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Persist cart per slug
  useEffect(() => {
    if (!cartStorageKey || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(cartStorageKey, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart, cartStorageKey]);

  // Fetch public storefront payload
  useEffect(() => {
    if (!slug) {
      setIsLoading(false);
      setUnavailableMessage('Alamat toko online tidak ditemukan.');
      return;
    }

    let cancelled = false;
    const run = async () => {
      setIsLoading(true);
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
        const res = await fetch(url, { headers });
        const data = await res.json().catch(() => ({}));

        if (cancelled) return;
        if (!res.ok || !data?.ok || !data.store) {
          setUnavailableMessage(
            'Toko online tidak ditemukan atau sedang tidak aktif.'
          );
          setPayload(null);
          return;
        }

        const loaded: PublicStorefrontPayload = {
          store: data.store,
          categories: Array.isArray(data.categories) ? data.categories : [],
          products: Array.isArray(data.products) ? data.products : [],
          finishings: Array.isArray(data.finishings) ? data.finishings : [],
        };
        setPayload(loaded);
        if (!loaded.store.allowPickup && loaded.store.allowDelivery) {
          setDeliveryMethod('delivery');
        } else {
          setDeliveryMethod('pickup');
        }

        if (typeof document !== 'undefined') {
          document.title = `${loaded.store.displayName} — Katalog Online`;
        }
      } catch {
        if (!cancelled) {
          setUnavailableMessage('Gagal memuat katalog toko. Periksa koneksi internet Anda.');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [slug, isPreview]);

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
    setModalQty(Math.max(1, product.minQty || 1));
    setModalLengthCm('100');
    setModalWidthCm('100');
    setModalFinishingId(null);
    setModalItemNote('');
  }, []);

  const handleQuickAddProduct = useCallback(
    (product: PublicStorefrontProduct) => {
      const qtyToAdd = Math.max(1, product.minQty || 1);
      const cartKey = `${product.productId}::std::none`;
      setCart((prev) => {
        const existing = prev.find((it) => it.cartKey === cartKey);
        if (existing) {
          const nextQty = existing.qty + 1;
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
            productId: product.productId,
            title: product.title,
            originalName: product.originalName,
            category: product.category,
            unitType: product.unitType,
            isAreaBased: product.isAreaBased,
            unitPrice: product.unitPrice,
            qty: qtyToAdd,
            minQty: Math.max(1, product.minQty || 1),
            lengthCm: product.isAreaBased ? 100 : null,
            widthCm: product.isAreaBased ? 100 : null,
            finishingId: null,
            finishingName: 'Tanpa Finishing',
            finishingPrice: 0,
            itemNote: '',
            lineSubtotal: computeStorefrontItemEstimate({
              unitPrice: product.unitPrice,
              isAreaBased: product.isAreaBased,
              qty: qtyToAdd,
              lengthCm: product.isAreaBased ? 100 : null,
              widthCm: product.isAreaBased ? 100 : null,
              finishingPrice: 0,
            }),
          },
        ];
      });
      showToast(`${product.title} ditambahkan ke keranjang`);
    },
    [showToast]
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
    const cartKey = `${activeProduct.productId}::${lenCm ?? 's'}x${widCm ?? 's'}::${finId ?? 'none'}::${cleanNote}`;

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

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payload || cart.length === 0 || isSubmittingOrder) return;

    setCheckoutError(null);
    if (!customerName.trim() || customerName.trim().length < 2) {
      setCheckoutError('Nama pemesan wajib diisi (minimal 2 karakter).');
      return;
    }
    const cleanDigits = customerPhone.replace(/[^0-9]/g, '');
    if (cleanDigits.length < 9 || cleanDigits.length > 15) {
      setCheckoutError('Masukkan nomor WhatsApp yang valid (9–15 digit).');
      return;
    }
    if (deliveryMethod === 'delivery' && deliveryAddress.trim().length < 5) {
      setCheckoutError('Alamat pengiriman wajib diisi untuk pengiriman kurir.');
      return;
    }
    if (designLink.trim() && !designLink.trim().startsWith('https://')) {
      setCheckoutError('Link file desain harus diawali https:// (mis. Google Drive / Canva).');
      return;
    }

    setIsSubmittingOrder(true);
    try {
      const res = await fetch(`/api/public/store/${encodeURIComponent(payload.store.slug)}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          deliveryMethod,
          deliveryAddress: deliveryMethod === 'delivery' ? deliveryAddress.trim() : '',
          designLink: designLink.trim(),
          generalNote: generalNote.trim(),
          website: honeypotWebsite,
          items: cart.map((item) => ({
            productId: item.productId,
            qty: item.qty,
            lengthCm: item.lengthCm,
            widthCm: item.widthCm,
            finishingId: item.finishingId,
            itemNote: item.itemNote,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data.order) {
        setCheckoutError(data?.error || 'Gagal mengirim pesanan. Silakan coba lagi.');
        return;
      }

      const serverItems: OnlineStoreOrderItemSnapshot[] = Array.isArray(data.order.items)
        ? data.order.items
        : [];
      const whatsappText = formatOnlineStoreOrderForWhatsapp({
        storeName: payload.store.displayName,
        orderCode: data.order.orderCode,
        customerName: data.order.customerName,
        customerPhone: data.order.customerPhone,
        deliveryMethod: data.order.deliveryMethod,
        deliveryAddress: data.order.deliveryAddress,
        designLink: data.order.designLink,
        generalNote: data.order.generalNote,
        items: serverItems,
        estimatedTotal: Number(data.order.estimatedTotal || 0),
      });

      setSubmittedOrder({
        orderCode: data.order.orderCode,
        estimatedTotal: Number(data.order.estimatedTotal || 0),
        customerName: data.order.customerName,
        customerPhone: data.order.customerPhone,
        deliveryMethod: data.order.deliveryMethod,
        deliveryAddress: data.order.deliveryAddress,
        designLink: data.order.designLink,
        generalNote: data.order.generalNote,
        items: serverItems,
        whatsappText,
      });
      setCart([]);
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
          isPreviewMode={isPreview}
          onOpenProduct={handleOpenProduct}
          onQuickAddProduct={handleQuickAddProduct}
          onOpenCart={() => {
            setCheckoutError(null);
            setIsCartOpen(true);
          }}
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
              {activeProduct.imageUrl && (
                <div className="aspect-[16/9] rounded-xl overflow-hidden bg-stone-100 border border-stone-200">
                  <img
                    src={activeProduct.imageUrl}
                    alt={activeProduct.title}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div>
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
                        Math.max(activeProduct.minQty || 1, Math.floor(Number(e.target.value) || 1))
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
                  Catatan Item (Opsional)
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
            </form>
          </div>
        </div>
      )}

      {/* Cart & Checkout Slide-Over Drawer */}
      {isCartOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="bg-white w-full max-w-md h-full flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {submittedOrder ? 'Pesanan Berhasil Dikirim' : 'Keranjang & Checkout'}
                </h3>
                <p className="text-xs text-slate-500">{payload.store.displayName}</p>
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
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-1.5">
                    <p className="text-xs font-semibold text-emerald-800 uppercase tracking-wider">
                      Kode Referensi Pesanan
                    </p>
                    <p className="text-xl font-extrabold font-mono text-emerald-950">
                      #{submittedOrder.orderCode}
                    </p>
                    <p className="text-xs text-emerald-900 leading-relaxed">
                      Pesanan Anda sudah masuk ke sistem kasir{' '}
                      <strong>{payload.store.displayName}</strong>. Silakan lanjutkan konfirmasi
                      via WhatsApp agar segera diproses.
                    </p>
                  </div>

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
                    <div className="pt-2 border-t border-stone-100 space-y-1">
                      {submittedOrder.items.map((item, idx) => (
                        <div key={idx} className="flex justify-between gap-2">
                          <span className="text-slate-700">
                            {item.qty}× {item.publicTitle || item.productName}
                            {item.isAreaBased && item.lengthCm && item.widthCm
                              ? ` (${item.lengthCm}×${item.widthCm} cm)`
                              : ''}
                          </span>
                          <span className="font-semibold tabular-nums">
                            {formatRupiah(item.lineSubtotal)}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="pt-2 border-t border-stone-200 flex justify-between text-sm font-bold text-slate-900">
                      <span>Estimasi Total</span>
                      <span className="tabular-nums">
                        {formatRupiah(submittedOrder.estimatedTotal)}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {waConfirmHref && (
                      <a
                        href={waConfirmHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full inline-flex items-center justify-center px-4 py-3 rounded-xl text-sm font-bold text-white"
                        style={{ backgroundColor: '#16a34a' }}
                      >
                        Konfirmasi Pesanan via WhatsApp
                      </a>
                    )}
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
                      {copiedSummary ? 'Ringkasan Pesanan Tersalin!' : 'Salin Ringkasan Pesanan'}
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
                          <div className="min-w-0">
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
                        maxLength={24}
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="Contoh: 081234567890"
                        className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                      />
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
                  <span className="text-slate-600">Estimasi Total ({cartCount} item)</span>
                  <span className="text-lg font-extrabold text-slate-900 tabular-nums">
                    {formatRupiah(cartTotal)}
                  </span>
                </div>
                <button
                  type="submit"
                  form="storefront-checkout-form"
                  disabled={!payload.store.isOpen || isSubmittingOrder}
                  className="w-full py-3 rounded-xl text-sm font-bold text-white disabled:opacity-40"
                  style={{ backgroundColor: theme.accentHex }}
                >
                  {isSubmittingOrder ? 'Mengirim Pesanan...' : 'Kirim Pesanan'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default PublicOnlineStoreApp;
