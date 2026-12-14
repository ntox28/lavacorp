import type {
  CategoryData,
  CustomerData,
  FinishingData,
  OrderItemData,
  ProductData,
} from '../../types';

export const ONLINE_ORDER_SIM_VALUE = '__ONLINE_ORDER_SIM__';

export interface ParsedOnlineOrderItem {
  index: number;
  productName: string;
  sizeRaw: string;
  lengthMeters: string;
  widthMeters: string;
  variantLabel: string;
  qty: number;
  unitLabel: string;
  materialFinishingRaw: string;
  materialHint: string;
  finishingHint: string;
  itemNote: string;
  estimatedPrice: number | null;
}

export interface ParsedOnlineOrderDraft {
  refCode: string;
  customerName: string;
  whatsapp: string;
  pickupMethod: string;
  designLink: string;
  generalNote: string;
  estimatedTotal: number | null;
  items: ParsedOnlineOrderItem[];
}

export interface OnlineOrderCustomerMatch {
  matchedCustomer: CustomerData | null;
  matchType: 'phone' | 'name' | 'none';
}

export interface ConvertedOnlineOrderItemResult {
  orderItem: OrderItemData;
  sourceItem: ParsedOnlineOrderItem;
  matchedProductName: string | null;
  matchedFinishingName: string;
  needsManualProduct: boolean;
}

const EMPTY_DRAFT: ParsedOnlineOrderDraft = {
  refCode: '',
  customerName: '',
  whatsapp: '',
  pickupMethod: '',
  designLink: '',
  generalNote: '',
  estimatedTotal: null,
  items: [],
};

export const createEmptyOnlineOrderDraft = (): ParsedOnlineOrderDraft => ({
  ...EMPTY_DRAFT,
  items: [],
});

export const sanitizeSafeExternalUrl = (raw: string | null | undefined): string => {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed === '-' || trimmed.toLowerCase() === 'kosong') return '';
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^(drive\.google\.com|docs\.google\.com|www\.|bit\.ly|s\.id|linktr\.ee)/i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
};

export const normalizeIndonesianPhone = (raw: string | null | undefined): string => {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('62') && digits.length >= 10) {
    return `0${digits.slice(2)}`;
  }
  return digits;
};

const stripLineDecorators = (line: string): string =>
  line
    .replace(/\u200B|\u200C|\u200D|\uFEFF/g, '')
    .replace(/^\s*[*_~`•\-–—]+\s*/, '')
    .replace(/[*_~`]+$/g, '')
    .trim();

const cleanFieldValue = (raw: string): string => {
  const val = raw.replace(/^\s*[*_]+/, '').replace(/[*_]+$/, '').trim();
  if (!val || val === '-' || val.toLowerCase() === 'kosong' || val.toLowerCase() === 'tidak ada') {
    return '';
  }
  return val;
};

