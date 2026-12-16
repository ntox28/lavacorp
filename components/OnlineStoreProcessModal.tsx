import React, { useEffect, useMemo, useState } from 'react';
import {
  formatOnlineStoreOrderForWhatsapp,
  normalizeStorefrontCustomerPhone,
  type OnlineStoreOrderRecord,
} from '../shared/onlineStoreTypes';
import type {
  CategoryData,
  CustomerData,
  FinishingCostMeta,
  FinishingData,
  OrderItemData,
  ProductCostGroup,
  ProductCostMeta,
  ProductData,
  SavedOrder,
} from '../types';
import {
  calculateCanonicalOrderItemPrice,
  calculateOrderTotalFromItems,
  resolveEffectiveProductCost,
  resolveFinishingUnitCost,
  stampOrderItemsWithSnapshots,
} from './reportUtils';
import { formatIdr } from '../src/utils/priceAssistantCalc';
import {
  convertOnlineOrderDraftToOrderItems,
  matchOnlineOrderCustomer,
  normalizeIndonesianPhone,
  parseOnlineOrderText,
  type ParsedOnlineOrderDraft,
} from '../src/utils/onlineOrderParser';
import SalesOnlineOrderPanel from './SalesOnlineOrderPanel';

interface OnlineStoreProcessModalProps {
  order: OnlineStoreOrderRecord;
  storeName: string;
  products: ProductData[];
  categories: CategoryData[];
  finishings: FinishingData[];
  customers: CustomerData[];
  productCostMetadata?: Record<number, ProductCostMeta>;
  productCostGroups?: ProductCostGroup[];
  finishingCostMetadata?: Record<number, FinishingCostMeta>;
  onAddCustomer: (customer: Omit<CustomerData, 'id' | 'joinDate'>) => Promise<void> | void;
  onSaveOrderToPos: (
    order: SavedOrder
  ) => Promise<{ ok: boolean; savedId?: string; error?: string }>;
  onLinkOrderConverted: (
    onlineOrderId: string,
    linkedPosOrderId: string,
    posCustomerName: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
  onSuccess: (info: { orderCode: string; savedNotaId: string; customerName: string }) => void;
}

const getTodayLocalYmd = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const buildInitialDraftFromOnlineOrder = (
  order: OnlineStoreOrderRecord
): ParsedOnlineOrderDraft => {
  const phoneNorm = normalizeStorefrontCustomerPhone(order.customerPhone);
  const canonicalWa = phoneNorm.valid
    ? phoneNorm.canonicalLocal
    : normalizeIndonesianPhone(order.customerPhone) || order.customerPhone;

  const pickupMethod =
    order.deliveryMethod === 'delivery'
      ? `Kirim${order.deliveryAddress ? ` - ${order.deliveryAddress}` : ''}`
      : 'Ambil di Workshop';

  return {
    refCode: `#${order.orderCode}`,
    customerName: order.customerName || '',
    whatsapp: canonicalWa,
    pickupMethod,
    designLink: order.designLink || '',
    orderDescription:
      order.items?.[0]?.itemDescription ||
      order.items?.[0]?.publicTitle ||
      order.items?.[0]?.productName ||
      '',
    generalNote: order.generalNote || '',
    estimatedTotal: Number(order.estimatedTotal) || null,
    items: (order.items || []).map((it, idx) => ({
      index: idx + 1,
      productName: it.publicTitle || it.productName || 'Produk',
      sizeRaw:
        it.isAreaBased && it.lengthCm && it.widthCm ? `${it.lengthCm} x ${it.widthCm} cm` : '',
      lengthMeters:
        it.isAreaBased && it.lengthCm && it.lengthCm > 0
          ? String(Math.round((it.lengthCm / 100) * 1000) / 1000)
          : '',
      widthMeters:
        it.isAreaBased && it.widthCm && it.widthCm > 0
          ? String(Math.round((it.widthCm / 100) * 1000) / 1000)
          : '',
      variantLabel: '',
      qty: Math.max(1, Math.floor(Number(it.qty) || 1)),
      unitLabel: 'pcs',
      materialFinishingRaw: [it.productName, it.finishingName].filter(Boolean).join(' / '),
      materialHint: it.productName || it.publicTitle || '',
      finishingHint: it.finishingName || '',
      itemDescription: it.itemDescription || '',
      itemNote: it.itemNote || '',
      estimatedPrice: Number(it.lineSubtotal) || null,
    })),
  };
};

const buildInitialOrderItemsFromOnlineOrder = (
  order: OnlineStoreOrderRecord,
  products: ProductData[],
  categories: CategoryData[],
  finishings: FinishingData[]
): OrderItemData[] => {
  const baseId = Date.now();
  const mapped: OrderItemData[] = (order.items || []).map((it, idx) => {
    const matchedProduct =
      products.find((p) => p.id === it.productId) ||
      products.find(
        (p) => p.name.trim().toLowerCase() === (it.productName || '').trim().toLowerCase()
      ) ||
      products.find(
        (p) => p.name.trim().toLowerCase() === (it.publicTitle || '').trim().toLowerCase()
      );

    const productCategory = matchedProduct
      ? categories.find((c) => c.name === matchedProduct.category)
      : undefined;
    const isAreaBased = productCategory
      ? productCategory.unitType === 'Per Luas'
      : Boolean(it.isAreaBased);

    const matchedFinishing =
      it.finishingName &&
      finishings.find(
        (f) => f.name.trim().toLowerCase() === it.finishingName.trim().toLowerCase()
      )?.name
        ? finishings.find(
            (f) => f.name.trim().toLowerCase() === it.finishingName.trim().toLowerCase()
          )!.name
        : 'Tanpa Finishing';

    const lenMeters =
      isAreaBased && it.lengthCm && it.lengthCm > 0
        ? String(Math.round((it.lengthCm / 100) * 1000) / 1000)
        : isAreaBased
          ? '1'
          : '';
    const widMeters =
      isAreaBased && it.widthCm && it.widthCm > 0
        ? String(Math.round((it.widthCm / 100) * 1000) / 1000)
        : isAreaBased
          ? '1'
          : '';

    const primaryDesc =
      (it.itemDescription || '').trim() ||
      it.publicTitle ||
      it.productName ||
      'Pesanan Online';
    const refTag = `#${order.orderCode}`;
    const hasRefAlready = primaryDesc.toLowerCase().includes(order.orderCode.toLowerCase());
    const descParts = [
      hasRefAlready ? primaryDesc : `${refTag} - ${primaryDesc}`,
      it.itemNote ? `[${it.itemNote}]` : '',
    ].filter(Boolean);

    return {
      id: baseId + idx + 1,
      productId: matchedProduct ? matchedProduct.id : null,
      finishing: matchedFinishing,
      description: descParts.join(' '),
      length: lenMeters,
      width: widMeters,
      qty: Math.max(1, Math.floor(Number(it.qty) || 1)),
    };
  });

  if (mapped.length > 0) return mapped;

  return [
    {
      id: baseId + 1,
      productId: null,
      finishing: 'Tanpa Finishing',
      description: `#${order.orderCode} - Pesanan Online`,
      length: '1',
      width: '1',
      qty: 1,
    },
  ];
};

const OnlineStoreProcessModal: React.FC<OnlineStoreProcessModalProps> = ({
  order,
  storeName,
  products,
  categories,
  finishings,
  customers,
  productCostMetadata,
  productCostGroups,
  finishingCostMetadata,
  onAddCustomer,
  onSaveOrderToPos,
  onLinkOrderConverted,
  onClose,
  onSuccess,
}) => {
  const initialFormattedText = useMemo(
    () =>
      formatOnlineStoreOrderForWhatsapp({
        storeName,
        orderCode: order.orderCode,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        deliveryMethod: order.deliveryMethod,
        deliveryAddress: order.deliveryAddress,
        designLink: order.designLink,
        generalNote: order.generalNote,
        items: order.items,
        estimatedTotal: order.estimatedTotal,
      }),
    [order, storeName]
  );

  const [rawText, setRawText] = useState<string>(initialFormattedText);
  const [draft, setDraft] = useState<ParsedOnlineOrderDraft>(() =>
    buildInitialDraftFromOnlineOrder(order)
  );
  const [orderItems, setOrderItems] = useState<OrderItemData[]>(() =>
    buildInitialOrderItemsFromOnlineOrder(order, products, categories, finishings)
  );
  const [orderDate, setOrderDate] = useState<string>(() => getTodayLocalYmd());
  const [selectedCustomerName, setSelectedCustomerName] = useState<string>('');
  const [newCustomerLevel, setNewCustomerLevel] =
    useState<CustomerData['level']>('End Customer');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const productsMap = useMemo(
    () => new Map<number, ProductData>(products.map((p) => [p.id, p])),
    [products]
  );
  const categoriesMap = useMemo(
    () => new Map<string, CategoryData>(categories.map((c) => [c.name, c])),
    [categories]
  );
  const customersMap = useMemo(
    () => new Map<string, CustomerData>(customers.map((c) => [c.name, c])),
    [customers]
  );
  const finishingsMap = useMemo(
    () => new Map<string, FinishingData>(finishings.map((f) => [f.name, f])),
    [finishings]
  );

  const customerMatch = useMemo(
    () => matchOnlineOrderCustomer(draft.customerName, draft.whatsapp, customers),
    [draft.customerName, draft.whatsapp, customers]
  );

  // Jika nomor WA sudah terdaftar pada pelanggan master (meski ejaan nama sedikit beda), tawarkan klik 1x
  const phoneOnlyCandidate = useMemo(() => {
    if (customerMatch.matchedCustomer) return null;
    const canonicalWa = normalizeIndonesianPhone(draft.whatsapp);
    if (canonicalWa.length < 8) return null;
    return (
      customers.find((c) => {
        const cWa = normalizeIndonesianPhone(c.contact);
        if (cWa.length < 8) return false;
        return (
          cWa === canonicalWa ||
          (cWa.length >= 10 &&
            canonicalWa.length >= 10 &&
            cWa.slice(-10) === canonicalWa.slice(-10))
        );
      }) || null
    );
  }, [customerMatch.matchedCustomer, draft.whatsapp, customers]);

  useEffect(() => {
    const matched = customerMatch.matchedCustomer;
    if (matched) {
      if (selectedCustomerName !== matched.name) {
        setSelectedCustomerName(matched.name);
      }
    } else if (selectedCustomerName !== '') {
      setSelectedCustomerName('');
    }
  }, [customerMatch.matchedCustomer, selectedCustomerName]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSaving, onClose]);

