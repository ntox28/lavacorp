import {
  type InventoryItem,
  type InventoryItemMeta,
  type PurchaseRecord,
  type UserLevel,
  type WasteGroup,
  type WasteItemProfile,
  type WasteRecord,
} from '../types';

export const WASTE_GROUPS: WasteGroup[] = [
  'Bahan Cetak Meteran',
  'Bahan Cetak Lembaran',
  'Barang Operasional',
];

export const WASTE_GROUP_BADGE_CLASS: Record<WasteGroup, string> = {
  'Bahan Cetak Meteran': 'bg-sky-100 text-sky-800',
  'Bahan Cetak Lembaran': 'bg-violet-100 text-violet-800',
  'Barang Operasional': 'bg-amber-100 text-amber-800',
};

export const WASTE_GROUP_UNIT_LABEL: Record<WasteGroup, string> = {
  'Bahan Cetak Meteran': 'm²',
  'Bahan Cetak Lembaran': 'lembar',
  'Barang Operasional': 'unit',
};

export const WASTE_GROUP_SHORT_HINT: Record<WasteGroup, string> = {
  'Bahan Cetak Meteran': 'Spanduk, Flexy, Vinyl, Stiker Roll, Albatros, Laminasi Roll',
  'Bahan Cetak Lembaran': 'Art Paper, Art Carton, HVS, Ivory, Stiker A3+, Kertas Cetak',
  'Barang Operasional': 'Tinta, ATK, Gunting, Cutter, Lakban, Kebersihan, Perlengkapan',
};

const METERAN_REGEX =
  /\b(roll|rol|m2|m²|meter|mtr|flexy|flexi|banner|spanduk|vinyl|albatros|oneway|one\s*way|backlite|backlight|laminasi\s*roll|duratrans|kanvas|canvas|cloth|kain)\b/i;

const LEMBARAN_REGEX =
  /\b(rim|lembar|lbr|sheet|a3|a3\+|a4|f4|art\s*paper|art\s*carton|ivory|hvs|bontak|kertas|plano|duplex|stiker\s*a3|sticker\s*a3|chromo|kraft)\b/i;

const OPERATIONAL_UNIT_REGEX = /\b(pcs|buah|botol|btl|liter|ltr|ml|set|unit|galon|kaleng|tube|dus|batang)\b/i;

/**
 * Privasi peran: hanya Owner / Admin yang boleh melihat maupun mengatur tarif HPP & estimasi rugi rupiah.
 * Peran operasional (Produksi, Office, Kasir) hanya mencatat kelompok & ukuran/jumlah bahan.
 */
export const canUserViewWasteFinancials = (
  userLevel?: UserLevel,
  isTenantOwner?: boolean
): boolean => Boolean(isTenantOwner || userLevel === 'Admin');

export const isValidWasteGroup = (val?: string | null): val is WasteGroup =>
  val === 'Bahan Cetak Meteran' ||
  val === 'Bahan Cetak Lembaran' ||
  val === 'Barang Operasional';

export const inferWasteGroupFromInventory = (
  item?: InventoryItem,
  meta?: InventoryItemMeta,
  profile?: WasteItemProfile
): WasteGroup => {
  if (profile && isValidWasteGroup(profile.wasteGroup)) {
    return profile.wasteGroup;
  }
  const cat = meta?.category || 'Bahan Baku';
  if (cat === 'ATK' || cat === 'Kebersihan' || cat === 'Lain-Lain') {
    return 'Barang Operasional';
  }
  if (!item) return 'Bahan Cetak Meteran';

  const combined = `${item.name || ''} ${item.unit || ''}`;
  if (METERAN_REGEX.test(combined)) return 'Bahan Cetak Meteran';
  if (LEMBARAN_REGEX.test(combined)) return 'Bahan Cetak Lembaran';
  if (OPERATIONAL_UNIT_REGEX.test(item.unit || '')) return 'Barang Operasional';
  return 'Bahan Cetak Meteran';
};

