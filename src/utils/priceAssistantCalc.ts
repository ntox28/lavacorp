import type {
  CategoryData,
  CustomerData,
  FinishingCostMeta,
  FinishingData,
  OrderItemData,
  ProductCostGroup,
  ProductCostMeta,
  ProductData,
  ReceivableItem,
  SavedOrder,
} from '../../types';
import {
  getMasterOrderItemPrices,
  resolveEffectiveProductCost,
  resolveFinishingUnitCost,
} from '../../components/reportUtils';
import {
  PRICE_ASSISTANT_MIN_SAFE_MARGIN_DEFAULT,
  type PriceAssistantCustomerIntelligence,
  type PriceAssistantCustomerLevel,
  type PriceAssistantCustomerMode,
  type PriceAssistantDeterministicSummary,
  type PriceAssistantFavoriteProduct,
  type PriceAssistantFeasibilityStatus,
  type PriceAssistantItemBreakdown,
  type PriceAssistantPaymentScore,
} from '../../shared/priceAssistantTypes';

export const ceilTo500 = (amount: number): number => {
  const safe = Math.max(0, Number.isFinite(amount) ? amount : 0);
  if (safe === 0) return 0;
  return Math.ceil(safe / 500) * 500;
};

export const formatIdr = (amount: number): string =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(Number.isFinite(amount) ? amount : 0));

export const buildSimulationCustomerLabel = (
  mode: PriceAssistantCustomerMode,
  customerLevel: PriceAssistantCustomerLevel,
  registeredCustomerName?: string,
  prospectName?: string
): string => {
  if (mode === 'registered' && registeredCustomerName?.trim()) {
    return registeredCustomerName.trim();
  }
  const cleanProspect = prospectName?.trim();
  if (cleanProspect) {
    return `${cleanProspect} (${customerLevel})`;
  }
  return `Pelanggan (${customerLevel})`;
};

export const buildNewCustomerIntelligence = (
  customerLevel: PriceAssistantCustomerLevel,
  prospectName?: string
): PriceAssistantCustomerIntelligence => {
  const displayName = prospectName?.trim() || `Pelanggan Baru (${customerLevel})`;
  return {
    mode: 'new',
    customerName: displayName,
    customerLevel,
    source: 'new_customer',
    totalOrders: 0,
    ordersLast90Days: 0,
    totalSpend: 0,
    avgOrderValue: 0,
    lastOrderDate: null,
    favoriteProducts: [],
    unpaidReceivablesCount: 0,
    unpaidReceivablesTotal: 0,
    overdueReceivablesCount: 0,
    overdueReceivablesTotal: 0,
    paidOrdersCount: 0,
    onTimePaymentRatePct: null,
    avgInitialDpPct: null,
    paymentScore: 'Pelanggan Baru',
    paymentNotes: [
      'Belum memiliki riwayat transaksi di toko.',
      'Wajib DP minimal menutupi 100% HPP (modal bahan & finishing) agar produksi bebas risiko rugi.',
    ],
  };
};