  const effectivePricingCustomer = useMemo(() => {
    if (customerMatch.matchedCustomer) return customerMatch.matchedCustomer.name;
    return `Pelanggan (${newCustomerLevel})`;
  }, [customerMatch.matchedCustomer, newCustomerLevel]);

  const effectiveLevelLabel = useMemo(() => {
    return customerMatch.matchedCustomer?.level || newCustomerLevel;
  }, [customerMatch.matchedCustomer, newCustomerLevel]);

  const posTotalPrice = useMemo(
    () =>
      calculateOrderTotalFromItems(
        orderItems,
        effectivePricingCustomer,
        productsMap,
        categoriesMap,
        customersMap,
        finishingsMap
      ),
    [orderItems, effectivePricingCustomer, productsMap, categoriesMap, customersMap, finishingsMap]
  );

  const handleDraftFieldChange = <K extends keyof ParsedOnlineOrderDraft>(
    field: K,
    value: ParsedOnlineOrderDraft[K]
  ) => {
    setDraft((prev) => ({ ...prev, [field]: value }));
  };

  const handleSelectCustomerName = (nextName: string) => {
    if (!nextName) {
      setDraft((prev) => ({ ...prev, customerName: '', whatsapp: '' }));
      setSelectedCustomerName('');
      return;
    }
    const master = customers.find((c) => c.name === nextName);
    if (master) {
      const canonicalMasterWa = normalizeIndonesianPhone(master.contact);
      setDraft((prev) => ({
        ...prev,
        customerName: master.name,
        whatsapp: canonicalMasterWa.length >= 8 ? canonicalMasterWa : prev.whatsapp,
      }));
      if (canonicalMasterWa.length >= 8) {
        setSelectedCustomerName(master.name);
      } else {
        setSelectedCustomerName('');
      }
      return;
    }
    setSelectedCustomerName(nextName);
  };