export const resolveWasteRecordGroup = (
  rec: WasteRecord,
  inventoryMap?: Map<number, InventoryItem>,
  inventoryMetadata?: Record<number, InventoryItemMeta>,
  wasteItemProfiles?: Record<number, WasteItemProfile>
): WasteGroup => {
  if (isValidWasteGroup(rec.wasteGroup)) {
    return rec.wasteGroup;
  }
  if (rec.inventoryId !== undefined && rec.inventoryId !== null) {
    const profile = wasteItemProfiles?.[rec.inventoryId];
    if (profile && isValidWasteGroup(profile.wasteGroup)) {
      return profile.wasteGroup;
    }
    const inv = inventoryMap?.get(rec.inventoryId);
    if (inv) {
      return inferWasteGroupFromInventory(inv, inventoryMetadata?.[inv.id], profile);
    }
  }
  const qtyText = String(rec.qtyLabel || '');
  const itemText = String(rec.itemName || '');
  if (/(m²|m2|meter|\d+\s*[x×]\s*\d+)/i.test(qtyText) || METERAN_REGEX.test(itemText)) {
    return 'Bahan Cetak Meteran';
  }
  if (/(lbr|lembar|sheet|rim)/i.test(qtyText) || LEMBARAN_REGEX.test(itemText)) {
    return 'Bahan Cetak Lembaran';
  }
  return 'Barang Operasional';
};

export const getLatestPurchaseUnitPrice = (
  inventoryId: number,
  purchases: PurchaseRecord[]
): { unitPrice: number; date: string; unit: string } | null => {
  let latest: { unitPrice: number; date: string; unit: string } | null = null;
  for (let i = 0; i < purchases.length; i += 1) {
    const p = purchases[i];
    const pDate = p.date || '';
    const items = p.items || [];
    for (let j = 0; j < items.length; j += 1) {
      const it = items[j];
      const price = Number(it.unitPrice || 0);
      if (it.inventoryId !== inventoryId || price <= 0) continue;
      if (!latest || pDate >= latest.date) {
        latest = { unitPrice: price, date: pDate, unit: it.unit || '' };
      }
    }
  }
  return latest;
};

const formatCleanDecimal = (value: number): string => {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
};

export const formatWasteQtyLabel = (
  group: WasteGroup,
  params: {
    lengthM?: number;
    widthM?: number;
    qtyCount?: number;
    unitName?: string;
  }
): { qtyLabel: string; computedUnits: number } => {
  const safeQty = Math.max(0, Number(params.qtyCount || 0));
  if (group === 'Bahan Cetak Meteran') {
    const len = Math.max(0, Number(params.lengthM || 0));
    const wid = Math.max(0, Number(params.widthM || 0));
    const multiplier = safeQty > 0 ? safeQty : 1;
    const area = Math.round(len * wid * multiplier * 1000) / 1000;
    if (area <= 0) return { qtyLabel: '-', computedUnits: 0 };
    const dimPart = `${formatCleanDecimal(len)} × ${formatCleanDecimal(wid)} m`;
    const qtyPart = multiplier > 1 ? ` × ${formatCleanDecimal(multiplier)}` : '';
    return {
      qtyLabel: `${dimPart}${qtyPart} (${formatCleanDecimal(area)} m²)`,
      computedUnits: area,
    };
  }
  if (group === 'Bahan Cetak Lembaran') {
    if (safeQty <= 0) return { qtyLabel: '-', computedUnits: 0 };
    return {
      qtyLabel: `${formatCleanDecimal(safeQty)} lbr`,
      computedUnits: safeQty,
    };
  }
  const unitSuffix = (params.unitName || 'unit').trim() || 'unit';
  if (safeQty <= 0) return { qtyLabel: '-', computedUnits: 0 };
  return {
    qtyLabel: `${formatCleanDecimal(safeQty)} ${unitSuffix}`,
    computedUnits: safeQty,
  };
};

export const computeWasteLossAmount = (computedUnits: number, unitCost: number): number => {
  const units = Math.max(0, Number(computedUnits || 0));
  const rate = Math.max(0, Number(unitCost || 0));
  if (units <= 0 || rate <= 0) return 0;
  return Math.round(units * rate);
};