export const computeLocalCustomerIntelligence = (params: {
  customerName: string;
  customerRecord?: CustomerData;
  allOrders: SavedOrder[];
  receivables: ReceivableItem[];
  productsMap: Map<number, ProductData>;
  todayYmd?: string;
}): PriceAssistantCustomerIntelligence => {
  const { customerName, customerRecord, allOrders, receivables, productsMap } = params;
  const normalizedTarget = customerName.trim().toLowerCase();
  const todayYmd = params.todayYmd || new Date().toISOString().slice(0, 10);

  const ninetyDaysAgoDate = new Date(`${todayYmd}T00:00:00Z`);
  ninetyDaysAgoDate.setUTCDate(ninetyDaysAgoDate.getUTCDate() - 90);
  const cutoff90Ymd = ninetyDaysAgoDate.toISOString().slice(0, 10);

  const matchedOrders = allOrders.filter(
    (o) => (o.customer || '').trim().toLowerCase() === normalizedTarget
  );
  const matchedReceivables = receivables.filter(
    (r) => (r.customer || '').trim().toLowerCase() === normalizedTarget
  );

  let totalSpend = 0;
  let ordersLast90Days = 0;
  let lastOrderDate: string | null = null;
  const productCounts = new Map<string, { count: number; totalQty: number }>();

  for (const order of matchedOrders) {
    const orderTotal = Math.max(0, Number(order.totalPrice || 0));
    totalSpend += orderTotal;
    const oDate = (order.orderDate || '').slice(0, 10);
    if (oDate && oDate >= cutoff90Ymd) {
      ordersLast90Days += 1;
    }
    if (oDate && (!lastOrderDate || oDate > lastOrderDate)) {
      lastOrderDate = oDate;
    }
    const items = Array.isArray(order.orderItems) ? order.orderItems : [];
    for (const item of items) {
      const prod = item.productId ? productsMap.get(item.productId) : undefined;
      const prodName = prod?.name || 'Produk Lainnya';
      const prev = productCounts.get(prodName) || { count: 0, totalQty: 0 };
      prev.count += 1;
      prev.totalQty += Math.max(1, Number(item.qty || 1));
      productCounts.set(prodName, prev);
    }
  }

  const favoriteProducts: PriceAssistantFavoriteProduct[] = Array.from(productCounts.entries())
    .map(([name, stat]) => ({ name, count: stat.count, totalQty: stat.totalQty }))
    .sort((a, b) => b.count - a.count || b.totalQty - a.totalQty)
    .slice(0, 3);

  let unpaidReceivablesCount = 0;
  let unpaidReceivablesTotal = 0;
  let overdueReceivablesCount = 0;
  let overdueReceivablesTotal = 0;
  let paidOrdersCount = 0;
  let onTimePaidCount = 0;
  let evaluablePaidCount = 0;
  let dpRatioSum = 0;
  let dpRatioCount = 0;

  for (const rec of matchedReceivables) {
    const amount = Math.max(0, Number(rec.amount || 0));
    const discount = Math.max(0, Number(rec.discount || 0));
    const netAmount = Math.max(0, amount - discount);
    const payments = Array.isArray(rec.payments) ? rec.payments : [];
    const totalPaid = payments.reduce((sum, p) => sum + Math.max(0, Number(p?.amount || 0)), 0);
    const remaining = Math.max(0, netAmount - totalPaid);
    const dueYmd = (rec.due || '').slice(0, 10);

    if (netAmount > 0 && payments.length > 0) {
      const firstPayment = Math.max(0, Number(payments[0]?.amount || 0));
      dpRatioSum += Math.min(100, (firstPayment / netAmount) * 100);
      dpRatioCount += 1;
    }

    if (rec.paymentStatus === 'Lunas' || remaining <= 0) {
      paidOrdersCount += 1;
      if (dueYmd && payments.length > 0) {
        const lastPayDate = payments
          .map((p) => (p?.date || '').slice(0, 10))
          .filter(Boolean)
          .sort()
          .pop();
        if (lastPayDate) {
          evaluablePaidCount += 1;
          if (lastPayDate <= dueYmd) {
            onTimePaidCount += 1;
          }
        }
      }
    } else {
      unpaidReceivablesCount += 1;
      unpaidReceivablesTotal += remaining;
      if (dueYmd && dueYmd < todayYmd) {
        overdueReceivablesCount += 1;
        overdueReceivablesTotal += remaining;
      }
    }
  }

  const totalOrders = matchedOrders.length;
  const avgOrderValue = totalOrders > 0 ? Math.round(totalSpend / totalOrders) : 0;
  const onTimePaymentRatePct =
    evaluablePaidCount > 0 ? Math.round((onTimePaidCount / evaluablePaidCount) * 100) : null;
  const avgInitialDpPct = dpRatioCount > 0 ? Math.round(dpRatioSum / dpRatioCount) : null;

  let paymentScore: PriceAssistantPaymentScore = 'Lancar';
  const paymentNotes: string[] = [];

  if (overdueReceivablesCount > 0) {
    paymentScore = 'Risiko Tinggi';
    paymentNotes.push(
      `Memiliki ${overdueReceivablesCount} nota jatuh tempo senilai ${formatIdr(overdueReceivablesTotal)}.`
    );
  } else if (
    unpaidReceivablesCount >= 3 ||
    (onTimePaymentRatePct !== null && onTimePaymentRatePct < 70)
  ) {
    paymentScore = 'Perlu Perhatian';
    if (unpaidReceivablesCount > 0) {
      paymentNotes.push(
        `Masih ada ${unpaidReceivablesCount} piutang aktif sebesar ${formatIdr(unpaidReceivablesTotal)}.`
      );
    }
    if (onTimePaymentRatePct !== null && onTimePaymentRatePct < 70) {
      paymentNotes.push(`Ketepatan pelunasan sebelum jatuh tempo sekitar ${onTimePaymentRatePct}%.`);
    }
  } else if (totalOrders === 0) {
    paymentScore = 'Perlu Perhatian';
    paymentNotes.push('Terdaftar di master pelanggan, namun belum ditemukan riwayat order pada data yang dimuat.');
  } else {
    paymentScore = 'Lancar';
    paymentNotes.push(
      `Riwayat pembayaran baik (${paidOrdersCount} nota lunas, tanpa tunggakan jatuh tempo).`
    );
  }

  if (avgInitialDpPct !== null) {
    paymentNotes.push(`Rata-rata pembayaran awal/DP historis sekitar ${avgInitialDpPct}%.`);
  }

  return {
    mode: 'registered',
    customerName: customerRecord?.name || customerName.trim(),
    customerLevel: customerRecord?.level || 'End Customer',
    customerContact: customerRecord?.contact || undefined,
    joinDate: customerRecord?.joinDate || undefined,
    source: 'local_memory',
    totalOrders,
    ordersLast90Days,
    totalSpend: Math.round(totalSpend),
    avgOrderValue,
    lastOrderDate,
    favoriteProducts,
    unpaidReceivablesCount,
    unpaidReceivablesTotal: Math.round(unpaidReceivablesTotal),
    overdueReceivablesCount,
    overdueReceivablesTotal: Math.round(overdueReceivablesTotal),
    paidOrdersCount,
    onTimePaymentRatePct,
    avgInitialDpPct,
    paymentScore,
    paymentNotes,
  };
};