const parseCurrencyInt = (raw: string): number | null => {
  const cleaned = raw.replace(/[^\d]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

const formatMetersNumber = (val: number): string => {
  if (!Number.isFinite(val) || val <= 0) return '';
  const rounded = Math.round(val * 1000) / 1000;
  return String(rounded);
};

export const parseOnlineOrderDimensions = (
  sizeRaw: string
): { lengthMeters: string; widthMeters: string; variantLabel: string } => {
  const cleaned = cleanFieldValue(sizeRaw);
  if (!cleaned) {
    return { lengthMeters: '', widthMeters: '', variantLabel: '' };
  }

  // Match patterns like "200 x 100 cm", "2,5m x 1,2m", "60x160cm", "2 x 1 m", "300 x 100"
  const dimRegex =
    /(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?\s*[xX×*]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?/i;
  const match = cleaned.match(dimRegex);

  if (!match) {
    return { lengthMeters: '', widthMeters: '', variantLabel: cleaned };
  }

  const rawA = Number(match[1].replace(',', '.'));
  const unitA = (match[2] || '').toLowerCase();
  const rawB = Number(match[3].replace(',', '.'));
  const unitB = (match[4] || '').toLowerCase();

  if (!Number.isFinite(rawA) || !Number.isFinite(rawB) || rawA <= 0 || rawB <= 0) {
    return { lengthMeters: '', widthMeters: '', variantLabel: cleaned };
  }

  const effectiveUnit = unitB || unitA;
  let divisor = 1;
  if (effectiveUnit === 'cm') {
    divisor = 100;
  } else if (effectiveUnit === 'mm') {
    divisor = 1000;
  } else if (effectiveUnit === 'm') {
    divisor = 1;
  } else if (Math.max(rawA, rawB) >= 15) {
    // Heuristic: typical digital printing input like "200 x 100" without unit means cm
    divisor = 100;
  }

  const lengthMeters = formatMetersNumber(rawA / divisor);
  const widthMeters = formatMetersNumber(rawB / divisor);

  // Extract any remaining descriptive variant text besides the dimension token
  const remainder = cleaned
    .replace(match[0], '')
    .replace(/^[(\s,/\-]+|[)\s,/\-]+$/g, '')
    .trim();

  return {
    lengthMeters,
    widthMeters,
    variantLabel: remainder,
  };
};

const parseQuantityField = (raw: string): { qty: number; unitLabel: string } => {
  const cleaned = cleanFieldValue(raw);
  if (!cleaned) return { qty: 1, unitLabel: 'pcs' };
  const m = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(.*)/);
  if (!m) return { qty: 1, unitLabel: cleaned };
  const parsed = Math.max(1, Math.round(Number(m[1].replace(',', '.')) || 1));
  const unitLabel = (m[2] || '').trim() || 'pcs';
  return { qty: parsed, unitLabel };
};

const splitMaterialAndFinishing = (
  raw: string
): { materialHint: string; finishingHint: string } => {
  const cleaned = cleanFieldValue(raw);
  if (!cleaned) return { materialHint: '', finishingHint: '' };
  const parts = cleaned
    .split(/\s*[/|]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return {
      materialHint: parts[0],
      finishingHint: parts.slice(1).join(' / '),
    };
  }
  return { materialHint: cleaned, finishingHint: '' };
};

export const parseOnlineOrderText = (rawText: string): ParsedOnlineOrderDraft => {
  const normalizedText = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalizedText.trim()) return createEmptyOnlineOrderDraft();

  const lines = normalizedText.split('\n');
  const draft = createEmptyOnlineOrderDraft();

  let inItemsSection = false;
  let currentItem: ParsedOnlineOrderItem | null = null;
  const generalNotes: string[] = [];

  const flushCurrentItem = () => {
    if (!currentItem) return;
    const hasContent =
      Boolean(currentItem.productName) ||
      Boolean(currentItem.materialFinishingRaw) ||
      Boolean(currentItem.sizeRaw) ||
      Boolean(currentItem.itemNote);
    if (hasContent) {
      draft.items.push(currentItem);
    }
    currentItem = null;
  };

  for (const rawLine of lines) {
    const trimmed = stripLineDecorators(rawLine);
    if (!trimmed) continue;

    // Ignore top header banner like "[ONLINE ORDER - NALA MEDIA]"
    if (/^\[?\s*ONLINE\s+ORDER\b[^\]]*\]?$/i.test(trimmed)) {
      continue;
    }

    // Section marker "[ITEM]" or "[ITEMS]" or "[DETAIL PESANAN]"
    if (/^\[?\s*(ITEM|ITEMS|DAFTAR\s+ITEM|DETAIL\s+PESANAN)\s*\]?:?$/i.test(trimmed)) {
      inItemsSection = true;
      continue;
    }

    // General note can appear anywhere (commonly at the bottom after [ITEM])
    const generalNoteMatch = trimmed.match(/^(?:Catatan\s+Umum|Catatan\s+Tambahan|Keterangan\s+Umum)\s*:\s*(.*)$/i);
    if (generalNoteMatch) {
      flushCurrentItem();
      inItemsSection = false;
      const val = cleanFieldValue(generalNoteMatch[1]);
      if (val) generalNotes.push(val);
      continue;
    }

    // Total / Estimasi header or footer line
    const totalMatch = trimmed.match(/^(?:Total\s+Estimasi|Estimasi\s+Total|Estimasi\s+Harga|Total\s+Harga|Total)\s*:\s*(.*)$/i);
    if (totalMatch && !currentItem) {
      const parsed = parseCurrencyInt(totalMatch[1]);
      if (parsed !== null) draft.estimatedTotal = parsed;
      continue;
    }

    // Check numbered item start: "1. Spanduk Flexi" or "1) X-Banner"
    const numberedItemMatch = trimmed.match(/^(\d{1,2})\s*[.)]\s+(.+)$/);
    if (numberedItemMatch) {
      flushCurrentItem();
      inItemsSection = true;
      currentItem = {
        index: Number(numberedItemMatch[1]) || draft.items.length + 1,
        productName: cleanFieldValue(numberedItemMatch[2]),
        sizeRaw: '',
        lengthMeters: '',
        widthMeters: '',
        variantLabel: '',
        qty: 1,
        unitLabel: 'pcs',
        materialFinishingRaw: '',
        materialHint: '',
        finishingHint: '',
        itemNote: '',
        estimatedPrice: null,
      };
      continue;
    }

    // Inside an item block -> parse item properties
    if (inItemsSection && currentItem) {
      const ukuranMatch = trimmed.match(/^(?:Ukuran|Size|Varian|Dimensi)\s*:\s*(.*)$/i);
      if (ukuranMatch) {
        const sizeVal = cleanFieldValue(ukuranMatch[1]);
        const dim = parseOnlineOrderDimensions(sizeVal);
        currentItem.sizeRaw = sizeVal;
        currentItem.lengthMeters = dim.lengthMeters;
        currentItem.widthMeters = dim.widthMeters;
        currentItem.variantLabel = dim.variantLabel;
        continue;
      }

      const qtyMatch = trimmed.match(/^(?:Jumlah|Qty|Kuantitas)\s*:\s*(.*)$/i);
      if (qtyMatch) {
        const parsedQty = parseQuantityField(qtyMatch[1]);
        currentItem.qty = parsedQty.qty;
        currentItem.unitLabel = parsedQty.unitLabel;
        continue;
      }

      const matFinMatch = trimmed.match(/^(?:Bahan\s*\/\s*Finishing|Bahan\s*&\s*Finishing|Bahan\s+Finishing)\s*:\s*(.*)$/i);
      if (matFinMatch) {
        const mfVal = cleanFieldValue(matFinMatch[1]);
        const split = splitMaterialAndFinishing(mfVal);
        currentItem.materialFinishingRaw = mfVal;
        currentItem.materialHint = split.materialHint;
        currentItem.finishingHint = split.finishingHint;
        continue;
      }

      const materialOnlyMatch = trimmed.match(/^(?:Bahan|Material)\s*:\s*(.*)$/i);
      if (materialOnlyMatch) {
        const matVal = cleanFieldValue(materialOnlyMatch[1]);
        currentItem.materialHint = matVal;
        currentItem.materialFinishingRaw = currentItem.finishingHint
          ? `${matVal} / ${currentItem.finishingHint}`
          : matVal;
        continue;
      }

      const finishingOnlyMatch = trimmed.match(/^Finishing\s*:\s*(.*)$/i);
      if (finishingOnlyMatch) {
        const finVal = cleanFieldValue(finishingOnlyMatch[1]);
        currentItem.finishingHint = finVal;
        currentItem.materialFinishingRaw = currentItem.materialHint
          ? `${currentItem.materialHint} / ${finVal}`
          : finVal;
        continue;
      }

      const itemNoteMatch = trimmed.match(/^(?:Catatan|Keterangan|Deskripsi)\s*:\s*(.*)$/i);
      if (itemNoteMatch) {
        const noteVal = cleanFieldValue(itemNoteMatch[1]);
        currentItem.itemNote = currentItem.itemNote
          ? `${currentItem.itemNote}; ${noteVal}`
          : noteVal;
        continue;
      }

      const itemPriceMatch = trimmed.match(/^(?:Harga|Subtotal|Estimasi)\s*:\s*(.*)$/i);
      if (itemPriceMatch) {
        const parsed = parseCurrencyInt(itemPriceMatch[1]);
        if (parsed !== null) currentItem.estimatedPrice = parsed;
        continue;
      }

      // If total appears right after last item
      if (totalMatch) {
        flushCurrentItem();
        inItemsSection = false;
        const parsed = parseCurrencyInt(totalMatch[1]);
        if (parsed !== null) draft.estimatedTotal = parsed;
        continue;
      }
    }

    // Header metadata lines
    const refMatch = trimmed.match(/^(?:Ref|Referensi|No\.?\s*Ref|Order\s*ID)\s*:\s*(.*)$/i);
    if (refMatch) {
      draft.refCode = cleanFieldValue(refMatch[1]);
      continue;
    }

    const nameMatch = trimmed.match(/^(?:Nama\s+Pelanggan|Nama|Pelanggan|Pemesan)\s*:\s*(.*)$/i);
    if (nameMatch) {
      draft.customerName = cleanFieldValue(nameMatch[1]);
      continue;
    }

    const waMatch = trimmed.match(/^(?:No\.?\s*WA|WhatsApp|WA|No\.?\s*HP|HP|Telepon|Telp)\s*:\s*(.*)$/i);
    if (waMatch) {
      draft.whatsapp = cleanFieldValue(waMatch[1]);
      continue;
    }

    const pickupMatch = trimmed.match(/^(?:Pengambilan|Pengiriman|Metode\s+Ambil|Ambil\s*\/\s*Kirim)\s*:\s*(.*)$/i);
    if (pickupMatch) {
      draft.pickupMethod = cleanFieldValue(pickupMatch[1]);
      continue;
    }

    const linkMatch = trimmed.match(/^(?:Link\s+Desain|Link\s+Drive|File\s+Desain|Desain|Google\s+Drive)\s*:\s*(.*)$/i);
    if (linkMatch) {
      draft.designLink = cleanFieldValue(linkMatch[1]);
      continue;
    }

    // Fallback: if we already saw general note, append continuation lines
    if (generalNotes.length > 0 && !inItemsSection) {
      generalNotes.push(trimmed);
    }
  }

  flushCurrentItem();
  draft.generalNote = generalNotes.join(' ').trim();

  // If total wasn't explicit, sum item estimates if all/any items had one
  if (draft.estimatedTotal === null && draft.items.some((it) => it.estimatedPrice !== null)) {
    const sum = draft.items.reduce((acc, it) => acc + (it.estimatedPrice || 0), 0);
    if (sum > 0) draft.estimatedTotal = sum;
  }

  return draft;
};

