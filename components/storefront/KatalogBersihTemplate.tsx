import React, { useState } from 'react';
import {
  buildWhatsappDirectHref,
  formatRupiah,
  formatUnitShort,
  type StorefrontTemplateProps,
} from './storefrontTypes';
import { getPlatformOrderDomain } from '../../shared/platformDomainConfig';
import { getOnlineStoreExclusiveTier } from '../../shared/onlineStoreTypes';

const KatalogBersihTemplate: React.FC<StorefrontTemplateProps> = ({
  payload,
  theme,
  categories,
  selectedCategory,
  onSelectCategory,
  searchQuery,
  onSearchQueryChange,
  filteredProducts,
  cartCount,
  cartTotal,
  historyCount,
  isPreviewMode,
  onOpenProduct,
  onQuickAddProduct,
  onOpenCart,
  onOpenHistory,
  canOrder = true,
  customerAccountsEnabled = false,
  customerSession = null,
  onOpenAccount,
}) => {
  const { store } = payload;
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});
  const waHref = buildWhatsappDirectHref(
    store.whatsappNumber,
    `Halo ${store.displayName}, saya ingin bertanya mengenai layanan cetak.`
  );

  return (
    <div className="min-h-screen bg-stone-50 text-slate-900 pb-24 md:pb-12">
      {/* Preview / Closed Bar */}
      {isPreviewMode && (
        <div className="bg-slate-900 text-white text-xs text-center py-2 px-4">
          Mode Pratinjau Pemilik · Tampilan publik untuk{' '}
          <span className="font-mono text-slate-300">{getPlatformOrderDomain()}/{store.slug}</span>
        </div>
      )}

      {!store.isOpen && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 text-xs text-center py-2.5 px-4">
          <strong>Toko Sedang Tutup Sementara:</strong>{' '}
          {store.closedMessage || 'Silakan hubungi WhatsApp kami untuk jadwal produksi berikutnya.'}
        </div>
      )}

      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-stone-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Zone 1: Brand */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg border border-stone-200 bg-stone-50 overflow-hidden flex items-center justify-center flex-shrink-0">
              {store.logoUrl ? (
                <img
                  src={store.logoUrl}
                  alt={store.displayName}
                  className="w-full h-full object-contain"
                />
              ) : (
                <span
                  className="text-sm font-bold"
                  style={{ color: theme.accentHex }}
                >
                  {(store.displayName || 'T').slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate leading-tight">
                {store.displayName}
              </h1>
              <p className="text-[11px] text-slate-500 truncate">
                {store.isOpen ? 'Buka' : 'Tutup'}
                {store.openHours ? ` · ${store.openHours}` : ''}
              </p>
            </div>
          </div>

          {/* Zone 2: Desktop Search */}
          <div className="hidden md:block flex-1 max-w-md">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Cari produk, bahan, atau layanan cetak..."
              className="w-full rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-slate-400 focus:outline-none"
            />
          </div>

          {/* Zone 3: WA, Account, and Member-Only Actions */}
          <div className="flex items-center gap-2 flex-shrink-0">
            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center px-2.5 sm:px-3 py-2 rounded-lg border border-stone-200 bg-white text-xs font-semibold text-slate-700 hover:bg-stone-50 whitespace-nowrap"
              >
                <span className="sm:hidden">WA</span>
                <span className="hidden sm:inline">WhatsApp</span>
              </a>
            )}
            {customerAccountsEnabled && onOpenAccount && (
              <button
                type="button"
                onClick={onOpenAccount}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg border text-xs font-semibold whitespace-nowrap ${
                  customerSession?.authenticated
                    ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900 hover:bg-emerald-100/80'
                    : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
                }`}
              >
                <span className="max-w-[84px] truncate">
                  {customerSession?.authenticated
                    ? customerSession.displayName.split(' ')[0] || 'Member'
                    : 'Akun'}
                </span>
                {customerSession?.authenticated && (
                  <span className="hidden sm:inline text-[11px] font-medium text-emerald-700">
                    · Member · {getOnlineStoreExclusiveTier(customerSession.effectivePriceLevel).label}
                  </span>
                )}
              </button>
            )}
            {canOrder && (
              <>
                <button
                  type="button"
                  onClick={onOpenHistory}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg border border-stone-200 bg-white text-xs font-semibold text-slate-700 hover:bg-stone-50 whitespace-nowrap"
                >
                  <span>Riwayat</span>
                  {historyCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-stone-100 text-[11px] font-bold text-slate-800 tabular-nums">
                      {historyCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onOpenCart}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold text-white whitespace-nowrap transition-opacity hover:opacity-95"
                  style={{ backgroundColor: theme.accentHex }}
                >
                  <span>Keranjang</span>
                  <span className="px-1.5 py-0.5 rounded bg-white/20 text-xs font-bold tabular-nums">
                    {cartCount}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 space-y-6">
        {/* Compact Hero Banner (16:9 / clean editorial header) */}
        <section className="rounded-2xl overflow-hidden border border-stone-200 bg-white">
          {store.bannerUrl ? (
            <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] items-stretch">
              <div className="p-6 sm:p-8 flex flex-col justify-center space-y-2.5">
                <p
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: theme.accentHex }}
                >
                  Katalog Resmi{store.branchName ? ` · ${store.branchName}` : ''}
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-tight">
                  {store.displayName}
                </h2>
                {store.tagline && (
                  <p className="text-sm text-slate-600 leading-relaxed max-w-lg">
                    {store.tagline}
                  </p>
                )}
                <p className="text-xs text-slate-500 pt-1">
                  {store.allowPickup && store.allowDelivery
                    ? 'Ambil di Workshop · Kirim Kurir'
                    : store.allowDelivery
                      ? 'Pengiriman Kurir'
                      : 'Ambil di Workshop'}
                  {store.pickupAddress ? ` · ${store.pickupAddress}` : ''}
                </p>
              </div>
              <div className="aspect-[16/9] md:aspect-auto bg-stone-100">
                <img
                  src={store.bannerUrl}
                  alt={store.displayName}
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          ) : (
            <div className="p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1.5">
                <p
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: theme.accentHex }}
                >
                  Katalog Resmi{store.branchName ? ` · ${store.branchName}` : ''}
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                  {store.displayName}
                </h2>
                {store.tagline && (
                  <p className="text-sm text-slate-600 max-w-2xl">{store.tagline}</p>
                )}
              </div>
              {store.pickupAddress && (
                <div className="text-xs text-slate-500 sm:text-right max-w-xs">
                  <p className="font-semibold text-slate-700">Lokasi Workshop</p>
                  <p className="mt-0.5">{store.pickupAddress}</p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Member Identity Bar or Guest Read-Only Value Notice */}
        {customerAccountsEnabled && customerSession?.authenticated && (
          <section className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-emerald-950 min-w-0">
              <span className="font-semibold">
                Member · {getOnlineStoreExclusiveTier(customerSession.effectivePriceLevel).label}
              </span>
              <span className="text-emerald-700/60">·</span>
              <span className="text-emerald-900/80 truncate">
                {store.branchName || store.displayName}
              </span>
              {customerSession.memberIdMasked && (
                <>
                  <span className="hidden sm:inline text-emerald-700/60">·</span>
                  <span className="hidden sm:inline font-mono text-[11px] text-emerald-800 tabular-nums">
                    ID {customerSession.memberIdMasked}
                  </span>
                </>
              )}
            </div>
            {onOpenAccount && (
              <button
                type="button"
                onClick={onOpenAccount}
                className="font-semibold text-emerald-800 hover:text-emerald-950 whitespace-nowrap"
              >
                Kartu Member →
              </button>
            )}
          </section>
        )}

        {customerAccountsEnabled && !customerSession?.authenticated && (
          <section className="rounded-xl border border-stone-200 bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className="text-slate-600 leading-relaxed">
              Harga yang tampil adalah harga umum. Masuk sebagai Member untuk akses harga khusus &amp; pemesanan online.
            </p>
            {onOpenAccount && (
              <button
                type="button"
                onClick={onOpenAccount}
                className="font-semibold whitespace-nowrap hover:underline"
                style={{ color: theme.accentHex }}
              >
                Masuk Member →
              </button>
            )}
          </section>
        )}

        {/* Mobile Search + Category Filter Bar */}
        <section className="space-y-3">
          <div className="md:hidden">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Cari produk atau layanan..."
              className="w-full rounded-lg border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {['Semua', ...categories].map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onSelectCategory(cat)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap transition-colors ${
                    active
                      ? 'text-white border-transparent'
                      : 'bg-white text-slate-700 border-stone-200 hover:border-stone-300'
                  }`}
                  style={active ? { backgroundColor: theme.accentHex } : undefined}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </section>

        {/* Product Grid */}
        {filteredProducts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white py-14 px-6 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-800">
              Produk tidak ditemukan
            </p>
            <p className="text-xs text-slate-500">
              Coba kata kunci lain atau pilih kategori "Semua".
            </p>
          </div>
        ) : (
          <section className="grid grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
            {filteredProducts.map((product) => {
              const needsSpec = product.isAreaBased && product.allowCustomSize;
              const hasMemberDiscount = Boolean(
                customerSession?.authenticated &&
                  typeof product.regularPrice === 'number' &&
                  product.regularPrice > product.unitPrice
              );
              return (
                <article
                  key={product.productId}
                  className="group rounded-xl border border-stone-200 bg-white overflow-hidden flex flex-col justify-between hover:border-stone-300 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="text-left focus:outline-none"
                  >
                    <div className="aspect-[4/3] bg-stone-100 overflow-hidden relative">
                      {product.imageUrl && !failedImages[product.productId] ? (
                        <img
                          src={product.imageUrl}
                          alt={product.title}
                          loading="lazy"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [product.productId]: true }))
                          }
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-stone-100 to-stone-200/70">
                          <span
                            className="text-xs font-semibold uppercase tracking-wider opacity-80"
                            style={{ color: theme.accentHex }}
                          >
                            {product.category}
                          </span>
                          <span className="text-sm font-bold text-slate-700 mt-1 line-clamp-2">
                            {product.title}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-3.5 sm:p-4 space-y-1.5">
                      <p className="text-[11px] text-slate-500 truncate">
                        {product.category}
                        {product.minQty > 1 ? ` · Min. ${product.minQty}` : ''}
                      </p>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-snug line-clamp-2">
                        {product.title}
                      </h3>
                      {product.description && (
                        <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                          {product.description}
                        </p>
                      )}
                    </div>
                  </button>

                  <div className="px-3.5 sm:px-4 pb-3.5 sm:pb-4 pt-1 flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      {hasMemberDiscount && typeof product.regularPrice === 'number' && (
                        <div className="flex flex-wrap items-center gap-x-1.5 leading-tight mb-0.5">
                          <span className="text-[10px] sm:text-[11px] text-slate-400 line-through tabular-nums">
                            {formatRupiah(product.regularPrice)}
                          </span>
                          <span className="text-[10px] font-semibold text-emerald-700">
                            Harga Member Anda
                          </span>
                        </div>
                      )}
                      <p className="text-sm sm:text-base font-bold text-slate-900 tabular-nums leading-tight">
                        {formatRupiah(product.unitPrice)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatUnitShort(product.unitType, product.isAreaBased)}
                      </p>
                    </div>
                    {canOrder && (
                      <button
                        type="button"
                        disabled={!store.isOpen}
                        onClick={() => onOpenProduct(product)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white whitespace-nowrap disabled:opacity-40 transition-opacity hover:opacity-95"
                        style={{ backgroundColor: theme.accentHex }}
                      >
                        {needsSpec ? 'Pilih Ukuran' : 'Pesan'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        )}

        {/* Lightweight Footer */}
        <footer className="pt-8 pb-4 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            {store.displayName}
            {store.openHours ? ` · ${store.openHours}` : ''}
          </span>
          {waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold hover:underline"
              style={{ color: theme.accentHex }}
            >
              Hubungi via WhatsApp
            </a>
          )}
        </footer>
      </main>

      {/* Mobile Compact Sticky Cart Bar (<= 15% viewport height) */}
      {canOrder && cartCount > 0 && (
        <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-stone-200 px-4 py-2.5 shadow-lg">
          <button
            type="button"
            onClick={onOpenCart}
            className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl text-white text-sm font-semibold"
            style={{ backgroundColor: theme.accentHex }}
          >
            <span className="tabular-nums">{cartCount} item di keranjang</span>
            <span className="font-bold tabular-nums">{formatRupiah(cartTotal)} →</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default KatalogBersihTemplate;