export const calculateDeterministicPriceAnalysis = (params: {
  orderItems: OrderItemData[];
  customerMode: PriceAssistantCustomerMode;
  customerLevel: PriceAssistantCustomerLevel;
  customerLabelForPricing: string;
  customerIntel: PriceAssistantCustomerIntelligence;
  productsMap: Map<number, ProductData>;
  categoriesMap: Map<string, CategoryData>;
  customersMap: Map<string, CustomerData>;
  finishingsMap: Map<string, FinishingData>;
  productCostMetadata?: Record<number, ProductCostMeta>;
  productCostGroups?: ProductCostGroup[];
  finishingCostMetadata?: Record<number, FinishingCostMeta>;
  proposedTotal?: number | null;
  competitorPriceRef?: number | null;
  targetSafeMarginPct?: number;
}): PriceAssistantDeterministicSummary => {
  const {
    orderItems,
    customerMode,
    customerLabelForPricing,
    customerIntel,
    productsMap,
    categoriesMap,
    customersMap,
    finishingsMap,
    productCostMetadata = {},
    productCostGroups = [],
    finishingCostMetadata = {},
  } = params;

  const targetSafeMarginPct = Math.max(
    5,
    Math.min(70, Number.isFinite(params.targetSafeMarginPct) ? Number(params.targetSafeMarginPct) : PRICE_ASSISTANT_MIN_SAFE_MARGIN_DEFAULT)
  );

  const items: PriceAssistantItemBreakdown[] = [];
  let totalQty = 0;
  let totalAreaSqm = 0;
  let masterRawTotal = 0;
  let totalMaterialHpp = 0;
  let totalFinishingHpp = 0;
  let totalSubconHpp = 0;
  const missingHppItemNames: string[] = [];

  for (const item of orderItems) {
    const product = item.productId ? productsMap.get(item.productId) : undefined;
    const category = product ? categoriesMap.get(product.category) : undefined;
    const master = getMasterOrderItemPrices(
      item,
      customerLabelForPricing,
      productsMap,
      categoriesMap,
      customersMap,
      finishingsMap
    );

    const qty = Math.max(1, Number(item.qty || 1));
    const areaSqm = master.isAreaBased
      ? Math.max(0, (parseFloat(item.length) || 0) * (parseFloat(item.width) || 0))
      : 0;

    const effCost = resolveEffectiveProductCost(item.productId, productCostMetadata, productCostGroups);
    const hppMaterialUnit = Math.max(0, Number(effCost.costPrice || 0));
    const hppMaterialTotal = hppMaterialUnit * master.priceMultiplier * qty;

    const hppFinishingUnit = resolveFinishingUnitCost(item.finishing, finishingsMap, finishingCostMetadata);
    const hppFinishingTotal = hppFinishingUnit * qty;

    const subconCost = Math.max(0, Number(item.subconCost || 0));
    const itemTotalHpp = hppMaterialTotal + hppFinishingTotal + subconCost;
    const hasMissingHpp = Boolean(product && hppMaterialUnit <= 0 && subconCost <= 0);

    if (hasMissingHpp && product?.name && !missingHppItemNames.includes(product.name)) {
      missingHppItemNames.push(product.name);
    }

    totalQty += qty;
    totalAreaSqm += areaSqm * qty;
    masterRawTotal += master.lineTotal;
    totalMaterialHpp += hppMaterialTotal;
    totalFinishingHpp += hppFinishingTotal;
    totalSubconHpp += subconCost;

    items.push({
      itemId: item.id,
      productId: item.productId,
      productName: product?.name || 'Belum pilih bahan',
      categoryName: category?.name || product?.category || '-',
      isAreaBased: master.isAreaBased,
      length: item.length,
      width: item.width,
      areaSqm: Math.round(areaSqm * 1000) / 1000,
      qty,
      finishing: item.finishing || 'Tanpa Finishing',
      description: item.description || '',
      masterMaterialUnitPrice: master.materialPrice,
      masterFinishingUnitPrice: master.finishingPrice,
      masterLineTotal: Math.round(master.lineTotal),
      hppMaterialUnit: Math.round(hppMaterialUnit),
      hppMaterialSource: effCost.source,
      hppMaterialTotal: Math.round(hppMaterialTotal),
      hppFinishingUnit: Math.round(hppFinishingUnit),
      hppFinishingTotal: Math.round(hppFinishingTotal),
      subconCost: Math.round(subconCost),
      totalHpp: Math.round(itemTotalHpp),
      hasMissingHpp,
    });
  }

  const masterTotal = ceilTo500(masterRawTotal);
  const totalHpp = Math.round(totalMaterialHpp + totalFinishingHpp + totalSubconHpp);
  const breakEvenTotal = ceilTo500(totalHpp);

  const safeMarginRate = targetSafeMarginPct / 100;
  const rawSafeMin = totalHpp > 0 ? totalHpp / (1 - safeMarginRate) : masterTotal;
  const safeMinPrice = Math.max(breakEvenTotal, ceilTo500(rawSafeMin));

  const proposedClean =
    params.proposedTotal !== null &&
    params.proposedTotal !== undefined &&
    Number.isFinite(params.proposedTotal) &&
    Number(params.proposedTotal) > 0
      ? Math.round(Number(params.proposedTotal))
      : null;

  const activePriceTotal = proposedClean !== null ? proposedClean : masterTotal;
  const grossProfit = Math.round(activePriceTotal - totalHpp);
  const grossMarginPct =
    activePriceTotal > 0 ? Math.round((grossProfit / activePriceTotal) * 1000) / 10 : 0;
  const markupPct =
    totalHpp > 0 ? Math.round((grossProfit / totalHpp) * 1000) / 10 : 0;

  // Harga penawaran balik (banding): selalu minimal safeMinPrice, dan menjaga jarak wajar dari tarif master
  const recommendedCounterPrice =
    masterTotal > safeMinPrice
      ? Math.max(safeMinPrice, ceilTo500(safeMinPrice + (masterTotal - safeMinPrice) * 0.35))
      : safeMinPrice;

  // Evaluasi kelayakan harga
  let feasibility: PriceAssistantFeasibilityStatus = 'AMAN';
  let feasibilityReason = '';
  let canApproveAtActivePrice = true;

  if (totalHpp > 0 && activePriceTotal < totalHpp) {
    feasibility = 'RUGI';
    canApproveAtActivePrice = false;
    feasibilityReason = `Harga ${formatIdr(activePriceTotal)} berada di bawah total HPP (${formatIdr(totalHpp)}), potensi rugi ${formatIdr(Math.abs(grossProfit))}. Wajib ajukan banding minimal ke ${formatIdr(safeMinPrice)}.`;
  } else if (totalHpp > 0 && activePriceTotal < safeMinPrice) {
    feasibility = 'TIPIS';
    canApproveAtActivePrice = true;
    feasibilityReason = `Harga masih di atas HPP, namun margin (${grossMarginPct}%) berada di bawah target aman ${targetSafeMarginPct}% (${formatIdr(safeMinPrice)}). Disarankan ajukan banding ke ${formatIdr(recommendedCounterPrice)}.`;
  } else {
    feasibility = 'AMAN';
    canApproveAtActivePrice = true;
    feasibilityReason =
      totalHpp > 0
        ? `Margin sehat (${grossMarginPct}%, estimasi profit ${formatIdr(grossProfit)}) dan memenuhi batas aman minimal ${targetSafeMarginPct}%.`
        : 'Harga sesuai tarif master. Lengkapi HPP produk di Data Master agar margin & batas aman lebih presisi.';
  }

  // Evaluasi pembanding kompetitor / pasar (opsional)
  const competitorPriceRef =
    params.competitorPriceRef !== null &&
    params.competitorPriceRef !== undefined &&
    Number.isFinite(params.competitorPriceRef) &&
    Number(params.competitorPriceRef) > 0
      ? Math.round(Number(params.competitorPriceRef))
      : null;

  let competitorPosition: 'below_market' | 'competitive' | 'premium' | null = null;
  let competitorDiffPct: number | null = null;

  if (competitorPriceRef && activePriceTotal > 0) {
    competitorDiffPct =
      Math.round(((activePriceTotal - competitorPriceRef) / competitorPriceRef) * 1000) / 10;
    if (competitorDiffPct <= -5) {
      competitorPosition = 'below_market';
    } else if (competitorDiffPct <= 8) {
      competitorPosition = 'competitive';
    } else {
      competitorPosition = 'premium';
    }
  }

  // Kalkulasi Batas DP Minimal (Cashflow & Risk Guard)
  const effectiveBasePrice = Math.max(activePriceTotal, safeMinPrice);
  let minDpAmount = 0;
  let minDpReason = '';

  if (customerMode === 'new') {
    // WAJIB >= HPP untuk pelanggan baru agar tanpa risiko rugi modal
    const dpFloorByHpp = totalHpp > 0 ? ceilTo500(totalHpp) : ceilTo500(effectiveBasePrice * 0.5);
    const dpBy50Pct = ceilTo500(effectiveBasePrice * 0.5);
    const rawMinDp = Math.max(dpFloorByHpp, Math.min(effectiveBasePrice, dpBy50Pct));
    minDpAmount = activePriceTotal >= totalHpp ? Math.min(activePriceTotal, rawMinDp) : dpFloorByHpp;
    if (totalHpp > 0 && minDpAmount < totalHpp) {
      minDpAmount = ceilTo500(totalHpp);
    }
    minDpReason =
      totalHpp > 0
        ? `Pelanggan baru wajib DP minimal ≥ HPP (${formatIdr(totalHpp)}) agar modal bahan & finishing langsung aman di muka.`
        : 'Pelanggan baru disarankan DP minimal 50% di muka sebelum produksi dimulai.';
  } else {
    // Pelanggan terdaftar: pertimbangkan riwayat pembayaran & tunggakan
    if (customerIntel.paymentScore === 'Risiko Tinggi' || customerIntel.overdueReceivablesCount > 0) {
      const strictDp = Math.max(ceilTo500(totalHpp), ceilTo500(effectiveBasePrice * 0.7));
      minDpAmount = Math.min(activePriceTotal > 0 ? activePriceTotal : effectiveBasePrice, strictDp);
      if (totalHpp > 0 && minDpAmount < totalHpp) minDpAmount = ceilTo500(totalHpp);
      minDpReason = `Terdapat ${customerIntel.overdueReceivablesCount} piutang jatuh tempo (${formatIdr(customerIntel.overdueReceivablesTotal)}). Disarankan DP ketat ≥ 70% / menutup 100% HPP sebelum cetak.`;
    } else if (customerIntel.paymentScore === 'Perlu Perhatian') {
      const cautionDp = Math.max(ceilTo500(totalHpp), ceilTo500(effectiveBasePrice * 0.5));
      minDpAmount = Math.min(activePriceTotal > 0 ? activePriceTotal : effectiveBasePrice, cautionDp);
      if (totalHpp > 0 && minDpAmount < totalHpp) minDpAmount = ceilTo500(totalHpp);
      minDpReason =
        'Riwayat pembayaran perlu perhatian / masih ada piutang berjalan. Disarankan DP minimal menutup HPP (≥ 50%) untuk menjaga cashflow.';
    } else {
      // Lancar
      const loyalDp =
        customerIntel.totalOrders >= 5
          ? ceilTo500(effectiveBasePrice * 0.35)
          : ceilTo500(effectiveBasePrice * 0.5);
      // Tetap jaga pagar modal bila order besar (> 1 jt)
      const hppGuard = effectiveBasePrice >= 1_000_000 ? ceilTo500(totalHpp) : 0;
      minDpAmount = Math.min(
        activePriceTotal > 0 ? activePriceTotal : effectiveBasePrice,
        Math.max(loyalDp, hppGuard)
      );
      minDpReason =
        hppGuard > 0 && minDpAmount === hppGuard
          ? `Pelanggan lancar (${customerIntel.totalOrders} order), namun nilai order besar sehingga DP minimal dijaga ≥ HPP (${formatIdr(totalHpp)}).`
          : `Pelanggan lancar (${customerIntel.totalOrders} order, tanpa tunggakan jatuh tempo). DP fleksibel mulai ${Math.round((minDpAmount / Math.max(1, activePriceTotal)) * 100)}%.`;
    }
  }

  const minDpPct =
    activePriceTotal > 0 ? Math.min(100, Math.round((minDpAmount / activePriceTotal) * 100)) : 0;

  const cashflowCoverageNote =
    totalHpp <= 0
      ? 'Lengkapi HPP bahan/finishing untuk memantau rasio proteksi cashflow modal.'
      : minDpAmount >= totalHpp
      ? `DP minimal ${formatIdr(minDpAmount)} menutup 100% estimasi HPP (${formatIdr(totalHpp)}) — arus kas produksi aman.`
      : `DP minimal ${formatIdr(minDpAmount)} menutup ${Math.round((minDpAmount / totalHpp) * 100)}% HPP (${formatIdr(totalHpp)}); sisa modal dibiayai sementara dari kas berjalan berdasarkan reputasi bayar pelanggan.`;

  return {
    items,
    totalQty,
    totalAreaSqm: Math.round(totalAreaSqm * 100) / 100,
    masterRawTotal: Math.round(masterRawTotal),
    masterTotal,
    proposedTotal: proposedClean,
    activePriceTotal,
    competitorPriceRef,
    competitorPosition,
    competitorDiffPct,
    totalHpp,
    totalMaterialHpp: Math.round(totalMaterialHpp),
    totalFinishingHpp: Math.round(totalFinishingHpp),
    totalSubconHpp: Math.round(totalSubconHpp),
    missingHppItemNames,
    hasMissingHpp: missingHppItemNames.length > 0,
    grossProfit,
    grossMarginPct,
    markupPct,
    breakEvenTotal,
    targetSafeMarginPct,
    safeMinPrice,
    recommendedCounterPrice,
    feasibility,
    feasibilityReason,
    canApproveAtActivePrice,
    minDpAmount,
    minDpPct,
    minDpReason,
    cashflowCoverageNote,
  };
};