export const matchOnlineOrderCustomer = (
  customerName: string,
  whatsapp: string,
  customers: CustomerData[]
): OnlineOrderCustomerMatch => {
  const normalizedWa = normalizeIndonesianPhone(whatsapp);
  const normalizedName = customerName.trim().toLowerCase();

  if (normalizedWa.length >= 8) {
    const byPhone = customers.find((c) => {
      const cPhone = normalizeIndonesianPhone(c.contact);
      if (!cPhone || cPhone.length < 8) return false;
      return cPhone === normalizedWa || cPhone.endsWith(normalizedWa.slice(-9)) || normalizedWa.endsWith(cPhone.slice(-9));
    });
    if (byPhone) {
      return { matchedCustomer: byPhone, matchType: 'phone' };
    }
  }

  if (normalizedName) {
    const byName = customers.find(
      (c) => (c.name || '').trim().toLowerCase() === normalizedName
    );
    if (byName) {
      return { matchedCustomer: byName, matchType: 'name' };
    }
  }

  return { matchedCustomer: null, matchType: 'none' };
};

const tokenizeForMatch = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);

const scoreTextSimilarity = (query: string, candidate: string): number => {
  const qNorm = query.trim().toLowerCase();
  const cNorm = candidate.trim().toLowerCase();
  if (!qNorm || !cNorm) return 0;
  if (qNorm === cNorm) return 100;
  if (cNorm.includes(qNorm) && qNorm.length >= 3) return 85;
  if (qNorm.includes(cNorm) && cNorm.length >= 3) return 80;

  const qTokens = tokenizeForMatch(qNorm);
  const cTokens = tokenizeForMatch(cNorm);
  if (qTokens.length === 0 || cTokens.length === 0) return 0;

  let overlap = 0;
  for (const qt of qTokens) {
    if (cTokens.some((ct) => ct === qt || (qt.length >= 4 && (ct.includes(qt) || qt.includes(ct))))) {
      overlap += 1;
    }
  }
  if (overlap === 0) return 0;
  const precision = overlap / qTokens.length;
  const recall = overlap / cTokens.length;
  return Math.round(((precision * 0.55 + recall * 0.45) * 75));
};

