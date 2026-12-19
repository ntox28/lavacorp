import React, { useState } from 'react';
import {
  buildWhatsappDirectHref,
  formatRupiah,
  formatUnitShort,
  type StorefrontTemplateProps,
} from './storefrontTypes';
import { getPlatformOrderDomain } from '../../shared/platformDomainConfig';
import { getOnlineStoreExclusiveTier } from '../../shared/onlineStoreTypes';

const EtalaseCepatTemplate: React.FC<StorefrontTemplateProps> = ({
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
    `Halo ${store.displayName}, saya ingin pesan cetak.`
  );

  return (
    <div className="min-h-screen bg-white text-slate-900 pb-24">
      {isPreviewMode && (
        <div className="bg-slate-900 text-white text-xs text-center py-1.5 px-3">
          Pratinjau Pemilik · Etalase Cepat ·{' '}
          <span className="font-mono text-slate-300">{getPlatformOrderDomain()}/{store.slug}</span>
        </div>
      )}

      {!store.isOpen && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 text-xs text-center py-2 px-3">
          <strong>Toko Tutup Sementara:</strong> {store.closedMessage}
        </div>
      )}

      {/* Ultra-Compact Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {store.logoUrl && (
                <img
                  src={store.logoUrl}
                  alt={store.displayName}
                  className="w-8 h-8 rounded-lg border border-slate-200 object-contain flex-shrink-0"
                />
              )}
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate leading-tight">
                  {store.displayName}
                </h1>
                <p className="text-[11px] text-slate-500 truncate">
                  {store.isOpen ? 'Buka' : 'Tutup'}
                  {store.openHours ? ` · ${store.openHours}` : ''}
                  {store.pickupAddress ? ` · ${store.pickupAddress}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-shrink-0">
              {waHref && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  WA
                </a>
              )}
              {customerAccountsEnabled && onOpenAccount && (
                <button
                  type="button"
                  onClick={onOpenAccount}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap ${
                    customerSession?.authenticated
                      ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900 hover:bg-emerald-100/80'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="max-w-[72px] truncate">
                    {customerSession?.authenticated
                      ? customerSession.displayName.split(' ')[0] || 'Member'
                      : 'Akun'}
                  </span>
                  {customerSession?.authenticated && (
                    <span className="hidden sm:inline text-[11px] font-medium text-emerald-700">
                      · {getOnlineStoreExclusiveTier(customerSession.effectivePriceLevel).label}
                    </span>
                  )}
                </button>
              )}
              {canOrder && (
                <>
                  <button
                    type="button"
                    onClick={onOpenHistory}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <span>Riwayat</span>
                    {historyCount > 0 && (
                      <span className="px-1 py-0.2 rounded bg-slate-100 text-[10px] font-bold text-slate-800 tabular-nums">
                        {historyCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenCart}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-white tabular-nums"
                    style={{ backgroundColor: theme.accentHex }}
                  >
                    Keranjang ({cartCount})
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Cari produk cepat..."
              className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:text-sm focus:bg-white focus:border-slate-400 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {['Semua', ...categories].map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onSelectCategory(cat)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${
                    active
                      ? 'text-white border-transparent'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                  style={active ? { backgroundColor: theme.accentHex } : undefined}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Fast Express Product Rows */}
      <main className="max-w-3xl mx-auto px-4 pt-3">
        {store.tagline && (
          <p className="text-xs text-slate-500 pb-2.5 border-b border-slate-100">{store.tagline}</p>
        )}

        {customerAccountsEnabled && customerSession?.authenticated && (
          <div className="my-2.5 rounded-lg border border-emerald-200/80 bg-emerald-50/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-x-1.5 text-emerald-950 min-w-0">
              <span className="font-bold">
                Member · {getOnlineStoreExclusiveTier(customerSession.effectivePriceLevel).label}
              </span>
              <span className="text-emerald-700/60">·</span>
              <span className="text-emerald-900/80 truncate">
                {store.branchName || store.displayName}
              </span>
              {customerSession.memberIdMasked && (
                <>
                  <span className="hidden sm:inline text-emerald-700/60">·</span>
                  <span className="hidden sm:inline font-mono text-emerald-800 tabular-nums">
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
          </div>
        )}

        {customerAccountsEnabled && !customerSession?.authenticated && (
          <div className="my-2.5 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <p className="text-slate-600 leading-relaxed">
              Harga yang tampil adalah harga umum. Masuk sebagai Member untuk akses harga khusus &amp; pemesanan online.
            </p>
            {onOpenAccount && (
              <button
                type="button"
                onClick={onOpenAccount}
                className="font-bold whitespace-nowrap hover:underline"
                style={{ color: theme.accentHex }}
              >
                Masuk Member →
              </button>
            )}
          </div>
        )}

        {filteredProducts.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            Produk tidak ditemukan.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredProducts.map((product) => {
              const needsSpec = product.isAreaBased && product.allowCustomSize;
              const hasMemberDiscount = Boolean(
                customerSession?.authenticated &&
                  typeof product.regularPrice === 'number' &&
                  product.regularPrice > product.unitPrice
              );
              return (
                <div
                  key={product.productId}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <div className="w-14 h-14 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden flex-shrink-0 flex items-center justify-center">
                      {product.imageUrl && !failedImages[product.productId] ? (
                        <img
                          src={product.imageUrl}
                          alt={product.title}
                          loading="lazy"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [product.productId]: true }))
                          }
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span
                          className="text-[10px] font-bold uppercase text-center px-1"
                          style={{ color: theme.accentHex }}
                        >
                          {product.category.slice(0, 6)}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{product.title}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {product.category}
                        {product.minQty > 1 ? ` · Min. ${product.minQty}` : ''}
                        {product.description ? ` · ${product.description}` : ''}
                      </p>
                      <div className="flex flex-wrap items-baseline gap-x-1.5 mt-0.5">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                          {formatRupiah(product.unitPrice)}
                        </span>
                        <span className="font-normal text-[11px] text-slate-500">
                          {formatUnitShort(product.unitType, product.isAreaBased)}
                        </span>
                        {hasMemberDiscount && typeof product.regularPrice === 'number' && (
                          <>
                            <span className="text-[10px] text-slate-400 line-through tabular-nums">
                              {formatRupiah(product.regularPrice)}
                            </span>
                            <span className="text-[10px] font-semibold text-emerald-700">
                              Harga Member Anda
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>

                  {canOrder && (
                    <button
                      type="button"
                      disabled={!store.isOpen}
                      onClick={() => onOpenProduct(product)}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold text-white flex-shrink-0 disabled:opacity-40"
                      style={{ backgroundColor: theme.accentHex }}
                    >
                      {needsSpec ? 'Ukuran' : 'Pesan'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Bottom Sticky Cart CTA */}
      {canOrder && cartCount > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 px-4 py-2.5 shadow-lg">
          <div className="max-w-3xl mx-auto">
            <button
              type="button"
              onClick={onOpenCart}
              className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl text-white text-sm font-bold"
              style={{ backgroundColor: theme.accentHex }}
            >
              <span className="tabular-nums">{cartCount} item</span>
              <span className="tabular-nums">Lanjut Pesan · {formatRupiah(cartTotal)}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default EtalaseCepatTemplate;
