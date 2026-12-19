import React, { useState } from 'react';
import {
  buildWhatsappDirectHref,
  formatRupiah,
  formatUnitShort,
  type StorefrontTemplateProps,
} from './storefrontTypes';
import { getPlatformOrderDomain } from '../../shared/platformDomainConfig';
import { getOnlineStoreExclusiveTier } from '../../shared/onlineStoreTypes';

const StudioCetakTemplate: React.FC<StorefrontTemplateProps> = ({
  payload,
  theme,
  categories,
  selectedCategory,
  onSelectCategory,
  searchQuery,
  onSearchQueryChange,
  filteredProducts,
  finishings,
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
    `Halo ${store.displayName}, saya ingin konsultasi spesifikasi cetak.`
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24 md:pb-12">
      {isPreviewMode && (
        <div className="bg-slate-900 text-white text-xs text-center py-2 px-4">
          Mode Pratinjau Pemilik · Template Studio Cetak ·{' '}
          <span className="font-mono text-slate-300">{getPlatformOrderDomain()}/{store.slug}</span>
        </div>
      )}

      {!store.isOpen && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 text-xs text-center py-2.5 px-4">
          <strong>Produksi Sedang Tutup Sementara:</strong>{' '}
          {store.closedMessage || 'Silakan hubungi kami via WhatsApp.'}
        </div>
      )}

      {/* Architectural 3-Zone Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-md border flex items-center justify-center overflow-hidden flex-shrink-0"
              style={{ borderColor: theme.accentHex, backgroundColor: theme.accentSoftHex }}
            >
              {store.logoUrl ? (
                <img
                  src={store.logoUrl}
                  alt={store.displayName}
                  className="w-full h-full object-contain"
                />
              ) : (
                <span className="text-sm font-extrabold" style={{ color: theme.accentHex }}>
                  {(store.displayName || 'S').slice(0, 2).toUpperCase()}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900 truncate">
                {store.displayName}
              </h1>
              <p className="text-[11px] text-slate-500 truncate">
                {store.branchName || 'Studio'} · {store.isOpen ? 'Siap Cetak' : 'Tutup'}
                {store.openHours ? ` · ${store.openHours}` : ''}
              </p>
            </div>
          </div>

          <div className="hidden md:block flex-1 max-w-md">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Cari bahan (flexi, stiker, art paper, banner)..."
              className="w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm focus:bg-white focus:border-slate-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center px-2.5 sm:px-3 py-2 rounded-md border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <span className="sm:hidden">WA</span>
                <span className="hidden sm:inline">WhatsApp</span>
              </a>
            )}
            {customerAccountsEnabled && onOpenAccount && (
              <button
                type="button"
                onClick={onOpenAccount}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-md border text-xs font-semibold whitespace-nowrap ${
                  customerSession?.authenticated
                    ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900 hover:bg-emerald-100/80'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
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
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-md border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <span>Riwayat</span>
                  {historyCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[11px] font-bold text-slate-800 tabular-nums">
                      {historyCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onOpenCart}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs sm:text-sm font-bold text-white whitespace-nowrap"
                  style={{ backgroundColor: theme.accentHex }}
                >
                  <span>Order</span>
                  <span className="px-1.5 py-0.5 rounded bg-black/20 text-xs tabular-nums">
                    {cartCount}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {/* Spec Banner Strip */}
        <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr]">
            <div className="p-5 sm:p-6 space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <span style={{ color: theme.accentHex }}>Katalog Spesifikasi & Tarif</span>
                <span>·</span>
                <span className="tabular-nums">{payload.products.length} Layanan</span>
                {finishings.length > 0 && (
                  <>
                    <span>·</span>
                    <span className="tabular-nums">{finishings.length} Opsi Finishing</span>
                  </>
                )}
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
                {store.tagline || `Pesan Cetak & Produksi — ${store.displayName}`}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Pilih bahan, masukkan dimensi <span className="font-mono">P × L (cm)</span> untuk
                cetak meteran, serta pilih opsi finishing untuk melihat estimasi tarif instan.
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-slate-500">
                {store.pickupAddress && <span>Alamat: {store.pickupAddress}</span>}
                {waHref && (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold hover:underline"
                    style={{ color: theme.accentHex }}
                  >
                    Tanya CS via WhatsApp →
                  </a>
                )}
              </div>
            </div>
            {store.bannerUrl ? (
              <div className="aspect-[16/9] lg:aspect-auto bg-slate-100 border-t lg:border-t-0 lg:border-l border-slate-200">
                <img
                  src={store.bannerUrl}
                  alt={store.displayName}
                  className="w-full h-full object-cover"
                />
              </div>
            ) : (
              <div
                className="p-5 sm:p-6 border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col justify-center gap-2"
                style={{ backgroundColor: theme.accentSoftHex }}
              >
                <p
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: theme.accentTextHex }}
                >
                  Alur Pesan Cepat
                </p>
                <ol className="text-xs space-y-1 text-slate-700 list-decimal list-inside">
                  <li>Pilih produk & isi ukuran/finishing</li>
                  <li>Lampirkan link file desain (opsional)</li>
                  <li>Kirim order & konfirmasi via WhatsApp</li>
                </ol>
              </div>
            )}
          </div>
        </section>

        {/* Member Identity Strip or Guest Read-Only Value Notice */}
        {customerAccountsEnabled && customerSession?.authenticated && (
          <section className="rounded-lg border border-emerald-200/80 bg-emerald-50/50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-emerald-950 min-w-0">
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
                className="font-bold text-emerald-800 hover:text-emerald-950 whitespace-nowrap"
              >
                Kartu Member →
              </button>
            )}
          </section>
        )}

        {customerAccountsEnabled && !customerSession?.authenticated && (
          <section className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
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
          </section>
        )}

        {/* Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="md:hidden">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Cari bahan atau layanan..."
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {['Semua', ...categories].map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onSelectCategory(cat)}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold border whitespace-nowrap transition-colors ${
                    active
                      ? 'text-white border-transparent'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                  style={active ? { backgroundColor: theme.accentHex } : undefined}
                >
                  {cat}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-slate-500 whitespace-nowrap tabular-nums">
            Menampilkan {filteredProducts.length} produk
          </p>
        </div>

        {/* Spec Cards */}
        {filteredProducts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white py-12 text-center text-xs text-slate-500">
            Tidak ada bahan/produk yang cocok dengan pencarian.
          </div>
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredProducts.map((product) => {
              const applicableFinishings = finishings.filter(
                (f) =>
                  f.categoryIds.length === 0 ||
                  (product.categoryId !== null && f.categoryIds.includes(product.categoryId))
              );
              const hasMemberDiscount = Boolean(
                customerSession?.authenticated &&
                  typeof product.regularPrice === 'number' &&
                  product.regularPrice > product.unitPrice
              );
              return (
                <article
                  key={product.productId}
                  className="rounded-lg border border-slate-200 bg-white p-4 flex gap-3.5 hover:border-slate-300 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="w-24 h-24 sm:w-28 sm:h-28 rounded-md border border-slate-200 bg-slate-100 overflow-hidden flex-shrink-0"
                  >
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
                      <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center">
                        <span
                          className="text-[10px] font-bold uppercase"
                          style={{ color: theme.accentHex }}
                        >
                          {product.isAreaBased ? 'M²' : 'PCS'}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-600 mt-1 line-clamp-2">
                          {product.category}
                        </span>
                      </div>
                    )}
                  </button>

                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                    <div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {product.category}
                        {product.isAreaBased ? ' · Custom P×L (cm)' : ' · Satuan'}
                        {product.minQty > 1 ? ` · Min. ${product.minQty}` : ''}
                      </p>
                      <button
                        type="button"
                        onClick={() => onOpenProduct(product)}
                        className="text-left text-sm sm:text-base font-bold text-slate-900 hover:underline leading-snug mt-0.5 line-clamp-1"
                      >
                        {product.title}
                      </button>
                      {product.description && (
                        <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">
                          {product.description}
                        </p>
                      )}
                      {applicableFinishings.length > 0 && (
                        <p className="text-[11px] text-slate-400 mt-1 truncate">
                          Finishing: {applicableFinishings.slice(0, 3).map((f) => f.name).join(', ')}
                          {applicableFinishings.length > 3 ? '…' : ''}
                        </p>
                      )}
                    </div>

                    <div className="flex items-end justify-between gap-2 pt-2 border-t border-slate-100">
                      <div className="min-w-0">
                        {hasMemberDiscount && typeof product.regularPrice === 'number' && (
                          <div className="flex flex-wrap items-center gap-x-1.5 leading-tight mb-0.5">
                            <span className="text-[11px] text-slate-400 line-through tabular-nums">
                              {formatRupiah(product.regularPrice)}
                            </span>
                            <span className="text-[10px] font-semibold text-emerald-700">
                              Harga Member Anda
                            </span>
                          </div>
                        )}
                        <div>
                          <span className="text-sm sm:text-base font-extrabold text-slate-900 tabular-nums">
                            {formatRupiah(product.unitPrice)}
                          </span>
                          <span className="text-[11px] text-slate-500 ml-1">
                            {formatUnitShort(product.unitType, product.isAreaBased)}
                          </span>
                        </div>
                      </div>
                      {canOrder && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!store.isOpen}
                            onClick={() => onOpenProduct(product)}
                            className="px-3 py-1.5 rounded-md text-xs font-bold text-white whitespace-nowrap disabled:opacity-40"
                            style={{ backgroundColor: theme.accentHex }}
                          >
                            {product.isAreaBased ? 'Atur Ukuran' : 'Pesan'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>

      {canOrder && cartCount > 0 && (
        <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 px-4 py-2.5 shadow-lg">
          <button
            type="button"
            onClick={onOpenCart}
            className="w-full flex items-center justify-between px-4 py-2.5 rounded-md text-white text-sm font-bold"
            style={{ backgroundColor: theme.accentHex }}
          >
            <span className="tabular-nums">{cartCount} item dipilih</span>
            <span className="tabular-nums">{formatRupiah(cartTotal)} · Checkout</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default StudioCetakTemplate;