export const buildDeterministicWaMessage = (params: {
  storeName: string;
  customerDisplayName: string;
  summary: PriceAssistantDeterministicSummary;
  mode: 'offer' | 'counter';
  customFinalPrice?: number;
}): string => {
  const { storeName, customerDisplayName, summary, mode, customFinalPrice } = params;
  const finalTotal =
    customFinalPrice && customFinalPrice > 0
      ? Math.round(customFinalPrice)
      : mode === 'counter'
      ? summary.recommendedCounterPrice
      : summary.activePriceTotal;

  const dpAmount =
    finalTotal >= summary.totalHpp && summary.minDpAmount > finalTotal
      ? finalTotal
      : Math.max(summary.minDpAmount, summary.totalHpp > 0 && summary.minDpAmount >= summary.totalHpp ? ceilTo500(summary.totalHpp) : 0);

  const itemLines = summary.items
    .map((item, idx) => {
      const sizeText = item.isAreaBased ? ` (${item.length}x${item.width}m)` : '';
      const finText =
        item.finishing && item.finishing !== 'Tanpa Finishing' ? `, Finishing: ${item.finishing}` : '';
      const desc = item.description?.trim() ? `${item.description.trim()} — ` : '';
      return `${idx + 1}. ${desc}${item.productName}${sizeText} x ${item.qty} pcs${finText}`;
    })
    .join('\n');

  if (mode === 'counter') {
    return [
      `Halo Kak ${customerDisplayName}, terima kasih sudah menghubungi *${storeName}*.`,
      '',
      `Untuk rincian pesanan berikut:`,
      itemLines,
      '',
      `Terkait harga ajuan sebelumnya, mohon maaf belum dapat kami penuhi karena penyesuaian kualitas bahan & biaya produksi. Sebagai solusi terbaik, kami dapat memberikan penawaran harga khusus di *${formatIdr(finalTotal)}* (harga normal ${formatIdr(summary.masterTotal)}).`,
      `Syarat mulai produksi: *DP minimal ${formatIdr(dpAmount)}*.`,
      '',
      'Jika berkenan dengan penawaran ini, silakan konfirmasi agar pesanan bisa segera kami jadwalkan produksi. Terima kasih!',
    ].join('\n');
  }

  return [
    `Halo Kak ${customerDisplayName}, berikut estimasi penawaran cetak dari *${storeName}*:`,
    '',
    itemLines,
    '',
    `*Total Estimasi:* ${formatIdr(finalTotal)}`,
    `*DP Minimal Produksi:* ${formatIdr(dpAmount)}`,
    '',
    'Silakan konfirmasi jika rincian sudah sesuai agar segera kami proses ke antrian cetak. Terima kasih!',
  ].join('\n');
};