const findBestProductMatch = (
  item: ParsedOnlineOrderItem,
  products: ProductData[]
): ProductData | null => {
  const queries = [item.materialHint, item.productName, `${item.productName} ${item.materialHint}`.trim()].filter(
    Boolean
  );
  if (queries.length === 0 || products.length === 0) return null;

  let bestProduct: ProductData | null = null;
  let bestScore = 0;

  for (const prod of products) {
    let prodBest = 0;
    for (const q of queries) {
      const s = scoreTextSimilarity(q, prod.name);
      if (s > prodBest) prodBest = s;
    }
    if (prodBest > bestScore) {
      bestScore = prodBest;
      bestProduct = prod;
    }
  }

  return bestScore >= 45 ? bestProduct : null;
};

const findBestFinishingMatch = (
  item: ParsedOnlineOrderItem,
  categoryId: number | undefined,
  finishings: FinishingData[]
): string => {
  const allowed = finishings.filter(
    (f) => !f.categoryIds || f.categoryIds.length === 0 || (categoryId && f.categoryIds.includes(categoryId))
  );
  const defaultTanpa =
    allowed.find((f) => f.name.trim().toLowerCase() === 'tanpa finishing')?.name || 'Tanpa Finishing';

  const hint = item.finishingHint || item.materialFinishingRaw;
  if (!hint) return defaultTanpa;

  let bestFinishing: FinishingData | null = null;
  let bestScore = 0;
  for (const fin of allowed) {
    if (fin.name.trim().toLowerCase() === 'tanpa finishing') continue;
    const score = scoreTextSimilarity(hint, fin.name);
    if (score > bestScore) {
      bestScore = score;
      bestFinishing = fin;
    }
  }

  return bestFinishing && bestScore >= 50 ? bestFinishing.name : defaultTanpa;
};