  const handleParseAndApply = (textOverride?: string) => {
    const sourceText = textOverride !== undefined ? textOverride : rawText;
    const parsed = parseOnlineOrderText(sourceText);
    const canonicalWa = normalizeIndonesianPhone(parsed.whatsapp);
    const normalizedParsed: ParsedOnlineOrderDraft = {
      ...parsed,
      whatsapp: canonicalWa.length >= 8 ? canonicalWa : parsed.whatsapp,
    };
    setDraft(normalizedParsed);
    const converted = convertOnlineOrderDraftToOrderItems(
      normalizedParsed,
      products,
      categories,
      finishings
    );
    if (converted.length > 0) {
      setOrderItems(converted.map((entry) => entry.orderItem));
    }
  };

  const handleResetToOriginalOrder = () => {
    setRawText(initialFormattedText);
    setDraft(buildInitialDraftFromOnlineOrder(order));
    setOrderItems(buildInitialOrderItemsFromOnlineOrder(order, products, categories, finishings));
    setErrorMsg(null);
  };

  const handleItemChange = <K extends keyof OrderItemData>(
    itemId: number,
    field: K,
    value: OrderItemData[K]
  ) => {
    setOrderItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const next: OrderItemData = { ...item, [field]: value };
        if (field === 'productId') {
          const prod = value ? productsMap.get(Number(value)) : undefined;
          const cat = prod ? categoriesMap.get(prod.category) : undefined;
          const isArea = cat?.unitType === 'Per Luas';
          if (isArea) {
            if (!next.length || Number(next.length) <= 0) next.length = '1';
            if (!next.width || Number(next.width) <= 0) next.width = '1';
          } else {
            next.length = '';
            next.width = '';
          }
          // Pastikan finishing tetap valid untuk kategori baru
          const allowedFinishings = finishings.filter(
            (f) =>
              !f.categoryIds ||
              f.categoryIds.length === 0 ||
              (cat?.id !== undefined && f.categoryIds.includes(cat.id))
          );
          if (!allowedFinishings.some((f) => f.name === next.finishing)) {
            next.finishing = 'Tanpa Finishing';
          }
        }
        return next;
      })
    );
  };

  const handleAddItem = () => {
    setOrderItems((prev) => [
      ...prev,
      {
        id: Date.now() + Math.floor(Math.random() * 1000),
        productId: null,
        finishing: 'Tanpa Finishing',
        description: `#${order.orderCode} - `,
        length: '1',
        width: '1',
        qty: 1,
      },
    ]);
  };

  const handleRemoveItem = (itemId: number) => {
    setOrderItems((prev) => (prev.length <= 1 ? prev : prev.filter((it) => it.id !== itemId)));
  };

  const handleSaveDirectlyToPos = async () => {
    if (isSaving) return;
    setErrorMsg(null);

    const matchedCustomer = customerMatch.matchedCustomer;
    if (!matchedCustomer) {
      setErrorMsg(
        'Pilih pelanggan terdaftar atau klik "+ Tambah Pelanggan" terlebih dahulu agar data pelanggan cocok dengan Master Data.'
      );
      return;
    }

    const hasIncomplete = orderItems.some(
      (item) => !item.productId || !String(item.description || '').trim()
    );
    if (orderItems.length === 0 || hasIncomplete) {
      setErrorMsg(
        'Setiap item pesanan wajib memilih Bahan dari Master Produk dan memiliki Deskripsi yang tidak kosong.'
      );
      return;
    }

    const hasInvalidArea = orderItems.some((item) => {
      const prod = item.productId ? productsMap.get(item.productId) : undefined;
      const cat = prod ? categoriesMap.get(prod.category) : undefined;
      if (cat?.unitType !== 'Per Luas') return false;
      return !(parseFloat(item.length) > 0 && parseFloat(item.width) > 0);
    });
    if (hasInvalidArea) {
      setErrorMsg('Produk berhitung Per Luas wajib memiliki ukuran Panjang dan Lebar lebih dari 0 meter.');
      return;
    }

    const orderDetails = orderItems
      .map((item) => {
        const product = item.productId ? productsMap.get(item.productId) : undefined;
        if (!product) return '';
        const cat = categoriesMap.get(product.category);
        const isArea = cat?.unitType === 'Per Luas';
        const description = item.description.trim() || 'Tanpa deskripsi';
        const size = isArea ? `${item.length}X${item.width}` : '-';
        return `${description} - ${product.name} - ${size} - ${item.qty} Pcs`;
      })
      .filter(Boolean)
      .join('\n');

    const stampedPriceItems = stampOrderItemsWithSnapshots(
      orderItems,
      matchedCustomer.name,
      productsMap,
      categoriesMap,
      customersMap,
      finishingsMap
    );

    const costSnapshotTime = new Date().toISOString();
    const finalOrderItems =
      productCostMetadata || finishingCostMetadata
        ? stampedPriceItems.map((item) => {
            let nextItem: OrderItemData = { ...item };
            if (productCostMetadata) {
              const eff = resolveEffectiveProductCost(
                item.productId,
                productCostMetadata,
                productCostGroups
              );
              const meta = item.productId ? productCostMetadata[item.productId] : undefined;
              nextItem = {
                ...nextItem,
                costUnitSnapshot: eff.costPrice,
                costGroupIdSnapshot: eff.source === 'group' ? meta?.costGroupId : undefined,
                costSnapshotSource: eff.source,
                costSnapshotAt: costSnapshotTime,
              };
            }
            if (finishingCostMetadata) {
              const finUnitCost = resolveFinishingUnitCost(
                item.finishing,
                finishingsMap,
                finishingCostMetadata
              );
              if (finUnitCost > 0) {
                nextItem = {
                  ...nextItem,
                  finishingCostUnitSnapshot: finUnitCost,
                };
              }
            }
            return nextItem;
          })
        : stampedPriceItems;

    const finalTotalPrice = calculateOrderTotalFromItems(
      finalOrderItems,
      matchedCustomer.name,
      productsMap,
      categoriesMap,
      customersMap,
      finishingsMap
    );

    const orderPayload: SavedOrder = {
      id: '',
      customer: matchedCustomer.name,
      orderDate: orderDate || getTodayLocalYmd(),
      orderItems: finalOrderItems,
      details: orderDetails || `Pesanan Online Store #${order.orderCode}`,
      totalPrice: finalTotalPrice,
    };

    setIsSaving(true);
    try {
      const saveRes = await onSaveOrderToPos(orderPayload);
      if (!saveRes.ok || !saveRes.savedId) {
        setErrorMsg(saveRes.error || 'Gagal menyimpan nota pesanan ke POS.');
        return;
      }

      const linkRes = await onLinkOrderConverted(
        order.id,
        saveRes.savedId,
        matchedCustomer.name
      );
      if (!linkRes.ok) {
        setErrorMsg(
          `Nota POS #${saveRes.savedId} sudah berhasil dibuat, namun gagal menautkan status Online Store: ${
            linkRes.error || 'coba segarkan halaman'
          }.`
        );
        return;
      }

      onSuccess({
        orderCode: order.orderCode,
        savedNotaId: saveRes.savedId,
        customerName: matchedCustomer.name,
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan ke POS.');
    } finally {
      setIsSaving(false);
    }
  };

  const priceDiff = posTotalPrice - Math.round(Number(order.estimatedTotal) || 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[1px] p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="online-store-process-modal-title"
    >
      <div className="w-full max-w-6xl max-h-[94vh] bg-white rounded-2xl shadow-2xl border border-gray-200 flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3 bg-gray-50/80">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="online-store-process-modal-title"
                className="text-base font-extrabold text-gray-900"
              >
                Simulasikan &amp; Proses Pesanan ke POS
              </h3>
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 border border-indigo-200">
                #{order.orderCode}
              </span>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                Konfirmasi WA / Manual
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Cocokkan pelanggan, sesuaikan bahan/ukuran/finishing, lalu simpan langsung ke antrian
              POS &amp; Piutang (Belum Lunas · Dalam Antrian) tanpa meninggalkan halaman ini.
            </p>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50"
          >
            Tutup
          </button>
        </div>

        {/* Error Banner */}
        {errorMsg && (
          <div className="mx-5 mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs font-bold text-red-800 hover:underline shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Modal Body — 2 Columns */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Interactive Item & Tariff Simulator */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-gray-900">
                    Rincian Item &amp; Tarif POS ({orderItems.length} item)
                  </h4>
                  <p className="text-[11px] text-gray-500">
                    Tarif otomatis mengikuti level harga:{' '}
                    <strong className="text-gray-800">{effectiveLevelLabel}</strong>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold text-gray-600">
                    Tgl Nota:
                    <input
                      type="date"
                      value={orderDate}
                      onChange={(e) => setOrderDate(e.target.value)}
                      className="ml-1.5 px-2 py-1 rounded-md border border-gray-300 text-xs bg-white"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    + Item
                  </button>
                </div>
              </div>

              {/* Price Comparison Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
                <div>
                  <p className="text-[11px] text-gray-500">Estimasi Etalase</p>
                  <p className="font-bold text-gray-900 tabular-nums text-sm">
                    {formatIdr(order.estimatedTotal)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-gray-500">Total Tarif POS ({effectiveLevelLabel})</p>
                  <p className="font-extrabold text-indigo-700 tabular-nums text-sm">
                    {formatIdr(posTotalPrice)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-gray-500">Selisih Tarif</p>
                  <p
                    className={`font-bold tabular-nums text-sm ${
                      priceDiff === 0
                        ? 'text-emerald-700'
                        : priceDiff > 0
                          ? 'text-amber-700'
                          : 'text-sky-700'
                    }`}
                  >
                    {priceDiff === 0
                      ? 'Sama persis'
                      : `${priceDiff > 0 ? '+' : '-'}${formatIdr(Math.abs(priceDiff))}`}
                  </p>
                </div>
              </div>

              {/* Editable Item Cards */}
              <div className="space-y-3">
                {orderItems.map((item, idx) => {
                  const selectedProduct = item.productId
                    ? productsMap.get(item.productId)
                    : undefined;
                  const productCategory = selectedProduct
                    ? categoriesMap.get(selectedProduct.category)
                    : undefined;
                  const isAreaBased = productCategory?.unitType === 'Per Luas';
                  const allowedFinishings = finishings.filter(
                    (f) =>
                      !f.categoryIds ||
                      f.categoryIds.length === 0 ||
                      (productCategory?.id !== undefined &&
                        f.categoryIds.includes(productCategory.id))
                  );
                  const lineTotal = calculateCanonicalOrderItemPrice(
                    item,
                    effectivePricingCustomer,
                    productsMap,
                    categoriesMap,
                    customersMap,
                    finishingsMap
                  );

                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-3.5 space-y-2.5 ${
                        item.productId
                          ? 'border-gray-200 bg-white'
                          : 'border-amber-300 bg-amber-50/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-gray-800">
                          Item #{idx + 1}
                          {!item.productId && (
                            <span className="ml-2 text-[11px] font-semibold text-amber-700">
                              (Pilih Bahan Master)
                            </span>
                          )}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-extrabold text-gray-900 tabular-nums">
                            {formatIdr(lineTotal)}
                          </span>
                          {orderItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(item.id)}
                              className="text-[11px] font-semibold text-red-600 hover:underline"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-600 mb-0.5">
                            Bahan / Produk POS
                          </label>
                          <select
                            value={item.productId ?? ''}
                            onChange={(e) =>
                              handleItemChange(
                                item.id,
                                'productId',
                                e.target.value ? Number(e.target.value) : null
                              )
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white focus:border-indigo-500 focus:ring-indigo-500"
                          >
                            <option value="">-- Pilih Bahan --</option>
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.category})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-gray-600 mb-0.5">
                            Finishing
                          </label>
                          <select
                            value={item.finishing}
                            onChange={(e) =>
                              handleItemChange(item.id, 'finishing', e.target.value)
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white focus:border-indigo-500 focus:ring-indigo-500"
                          >
                            {!allowedFinishings.some((f) => f.name === 'Tanpa Finishing') && (
                              <option value="Tanpa Finishing">Tanpa Finishing</option>
                            )}
                            {allowedFinishings.map((f) => (
                              <option key={f.id} value={f.name}>
                                {f.name}
                                {f.price > 0 ? ` (+${formatIdr(f.price)})` : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-gray-600 mb-0.5">
                          Deskripsi Cetak (Tampil di Nota &amp; SPK)
                        </label>
                        <input
                          type="text"
                          value={item.description}
                          onChange={(e) =>
                            handleItemChange(item.id, 'description', e.target.value)
                          }
                          placeholder="Deskripsi pekerjaan cetak..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white focus:border-indigo-500 focus:ring-indigo-500"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-2.5">
                        {isAreaBased ? (
                          <>
                            <div>
                              <label className="block text-[11px] font-semibold text-gray-600 mb-0.5">
                                Panjang (m)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                value={item.length}
                                onChange={(e) =>
                                  handleItemChange(item.id, 'length', e.target.value)
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-gray-600 mb-0.5">
                                Lebar (m)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                value={item.width}
                                onChange={(e) =>
                                  handleItemChange(item.id, 'width', e.target.value)
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white"
                              />
                            </div>
                          </>
                        ) : (
                          <div className="col-span-2 flex items-end pb-1.5">
                            <span className="text-[11px] text-gray-500">
                              Satuan: {productCategory?.unitType || 'Per Pcs / Unit'}
                            </span>
                          </div>
                        )}
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-600 mb-0.5">
                            Jumlah (Qty)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={item.qty}
                            onChange={(e) =>
                              handleItemChange(
                                item.id,
                                'qty',
                                Math.max(1, Math.floor(Number(e.target.value) || 1))
                              )
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right: Existing Online Order Customer Matcher & Conversion Panel */}
            <div className="lg:col-span-5 space-y-3 lg:border-l lg:border-gray-200 lg:pl-5">
              {phoneOnlyCandidate && (
                <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs space-y-1.5">
                  <p className="font-bold text-sky-900">
                    Nomor WA cocok dengan pelanggan terdaftar:
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900 truncate">
                        {phoneOnlyCandidate.name}
                      </p>
                      <p className="text-[11px] text-gray-600">
                        {phoneOnlyCandidate.level} · {phoneOnlyCandidate.contact}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectCustomerName(phoneOnlyCandidate.name)}
                      className="px-2.5 py-1.5 rounded-lg bg-sky-600 text-white text-[11px] font-bold hover:bg-sky-700 shrink-0"
                    >
                      Gunakan Pelanggan Ini
                    </button>
                  </div>
                </div>
              )}

              <SalesOnlineOrderPanel
                rawText={rawText}
                onRawTextChange={setRawText}
                onParseAndApply={handleParseAndApply}
                onResetOnlineOrder={handleResetToOriginalOrder}
                draft={draft}
                onDraftFieldChange={handleDraftFieldChange}
                customerMatch={customerMatch}
                customers={customers}
                selectedCustomerName={selectedCustomerName}
                onSelectCustomerName={handleSelectCustomerName}
                selectedNewCustomerLevel={newCustomerLevel}
                onChangeNewCustomerLevel={setNewCustomerLevel}
                onQuickSaveCustomer={onAddCustomer}
                orderItems={orderItems}
                products={products}
                totalPrice={posTotalPrice}
                hasParsedOnce={true}
                onProceedToOrder={() => void handleSaveDirectlyToPos()}
                submitLabel={`Simpan & Masuk POS (${formatIdr(posTotalPrice)})`}
                submitHelperText="Langsung membuat nota POS (orders & piutang Belum Lunas · Dalam Antrian) lalu menandai pesanan Online Store ini sebagai Masuk POS (#INV-...)."
                isSubmitting={isSaving}
                hidePasteBoxByDefault={true}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default OnlineStoreProcessModal;