/**
 * Mendistribusikan total harga kesepakatan (hasil negosiasi/banding) ke customPrice tiap item
 * secara proporsional berdasarkan harga master item agar total di tab Buat Order presisi.
 */
export const applyAgreedTotalToOrderItems = (
  orderItems: OrderItemData[],
  breakdown: PriceAssistantItemBreakdown[],
  agreedTotal: number
): OrderItemData[] => {
  const cleanTarget = Math.max(0, Math.round(agreedTotal));
  if (orderItems.length === 0) return orderItems;

  const masterSum = breakdown.reduce((sum, item) => sum + Math.max(0, item.masterLineTotal), 0);
  const nowIso = new Date().toISOString();

  let runningSum = 0;
  return orderItems.map((item, idx) => {
    const isLast = idx === orderItems.length - 1;
    let allocatedPrice = 0;

    if (isLast) {
      allocatedPrice = Math.max(0, cleanTarget - runningSum);
    } else if (masterSum > 0) {
      const weight = Math.max(0, breakdown[idx]?.masterLineTotal || 0) / masterSum;
      allocatedPrice = Math.round(cleanTarget * weight);
      runningSum += allocatedPrice;
    } else {
      allocatedPrice = Math.round(cleanTarget / orderItems.length);
      runningSum += allocatedPrice;
    }

    const nextItem: OrderItemData = {
      ...item,
      customPrice: allocatedPrice,
      priceLockedAt: nowIso,
    };
    delete nextItem.unitPriceSnapshot;
    delete nextItem.finishingPriceSnapshot;
    delete nextItem.lineTotalSnapshot;
    return nextItem;
  });
};