export const buildOnlineOrderItemDescription = (
  item: ParsedOnlineOrderItem,
  draft: ParsedOnlineOrderDraft,
  isFirstItem: boolean
): string => {
  const parts: string[] = [];
  const prefix = draft.refCode ? `[Online ${draft.refCode}]` : '[Online Order]';

  const titleSegments: string[] = [];
  if (item.productName) titleSegments.push(item.productName);
  if (item.variantLabel) titleSegments.push(`(${item.variantLabel})`);
  if (item.materialFinishingRaw && !item.productName.toLowerCase().includes(item.materialFinishingRaw.toLowerCase())) {
    titleSegments.push(item.materialFinishingRaw);
  }
  parts.push(`${prefix} ${titleSegments.join(' ').trim() || 'Pesanan Online'}`);

  if (item.itemNote) {
    parts.push(`Catatan: ${item.itemNote}`);
  }

  if (isFirstItem) {
    if (draft.pickupMethod) parts.push(`Ambil/Kirim: ${draft.pickupMethod}`);
    if (draft.generalNote) parts.push(`Info: ${draft.generalNote}`);
    const safeLink = sanitizeSafeExternalUrl(draft.designLink);
    if (safeLink) parts.push(`Desain: ${safeLink}`);
  }

  return parts.join(' | ');
};

export const convertOnlineOrderDraftToOrderItems = (
  draft: ParsedOnlineOrderDraft,
  products: ProductData[],
  categories: CategoryData[],
  finishings: FinishingData[]
): ConvertedOnlineOrderItemResult[] => {
  const baseTs = Date.now();
  const sourceItems: ParsedOnlineOrderItem[] =
    draft.items.length > 0
      ? draft.items
      : [
          {
            index: 1,
            productName: 'Pesanan Online',
            sizeRaw: '',
            lengthMeters: '',
            widthMeters: '',
            variantLabel: '',
            qty: 1,
            unitLabel: 'pcs',
            materialFinishingRaw: '',
            materialHint: '',
            finishingHint: '',
            itemNote: '',
            estimatedPrice: draft.estimatedTotal,
          },
        ];

  return sourceItems.map((src, idx) => {
    const matchedProduct = findBestProductMatch(src, products);
    const productCategory = matchedProduct
      ? categories.find((c) => c.name === matchedProduct.category)
      : undefined;
    const isAreaBased = productCategory?.unitType === 'Per Luas';
    const matchedFinishing = findBestFinishingMatch(src, productCategory?.id, finishings);

    const orderItem: OrderItemData = {
      id: baseTs + idx,
      productId: matchedProduct ? matchedProduct.id : null,
      finishing: matchedFinishing,
      description: buildOnlineOrderItemDescription(src, draft, idx === 0),
      length: isAreaBased ? src.lengthMeters || '1' : '',
      width: isAreaBased ? src.widthMeters || '1' : '',
      qty: Math.max(1, src.qty || 1),
    };

    return {
      orderItem,
      sourceItem: src,
      matchedProductName: matchedProduct ? matchedProduct.name : null,
      matchedFinishingName: matchedFinishing,
      needsManualProduct: !matchedProduct,
    };
  });
};
